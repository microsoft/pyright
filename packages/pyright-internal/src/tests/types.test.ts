/*
 * types.test.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 *
 * Unit tests for analyzer type helpers.
 */

import * as assert from 'assert';

import { applyTypeNarrowingCallback } from '../analyzer/typeGuards';
import {
    AnyType,
    ClassType,
    ClassTypeFlags,
    combineTypes,
    exceedsInferredTupleLiteralProduct,
    FunctionType,
    FunctionTypeFlags,
    getInferredTupleLiteralBase,
    isTypeSame,
    isUnion,
    retainInferredTupleLiterals,
    TypeBase,
    TypeVarType,
    UnknownType,
} from '../analyzer/types';
import { Uri } from '../common/uri/uri';

test('CombineSpecializedTypedDictPresenceVariants', () => {
    const cls = ClassType.createInstantiable(
        'Options',
        'test.Options',
        'test',
        Uri.empty(),
        ClassTypeFlags.TypedDictClass,
        0,
        undefined,
        undefined
    );
    const valueType = AnyType.create();
    const specialized = ClassType.cloneAsInstance(ClassType.specialize(cls, [valueType]));
    const otherSpecialization = ClassType.cloneAsInstance(ClassType.specialize(cls, [UnknownType.create()]));
    const provided = { valueType, isRequired: false, isReadOnly: false, isProvided: true };
    const absent = { ...provided, isProvided: false };
    const variants = Array.from({ length: 32 }, (_, i) =>
        ClassType.cloneForNarrowedTypedDictEntries(specialized, new Map([[`key${i}`, provided]]))
    );
    const ordered = ClassType.cloneForNarrowedTypedDictEntries(
        specialized,
        new Map([
            ['a,b', provided],
            ['"c"', provided],
        ])
    );
    const reversed = ClassType.cloneForNarrowedTypedDictEntries(
        specialized,
        new Map([
            ['"c"', provided],
            ['a,b', provided],
        ])
    );
    const notProvided = ClassType.cloneForNarrowedTypedDictEntries(specialized, new Map([['key0', absent]]));
    const differentArgs = ClassType.cloneForNarrowedTypedDictEntries(
        otherSpecialization,
        new Map([['key0', provided]])
    );
    const expected = [...variants, ordered, notProvided, differentArgs, specialized];
    const combined = combineTypes([...expected, reversed, variants[0]]);
    assert.ok(isUnion(combined));
    assert.deepStrictEqual(combined.priv.subtypes, expected);

    // Both forms have identical key presence, but only one has type-form metadata.
    const tagged = TypeBase.cloneWithTypeForm(ordered, specialized);
    for (const [first, second] of [
        [ordered, tagged],
        [tagged, ordered],
    ]) {
        const capped = combineTypes([...variants, first, second, notProvided], { maxSubtypeCount: 34 });
        assert.ok(isUnion(capped));
        assert.deepStrictEqual(capped.priv.subtypes, [...variants, first, notProvided]);

        const preserveForms = combineTypes([...variants, first, second], { skipElideRedundantLiterals: true });
        assert.ok(isUnion(preserveForms));
        assert.deepStrictEqual(preserveForms.priv.subtypes, [...variants, first, second]);
    }
});

test('ClassBuiltInNameMatching', () => {
    const classType = ClassType.createInstantiable(
        'list',
        'builtins.list',
        'builtins',
        Uri.empty(),
        ClassTypeFlags.None,
        0,
        /* declaredMetaclass */ undefined,
        /* effectiveMetaclass */ undefined
    );
    classType.priv.aliasName = 'List';

    assert.strictEqual(ClassType.isBuiltIn(classType, 'list'), false);
    classType.shared.flags |= ClassTypeFlags.BuiltIn;

    for (const name of ['list', 'builtins.list', 'List']) {
        assert.strictEqual(ClassType.isBuiltIn(classType, name), true);
        assert.strictEqual(ClassType.isBuiltIn(classType, ['other', name]), true);
    }

    assert.strictEqual(ClassType.isBuiltIn(classType, 'other'), false);
    assert.strictEqual(ClassType.isBuiltIn(classType, ''), false);
    assert.strictEqual(ClassType.isBuiltIn(classType, []), false);
    assert.strictEqual(ClassType.isBuiltIn(classType), true);
});

test('FunctionBuiltInNameMatching', () => {
    const functionType = FunctionType.createInstance('len', 'builtins.len', 'builtins', FunctionTypeFlags.None);

    assert.strictEqual(FunctionType.isBuiltIn(functionType, 'len'), false);
    functionType.shared.flags |= FunctionTypeFlags.BuiltIn;

    for (const name of ['len', 'builtins.len']) {
        assert.strictEqual(FunctionType.isBuiltIn(functionType, name), true);
        assert.strictEqual(FunctionType.isBuiltIn(functionType, ['other', name]), true);
    }

    assert.strictEqual(FunctionType.isBuiltIn(functionType, 'other'), false);
    assert.strictEqual(FunctionType.isBuiltIn(functionType, ''), false);
    assert.strictEqual(FunctionType.isBuiltIn(functionType, []), false);
    assert.strictEqual(FunctionType.isBuiltIn(functionType), true);
});

test('DisjointBaseDoesNotSynthesizeDataClassMethods', () => {
    const classType = ClassType.createInstantiable(
        'SlottedDataClass',
        '',
        '',
        Uri.empty(),
        ClassTypeFlags.None,
        0,
        /* declaredMetaclass */ undefined,
        /* effectiveMetaclass */ undefined
    );

    let synthesizedSlots = false;
    let synthesizedMethods = false;
    classType.shared.synthesizeDataClassSlotsDeferred = () => {
        synthesizedSlots = true;
        classType.shared.hasNonEmptySlots = true;
    };
    classType.shared.synthesizeMethodsDeferred = () => {
        synthesizedMethods = true;
    };

    assert.strictEqual(ClassType.getDisjointBase(classType), classType);
    assert.strictEqual(synthesizedSlots, true);
    assert.strictEqual(synthesizedMethods, false);
});

test('InferredTupleLiteralGuardViews', () => {
    const base = ClassType.cloneAsInstance(
        ClassType.createInstantiable(
            'int',
            'builtins.int',
            'builtins',
            Uri.empty(),
            ClassTypeFlags.BuiltIn,
            0,
            /* declaredMetaclass */ undefined,
            /* effectiveMetaclass */ undefined
        )
    );
    const literal = ClassType.cloneWithLiteral(base, 1);
    const retained = retainInferredTupleLiterals(literal, base);
    let calls = 0;

    const independent = applyTypeNarrowingCallback((type) => {
        calls++;
        return { type: type === base ? literal : type, isIncomplete: type === base };
    }, retained);
    assert.ok(independent);
    assert.strictEqual(calls, 2);
    assert.strictEqual(independent.type, literal);
    assert.strictEqual(independent.type.props?.inferredTupleLiteral, undefined);
    assert.strictEqual(independent.isIncomplete, true);

    const guardedBase = combineTypes([literal, ClassType.cloneWithLiteral(base, 2)]);
    calls = 0;
    const membership = applyTypeNarrowingCallback((type) => {
        calls++;
        return { type: type === base ? guardedBase : type, isIncomplete: false };
    }, retained);
    assert.ok(membership);
    assert.strictEqual(calls, 2);
    assert.ok(isTypeSame(membership.type, literal));
    assert.strictEqual(getInferredTupleLiteralBase(membership.type), guardedBase);

    const inferred = applyTypeNarrowingCallback(() => ({ type: retained, isIncomplete: false }), retained);
    assert.ok(inferred);
    assert.strictEqual(getInferredTupleLiteralBase(inferred.type), base);
    assert.strictEqual(getInferredTupleLiteralBase(retained), base);

    calls = 0;
    applyTypeNarrowingCallback((type) => {
        calls++;
        return { type, isIncomplete: false };
    }, base);
    assert.strictEqual(calls, 1);
});

test('InferredTupleLiteralProductBudget', () => {
    const base = ClassType.cloneAsInstance(
        ClassType.createInstantiable(
            'int',
            'builtins.int',
            'builtins',
            Uri.empty(),
            ClassTypeFlags.BuiltIn,
            0,
            /* declaredMetaclass */ undefined,
            /* effectiveMetaclass */ undefined
        )
    );
    const choices = Array.from({ length: 9 }, (_, index) => ClassType.cloneWithLiteral(base, index));
    const eight = combineTypes(choices.slice(0, 8));
    const retained = retainInferredTupleLiterals(eight, base);
    assert.strictEqual(retained.props?.inferredTupleLiteral?.alternatives, 8);
    assert.strictEqual(exceedsInferredTupleLiteralProduct(retained, eight), false);
    assert.strictEqual(exceedsInferredTupleLiteralProduct(retained, combineTypes(choices)), true);

    const opaque = TypeVarType.createInstance('T');
    opaque.shared.boundType = combineTypes(choices);
    assert.strictEqual(exceedsInferredTupleLiteralProduct(retained, opaque), true);
    assert.strictEqual(exceedsInferredTupleLiteralProduct(opaque, retained), true);
    assert.strictEqual(exceedsInferredTupleLiteralProduct(retained, combineTypes([base, opaque])), true);
    assert.strictEqual(exceedsInferredTupleLiteralProduct(base, opaque), false);
});

test('CombineLargeTupleUnion', () => {
    const tupleCls = ClassType.createInstantiable(
        'tuple',
        'builtins.tuple',
        'builtins',
        Uri.empty(),
        ClassTypeFlags.BuiltIn,
        0,
        /* declaredMetaclass */ undefined,
        /* effectiveMetaclass */ undefined
    );
    const strInst = ClassType.cloneAsInstance(
        ClassType.createInstantiable(
            'str',
            'builtins.str',
            'builtins',
            Uri.empty(),
            ClassTypeFlags.BuiltIn,
            0,
            /* declaredMetaclass */ undefined,
            /* effectiveMetaclass */ undefined
        )
    );
    const intInst = ClassType.cloneAsInstance(
        ClassType.createInstantiable(
            'int',
            'builtins.int',
            'builtins',
            Uri.empty(),
            ClassTypeFlags.BuiltIn,
            0,
            /* declaredMetaclass */ undefined,
            /* effectiveMetaclass */ undefined
        )
    );

    const makeTuple = (s: string, n: number) =>
        ClassType.cloneAsInstance(
            ClassType.specialize(tupleCls, undefined, undefined, undefined, [
                { type: ClassType.cloneWithLiteral(strInst, s), isUnbounded: false },
                { type: ClassType.cloneWithLiteral(intInst, n), isUnbounded: false },
            ])
        );

    const tuples = Array.from({ length: 60 }, (_, i) => makeTuple(`k${i}`, i));
    const nonLiteralTuple = ClassType.cloneAsInstance(
        ClassType.specialize(tupleCls, undefined, undefined, undefined, [
            { type: strInst, isUnbounded: false },
            { type: intInst, isUnbounded: false },
        ])
    );

    // Deduplicates matching tuples while keeping distinct literal/non-literal tuples.
    const combined = combineTypes([...tuples, makeTuple('k0', 0), makeTuple('k59', 59), nonLiteralTuple]);
    assert.ok(isUnion(combined));
    assert.strictEqual(combined.priv.subtypes.length, 61);

    // An empty tuple container still collapses against an existing non-empty tuple.
    const emptyTuple = ClassType.cloneAsInstance(ClassType.specialize(tupleCls, undefined, undefined, undefined, []));
    emptyTuple.priv.isEmptyContainer = true;
    const withEmpty = combineTypes([...tuples, emptyTuple]);
    assert.ok(isUnion(withEmpty));
    assert.strictEqual(withEmpty.priv.subtypes.length, 60);

    // Tuple carrying typeForm metadata still falls back cleanly.
    const tagged = TypeBase.cloneWithTypeForm(tuples[0], nonLiteralTuple);
    const withTagged = combineTypes([...tuples, tagged]);
    assert.ok(isUnion(withTagged));
    assert.strictEqual(withTagged.priv.subtypes.length, 60);
});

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
    ClassType,
    ClassTypeFlags,
    combineTypes,
    exceedsInferredTupleLiteralProduct,
    FunctionType,
    FunctionTypeFlags,
    getInferredTupleLiteralBase,
    isTypeSame,
    retainInferredTupleLiterals,
    TypeVarType,
} from '../analyzer/types';
import { Uri } from '../common/uri/uri';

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

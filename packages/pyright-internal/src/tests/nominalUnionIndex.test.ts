/*
 * nominalUnionIndex.test.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 */

import assert from 'assert';

import {
    AnyType,
    ClassType,
    ClassTypeFlags,
    combineTypes,
    isTypeSame,
    isUnion,
    Type,
    UnknownType,
    withNominalUnionIndex,
} from '../analyzer/types';
import { Uri } from '../common/uri/uri';
import * as TestUtils from './testUtils';

function nominal(name: string, id: number, flags = ClassTypeFlags.None) {
    return ClassType.cloneAsInstance(
        ClassType.createInstantiable(name, 'sample.' + name, 'sample', Uri.empty(), flags, id, undefined, undefined)
    );
}

function compare(input: Type[], maxSubtypeCount?: number, checkIdentity = true) {
    const options = { maxSubtypeCount };
    const baseline = withNominalUnionIndex(() => combineTypes([...input], options), false);
    const indexed = combineTypes([...input], options);
    assert(isTypeSame(baseline, indexed, { honorTypeForm: true }));
    if (isUnion(baseline) && isUnion(indexed)) {
        assert.deepStrictEqual(indexed.priv.subtypes, baseline.priv.subtypes);
        if (checkIdentity) {
            baseline.priv.subtypes.forEach((type, i) => assert.strictEqual(indexed.priv.subtypes[i], type));
        }
    }
}

test('NominalUnionIndexWideDistinctAndDuplicateClasses', () => {
    const classes = Array.from({ length: 128 }, (_, i) => nominal('C' + i, i));
    compare(classes);
    compare([...classes, ...classes.slice().reverse()]);
    compare(Array.from({ length: 128 }, (_, i) => nominal('C' + (i % 8), i % 8)));
});

test('NominalUnionIndexSameNameDifferentDeclarations', () => {
    compare(Array.from({ length: 128 }, (_, i) => nominal('Same', i)));
});

test('NominalUnionIndexCapAndFallback', () => {
    const classes = Array.from({ length: 128 }, (_, i) => nominal('C' + i, i));
    compare(classes, 64);
    compare([...classes, nominal('int', 129, ClassTypeFlags.BuiltIn)]);
    compare(classes.slice(0, 8));
});

test('NominalUnionIndexNestedScopesAndException', () => {
    const classes = Array.from({ length: 128 }, (_, i) => nominal('C' + i, i));
    assert.throws(() =>
        withNominalUnionIndex(() => {
            withNominalUnionIndex(() => compare(classes));
            throw new Error('intentional');
        })
    );
    compare(classes);
});

test('NominalUnionIndexHeterogeneousUnions', () => {
    const classes = Array.from({ length: 128 }, (_, i) => nominal('C' + i, i));
    const noneCls = ClassType.cloneAsInstance(
        ClassType.createInstantiable(
            'NoneType',
            'builtins.NoneType',
            'builtins',
            Uri.empty(),
            ClassTypeFlags.BuiltIn,
            1000,
            undefined,
            undefined
        )
    );
    const boolCls = ClassType.cloneAsInstance(
        ClassType.createInstantiable(
            'bool',
            'builtins.bool',
            'builtins',
            Uri.empty(),
            ClassTypeFlags.BuiltIn,
            1001,
            undefined,
            undefined
        )
    );
    const strCls = ClassType.cloneAsInstance(
        ClassType.createInstantiable(
            'str',
            'builtins.str',
            'builtins',
            Uri.empty(),
            ClassTypeFlags.BuiltIn,
            1002,
            undefined,
            undefined
        )
    );
    const sameNameNonBuiltIn = ClassType.cloneAsInstance(
        ClassType.createInstantiable(
            'str',
            'builtins.str',
            'builtins',
            Uri.empty(),
            ClassTypeFlags.None,
            1003,
            undefined,
            undefined
        )
    );

    compare([...classes, noneCls, noneCls]);
    compare(
        [
            ...classes,
            ClassType.cloneWithLiteral(boolCls, true),
            ClassType.cloneWithLiteral(boolCls, false),
            strCls,
            ClassType.cloneWithLiteral(strCls, 'redundant'),
            AnyType.create(),
            UnknownType.create(),
            AnyType.create(),
        ],
        undefined,
        false
    );
    compare([...classes, sameNameNonBuiltIn, strCls]);
    compare([...classes, strCls, sameNameNonBuiltIn]);

    const wideStrLiterals = Array.from({ length: 200 }, (_, i) => ClassType.cloneWithLiteral(strCls, `s${i}`));
    compare([...classes, ...wideStrLiterals, wideStrLiterals[0]]);
    compare([...classes, ...wideStrLiterals, strCls], undefined, true);
    compare([...classes, ...wideStrLiterals, strCls], undefined, false);
});

test('NominalUnionIndexNativeDiagnosticParity', () => {
    const analyze = () => TestUtils.typeAnalyzeSampleFiles(['nominalUnionIndex1.py']);
    const baseline = withNominalUnionIndex(analyze, false);
    const candidate = analyze();
    TestUtils.validateResults(baseline, 1);
    TestUtils.validateResults(candidate, 1);

    const diagnostics = (files: TestUtils.FileAnalysisResult[]) =>
        files.map((file) =>
            [file.errors, file.warnings, file.infos, file.unusedCodes, file.unreachableCodes, file.deprecateds].map(
                (items) => items.map((diag) => diag.toJsonObj())
            )
        );

    assert.deepStrictEqual(diagnostics(candidate), diagnostics(baseline));
});

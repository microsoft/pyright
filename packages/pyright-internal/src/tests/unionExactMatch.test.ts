/*
 * unionExactMatch.test.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 */

import assert from 'assert';

import { withExactUnionIndex } from '../analyzer/typeEvaluator/typeCompatibility';
import { ClassType, ClassTypeFlags, EnumLiteral, LiteralValue, maxTypeRecursionCount, Type } from '../analyzer/types';
import { matchExactUnionSubtypes } from '../analyzer/unionExactMatch';
import { Uri } from '../common/uri/uri';
import * as TestUtils from './testUtils';

function nominal(name: string, id: number) {
    return ClassType.cloneAsInstance(
        ClassType.createInstantiable(
            name,
            'sample.' + name,
            'sample',
            Uri.empty(),
            ClassTypeFlags.None,
            id,
            undefined,
            undefined
        )
    );
}

function compare(source: readonly Type[], destination: readonly Type[], recursionCount = 0) {
    const baselineSource = [...source];
    const indexedSource = [...source];
    const baseline = matchExactUnionSubtypes(baselineSource, destination, recursionCount, false);
    const indexed = matchExactUnionSubtypes(indexedSource, destination, recursionCount, true);

    assert.strictEqual(indexed.matched, baseline.matched);
    assert.strictEqual(indexedSource.length, baselineSource.length);
    assert.strictEqual(indexed.remainingDest.length, baseline.remainingDest.length);
    baselineSource.forEach((type, i) => assert.strictEqual(indexedSource[i], type));
    baseline.remainingDest.forEach((type, i) => assert.strictEqual(indexed.remainingDest[i], type));
}

test('UnionExactMatchWideNominalTypes', () => {
    const source = Array.from({ length: 256 }, (_, i) => nominal('C' + i, i));
    const destination = Array.from({ length: 256 }, (_, i) => nominal('C' + i, i));
    compare(source, destination);
    compare(source, destination.slice().reverse());
    compare(source, destination.slice(64).reverse());
    compare(
        source,
        Array.from({ length: 256 }, (_, i) => nominal('D' + i, i))
    );
});

test('UnionExactMatchDuplicatesAndCollisions', () => {
    const source = Array.from({ length: 256 }, (_, i) => nominal('C' + (i % 32), i));
    const dest = Array.from({ length: 256 }, (_, i) => nominal('C' + (i % 32), i));
    compare(source, dest.slice().reverse());
    compare([...source, ...source], [...dest, ...dest.slice(0, 40)]);
    compare(
        Array.from({ length: 128 }, (_, i) => nominal('Same', i)),
        dest
    );
});

test('UnionExactMatchRecursionCutoff', () => {
    const source = Array.from({ length: 128 }, (_, i) => nominal('C' + i, i));
    const dest = Array.from({ length: 128 }, (_, i) => nominal('D' + i, i));
    for (const depth of [0, maxTypeRecursionCount - 1, maxTypeRecursionCount, maxTypeRecursionCount + 1]) {
        compare(source, dest, depth);
    }
});

test('UnionExactMatchCheapAndEmptyInputs', () => {
    const a = nominal('A', 1);
    const b = nominal('B', 2);
    compare([], [a, b]);
    compare([a, b], []);
    compare([a, b, a], [a, a, b]);
    compare(
        Array.from({ length: 128 }, () => a),
        Array.from({ length: 128 }, () => a)
    );
});

function literal(base: ClassType, value: LiteralValue) {
    return ClassType.cloneWithLiteral(base, value);
}

test('UnionExactMatchWideLiteralsAndAsymmetricWidths', () => {
    const strClass = nominal('str', 1000);
    const intClass = nominal('int', 1001);
    const enumClass = nominal('Color', 1002);

    const strSource = Array.from({ length: 128 }, (_, i) => literal(strClass, 'k' + i));
    const strDest = Array.from({ length: 128 }, (_, i) => literal(strClass, 'k' + (127 - i)));
    compare(strSource, strDest);
    compare(strSource, [...strDest.slice(0, 64), literal(strClass, 'missing'), strClass]);

    const intSource = Array.from({ length: 64 }, (_, i) => literal(intClass, i));
    const intDest = Array.from({ length: 24 }, (_, i) => literal(intClass, 63 - i));
    compare(intSource, intDest);
    compare(intSource, [...intDest, literal(intClass, -0)]);

    const enumSource = Array.from({ length: 48 }, (_, i) =>
        literal(enumClass, new EnumLiteral('sample.Color', 'Color', 'V' + i, intClass, false))
    );
    const enumDest = Array.from({ length: 48 }, (_, i) =>
        literal(enumClass, new EnumLiteral('sample.Color', 'Color', 'V' + (47 - i), intClass, false))
    );
    compare(enumSource, enumDest);
    compare(strSource, strDest, maxTypeRecursionCount + 1);
});

test('UnionExactMatchNativeDiagnosticParity', () => {
    const analyze = () => TestUtils.typeAnalyzeSampleFiles(['unionExactMatch1.py']);
    const baseline = withExactUnionIndex(analyze, false);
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

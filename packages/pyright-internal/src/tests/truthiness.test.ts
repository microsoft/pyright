/*
 * truthiness.test.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 */

import assert from 'assert';

import { Truthiness } from '../analyzer/types';

const { AlwaysTrue, AlwaysFalse, Ambiguous, Uninhabited } = Truthiness;

// Rows are the left operand and columns the right operand, both in this order.
const operands = [AlwaysTrue, AlwaysFalse, Ambiguous, Uninhabited];

function assertTable(op: (left: Truthiness, right: Truthiness) => Truthiness, table: Truthiness[][]) {
    operands.forEach((left, row) => {
        operands.forEach((right, column) => {
            assert.strictEqual(
                op(left, right),
                table[row][column],
                `${Truthiness[left]}, ${Truthiness[right]} should give ${Truthiness[table[row][column]]}`
            );
        });
    });
}

test('TruthinessAnd', () => {
    assertTable(Truthiness.and, [
        [AlwaysTrue, AlwaysFalse, Ambiguous, Uninhabited],
        [AlwaysFalse, AlwaysFalse, AlwaysFalse, AlwaysFalse],
        [Ambiguous, AlwaysFalse, Ambiguous, AlwaysFalse],
        [Uninhabited, Uninhabited, Uninhabited, Uninhabited],
    ]);
});

test('TruthinessOr', () => {
    assertTable(Truthiness.or, [
        [AlwaysTrue, AlwaysTrue, AlwaysTrue, AlwaysTrue],
        [AlwaysTrue, AlwaysFalse, Ambiguous, Uninhabited],
        [AlwaysTrue, Ambiguous, Ambiguous, AlwaysTrue],
        [Uninhabited, Uninhabited, Uninhabited, Uninhabited],
    ]);
});

test('TruthinessUnion', () => {
    assertTable(Truthiness.union, [
        [AlwaysTrue, Ambiguous, Ambiguous, AlwaysTrue],
        [Ambiguous, AlwaysFalse, Ambiguous, AlwaysFalse],
        [Ambiguous, Ambiguous, Ambiguous, Ambiguous],
        [AlwaysTrue, AlwaysFalse, Ambiguous, Uninhabited],
    ]);
});

test('TruthinessIntersection', () => {
    assertTable(Truthiness.intersection, [
        [AlwaysTrue, Uninhabited, AlwaysTrue, Uninhabited],
        [Uninhabited, AlwaysFalse, AlwaysFalse, Uninhabited],
        [AlwaysTrue, AlwaysFalse, Ambiguous, Uninhabited],
        [Uninhabited, Uninhabited, Uninhabited, Uninhabited],
    ]);
});

test('TruthinessNegation', () => {
    assert.deepStrictEqual(operands.map(Truthiness.negation), [AlwaysFalse, AlwaysTrue, Ambiguous, Uninhabited]);
});

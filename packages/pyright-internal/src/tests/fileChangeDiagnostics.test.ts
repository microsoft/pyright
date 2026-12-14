/*
 * fileChangeDiagnostics.test.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 */

import assert from 'assert';

import { Uri } from '../common/uri/uri';
import { parseAndGetTestState } from './harness/fourslash/testState';

test.each([
    { change: 'restore', expectedType: 'str', expectedRules: [] },
    { change: 'edit', expectedType: 'float', expectedRules: ['reportInvalidTypeArguments'] },
    { change: 'keep', expectedType: 'int', expectedRules: ['reportInvalidTypeArguments'] },
])('Diagnostics after dependency change and hover: $change', ({ change, expectedType, expectedRules }) => {
    const code = `
// @filename: consumer.py
//// from dependency import Box
//// class TextBox(Box[str]):
////     pass

// @filename: hover.py
//// from consumer import TextBox
//// [|/*result*/result|] = TextBox().get()

// @filename: dependency.py
//// from typing import Generic, TypeVar
//// T = TypeVar('T')
//// class Box(Generic[T]):
////     def get(self) -> T:
////         raise NotImplementedError
`;
    const state = parseAndGetTestState(code, '/proj').state;
    const dependency = Uri.file('/proj/dependency.py', state.serviceProvider);
    const consumer = Uri.file('/proj/consumer.py', state.serviceProvider);
    const original = state.testFS.readFileSync(dependency, 'utf8');
    state.openFiles(['/proj/consumer.py', '/proj/hover.py']);
    assert.deepStrictEqual(state.program.analyzeFileAndGetDiagnostics(consumer), []);

    const nonGeneric = 'class Box:\n    def get(self) -> int:\n        return 0\n';
    state.testFS.writeFileSync(dependency, nonGeneric);
    state.program.markFilesDirty([dependency], /* evenIfContentsAreSame */ false);
    state.verifyHover('plaintext', { result: '(variable) result: int' });

    const updatedSources: Record<string, string> = {
        restore: original,
        edit: nonGeneric.replace('-> int', '-> float'),
        keep: nonGeneric,
    };
    state.testFS.writeFileSync(dependency, updatedSources[change]);
    state.program.markFilesDirty([dependency], /* evenIfContentsAreSame */ false);
    const diagnostics = state.program.analyzeFileAndGetDiagnostics(consumer);
    state.verifyHover('plaintext', { result: `(variable) result: ${expectedType}` });
    assert.deepStrictEqual(
        diagnostics.map((d) => d.getRule()),
        expectedRules
    );
});

/*
 * commentUtils.test.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 *
 * Unit tests for file-level directive parsing in commentUtils.
 */

import assert from 'assert';

import { CommentDiagnostic, getFileLevelDirectives } from '../analyzer/commentUtils';
import { getStandardDiagnosticRuleSet } from '../common/configOptions';
import { Tokenizer } from '../parser/tokenizer';

test('getFileLevelDirectives reuses defaultRuleSet for ordinary and ignore comments', () => {
    const text = '# Copyright notice\n# pyright: ignore[reportGeneralTypeIssues]\nx = 1  # inline comment\n';
    const tokenizerOutput = new Tokenizer().tokenize(text);
    const defaultRuleSet = getStandardDiagnosticRuleSet();
    const diagnostics: CommentDiagnostic[] = [];

    const result = getFileLevelDirectives(
        tokenizerOutput.tokens,
        tokenizerOutput.lines,
        defaultRuleSet,
        /* useStrict */ false,
        diagnostics
    );

    assert.strictEqual(result, defaultRuleSet);
    assert.strictEqual(diagnostics.length, 0);
});

test('getFileLevelDirectives clones ruleSet only when pyright directive modifies rules', () => {
    const text = '# pyright: reportUnusedVariable=false\nx = 1\n';
    const tokenizerOutput = new Tokenizer().tokenize(text);
    const defaultRuleSet = getStandardDiagnosticRuleSet();
    const originalLevel = defaultRuleSet.reportUnusedVariable;
    const diagnostics: CommentDiagnostic[] = [];

    const result = getFileLevelDirectives(
        tokenizerOutput.tokens,
        tokenizerOutput.lines,
        defaultRuleSet,
        /* useStrict */ false,
        diagnostics
    );

    assert.notStrictEqual(result, defaultRuleSet);
    assert.strictEqual(result.reportUnusedVariable, 'none');
    assert.strictEqual(defaultRuleSet.reportUnusedVariable, originalLevel);
    assert.strictEqual(diagnostics.length, 0);
});

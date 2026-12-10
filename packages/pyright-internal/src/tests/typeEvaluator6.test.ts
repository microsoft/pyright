/*
 * typeEvaluator6.test.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 * Author: Eric Traut
 *
 * Unit tests for pyright type evaluator. Tests are split
 * arbitrarily among multiple files so they can run in parallel.
 */

import * as assert from 'assert';

import * as TypeGuards from '../analyzer/typeGuards';
import { isInstantiableClass } from '../analyzer/types';
import { ConfigOptions } from '../common/configOptions';
import { DiagnosticRule } from '../common/diagnosticRules';
import {
    pythonVersion3_10,
    pythonVersion3_11,
    pythonVersion3_12,
    pythonVersion3_13,
    pythonVersion3_15,
    pythonVersion3_8,
    pythonVersion3_9,
} from '../common/pythonVersion';
import { Uri } from '../common/uri/uri';
import * as TestUtils from './testUtils';

test('Overload1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overload1.py']);
    TestUtils.validateResults(analysisResults, 1);
});

test('Overload2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overload2.py']);
    TestUtils.validateResults(analysisResults, 3);
});

test('Overload3', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overload3.py']);
    TestUtils.validateResults(analysisResults, 3);
});

test('Overload4', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overload4.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('Overload5', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overload5.py']);
    TestUtils.validateResults(analysisResults, 6);
});

test('OverloadCall1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadCall1.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('Datetime1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['datetime1.py']);
    TestUtils.validateResults(analysisResults, 2);
    assert.deepStrictEqual(
        analysisResults[0].errors.map((diagnostic) => [diagnostic.range.start.line + 1, diagnostic.getRule()]),
        [
            [62, DiagnosticRule.reportArgumentType],
            [65, DiagnosticRule.reportArgumentType],
        ]
    );
});

test('OverloadCall2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadCall2.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('OverloadCall3', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadCall3.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('OverloadCall4', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadCall4.py']);
    TestUtils.validateResults(analysisResults, 4);
});

test('OverloadCall5', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadCall5.py']);
    TestUtils.validateResults(analysisResults, 1);
});

test('OverloadCall6', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadCall6.py']);
    TestUtils.validateResults(analysisResults, 5, 0, undefined, undefined, undefined, 1);
    assert.deepStrictEqual(analysisResults[0].deprecateds[0].range, {
        start: { line: 291, character: 16 },
        end: { line: 291, character: 42 },
    });
});

test('OverloadCall7', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadCall7.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('OverloadCall8', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadCall8.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('OverloadCall9', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadCall9.py']);
    TestUtils.validateResults(analysisResults, 8);
});

test('OverloadCall10', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadCall10.py']);
    TestUtils.validateResults(analysisResults, 2);
});

test('OverloadCall11', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadCall11.py']);
    // Both invariant assignments and both append operations are valid witnesses.
    TestUtils.validateResults(analysisResults, 0);
});

test('OverloadCall12', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadCall12.py']);
    TestUtils.validateResults(analysisResults, 5, 0, undefined, undefined, undefined, 1);
    // Union-expanded constructors must not add errors to these unrelated negative controls.
    assert.deepStrictEqual(
        analysisResults[0].errors.map((diagnostic) => [diagnostic.range.start.line + 1, diagnostic.getRule()]),
        [
            [60, DiagnosticRule.reportOperatorIssue],
            [321, DiagnosticRule.reportCallIssue],
            [321, DiagnosticRule.reportArgumentType],
            [83, DiagnosticRule.reportCallIssue],
            [224, DiagnosticRule.reportArgumentType],
        ]
    );
});

test('OverloadCall13', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadCall13.py']);
    TestUtils.validateResults(analysisResults, 10, 0, 11, undefined, 0);
    // Both Never calls and the previously unreachable Unknown fallbacks must be analyzed.
    assert.deepStrictEqual(
        analysisResults[0].infos.map((diagnostic) => diagnostic.message),
        [
            'Type of "unknown_result" is "Unknown"',
            'Type of "unknown_result.item()" is "Unknown"',
            'Type of "nested(unknown)" is "Unknown"',
            'Type of "different_shapes(unknown)" is "Unknown"',
            'Type of "different_families(unknown)" is "Unknown"',
            'Type of "unconstrained_result(unknown)" is "Unknown"',
            'Type of "optional_result(unknown)" is "Unknown"',
            'Type of "never_result(value)" is "Never"',
            'Type of "never_result(unknown)" is "Unknown"',
            'Type of "Constructed(unknown)" is "Unknown"',
            'Type of "covariant_result(unknown)" is "Unknown"',
        ]
    );
    assert.deepStrictEqual(
        analysisResults[0].errors.map((diagnostic) => [diagnostic.range.start.line + 1, diagnostic.getRule()]),
        [
            [39, DiagnosticRule.reportAttributeAccessIssue],
            [40, DiagnosticRule.reportAttributeAccessIssue],
            [63, DiagnosticRule.reportAssignmentType],
            [72, DiagnosticRule.reportAttributeAccessIssue],
            [89, DiagnosticRule.reportAssignmentType],
            [96, DiagnosticRule.reportAttributeAccessIssue],
            [187, DiagnosticRule.reportAttributeAccessIssue],
            [215, DiagnosticRule.reportAttributeAccessIssue],
            [66, DiagnosticRule.reportArgumentType],
            [93, DiagnosticRule.reportArgumentType],
        ]
    );
    const expectedAttributes = [
        ['nonexistent_member', 'Container[Any]'],
        ['nonexistent_member', 'Container[int]'],
        ['nonexistent_member', 'list[int]'],
        ['nonexistent_member', 'list[int]'],
        ['nonexistent_member', 'Constructed[int]'],
        ['upper', 'int'],
    ];
    const attributeErrors = analysisResults[0].errors.filter(
        (diagnostic) => diagnostic.getRule() === DiagnosticRule.reportAttributeAccessIssue
    );
    assert.strictEqual(attributeErrors.length, expectedAttributes.length);
    attributeErrors.forEach((diagnostic, index) => {
        const [attribute, className] = expectedAttributes[index];
        assert.strictEqual(
            diagnostic.message,
            `Cannot access attribute "${attribute}" for class "${className}"\n` +
                `\u00a0\u00a0Attribute "${attribute}" is unknown`
        );
    });
});

test('OverloadCall14', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadCall14.py']);
    TestUtils.validateResults(analysisResults, 16);
    // Preserve both invalid-call controls and the supported operations rejected by the rollback.
    assert.deepStrictEqual(
        analysisResults[0].errors.map((diagnostic) => [diagnostic.range.start.line + 1, diagnostic.getRule()]),
        [
            [75, DiagnosticRule.reportArgumentType],
            [77, DiagnosticRule.reportArgumentType],
            [81, DiagnosticRule.reportArgumentType],
            [83, DiagnosticRule.reportArgumentType],
            [86, DiagnosticRule.reportArgumentType],
            [89, DiagnosticRule.reportCallIssue],
            [89, DiagnosticRule.reportArgumentType],
            [93, DiagnosticRule.reportCallIssue],
            [93, DiagnosticRule.reportArgumentType],
            [96, DiagnosticRule.reportOperatorIssue],
            [112, DiagnosticRule.reportArgumentType],
            [112, DiagnosticRule.reportAttributeAccessIssue],
            [115, DiagnosticRule.reportOperatorIssue],
            [121, DiagnosticRule.reportAssignmentType],
            [105, DiagnosticRule.reportArgumentType],
            [108, DiagnosticRule.reportArgumentType],
        ]
    );
    const attributeErrors = analysisResults[0].errors.filter(
        (diagnostic) => diagnostic.getRule() === DiagnosticRule.reportAttributeAccessIssue
    );
    assert.strictEqual(attributeErrors.length, 1);
    assert.strictEqual(
        attributeErrors[0].message,
        'Cannot access attribute "nonexistent_member" for class "Container[str]"\n' +
            '\u00a0\u00a0Attribute "nonexistent_member" is unknown'
    );
});

test('OverloadOverride1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadOverride1.py']);
    TestUtils.validateResults(analysisResults, 1);
});

test('OverloadImpl1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadImpl1.py']);
    TestUtils.validateResults(analysisResults, 6);
});

test('OverloadImpl2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadImpl2.py']);
    TestUtils.validateResults(analysisResults, 2);
});

test('OverloadImpl3', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadImpl3.py']);
    TestUtils.validateResults(analysisResults, 2);
});

test('OverloadOverlap1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.diagnosticRuleSet.reportOverlappingOverload = 'none';
    let analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadOverlap1.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);

    configOptions.diagnosticRuleSet.reportOverlappingOverload = 'error';
    analysisResults = TestUtils.typeAnalyzeSampleFiles(['overloadOverlap1.py'], configOptions);
    const overlapLines = analysisResults[0].errors
        .filter((diag) => diag.getRule() === DiagnosticRule.reportOverlappingOverload)
        .map((diag) => diag.range.start.line + 1);
    for (const line of [756, 767, 778, 787]) {
        assert.ok(!overlapLines.includes(line), `Unexpected overlap error at line ${line}`);
    }
    for (const line of [535, 544, 553, 562, 571, 580, 590, 599, 608]) {
        assert.ok(overlapLines.includes(line), `Missing overlap error at line ${line}`);
    }
    TestUtils.validateResults(analysisResults, 40);
});

test('TypeGuard1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeGuard1.py']);

    TestUtils.validateResults(analysisResults, 8);
});

test('TypeGuard2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeGuard2.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('TypeGuard3', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeGuard3.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeGuard4', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeGuard4.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeGuard5', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeGuard5.py']);
    TestUtils.validateResults(analysisResults, 2);
    assert.deepStrictEqual(
        analysisResults[0].errors.map((diagnostic) => diagnostic.getRule()),
        [DiagnosticRule.reportAttributeAccessIssue, DiagnosticRule.reportAttributeAccessIssue]
    );
    assert.ok(analysisResults[0].errors[0].message.includes('type[FactoryClass]'));
    assert.ok(analysisResults[0].errors[1].message.includes('type[FactoryChild]'));
});

test('TypeGuard6', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeGuard6.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeIs1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeIs1.py']);
    TestUtils.validateResults(analysisResults, 2);
});

test('TypeIs2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeIs2.py']);
    TestUtils.validateResults(analysisResults, 9);
});

test('TypeIs3', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeIs3.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeIs4', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeIs4.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeIs5', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeIs5.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeIs6', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeIs6.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeIs7', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeIs7.py']);
    TestUtils.validateResults(analysisResults, 1);
    assert.strictEqual(analysisResults[0].errors[0].getRule(), DiagnosticRule.reportReturnType);
});

test('TypeIs8', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeIs8.py']);
    TestUtils.validateResults(analysisResults, 3);
    assert.ok(
        analysisResults[0].errors.every(
            (diagnostic) => diagnostic.getRule() === DiagnosticRule.reportAttributeAccessIssue
        )
    );
});

test('TypeIs9', () => {
    const configOptions = new ConfigOptions(Uri.empty());
    configOptions.defaultPythonVersion = pythonVersion3_13;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeIs9.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeIs10', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeIs10.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeIs11', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeIs11.py']);
    TestUtils.validateResults(analysisResults, 4);
    assert.ok(
        analysisResults[0].errors.every(
            (diagnostic) => diagnostic.getRule() === DiagnosticRule.reportAttributeAccessIssue
        )
    );
});

test('Never1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['never1.py']);

    TestUtils.validateResults(analysisResults, 5);
});

test('Never2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['never2.py']);

    TestUtils.validateResults(analysisResults, 1);
});

test('TypePromotions1', () => {
    const configOptions = new ConfigOptions(Uri.empty());
    configOptions.diagnosticRuleSet.disableBytesTypePromotions = false;

    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typePromotions1.py'], configOptions);

    TestUtils.validateResults(analysisResults, 0);
});

test('Index1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['index1.py']);

    TestUtils.validateResults(analysisResults, 10);
});

test('ProtocolModule2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['protocolModule2.py']);

    TestUtils.validateResults(analysisResults, 3);
});

test('ProtocolModule4', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['protocolModule4.py']);

    TestUtils.validateResults(analysisResults, 1);
});

test('TypeVarTuple1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple1.py'], configOptions);
    TestUtils.validateResults(analysisResults, 18);
});

test('TypeVarTuple2', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple2.py'], configOptions);
    TestUtils.validateResults(analysisResults, 16);
});

test('TypeVarTuple3', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple3.py'], configOptions);
    TestUtils.validateResults(analysisResults, 6);
});

test('TypeVarTuple4', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple4.py'], configOptions);
    TestUtils.validateResults(analysisResults, 4);
});

test('TypeVarTuple5', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple5.py'], configOptions);
    TestUtils.validateResults(analysisResults, 9);
});

test('TypeVarTuple6', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple6.py'], configOptions);
    TestUtils.validateResults(analysisResults, 10);
});

test('TypeVarTuple7', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple7.py'], configOptions);
    TestUtils.validateResults(analysisResults, 6);
});

test('TypeVarTuple8', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple8.py'], configOptions);
    TestUtils.validateResults(analysisResults, 3);
});

test('TypeVarTuple9', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple9.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple10', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple10.py'], configOptions);
    TestUtils.validateResults(analysisResults, 2);
});

test('TypeVarTuple11', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple11.py'], configOptions);
    TestUtils.validateResults(analysisResults, 4);
});

test('TypeVarTuple12', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple12.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple13', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple13.py'], configOptions);
    TestUtils.validateResults(analysisResults, 1);
});

test('TypeVarTuple14', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple14.py'], configOptions);
    TestUtils.validateResults(analysisResults, 14);
});

test('TypeVarTuple15', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple15.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple16', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple16.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple17', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple17.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple18', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple18.py'], configOptions);
    TestUtils.validateResults(analysisResults, 2);
});

test('TypeVarTuple19', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple19.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple20', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple20.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple21', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple21.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple22', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple22.py'], configOptions);
    TestUtils.validateResults(analysisResults, 3);
});

test('TypeVarTuple23', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple23.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple24', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple24.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple25', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple25.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple26', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple26.py'], configOptions);
    TestUtils.validateResults(analysisResults, 3);
});

test('TypeVarTuple27', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple27.py'], configOptions);
    TestUtils.validateResults(analysisResults, 1);
});

test('TypeVarTuple28', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple28.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple29', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_12;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple29.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple30', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_12;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple30.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple31', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_12;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple31.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0, 0, 1);

    // The constructor call's inferred type should be fully concrete. In
    // particular, the solved "OO" TypeVar from "unpack_then" must not escape
    // into the result. Rather than pinning the full (brittle) nested-tuple
    // expansion, assert the concrete outer shape and the absence of the leaked
    // TypeVar so the fix stays self-evident without coupling to the exact
    // type-printer output.
    const revealedType = analysisResults[0].infos[0].message;
    assert.ok(
        revealedType.startsWith('Type of "inferred" is "ForwardRefParser['),
        `Unexpected inferred type: ${revealedType}`
    );
    assert.ok(!/\bOO\b/.test(revealedType), `"OO" TypeVar escaped into inferred type: ${revealedType}`);
});

test('TypeVarTuple32', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple32.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypeVarTuple33', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple33.py'], configOptions);
    TestUtils.validateResults(analysisResults, 9);
});

test('TypeVarTuple34', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_11;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typeVarTuple34.py'], configOptions);
    TestUtils.validateResults(analysisResults, 3);
});

test('Match1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['match1.py'], configOptions);
    TestUtils.validateResults(analysisResults, 21);
});

test('Match2', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['match2.py'], configOptions);
    TestUtils.validateResults(analysisResults, 2);
});

test('Match3', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['match3.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('MatchSequence1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchSequence1.py'], configOptions);
    TestUtils.validateResults(analysisResults, 2);
});

test('MatchSequence2', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_12;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchSequence2.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('MatchSequence3', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_12;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchSequence3.py'], configOptions);
    TestUtils.validateResults(analysisResults, 1);
});

test('MatchSequenceVariadic', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_12;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchSequenceVariadic.py'], configOptions);
    // After fix: should be 4 errors and 0 unreachable code
    TestUtils.validateResults(analysisResults, 4, 0, undefined, undefined, 0);
});

test('MatchClass1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchClass1.py'], configOptions);
    TestUtils.validateResults(analysisResults, 7);
});

test('MatchClass2', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchClass2.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('MatchClass3', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchClass3.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('MatchClass4', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchClass4.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('MatchClass5', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchClass5.py'], configOptions);
    TestUtils.validateResults(analysisResults, 5);
});

test('MatchClass6', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchClass6.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('MatchClass7', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchClass7.py'], configOptions);
    TestUtils.validateResults(analysisResults, 1);
});

test('MatchClass8', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchClass8.py'], configOptions);
    TestUtils.validateResults(analysisResults, 3);
});

test('MatchClass9', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    configOptions.diagnosticRuleSet.reportUnnecessaryComparison = 'error';
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchClass9.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0, 0, undefined, undefined, 0);
});

test('MatchClass10', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    configOptions.diagnosticRuleSet.reportUnnecessaryComparison = 'error';
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchClass10.py'], configOptions);
    TestUtils.validateResults(analysisResults, 6);
});

test('MatchClass11', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    configOptions.diagnosticRuleSet.reportUnnecessaryComparison = 'error';
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchClass11.py'], configOptions);
    TestUtils.validateResults(analysisResults, 4, 0, undefined, undefined, 0);
    analysisResults[0].errors.forEach((diag) => assert.strictEqual(diag.getRule(), DiagnosticRule.reportArgumentType));
});

test('MatchClass12', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    configOptions.diagnosticRuleSet.reportUnnecessaryComparison = 'error';
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchClass12.py'], configOptions);
    TestUtils.validateResults(analysisResults, 7, 0, undefined, undefined, 0);
    analysisResults[0].errors.forEach((diag) =>
        assert.strictEqual(diag.getRule(), DiagnosticRule.reportGeneralTypeIssues)
    );
});

test('MatchClass13', () => {
    const configOptions = new ConfigOptions(Uri.empty());
    configOptions.defaultPythonVersion = pythonVersion3_10;
    configOptions.diagnosticRuleSet.reportUnnecessaryComparison = 'error';

    const narrowSpy = jest.spyOn(TypeGuards, 'narrowTypeForInstanceOrSubclass');
    try {
        const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchClass13.py'], configOptions);
        TestUtils.validateResults(analysisResults, 1);
        const protocolCalls = narrowSpy.mock.calls.filter(([, , filterTypes]) =>
            filterTypes.some((type) => isInstantiableClass(type) && type.shared.name === 'RecursiveProtocol')
        );
        assert.strictEqual(protocolCalls.length, 0);
    } finally {
        narrowSpy.mockRestore();
    }
});

test('MatchValue1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchValue1.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('MatchMapping1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchMapping1.py'], configOptions);
    TestUtils.validateResults(analysisResults, 2);
});

test('MatchMapping2', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    // These typing checks need the typing_extensions stubs, not its runtime package.
    configOptions.diagnosticRuleSet.reportMissingModuleSource = 'none';
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchMapping2.py'], configOptions);
    TestUtils.validateResults(analysisResults, 8);
    assert.strictEqual(
        analysisResults[0].errors.filter((diag) => diag.getRule() === DiagnosticRule.reportReturnType).length,
        7
    );
    assert.strictEqual(
        analysisResults[0].errors.filter((diag) => diag.getRule() === DiagnosticRule.reportTypedDictNotRequiredAccess)
            .length,
        1
    );
});

test('MatchMapping3', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_13;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchMapping3.py'], configOptions);
    TestUtils.validateResults(analysisResults, 8);
    assert.strictEqual(
        analysisResults[0].errors.filter((diag) => diag.getRule() === DiagnosticRule.reportReturnType).length,
        7
    );
    assert.strictEqual(
        analysisResults[0].errors.filter((diag) => diag.getRule() === DiagnosticRule.reportTypedDictNotRequiredAccess)
            .length,
        1
    );
});

test('TypedDictKeyPresence1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_13;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typedDictKeyPresence1.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('TypedDictKeyPresence2', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_13;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['typedDictKeyPresence2.py'], configOptions);
    TestUtils.validateResults(analysisResults, 6);
    assert.strictEqual(
        analysisResults[0].errors.filter((diag) => diag.getRule() === DiagnosticRule.reportReturnType).length,
        6
    );
});

test('MatchLiteral1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchLiteral1.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('MatchLiteral2', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['matchLiteral2.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

test('MatchExhaustion1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    configOptions.diagnosticRuleSet.reportMatchNotExhaustive = 'none';
    const analysisResults1 = TestUtils.typeAnalyzeSampleFiles(['matchExhaustion1.py'], configOptions);
    TestUtils.validateResults(analysisResults1, 0);

    configOptions.diagnosticRuleSet.reportMatchNotExhaustive = 'error';
    const analysisResults2 = TestUtils.typeAnalyzeSampleFiles(['matchExhaustion1.py'], configOptions);
    TestUtils.validateResults(analysisResults2, 4);
});

test('MatchUnnecessary1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults1 = TestUtils.typeAnalyzeSampleFiles(['matchUnnecessary1.py'], configOptions);
    TestUtils.validateResults(analysisResults1, 0);

    configOptions.diagnosticRuleSet.reportUnnecessaryComparison = 'error';
    const analysisResults2 = TestUtils.typeAnalyzeSampleFiles(['matchUnnecessary1.py'], configOptions);
    TestUtils.validateResults(analysisResults2, 7);
});

test('List1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['list1.py']);
    TestUtils.validateResults(analysisResults, 3);
});

test('List2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['list2.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('List3', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['list3.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('Comparison1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    const analysisResults1 = TestUtils.typeAnalyzeSampleFiles(['comparison1.py'], configOptions);
    TestUtils.validateResults(analysisResults1, 0);

    configOptions.diagnosticRuleSet.reportUnnecessaryComparison = 'error';
    const analysisResults2 = TestUtils.typeAnalyzeSampleFiles(['comparison1.py'], configOptions);
    TestUtils.validateResults(analysisResults2, 16);

    // Bytes promotions make two of the identity comparisons assignable.
    configOptions.diagnosticRuleSet.disableBytesTypePromotions = false;
    const analysisResults3 = TestUtils.typeAnalyzeSampleFiles(['comparison1.py'], configOptions);
    TestUtils.validateResults(analysisResults3, 14);
});

test('Comparison2', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    const analysisResults1 = TestUtils.typeAnalyzeSampleFiles(['comparison2.py'], configOptions);
    TestUtils.validateResults(analysisResults1, 0);

    configOptions.diagnosticRuleSet.reportUnnecessaryComparison = 'error';
    const analysisResults2 = TestUtils.typeAnalyzeSampleFiles(['comparison2.py'], configOptions);
    TestUtils.validateResults(analysisResults2, 18);
});

test('EmptyContainers1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['emptyContainers1.py']);
    TestUtils.validateResults(analysisResults, 5);
});

test('InitSubclass1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['initsubclass1.py']);

    TestUtils.validateResults(analysisResults, 6);
});

test('InitSubclass2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['initsubclass2.py']);

    TestUtils.validateResults(analysisResults, 2);
});

test('InitSubclass3', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['initsubclass3.py']);

    TestUtils.validateResults(analysisResults, 3);
});

test('None1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['none1.py']);

    TestUtils.validateResults(analysisResults, 1);
});

test('None2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['none2.py']);

    TestUtils.validateResults(analysisResults, 2);
});

test('Constructor1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor1.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor2.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor3', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor3.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor4', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor4.py']);

    TestUtils.validateResults(analysisResults, 1);
});

test('Constructor5', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor5.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor6', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor6.py']);

    TestUtils.validateResults(analysisResults, 0, 1);
});

test('Constructor7', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor7.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor9', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor9.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor10', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor10.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor11', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor11.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor12', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor12.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor13', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor13.py']);

    TestUtils.validateResults(analysisResults, 1);
});

test('Constructor14', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor14.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor15', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor15.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor16', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor16.py']);

    TestUtils.validateResults(analysisResults, 2);
});

test('Constructor17', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor17.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor18', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor18.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor19', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor19.py']);

    TestUtils.validateResults(analysisResults, 1);
});

test('Constructor20', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor20.py']);

    TestUtils.validateResults(analysisResults, 2);
});

test('Constructor21', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor21.py']);

    TestUtils.validateResults(analysisResults, 2);
});

test('Constructor22', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor22.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor23', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor23.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor24', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.diagnosticRuleSet.strictParameterNoneValue = false;
    let analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor24.py'], configOptions);
    TestUtils.validateResults(analysisResults, 4);

    configOptions.diagnosticRuleSet.strictParameterNoneValue = true;
    analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor24.py'], configOptions);
    TestUtils.validateResults(analysisResults, 5);
});

test('Constructor25', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor25.py']);

    TestUtils.validateResults(analysisResults, 1);
});

test('Constructor26', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor26.py']);

    TestUtils.validateResults(analysisResults, 8);
});

test('Constructor27', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor27.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor28', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor28.py']);

    TestUtils.validateResults(analysisResults, 1);
});

test('Constructor29', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor29.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor30', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor30.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor31', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor31.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor32', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor32.py']);

    TestUtils.validateResults(analysisResults, 1);
});

test('Constructor33', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor33.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Constructor34', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor34.py']);

    TestUtils.validateResults(analysisResults, 6);
    assert.deepStrictEqual(
        analysisResults[0].errors.map((diagnostic) => [
            diagnostic.range.start.line + 1,
            diagnostic.getRule(),
            diagnostic.message,
        ]),
        [
            [
                25,
                DiagnosticRule.reportAttributeAccessIssue,
                'Cannot assign to attribute "_data" for class "CacheControl*"\n' +
                    '\u00a0\u00a0Type "dict[tuple[str, str | None], _VT@dict] | dict[str, str | None] | dict[tuple[str, str | None], Unknown] | MutableMapping[str, str | None] | MutableMapping[tuple[str, str | None], Unknown]" is not assignable to type "MutableMapping[str, str | None]"\n' +
                    '\u00a0\u00a0\u00a0\u00a0"MutableMapping[tuple[str, str | None], Unknown]" is not assignable to "MutableMapping[str, str | None]"\n' +
                    '\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0Type parameter "_KT@MutableMapping" is invariant, but "tuple[str, str | None]" is not the same as "str"',
            ],
            [
                36,
                DiagnosticRule.reportArgumentType,
                'Argument of type "Literal[1]" cannot be assigned to parameter "key" of type "str" in function "__setitem__"\n' +
                    '\u00a0\u00a0"Literal[1]" is not assignable to "str"',
            ],
            [
                38,
                DiagnosticRule.reportArgumentType,
                'Argument of type "Literal[1]" cannot be assigned to parameter "value" of type "str | None" in function "__setitem__"\n' +
                    '\u00a0\u00a0Type "Literal[1]" is not assignable to type "str | None"\n' +
                    '\u00a0\u00a0\u00a0\u00a0"Literal[1]" is not assignable to "str"\n' +
                    '\u00a0\u00a0\u00a0\u00a0"Literal[1]" is not assignable to "None"',
            ],
            [
                40,
                DiagnosticRule.reportAttributeAccessIssue,
                'Cannot access attribute "nonexistent_member" for class "dict[str, str | None]"\n' +
                    '\u00a0\u00a0Attribute "nonexistent_member" is unknown',
            ],
            [116, DiagnosticRule.reportCallIssue, 'No overloads for "__init__" match the provided arguments'],
            [
                116,
                DiagnosticRule.reportArgumentType,
                'Argument of type "list[int] | set[str]" cannot be assigned to parameter "values" of type "set[int]" in function "__init__"\n' +
                    '\u00a0\u00a0Type "list[int] | set[str]" is not assignable to type "set[int]"\n' +
                    '\u00a0\u00a0\u00a0\u00a0"list[int]" is not assignable to "set[int]"',
            ],
        ]
    );
});

test('Constructor35', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor35.py']);

    TestUtils.validateResults(analysisResults, 6);
    assert.deepStrictEqual(analysisResults[0].errors.map((diagnostic) => diagnostic.getRule()).sort(), [
        DiagnosticRule.reportArgumentType,
        DiagnosticRule.reportArgumentType,
        DiagnosticRule.reportCallIssue,
        DiagnosticRule.reportCallIssue,
        DiagnosticRule.reportCallIssue,
        DiagnosticRule.reportGeneralTypeIssues,
    ]);
});

test('Constructor36', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor36.py']);
    TestUtils.validateResults(analysisResults, 1);
});

test('Constructor37', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructor37.py']);
    TestUtils.validateResults(analysisResults, 4);
    assert.deepStrictEqual(
        analysisResults[0].errors.map((diag) => diag.range.start.line + 1).sort((left, right) => left - right),
        [30, 33, 36, 36]
    );
});

test('ConstructorCallable1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructorCallable1.py']);

    TestUtils.validateResults(analysisResults, 4);
});

test('ConstructorCallable2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['constructorCallable2.py']);

    TestUtils.validateResults(analysisResults, 1);
});

test('InconsistentConstructor1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    configOptions.diagnosticRuleSet.reportInconsistentConstructor = 'none';
    let analysisResults = TestUtils.typeAnalyzeSampleFiles(['inconsistentConstructor1.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);

    // Enable it as an error.
    configOptions.diagnosticRuleSet.reportInconsistentConstructor = 'error';
    analysisResults = TestUtils.typeAnalyzeSampleFiles(['inconsistentConstructor1.py'], configOptions);
    TestUtils.validateResults(analysisResults, 3);
});

test('ClassGetItem1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['classGetItem1.py']);

    TestUtils.validateResults(analysisResults, 0, 1);
});

test('UnusedCallResult1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    // By default, this is disabled.
    let analysisResults = TestUtils.typeAnalyzeSampleFiles(['unusedCallResult1.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);

    // Enable it as an error.
    configOptions.diagnosticRuleSet.reportUnusedCallResult = 'error';
    analysisResults = TestUtils.typeAnalyzeSampleFiles(['unusedCallResult1.py'], configOptions);
    TestUtils.validateResults(analysisResults, 4);
});

test('UnusedCoroutine1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['unusedCoroutine1.py']);
    TestUtils.validateResults(analysisResults, 2);
});

test('FunctionAnnotation1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['functionAnnotation1.py']);

    TestUtils.validateResults(analysisResults, 1);
});

test('FunctionAnnotation2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['functionAnnotation2.py']);

    TestUtils.validateResults(analysisResults, 4);
});

test('FunctionAnnotation3', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['functionAnnotation3.py']);

    TestUtils.validateResults(analysisResults, 2);
});

test('FunctionAnnotation4', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    const analysisResults1 = TestUtils.typeAnalyzeSampleFiles(['functionAnnotation4.py'], configOptions);
    TestUtils.validateResults(analysisResults1, 0);

    configOptions.diagnosticRuleSet.reportTypeCommentUsage = 'error';
    const analysisResults2 = TestUtils.typeAnalyzeSampleFiles(['functionAnnotation4.py'], configOptions);
    TestUtils.validateResults(analysisResults2, 3);
});

test('Subscript1', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    // Analyze with Python 3.8 settings.
    configOptions.defaultPythonVersion = pythonVersion3_8;
    const analysisResults38 = TestUtils.typeAnalyzeSampleFiles(['subscript1.py'], configOptions);
    TestUtils.validateResults(analysisResults38, 14);

    // Analyze with Python 3.8 settings.
    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults39 = TestUtils.typeAnalyzeSampleFiles(['subscript1.py'], configOptions);
    TestUtils.validateResults(analysisResults39, 0);
});

test('Subscript2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['subscript2.py']);
    TestUtils.validateResults(analysisResults, 8);
});

test('Subscript3', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['subscript3.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('Subscript4', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['subscript4.py']);
    TestUtils.validateResults(analysisResults, 0);
});

test('Decorator1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['decorator1.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Decorator2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['decorator2.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Decorator3', () => {
    const configOptions = new ConfigOptions(Uri.empty());

    // Analyze with Python 3.8 settings.
    configOptions.defaultPythonVersion = pythonVersion3_8;
    const analysisResults38 = TestUtils.typeAnalyzeSampleFiles(['decorator3.py'], configOptions);
    TestUtils.validateResults(analysisResults38, 3);

    // Analyze with Python 3.8 settings.
    configOptions.defaultPythonVersion = pythonVersion3_10;
    const analysisResults39 = TestUtils.typeAnalyzeSampleFiles(['decorator3.py'], configOptions);
    TestUtils.validateResults(analysisResults39, 0);
});

test('Decorator4', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['decorator4.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Decorator5', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['decorator5.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Decorator6', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['decorator6.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Decorator7', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['decorator7.py']);

    TestUtils.validateResults(analysisResults, 0);
});

test('Decorator8', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['decorator8.py']);

    TestUtils.validateResults(analysisResults, 12);
});

test.each([
    ['3.8', pythonVersion3_8],
    ['3.9', pythonVersion3_9],
    ['3.10', pythonVersion3_10],
    ['3.11', pythonVersion3_11],
    ['3.12', pythonVersion3_12],
    ['3.13', pythonVersion3_13],
])('Decorator9 (Python %s)', (_version, pythonVersion) => {
    const configOptions = new ConfigOptions(Uri.empty());
    configOptions.defaultPythonVersion = pythonVersion;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['decorator9.py'], configOptions);

    TestUtils.validateResults(analysisResults, 2);
});

test.each([
    ['3.8', pythonVersion3_8, 1],
    ['3.9', pythonVersion3_9, 4],
    ['3.10', pythonVersion3_10, 4],
    ['3.11', pythonVersion3_11, 4],
    ['3.12', pythonVersion3_12, 4],
    ['3.13', pythonVersion3_13, 1],
])('Decorator10 (Python %s)', (_version, pythonVersion, errorCount) => {
    const configOptions = new ConfigOptions(Uri.empty());
    configOptions.defaultPythonVersion = pythonVersion;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['decorator10.py'], configOptions);

    TestUtils.validateResults(analysisResults, errorCount);
});

test.each([
    ['3.8', pythonVersion3_8, 5],
    ['3.9', pythonVersion3_9, 4],
    ['3.11', pythonVersion3_11, 4],
    ['3.13', pythonVersion3_13, 4],
])('Decorator11 (Python %s)', (_version, pythonVersion, errorCount) => {
    const configOptions = new ConfigOptions(Uri.empty());
    configOptions.defaultPythonVersion = pythonVersion;
    configOptions.diagnosticRuleSet.reportIncompatibleVariableOverride = 'error';
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['decorator11.py'], configOptions);

    TestUtils.validateResults(analysisResults, errorCount);
});

test('Decorator12', () => {
    const configOptions = new ConfigOptions(Uri.empty());
    configOptions.defaultPythonVersion = pythonVersion3_13;
    configOptions.diagnosticRuleSet.reportIncompatibleVariableOverride = 'error';
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['decorator12.py'], configOptions);

    TestUtils.validateResults(analysisResults, 6);
    assert.deepStrictEqual(
        analysisResults[0].errors.map((diagnostic) => [diagnostic.range.start.line + 1, diagnostic.getRule()]),
        [
            [40, DiagnosticRule.reportAttributeAccessIssue],
            [78, DiagnosticRule.reportCallIssue],
            [79, DiagnosticRule.reportCallIssue],
            [119, DiagnosticRule.reportIncompatibleVariableOverride],
            [124, DiagnosticRule.reportIncompatibleVariableOverride],
            [131, DiagnosticRule.reportIncompatibleVariableOverride],
        ]
    );
});

test('Decorator13', () => {
    const configOptions = new ConfigOptions(Uri.empty());
    configOptions.defaultPythonVersion = pythonVersion3_13;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['decorator13.py'], configOptions);

    TestUtils.validateResults(analysisResults, 1);
    assert.deepStrictEqual(
        analysisResults[0].errors.map((diagnostic) => [diagnostic.range.start.line + 1, diagnostic.getRule()]),
        [[54, DiagnosticRule.reportArgumentType]]
    );
});

test.each([
    ['3.10', pythonVersion3_10],
    ['3.13', pythonVersion3_13],
])('Decorator14 (Python %s)', (_version, pythonVersion) => {
    const configOptions = new ConfigOptions(Uri.empty());
    configOptions.defaultPythonVersion = pythonVersion;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['decorator14.py'], configOptions);

    TestUtils.validateResults(analysisResults, 4);
    assert.deepStrictEqual(
        analysisResults[0].errors.map((diagnostic) => [diagnostic.range.start.line + 1, diagnostic.getRule()]),
        [
            [35, DiagnosticRule.reportCallIssue],
            [35, DiagnosticRule.reportArgumentType],
            [86, DiagnosticRule.reportArgumentType],
            [87, DiagnosticRule.reportArgumentType],
        ]
    );
});

test('DisjointBase1', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['disjointBase1.py']);
    TestUtils.validateResults(analysisResults, 15);
});

test('DisjointBase2', () => {
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['disjointBase2.py']);
    TestUtils.validateResults(analysisResults, 11);
});

test('DisjointBase3', () => {
    const configOptions = new ConfigOptions(Uri.empty());
    configOptions.defaultPythonVersion = pythonVersion3_15;
    const analysisResults = TestUtils.typeAnalyzeSampleFiles(['disjointBase3.py'], configOptions);
    TestUtils.validateResults(analysisResults, 0);
});

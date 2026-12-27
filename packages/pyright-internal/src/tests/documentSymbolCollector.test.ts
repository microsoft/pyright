/*
 * documentSymbolCollector.test.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 *
 * Tests documentSymbolCollector
 */

import assert from 'assert';
import { CancellationToken } from 'vscode-languageserver';

import * as AnalyzerNodeInfo from '../analyzer/analyzerNodeInfo';
import { DiagnosticCategory } from '../common/diagnostic';
import { ReferencesProvider } from '../languageService/referencesProvider';
import { parseAndGetTestState } from './harness/fourslash/testState';
import { verifyReferencesAtPosition } from './testStateUtils';

test('folder reference', () => {
    const code = `
// @filename: common/__init__.py
//// from [|io2|] import tools as tools
//// from [|io2|].tools import pathUtils as pathUtils

// @filename: io2/empty.py
//// # empty

// @filename: io2/tools/__init__.py
//// def combine(a, b):
////     pass

// @filename: io2/tools/pathUtils.py
//// def getFilename(path):
////     pass

// @filename: test1.py
//// from common import *
////
//// tools.combine(1, 1)
//// pathUtils.getFilename("c")

// @filename: test2.py
//// from .[|io2|] import tools as t
////
//// t.combine(1, 1)

// @filename: test3.py
//// from .[|io2|].tools import pathUtils as p
////
//// p.getFilename("c")

// @filename: test4.py
//// from common import tools, pathUtils
////
//// tools.combine(1, 1)
//// pathUtils.getFilename("c")

// @filename: test5.py
//// from [|io2|] import tools as tools
//// from [|io2|].tools  import pathUtils as pathUtils
////
//// tools.combine(1, 1)
//// pathUtils.getFilename("c")
    `;

    const state = parseAndGetTestState(code).state;

    const ranges = state.getRangesByText().get('io2')!;
    for (const range of ranges) {
        verifyReferencesAtPosition(state.program, state.configOptions, 'io2', range.fileName, range.pos, ranges);
    }
});

test('__init__ wildcard import', () => {
    const code = `
// @filename: common/__init__.py
//// from io2 import [|tools|] as [|tools|]
//// from io2.[|tools|] import pathUtils as pathUtils

// @filename: io2/empty.py
//// # empty

// @filename: io2/tools/__init__.py
//// def combine(a, b):
////     pass

// @filename: io2/tools/pathUtils.py
//// def getFilename(path):
////     pass

// @filename: test1.py
//// from common import *
////
//// [|tools|].combine(1, 1)
//// pathUtils.getFilename("c")

// @filename: test2.py
//// from .io2 import [|tools|] as t
////
//// t.combine(1, 1)

// @filename: test3.py
//// from .io2.[|tools|] import pathUtils as p
////
//// p.getFilename("c")

// @filename: test4.py
//// from common import [|tools|], pathUtils
////
//// [|tools|].combine(1, 1)
//// pathUtils.getFilename("c")

// @filename: test5.py
//// from io2 import [|tools|] as [|tools|]
//// from io2.[|tools|]  import pathUtils as pathUtils
////
//// [|tools|].combine(1, 1)
//// pathUtils.getFilename("c")
    `;

    const state = parseAndGetTestState(code).state;

    const ranges = state.getRangesByText().get('tools')!;
    for (const range of ranges) {
        verifyReferencesAtPosition(state.program, state.configOptions, 'tools', range.fileName, range.pos, ranges);
    }
});

test('submodule wildcard import', () => {
    const code = `
// @filename: common/__init__.py
//// from io2 import tools as tools
//// from io2.tools import [|pathUtils|] as [|pathUtils|]

// @filename: io2/empty.py
//// # empty

// @filename: io2/tools/__init__.py
//// def combine(a, b):
////     pass

// @filename: io2/tools/pathUtils.py
//// def getFilename(path):
////     pass

// @filename: test1.py
//// from common import *
////
//// tools.combine(1, 1)
//// [|pathUtils|].getFilename("c")

// @filename: test2.py
//// from .io2 import tools as t
////
//// t.combine(1, 1)

// @filename: test3.py
//// from .io2.tools import [|pathUtils|] as p
////
//// p.getFilename("c")

// @filename: test4.py
//// from common import tools, [|pathUtils|]
////
//// tools.combine(1, 1)
//// [|pathUtils|].getFilename("c")

// @filename: test5.py
//// from io2 import tools as tools
//// from io2.tools  import [|pathUtils|] as [|pathUtils|]
////
//// tools.combine(1, 1)
//// [|pathUtils|].getFilename("c")
    `;

    const state = parseAndGetTestState(code).state;

    const ranges = state.getRangesByText().get('pathUtils')!;
    for (const range of ranges) {
        verifyReferencesAtPosition(state.program, state.configOptions, 'pathUtils', range.fileName, range.pos, ranges);
    }
});

test('use localName import alias', () => {
    const code = `
// @filename: common/__init__.py
//// from io2 import tools as [|/*marker1*/tools|]
//// from io2.tools import pathUtils as pathUtils

// @filename: io2/empty.py
//// # empty

// @filename: io2/tools/__init__.py
//// def combine(a, b):
////     pass

// @filename: io2/tools/pathUtils.py
//// def getFilename(path):
////     pass

// @filename: test1.py
//// from common import *
////
//// [|/*marker2*/tools|].combine(1, 1)
//// pathUtils.getFilename("c")

// @filename: test2.py
//// from .io2 import tools as t
////
//// t.combine(1, 1)

// @filename: test3.py
//// from .io2.tools import pathUtils as p
////
//// p.getFilename("c")

// @filename: test4.py
//// from common import [|/*marker3*/tools|], pathUtils
////
//// [|/*marker4*/tools|].combine(1, 1)
//// pathUtils.getFilename("c")

// @filename: test5.py
//// from io2 import tools as [|/*marker5*/tools|]
//// from io2.tools  import pathUtils as pathUtils
////
//// [|/*marker6*/tools|].combine(1, 1)
//// pathUtils.getFilename("c")
    `;

    const state = parseAndGetTestState(code).state;
    const references = state
        .getRangesByText()
        .get('tools')!
        .map((r) => ({ uri: r.fileUri, range: state.convertPositionRange(r) }));

    state.verifyFindAllReferences({
        marker1: { references },
        marker2: { references },
        marker3: { references },
        marker4: { references },
        marker5: { references },
        marker6: { references },
    });
});

test('use localName import module', () => {
    const code = `
// @filename: common/__init__.py
//// from io2 import [|/*marker1*/tools|] as [|tools|]
//// from io2.[|/*marker2*/tools|] import pathUtils as pathUtils

// @filename: io2/empty.py
//// # empty

// @filename: io2/tools/__init__.py
//// def combine(a, b):
////     pass

// @filename: io2/tools/pathUtils.py
//// def getFilename(path):
////     pass

// @filename: test1.py
//// from common import *
////
//// [|tools|].combine(1, 1)
//// pathUtils.getFilename("c")

// @filename: test2.py
//// from .io2 import [|/*marker3*/tools|] as t
////
//// t.combine(1, 1)

// @filename: test3.py
//// from .io2.[|/*marker4*/tools|] import pathUtils as p
////
//// p.getFilename("c")

// @filename: test4.py
//// from common import [|tools|], pathUtils
////
//// [|tools|].combine(1, 1)
//// pathUtils.getFilename("c")

// @filename: test5.py
//// from io2 import [|/*marker5*/tools|] as [|tools|]
//// from io2.[|/*marker6*/tools|]  import pathUtils as pathUtils
////
//// [|tools|].combine(1, 1)
//// pathUtils.getFilename("c")
    `;

    const state = parseAndGetTestState(code).state;
    const references = state
        .getRangesByText()
        .get('tools')!
        .map((r) => ({ uri: r.fileUri, range: state.convertPositionRange(r) }));

    state.verifyFindAllReferences({
        marker1: { references },
        marker2: { references },
        marker3: { references },
        marker4: { references },
        marker5: { references },
        marker6: { references },
    });
});

test('import dotted name', () => {
    const code = `
// @filename: nest1/__init__.py
//// # empty

// @filename: nest1/nest2/__init__.py
//// # empty

// @filename: nest1/nest2/module.py
//// def foo():
////     pass

// @filename: test1.py
//// import [|nest1|].[|nest2|].[|module|]
////
//// [|nest1|].[|nest2|].[|module|]

// @filename: nest1/test2.py
//// import [|nest1|].[|nest2|].[|module|]
////
//// [|nest1|].[|nest2|].[|module|]
    `;

    const state = parseAndGetTestState(code).state;

    function verify(name: string) {
        const ranges = state.getRangesByText().get(name)!;
        for (const range of ranges) {
            verifyReferencesAtPosition(state.program, state.configOptions, name, range.fileName, range.pos, ranges);
        }
    }

    verify('nest1');
    verify('nest2');
    verify('module');
});

test('import alias', () => {
    const code = `
// @filename: nest/__init__.py
//// # empty

// @filename: nest/module2.py
//// # empty

// @filename: module1.py
//// # empty

// @filename: test1.py
//// import [|/*marker1*/module1|] as [|module1|]

// @filename: test2.py
//// import nest.[|/*marker2*/module2|] as [|module2|]
    `;

    const state = parseAndGetTestState(code).state;

    const marker1 = state.getMarkerByName('marker1');
    const ranges1 = state.getRangesByText().get('module1')!;
    verifyReferencesAtPosition(
        state.program,
        state.configOptions,
        'module1',
        marker1.fileName,
        marker1.position,
        ranges1
    );

    const marker2 = state.getMarkerByName('marker2');
    const ranges2 = state.getRangesByText().get('module2')!;
    verifyReferencesAtPosition(
        state.program,
        state.configOptions,
        'module2',
        marker2.fileName,
        marker2.position,
        ranges2
    );
});

test('string in __all__', () => {
    const code = `
// @filename: test1.py
//// class [|/*marker1*/A|]:
////     pass
////
//// a: "[|A|]" = "A"
////
//// __all__ = [ "[|A|]" ]
    `;

    const state = parseAndGetTestState(code).state;

    const marker1 = state.getMarkerByName('marker1');
    const ranges1 = state.getRangesByText().get('A')!;
    verifyReferencesAtPosition(state.program, state.configOptions, 'A', marker1.fileName, marker1.position, ranges1);
});

test('string type expressions in unchecked file (openFilesOnly)', () => {
    const code = `
// @filename: user.py
//// from typing import [|Any|]
////
////
//// def g(x: [|/*marker*/Any|]) -> None:
////     print(x)

// @filename: quoted.py
//// from typing import [|Any|], Annotated, Callable, Iterable, NamedTuple, NewType, TypeAlias, TypeVar, TypedDict, assert_type, cast
////
//// """Docstring mentioning Any"""
////
//// F = TypeVar("F", bound="Callable[..., [|Any|]]")
//// alias: "list[[|Any|]]" = []
//// explicit_alias: TypeAlias = "list[[|Any|]]"
//// NT = NewType("NT", "[|Any|]")
//// TD = TypedDict("TD", {"x": "[|Any|]"})
//// NTup = NamedTuple("NTup", [("x", "[|Any|]")])
//// X = list["[|Any|]"]
//// meta = Annotated[int, "Any"]
//// plain = "Any"
//// partial = "AnyHelper"
////
////
//// def each(arg: object) -> None:
////     print("Any")
////     assert_type(arg, "[|Any|]")
////     for x in cast("Iterable[[|Any|]]", arg):
////         print(x)
    `;

    const { data, state } = parseAndGetTestState(code);
    const userFile = data.files[0];
    const quotedFile = data.files[1];
    const userUri = userFile.fileUri;
    const quotedUri = quotedFile.fileUri;
    const workspaceUris = new Set([userUri.toString(), quotedUri.toString()]);

    state.configOptions.checkOnlyOpenFiles = true;
    while (state.program.analyze()) {
        // Analyze only open files.
    }

    assert.strictEqual(state.program.getSourceFile(quotedUri)?.isCheckingRequired(), true);

    const marker = state.getMarkerByName('marker');
    const markerPos = state.convertOffsetToPosition(marker.fileName, marker.position);
    const expected = state
        .getRangesByText()
        .get('Any')!
        .map((r) => ({ uri: r.fileUri.toString(), range: state.convertPositionRange(r) }));

    const uncheckedLocations = new ReferencesProvider(state.program, CancellationToken.None)
        .reportReferences(marker.fileUri, markerPos, /* includeDeclaration */ true)
        ?.filter((loc) => workspaceUris.has(loc.uri));

    assert.strictEqual(state.program.getSourceFile(quotedUri)?.isCheckingRequired(), true);
    assert.strictEqual(uncheckedLocations?.length, expected.length);
    for (const exp of expected) {
        assert.deepStrictEqual(
            uncheckedLocations?.filter(
                (loc) =>
                    loc.uri === exp.uri &&
                    loc.range.start.line === exp.range.start.line &&
                    loc.range.start.character === exp.range.start.character &&
                    loc.range.end.line === exp.range.end.line &&
                    loc.range.end.character === exp.range.end.character
            ),
            [exp]
        );
    }

    state.openFile(quotedFile.fileName);
    while (state.program.analyze()) {
        // Analyze newly opened quoted.py.
    }

    const checkedLocations = new ReferencesProvider(state.program, CancellationToken.None)
        .reportReferences(marker.fileUri, markerPos, /* includeDeclaration */ true)
        ?.filter((loc) => workspaceUris.has(loc.uri));

    assert.deepStrictEqual(checkedLocations, uncheckedLocations);
});

test('user type in string type expressions in unchecked file (openFilesOnly)', () => {
    const code = `
// @filename: defs.py
//// class [|/*marker*/MyType|]:
////     pass

// @filename: quoted.py
//// from typing import Annotated, Callable, Iterable, TypeAlias, TypeVar, cast
////
//// from defs import [|MyType|]
////
//// """MyType"""
////
//// T = TypeVar("T", bound="Callable[..., [|MyType|]]")
//// Alias: TypeAlias = "list[[|MyType|]]"
//// X = list["[|MyType|]"]
//// plain = "MyType"
//// partial = "MyTypeHelper"
//// b_val = b"MyType"
//// r_val = r"MyType"
//// concat = "MyType" "Suffix"
//// meta = Annotated[int, "MyType"]
////
////
//// def each(arg: object) -> None:
////     f_val = f"{arg} MyType"
////     print("MyType")
////     for x in cast("Iterable[[|MyType|]]", arg):
////         print(x)
////     for y in cast("list['[|MyType|]']", arg):
////         print(y)
    `;

    const { data, state } = parseAndGetTestState(code);
    const quotedUri = data.files[1].fileUri;

    state.configOptions.checkOnlyOpenFiles = true;
    while (state.program.analyze()) {
        // Analyze only open files.
    }

    assert.strictEqual(state.program.getSourceFile(quotedUri)?.isCheckingRequired(), true);

    const marker = state.getMarkerByName('marker');
    const markerPos = state.convertOffsetToPosition(marker.fileName, marker.position);
    const expected = state
        .getRangesByText()
        .get('MyType')!
        .map((r) => ({ uri: r.fileUri.toString(), range: state.convertPositionRange(r) }));

    const actual = new ReferencesProvider(state.program, CancellationToken.None).reportReferences(
        marker.fileUri,
        markerPos,
        /* includeDeclaration */ true
    );

    assert.strictEqual(actual?.length, expected.length);
    for (const exp of expected) {
        assert.deepStrictEqual(
            actual?.filter(
                (loc) =>
                    loc.uri === exp.uri &&
                    loc.range.start.line === exp.range.start.line &&
                    loc.range.start.character === exp.range.start.character &&
                    loc.range.end.line === exp.range.end.line &&
                    loc.range.end.character === exp.range.end.character
            ),
            [exp]
        );
    }
});

test('malformed string type expression in unchecked file does not leak or suppress diagnostics', () => {
    const code = `
// @filename: user.py
//// from typing import Any
////
////
//// def g(x: /*marker*/Any) -> None:
////     print(x)

// @filename: quoted.py
//// from typing import Any, Callable, Iterable, TypeVar, cast
////
//// F = TypeVar("F", bound="Callable[..., [|Any|]]")
////
////
//// def each(arg: object) -> None:
////     for x in cast("Iterable[Any", arg):
////         print(x)
    `;

    const { data, state } = parseAndGetTestState(code);
    const quotedFile = data.files[1];
    const quotedUri = quotedFile.fileUri;

    state.configOptions.checkOnlyOpenFiles = true;
    while (state.program.analyze()) {
        // Analyze only open files.
    }

    const quotedSourceFile = state.program.getSourceFile(quotedUri)!;
    assert.strictEqual(quotedSourceFile.isCheckingRequired(), true);
    assert.strictEqual(quotedSourceFile.getDiagnostics(state.configOptions)?.length ?? 0, 0);

    const marker = state.getMarkerByName('marker');
    const markerPos = state.convertOffsetToPosition(marker.fileName, marker.position);
    const boundRange = state.getRangesByText().get('Any')![0];
    const expectedBound = { uri: boundRange.fileUri.toString(), range: state.convertPositionRange(boundRange) };

    const locations = new ReferencesProvider(state.program, CancellationToken.None).reportReferences(
        marker.fileUri,
        markerPos,
        /* includeDeclaration */ true
    );
    assert.deepStrictEqual(
        locations?.filter(
            (loc) =>
                loc.uri === expectedBound.uri &&
                loc.range.start.line === expectedBound.range.start.line &&
                loc.range.start.character === expectedBound.range.start.character &&
                loc.range.end.line === expectedBound.range.end.line &&
                loc.range.end.character === expectedBound.range.end.character
        ),
        [expectedBound]
    );

    assert.strictEqual(quotedSourceFile.getDiagnostics(state.configOptions)?.length ?? 0, 0);
    const quotedTree = state.program.getBoundSourceFile(quotedUri)!.getParseResults()!.parserOutput.parseTree;
    const sink = AnalyzerNodeInfo.getFileInfo(quotedTree, state.program.analyzerNodeInfoContext).diagnosticSink;
    assert.strictEqual(sink.getErrors().length, 0);
    assert.strictEqual(sink.getWarnings().length, 0);
    assert.strictEqual(sink.getInformation().length, 0);
    assert.strictEqual(sink.getUnusedCode().length, 0);
    assert.strictEqual(sink.getUnreachableCode().length, 0);
    assert.strictEqual(sink.getDeprecated().length, 0);

    state.openFile(quotedFile.fileName);
    while (state.program.analyze()) {
        // Analyze newly opened quoted.py.
    }

    assert.strictEqual(quotedSourceFile.isCheckingRequired(), false);
    const errors = (quotedSourceFile.getDiagnostics(state.configOptions) ?? []).filter(
        (diag) => diag.category === DiagnosticCategory.Error && diag.range.start.line === 6
    );
    assert.strictEqual(errors.length, 1);
});

test('malformed string type expression inside lambda still reports diagnostic', () => {
    const code = `
// @filename: test.py
//// from typing import Any, Callable, Iterable, cast
////
//// f: Callable[[object], Iterable[Any]] = lambda x: cast("Iterable[Any", x)
    `;

    const { data, state } = parseAndGetTestState(code);
    const fileUri = data.files[0].fileUri;

    while (state.program.analyze()) {
        // Continue until analysis completes.
    }

    const errors = (state.program.getSourceFile(fileUri)?.getDiagnostics(state.configOptions) ?? []).filter(
        (diag) => diag.category === DiagnosticCategory.Error && diag.range.start.line === 2
    );
    assert.ok(errors.length >= 1, 'Expected syntax error diagnostic inside lambda');
});

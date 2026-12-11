/*
 * analyzerNodeInfo.test.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 */

import assert from 'assert';

import { AnalyzerFileInfo } from '../analyzer/analyzerFileInfo';
import { AnalyzerNodeInfoContextImpl, AnalyzerNodeInfoStore } from '../analyzer/analyzerNodeInfo';
import { DiagnosticSink } from '../common/diagnosticSink';
import { ClassNode, FunctionNode, ModuleNode, ParseNodeType } from '../parser/parseNodes';
import * as TestUtils from './testUtils';

test('store keeps node information independent across parse trees', () => {
    const firstRoot = parseModule('first = 1');
    const secondRoot = parseModule('second = 2');
    const store = new AnalyzerNodeInfoStore();

    store.getOrCreate(firstRoot).codeFlowComplexity = 1;
    store.getOrCreate(secondRoot).codeFlowComplexity = 2;

    assert.equal(store.get(firstRoot)?.codeFlowComplexity, 1);
    assert.equal(store.get(secondRoot)?.codeFlowComplexity, 2);
});

test('context preserves layered lookup behavior across overlay enter/discard', () => {
    const root = parseModule('value = 1');
    const context = new AnalyzerNodeInfoContextImpl();
    const baseStore = createStore(root, 1);
    const overlayStore = createStore(root, 2);

    context.registerStore(root, baseStore);
    context.enterOverlay();
    assert.equal(context.get(root)?.codeFlowComplexity, 1);

    context.registerStore(root, overlayStore);
    assert.equal(context.get(root)?.codeFlowComplexity, 2);

    context.discardOverlay();
    assert.equal(context.get(root)?.codeFlowComplexity, 1);

    context.enterOverlay();
    context.remove(root);
    assert.equal(context.get(root), undefined);
    context.discardOverlay();
    assert.equal(context.get(root)?.codeFlowComplexity, 1);
});

test('context fast path returns undefined after base-layer remove and recovers on reregister', () => {
    const root = parseModule('value = 1');
    const context = new AnalyzerNodeInfoContextImpl();

    // Only the base layer exists here, so these operations exercise the single-layer fast path.
    context.registerStore(root, createStore(root, 1));
    assert.equal(context.get(root)?.codeFlowComplexity, 1);

    context.remove(root);
    assert.equal(context.get(root), undefined);

    context.registerStore(root, createStore(root, 3));
    assert.equal(context.get(root)?.codeFlowComplexity, 3);
});

test('context getFileInfo fast path handles base-layer register/remove/reregister', () => {
    const root = parseModule('value = 1');
    const context = new AnalyzerNodeInfoContextImpl();

    // Only the base layer exists here, so these operations exercise the single-layer
    // fast path in getFileInfo (the removedKeys tombstone check is skipped).
    const firstFileInfo = {} as AnalyzerFileInfo;
    context.registerStore(root, createStoreWithFileInfo(root, firstFileInfo));
    assert.equal(context.getFileInfo(root), firstFileInfo);

    context.remove(root);
    assert.equal(context.getFileInfo(root), undefined);

    const secondFileInfo = {} as AnalyzerFileInfo;
    context.registerStore(root, createStoreWithFileInfo(root, secondFileInfo));
    assert.equal(context.getFileInfo(root), secondFileInfo);
});

test('context retains stores with reachable parse trees', () => {
    const firstRoot = parseModule('first = 1');
    const secondRoot = parseModule('second = 2');
    const context = new AnalyzerNodeInfoContextImpl();
    const firstFileInfo = {} as AnalyzerFileInfo;
    const secondFileInfo = {} as AnalyzerFileInfo;

    const firstStore = createStoreWithFileInfo(firstRoot, firstFileInfo);
    firstStore.getOrCreate(firstRoot).codeFlowComplexity = 1;
    context.registerStore(firstRoot, firstStore);
    context.retainRemovedStore(firstRoot);
    assert.equal(context.getFileInfo(firstRoot), firstFileInfo);
    assert.equal(context.get(firstRoot)?.codeFlowComplexity, 1);

    context.registerStore(secondRoot, createStoreWithFileInfo(secondRoot, secondFileInfo));
    context.retainRemovedStore(secondRoot);
    assert.equal(context.getFileInfo(firstRoot), firstFileInfo);
    assert.equal(context.getFileInfo(secondRoot), secondFileInfo);

    context.remove(secondRoot);
    assert.equal(context.getFileInfo(secondRoot), undefined);
});

test('retired stores remain isolated between contexts sharing a parse tree', () => {
    const root = parseModule('value = 1');
    const firstContext = new AnalyzerNodeInfoContextImpl();
    const secondContext = new AnalyzerNodeInfoContextImpl();
    const firstFileInfo = {} as AnalyzerFileInfo;
    const secondFileInfo = {} as AnalyzerFileInfo;

    firstContext.registerStore(root, createStoreWithFileInfo(root, firstFileInfo));
    secondContext.registerStore(root, createStoreWithFileInfo(root, secondFileInfo));
    firstContext.retainRemovedStore(root);
    secondContext.retainRemovedStore(root);

    assert.equal(firstContext.getFileInfo(root), firstFileInfo);
    assert.equal(secondContext.getFileInfo(root), secondFileInfo);
});

test('dummy class nodes for dangling decorators have distinct ids and analyzer info', () => {
    const root = parseModule('def f():\n    @dec1\n\ndef g():\n    return\n    @dec2\n');
    const fn1 = root.d.statements[0] as FunctionNode;
    const fn2 = root.d.statements[1] as FunctionNode;
    const dummy1 = fn1.d.suite.d.statements[0] as ClassNode;
    const dummy2 = fn2.d.suite.d.statements[1] as ClassNode;

    assert.equal(dummy1.nodeType, ParseNodeType.Class);
    assert.equal(dummy2.nodeType, ParseNodeType.Class);
    assert.notEqual(dummy1.d.name.id, dummy1.d.suite.id);
    assert.notEqual(dummy1.d.name.id, dummy2.d.name.id);

    const store = new AnalyzerNodeInfoStore();
    store.getOrCreate(dummy1.d.name).codeFlowComplexity = 1;
    store.getOrCreate(dummy2.d.name).codeFlowComplexity = 2;

    assert.equal(store.get(dummy1.d.name)?.codeFlowComplexity, 1);
    assert.equal(store.get(dummy1.d.suite), undefined);
    assert.equal(store.get(dummy2.d.name)?.codeFlowComplexity, 2);
});

test('context invalidates cached tree on overwrite, promote, and dispose', () => {
    const root = parseModule('value = 1');
    const context = new AnalyzerNodeInfoContextImpl();
    const firstFileInfo = {} as AnalyzerFileInfo;
    const secondFileInfo = {} as AnalyzerFileInfo;

    context.registerStore(root, createStoreWithFileInfo(root, firstFileInfo));
    assert.equal(context.getFileInfo(root), firstFileInfo);

    // Overwriting an already-cached tree must invalidate the fast-path cache.
    context.registerStore(root, createStoreWithFileInfo(root, secondFileInfo));
    assert.equal(context.getFileInfo(root), secondFileInfo);

    // Overlay promotion and discard must reflect the promoted store.
    const promotedFileInfo = {} as AnalyzerFileInfo;
    context.enterOverlay();
    context.registerStore(root, createStoreWithFileInfo(root, promotedFileInfo));
    context.promoteToPreviousLayer(root);
    context.discardOverlay();
    assert.equal(context.getFileInfo(root), promotedFileInfo);

    // Dispose must invalidate the cached tree.
    context.dispose();
    assert.equal(context.getFileInfo(root), undefined);
});

function parseModule(code: string): ModuleNode {
    return TestUtils.parseText(code, new DiagnosticSink()).parserOutput.parseTree;
}

function createStore(root: ModuleNode, complexity: number) {
    const store = new AnalyzerNodeInfoStore();
    store.getOrCreate(root).codeFlowComplexity = complexity;
    return store;
}

function createStoreWithFileInfo(root: ModuleNode, fileInfo: AnalyzerFileInfo) {
    const store = new AnalyzerNodeInfoStore();
    store.setFileInfo(root, fileInfo);
    return store;
}

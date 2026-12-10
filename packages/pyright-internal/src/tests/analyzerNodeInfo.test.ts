/*
 * analyzerNodeInfo.test.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 */

import assert from 'assert';

import { AnalyzerFileInfo } from '../analyzer/analyzerFileInfo';
import {
    AnalyzerNodeInfoContextImpl,
    AnalyzerNodeInfoStore,
    getFlowNode,
    setFlowNode,
} from '../analyzer/analyzerNodeInfo';
import { FlowFlags, FlowNode } from '../analyzer/codeFlowTypes';
import { DiagnosticSink } from '../common/diagnosticSink';
import { ModuleNode } from '../parser/parseNodes';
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

test('flowNode fast path stores FlowNode directly, promotes on getOrCreate, and respects context layers', () => {
    const root = parseModule('value = 1');
    const store = new AnalyzerNodeInfoStore();
    const firstFlow: FlowNode = { flags: FlowFlags.Start, id: 1 };
    const secondFlow: FlowNode = { flags: FlowFlags.Assignment, id: 2 };
    const thirdFlow: FlowNode = { flags: FlowFlags.Call, id: 3 };

    // Flow-only entry does not materialize an AnalyzerNodeInfo wrapper.
    setFlowNode(root, firstFlow, store);
    assert.equal(getFlowNode(root, store), firstFlow);
    assert.equal(store.get(root), undefined);

    // Updating a flow-only entry replaces it in place.
    setFlowNode(root, secondFlow, store);
    assert.equal(getFlowNode(root, store), secondFlow);
    assert.equal(store.get(root), undefined);

    // Promoting via getOrCreate preserves the flowNode and allows further updates.
    store.getOrCreate(root).codeFlowComplexity = 4;
    assert.equal(store.get(root)?.codeFlowComplexity, 4);
    assert.equal(store.get(root)?.flowNode, secondFlow);
    assert.equal(getFlowNode(root, store), secondFlow);

    setFlowNode(root, thirdFlow, store);
    assert.equal(getFlowNode(root, store), thirdFlow);
    assert.equal(store.get(root)?.codeFlowComplexity, 4);

    // Context layers (base, overlay, remove, discard) work through getFlowNode.
    const context = new AnalyzerNodeInfoContextImpl();
    const overlayStore = new AnalyzerNodeInfoStore();
    setFlowNode(root, firstFlow, overlayStore);

    context.registerStore(root, store);
    assert.equal(getFlowNode(root, context), thirdFlow);

    context.enterOverlay();
    assert.equal(getFlowNode(root, context), thirdFlow);
    assert.equal(getFlowNode(root, context.getCurrentLayerReader()), undefined);

    context.registerStore(root, overlayStore);
    assert.equal(getFlowNode(root, context), firstFlow);
    assert.equal(getFlowNode(root, context.getCurrentLayerReader()), firstFlow);

    context.remove(root);
    assert.equal(getFlowNode(root, context), undefined);

    context.discardOverlay();
    assert.equal(getFlowNode(root, context), thirdFlow);
});

test('dense store preserves overflow entries after dense array growth and getFlowNode cache invalidates on remove', () => {
    const root = parseModule('x = 1\n');
    const store = new AnalyzerNodeInfoStore();
    const firstFlow: FlowNode = { flags: FlowFlags.Start, id: 1 };
    const overflowFlow: FlowNode = { flags: FlowFlags.Start, id: 2 };
    const bridgeFlow: FlowNode = { flags: FlowFlags.Start, id: 3 };

    store.setFlowNode(root, firstFlow);

    // Simulate a node ID beyond maxDenseNodeIdGap (4096) written before intermediate nodes.
    const farNode = { ...root, id: root.id + 5000 } as unknown as ModuleNode;
    store.setFlowNode(farNode, overflowFlow);
    assert.equal(store.getFlowNode(farNode), overflowFlow);

    // Grow dense array past farNode's offset in steps within maxDenseNodeIdGap.
    const midNode = { ...root, id: root.id + 3000 } as unknown as ModuleNode;
    const pastFarNode = { ...root, id: root.id + 5500 } as unknown as ModuleNode;
    store.setFlowNode(midNode, bridgeFlow);
    store.setFlowNode(pastFarNode, bridgeFlow);

    // Overflow entry must still be readable even though dense.length > farNode offset.
    assert.equal(store.getFlowNode(farNode), overflowFlow);

    // Updating farNode now promotes it into dense and cleans overflow.
    store.getOrCreate(farNode).codeFlowComplexity = 9;
    assert.equal(store.get(farNode)?.codeFlowComplexity, 9);
    assert.equal(store.getFlowNode(farNode), overflowFlow);

    // Context getFlowNode _lastTree cache must invalidate on remove and recover on re-register.
    const context = new AnalyzerNodeInfoContextImpl();
    context.registerStore(root, store);
    assert.equal(context.getFlowNode(root), firstFlow);
    context.remove(root);
    assert.equal(context.getFlowNode(root), undefined);
    context.registerStore(root, store);
    assert.equal(context.getFlowNode(root), firstFlow);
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

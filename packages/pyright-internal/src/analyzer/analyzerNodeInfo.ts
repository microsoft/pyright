/*
 * analyzerNodeInfo.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 * Author: Eric Traut
 *
 * Defines information associated with parse nodes. It contains data
 * collected during the binder phase that can be used for later analysis
 * steps or for language services (e.g. hover information).
 */

import {
    ClassNode,
    ComprehensionNode,
    ExecutionScopeNode,
    FunctionNode,
    IfNode,
    getParserStringAnnotation,
    getParseTreeRoot,
    LambdaNode,
    ModuleNode,
    ParseNode,
    ExpressionNode,
    StringListNode,
    StringNode,
} from '../parser/parseNodes';
import { StringAnnotationInfo } from '../parser/stringAnnotationInfo';
import { AnalyzerFileInfo } from './analyzerFileInfo';
import { FlowFlags, FlowNode } from './codeFlowTypes';
import { Declaration } from './declaration';
import { ImportResult } from './importResult';
import { Scope } from './scope';

export interface DunderAllInfo {
    names: string[];
    stringNodes: StringNode[];
    usesUnsupportedDunderAllForm: boolean;
}

export interface AnalyzerNodeInfo {
    //---------------------------------------------------------------
    // Set as part of import resolution

    // Information about an import; used for import nodes only.
    importInfo?: ImportResult;

    //---------------------------------------------------------------
    // Set by Binder

    // Scope for nodes that introduce scopes: modules, functions,
    // classes, lambdas, and list comprehensions. A scope is used
    // to store symbol names and their associated types and declarations.
    scope?: Scope;

    // Declaration (for functions and classes only).
    declaration?: Declaration;

    // Control flow information for this node.
    flowNode?: FlowNode;

    // Control flow information at the end of this node.
    afterFlowNode?: FlowNode;

    // Set of expressions used within an execution scope (module,
    // function or lambda) that requires code flow analysis.
    codeFlowExpressions?: Set<string>;

    // Number that represents the complexity of a function's code
    // flow graph.
    codeFlowComplexity?: number;

    // Statically evaluated value of an if statement's condition.
    staticConditionValue?: boolean;

    // List of __all__ symbols in the module.
    dunderAllInfo?: DunderAllInfo | undefined;

    // String annotations discovered after parsing, keyed by analyzer owner.
    stringAnnotations?: WeakMap<AnalyzerFileInfo, WeakMap<StringListNode, ExpressionNode>>;
}

export interface AnalyzerNodeInfoReader {
    get(node: ParseNode): AnalyzerNodeInfo | undefined;
    getFileInfo(node: ParseNode): AnalyzerFileInfo | undefined;
    getFlowNode?(node: ParseNode): FlowNode | undefined;
}

interface AnalyzerNodeInfoReaderPropertyProvider {
    readonly analyzerNodeInfoReader: AnalyzerNodeInfoReader;
}

interface AnalyzerNodeInfoReaderMethodProvider {
    getAnalyzerNodeInfoReader(): AnalyzerNodeInfoReader;
}

export function getInfoReader(provider: AnalyzerNodeInfoReaderPropertyProvider): AnalyzerNodeInfoReader;
export function getInfoReader(provider: AnalyzerNodeInfoReaderMethodProvider): AnalyzerNodeInfoReader;
export function getInfoReader(
    provider: AnalyzerNodeInfoReaderPropertyProvider | AnalyzerNodeInfoReaderMethodProvider
): AnalyzerNodeInfoReader {
    if ('analyzerNodeInfoReader' in provider) {
        return provider.analyzerNodeInfoReader;
    }

    return provider.getAnalyzerNodeInfoReader();
}

export interface AnalyzerNodeInfoWriter extends AnalyzerNodeInfoReader {
    getOrCreate(node: ParseNode): AnalyzerNodeInfo;
    setFileInfo(root: ModuleNode, fileInfo: AnalyzerFileInfo): void;
    setFlowNode?(node: ParseNode, flowNode: FlowNode): void;
}

// Most parse nodes only attach a FlowNode. Storing FlowNode directly avoids
// allocating an AnalyzerNodeInfo wrapper object per node; FlowNode always has
// a numeric `flags` property whereas AnalyzerNodeInfo never does.
type StoredNodeInfo = AnalyzerNodeInfo | FlowNode;

function isFlowNode(entry: StoredNodeInfo): entry is FlowNode {
    return (entry as FlowNode).flags !== undefined;
}

// Maximum gap allowed when extending the per-tree dense array. Nodes outside
// this window (e.g. string annotations parsed later with much higher node IDs)
// fall back to the overflow Map so we never allocate sparse arrays.
const maxDenseNodeIdGap = 4096;

interface TreeNodeInfo {
    baseId: number;
    dense: (StoredNodeInfo | undefined)[];
    overflow: Map<number, StoredNodeInfo> | undefined;
}

function getTreeEntry(treeInfo: TreeNodeInfo, id: number): StoredNodeInfo | undefined {
    const offset = id - treeInfo.baseId;
    if (offset >= 0 && offset < treeInfo.dense.length) {
        const entry = treeInfo.dense[offset];
        if (entry !== undefined) {
            return entry;
        }
    }
    return treeInfo.overflow?.get(id);
}

function setTreeEntry(treeInfo: TreeNodeInfo, id: number, entry: StoredNodeInfo): void {
    const offset = id - treeInfo.baseId;
    if (offset >= 0 && offset <= treeInfo.dense.length + maxDenseNodeIdGap) {
        treeInfo.dense[offset] = entry;
        treeInfo.overflow?.delete(id);
    } else {
        (treeInfo.overflow ??= new Map<number, StoredNodeInfo>()).set(id, entry);
    }
}

export class AnalyzerNodeInfoStore implements AnalyzerNodeInfoWriter {
    private readonly _infoByTree = new WeakMap<object, TreeNodeInfo>();
    private readonly _fileInfoByTree = new WeakMap<object, AnalyzerFileInfo>();
    private _lastInfoTree: object | undefined;
    private _lastTreeInfo: TreeNodeInfo | undefined;
    private _lastFileTree: object | undefined;
    private _lastFileInfo: AnalyzerFileInfo | undefined;

    get(node: ParseNode): AnalyzerNodeInfo | undefined {
        const treeInfo = this._getTreeInfo(node.a);
        if (!treeInfo) {
            return undefined;
        }
        const entry = getTreeEntry(treeInfo, node.id);
        return entry && !isFlowNode(entry) ? entry : undefined;
    }

    getFlowNode(node: ParseNode): FlowNode | undefined {
        const treeInfo = this._getTreeInfo(node.a);
        if (!treeInfo) {
            return undefined;
        }
        const entry = getTreeEntry(treeInfo, node.id);
        if (!entry) {
            return undefined;
        }

        return isFlowNode(entry) ? entry : entry.flowNode;
    }

    getFileInfo(node: ParseNode): AnalyzerFileInfo | undefined {
        if (node.a === this._lastFileTree) {
            return this._lastFileInfo;
        }
        const fileInfo = this._fileInfoByTree.get(node.a);
        if (fileInfo !== undefined) {
            this._lastFileTree = node.a;
            this._lastFileInfo = fileInfo;
        }
        return fileInfo;
    }

    getOrCreate(node: ParseNode): AnalyzerNodeInfo {
        const treeInfo = this._getOrCreateTreeInfo(node.a, node.id);
        const existing = getTreeEntry(treeInfo, node.id);
        if (!existing) {
            const info: AnalyzerNodeInfo = {};
            setTreeEntry(treeInfo, node.id, info);
            return info;
        }

        if (isFlowNode(existing)) {
            const info: AnalyzerNodeInfo = { flowNode: existing };
            setTreeEntry(treeInfo, node.id, info);
            return info;
        }

        return existing;
    }

    setFlowNode(node: ParseNode, flowNode: FlowNode): void {
        const treeInfo = this._getOrCreateTreeInfo(node.a, node.id);
        const existing = getTreeEntry(treeInfo, node.id);
        if (!existing || isFlowNode(existing)) {
            setTreeEntry(treeInfo, node.id, flowNode);
        } else {
            existing.flowNode = flowNode;
        }
    }

    setFileInfo(root: ModuleNode, fileInfo: AnalyzerFileInfo): void {
        this._fileInfoByTree.set(root.a, fileInfo);
        this._lastFileTree = root.a;
        this._lastFileInfo = fileInfo;
    }

    private _getTreeInfo(tree: object): TreeNodeInfo | undefined {
        if (tree === this._lastInfoTree) {
            return this._lastTreeInfo;
        }
        const treeInfo = this._infoByTree.get(tree);
        if (treeInfo !== undefined) {
            this._lastInfoTree = tree;
            this._lastTreeInfo = treeInfo;
        }
        return treeInfo;
    }

    private _getOrCreateTreeInfo(tree: object, firstNodeId: number): TreeNodeInfo {
        if (tree === this._lastInfoTree && this._lastTreeInfo !== undefined) {
            return this._lastTreeInfo;
        }
        let treeInfo = this._infoByTree.get(tree);
        if (!treeInfo) {
            treeInfo = { baseId: firstNodeId, dense: [], overflow: undefined };
            this._infoByTree.set(tree, treeInfo);
        }
        this._lastInfoTree = tree;
        this._lastTreeInfo = treeInfo;
        return treeInfo;
    }
}

export interface AnalyzerNodeInfoBindingSession extends AnalyzerNodeInfoWriter {
    readonly root: ModuleNode;
}

export interface AnalyzerNodeInfoContext extends AnalyzerNodeInfoReader {
    getCurrentLayerReader(): AnalyzerNodeInfoReader;
    beginWrite(root: ModuleNode): AnalyzerNodeInfoBindingSession;
    publish(session: AnalyzerNodeInfoBindingSession): AnalyzerNodeInfoStore;
    registerStore(root: ModuleNode, store: AnalyzerNodeInfoStore): void;
    remove(root: ModuleNode): void;
    retainRemovedStore(root: ModuleNode): void;
    enterOverlay(): void;
    // Preserves an overlay-produced store for a tree that survives the overlay.
    promoteToPreviousLayer(root: ModuleNode): void;
    discardOverlay(): void;
    dispose(): void;
}

interface AnalyzerNodeInfoContextLayer {
    readonly stores: WeakMap<object, AnalyzerNodeInfoStore>;
    readonly removedKeys: WeakSet<object>;
}

const _retiredStores = Symbol('retiredAnalyzerNodeInfoStores');

interface RetiredAnalyzerNodeInfoHost {
    [_retiredStores]?: WeakMap<AnalyzerNodeInfoContextImpl, AnalyzerNodeInfoStore>;
}

class AnalyzerNodeInfoBindingSessionImpl implements AnalyzerNodeInfoBindingSession {
    private readonly _store = new AnalyzerNodeInfoStore();
    private _published = false;

    constructor(readonly root: ModuleNode, private readonly _context: AnalyzerNodeInfoContextImpl) {}

    get(node: ParseNode): AnalyzerNodeInfo | undefined {
        if (node.a === this.root.a) {
            return this._store.get(node);
        }

        return this._context.get(node);
    }

    getFlowNode(node: ParseNode): FlowNode | undefined {
        if (node.a === this.root.a) {
            return this._store.getFlowNode(node);
        }

        return this._context.getFlowNode(node);
    }

    getFileInfo(node: ParseNode): AnalyzerFileInfo | undefined {
        if (node.a === this.root.a) {
            return this._store.getFileInfo(node);
        }

        return this._context.getFileInfo(node);
    }

    getOrCreate(node: ParseNode): AnalyzerNodeInfo {
        this._verifyWritable(node);
        return this._store.getOrCreate(node);
    }

    setFlowNode(node: ParseNode, flowNode: FlowNode): void {
        this._verifyWritable(node);
        this._store.setFlowNode(node, flowNode);
    }

    setFileInfo(root: ModuleNode, fileInfo: AnalyzerFileInfo): void {
        this._verifyWritable(root);
        this._store.setFileInfo(root, fileInfo);
    }

    publish(context: AnalyzerNodeInfoContextImpl): AnalyzerNodeInfoStore {
        if (context !== this._context) {
            throw new Error('Cannot publish analyzer information to a different context');
        }

        if (this._published) {
            throw new Error('Analyzer information binding session was already published');
        }

        this._published = true;
        return this._store;
    }

    private _verifyWritable(node: ParseNode) {
        if (this._published) {
            throw new Error('Cannot write analyzer information after publication');
        }

        if (node.a !== this.root.a) {
            throw new Error('Cannot write analyzer information for a foreign parse tree');
        }
    }
}

export class AnalyzerNodeInfoContextImpl implements AnalyzerNodeInfoContext {
    private _layers: AnalyzerNodeInfoContextLayer[] = [this._createLayer()];
    private _disposed = false;
    private _lastTree: object | undefined;
    private _lastStore: AnalyzerNodeInfoStore | undefined;
    private readonly _currentLayerReader: AnalyzerNodeInfoReader = {
        get: (node) => this._getFromCurrentLayer(node),
        getFileInfo: (node) => this._getFileInfoFromCurrentLayer(node),
        getFlowNode: (node) => this._getFlowNodeFromCurrentLayer(node),
    };

    get(node: ParseNode): AnalyzerNodeInfo | undefined {
        if (this._disposed) {
            return undefined;
        }

        // Fast path: no edit-mode overlay is active (the steady-state batch/check
        // case always has just the base layer). Skip the layer-walk loop and the
        // removedKeys tombstone check, but include metadata retained by a parse
        // tree that remains reachable after its source file drops it.
        const layers = this._layers;
        if (layers.length === 1) {
            if (node.a === this._lastTree) {
                return this._lastStore!.get(node);
            }
            const store = layers[0].stores.get(node.a) ?? this._getRetiredStore(node.a);
            if (store) {
                this._lastTree = node.a;
                this._lastStore = store;
                return store.get(node);
            }
            return undefined;
        }

        for (let index = layers.length - 1; index >= 0; index--) {
            const layer = layers[index];
            if (layer.removedKeys.has(node.a)) {
                return this._getRetiredStore(node.a)?.get(node);
            }

            const store = layer.stores.get(node.a);
            if (store) {
                return store.get(node);
            }
        }

        return this._getRetiredStore(node.a)?.get(node);
    }

    getFlowNode(node: ParseNode): FlowNode | undefined {
        if (this._disposed) {
            return undefined;
        }

        const layers = this._layers;
        if (layers.length === 1) {
            if (node.a === this._lastTree) {
                return this._lastStore!.getFlowNode(node);
            }
            const store = layers[0].stores.get(node.a) ?? this._getRetiredStore(node.a);
            if (store) {
                this._lastTree = node.a;
                this._lastStore = store;
                return store.getFlowNode(node);
            }
            return undefined;
        }

        for (let index = layers.length - 1; index >= 0; index--) {
            const layer = layers[index];
            if (layer.removedKeys.has(node.a)) {
                return this._getRetiredStore(node.a)?.getFlowNode(node);
            }

            const store = layer.stores.get(node.a);
            if (store) {
                return store.getFlowNode(node);
            }
        }

        return this._getRetiredStore(node.a)?.getFlowNode(node);
    }

    getFileInfo(node: ParseNode): AnalyzerFileInfo | undefined {
        if (this._disposed) {
            return undefined;
        }

        const layers = this._layers;
        if (layers.length === 1) {
            if (node.a === this._lastTree) {
                return this._lastStore!.getFileInfo(node);
            }
            const store = layers[0].stores.get(node.a) ?? this._getRetiredStore(node.a);
            if (store) {
                this._lastTree = node.a;
                this._lastStore = store;
                return store.getFileInfo(node);
            }
            return undefined;
        }

        for (let index = layers.length - 1; index >= 0; index--) {
            const layer = layers[index];
            if (layer.removedKeys.has(node.a)) {
                return this._getRetiredStore(node.a)?.getFileInfo(node);
            }

            const store = layer.stores.get(node.a);
            if (store) {
                return store.getFileInfo(node);
            }
        }

        return this._getRetiredStore(node.a)?.getFileInfo(node);
    }

    getCurrentLayerReader(): AnalyzerNodeInfoReader {
        return this._currentLayerReader;
    }

    beginWrite(root: ModuleNode): AnalyzerNodeInfoBindingSession {
        this._throwIfDisposed();
        return new AnalyzerNodeInfoBindingSessionImpl(root, this);
    }

    publish(session: AnalyzerNodeInfoBindingSession): AnalyzerNodeInfoStore {
        this._throwIfDisposed();
        if (!(session instanceof AnalyzerNodeInfoBindingSessionImpl)) {
            throw new Error('Cannot publish an analyzer information binding session from a different implementation');
        }

        const store = session.publish(this);
        this.registerStore(session.root, store);
        return store;
    }

    registerStore(root: ModuleNode, store: AnalyzerNodeInfoStore): void {
        this._throwIfDisposed();
        if (this._lastTree === root.a) {
            this._lastTree = undefined;
            this._lastStore = undefined;
        }
        const layer = this._layers[this._layers.length - 1];
        layer.removedKeys.delete(root.a);
        layer.stores.set(root.a, store);
        this._deleteRetiredStore(root.a);
    }

    remove(root: ModuleNode): void {
        this._throwIfDisposed();
        if (this._lastTree === root.a) {
            this._lastTree = undefined;
            this._lastStore = undefined;
        }
        const layer = this._layers[this._layers.length - 1];
        layer.stores.delete(root.a);
        layer.removedKeys.add(root.a);
        this._deleteRetiredStore(root.a);
    }

    retainRemovedStore(root: ModuleNode): void {
        this._throwIfDisposed();
        if (this._lastTree === root.a) {
            this._lastTree = undefined;
            this._lastStore = undefined;
        }
        const layer = this._layers[this._layers.length - 1];
        const store = layer.stores.get(root.a);
        if (store) {
            const host = root.a as RetiredAnalyzerNodeInfoHost;
            host[_retiredStores] ??= new WeakMap<AnalyzerNodeInfoContextImpl, AnalyzerNodeInfoStore>();
            host[_retiredStores].set(this, store);
        }
        layer.stores.delete(root.a);
        layer.removedKeys.add(root.a);
    }

    enterOverlay(): void {
        this._throwIfDisposed();
        this._lastTree = undefined;
        this._lastStore = undefined;
        this._layers.push(this._createLayer());
    }

    promoteToPreviousLayer(root: ModuleNode): void {
        this._throwIfDisposed();
        if (this._layers.length < 2) {
            return;
        }

        if (this._lastTree === root.a) {
            this._lastTree = undefined;
            this._lastStore = undefined;
        }

        const top = this._layers[this._layers.length - 1];
        const store = top.stores.get(root.a);
        if (!store) {
            return;
        }

        const previous = this._layers[this._layers.length - 2];
        previous.removedKeys.delete(root.a);
        previous.stores.set(root.a, store);
        top.stores.delete(root.a);
    }

    discardOverlay(): void {
        this._throwIfDisposed();
        if (this._layers.length === 1) {
            throw new Error('Cannot discard the base analyzer information context layer');
        }

        this._lastTree = undefined;
        this._lastStore = undefined;
        this._layers.pop();
    }

    dispose(): void {
        this._layers = [];
        this._lastTree = undefined;
        this._lastStore = undefined;
        this._disposed = true;
    }

    private _createLayer(): AnalyzerNodeInfoContextLayer {
        return {
            stores: new WeakMap<object, AnalyzerNodeInfoStore>(),
            removedKeys: new WeakSet<object>(),
        };
    }

    private _getRetiredStore(key: object) {
        return (key as RetiredAnalyzerNodeInfoHost)[_retiredStores]?.get(this);
    }

    private _deleteRetiredStore(key: object) {
        (key as RetiredAnalyzerNodeInfoHost)[_retiredStores]?.delete(this);
    }

    private _getFromCurrentLayer(node: ParseNode): AnalyzerNodeInfo | undefined {
        if (this._disposed) {
            return undefined;
        }

        const layer = this._layers[this._layers.length - 1];
        if (layer.removedKeys.has(node.a)) {
            return undefined;
        }

        return layer.stores.get(node.a)?.get(node);
    }

    private _getFlowNodeFromCurrentLayer(node: ParseNode): FlowNode | undefined {
        if (this._disposed) {
            return undefined;
        }

        const layer = this._layers[this._layers.length - 1];
        if (layer.removedKeys.has(node.a)) {
            return undefined;
        }

        return layer.stores.get(node.a)?.getFlowNode(node);
    }

    private _getFileInfoFromCurrentLayer(node: ParseNode): AnalyzerFileInfo | undefined {
        if (this._disposed) {
            return undefined;
        }

        const layer = this._layers[this._layers.length - 1];
        if (layer.removedKeys.has(node.a)) {
            return undefined;
        }

        return layer.stores.get(node.a)?.getFileInfo(node);
    }

    private _throwIfDisposed() {
        if (this._disposed) {
            throw new Error('Analyzer node information context is disposed');
        }
    }
}

export type ScopedNode = ModuleNode | ClassNode | FunctionNode | LambdaNode | ComprehensionNode;

export class AnalyzerNodeInfoAccessor implements AnalyzerNodeInfoReader {
    constructor(private readonly _reader: AnalyzerNodeInfoReader, private readonly _writer?: AnalyzerNodeInfoWriter) {}

    get(node: ParseNode) {
        return this._reader.get(node);
    }

    getImportInfo(node: ParseNode) {
        return getImportInfo(node, this._reader);
    }

    setImportInfo(node: ParseNode, importInfo: ImportResult) {
        this._write((writer) => setImportInfo(node, importInfo, writer));
    }

    getScope(node: ParseNode) {
        return getScope(node, this._reader);
    }

    setScope(node: ParseNode, scope: Scope) {
        this._write((writer) => setScope(node, scope, writer));
    }

    getDeclaration(node: ParseNode) {
        return getDeclaration(node, this._reader);
    }

    setDeclaration(node: ParseNode, declaration: Declaration) {
        this._write((writer) => setDeclaration(node, declaration, writer));
    }

    getStaticConditionValue(node: IfNode) {
        return getStaticConditionValue(node, this._reader);
    }

    setStaticConditionValue(node: IfNode, value: boolean | undefined) {
        this._write((writer) => setStaticConditionValue(node, value, writer));
    }

    getFlowNode(node: ParseNode) {
        return getFlowNode(node, this._reader);
    }

    setFlowNode(node: ParseNode, flowNode: FlowNode) {
        this._write((writer) => setFlowNode(node, flowNode, writer));
    }

    getAfterFlowNode(node: ParseNode) {
        return getAfterFlowNode(node, this._reader);
    }

    setAfterFlowNode(node: ParseNode, flowNode: FlowNode) {
        this._write((writer) => setAfterFlowNode(node, flowNode, writer));
    }

    getFileInfoIfAvailable(node: ParseNode) {
        return getFileInfoIfAvailable(node, this._reader);
    }

    getFileInfo(node: ParseNode) {
        return getFileInfo(node, this._reader);
    }

    setFileInfo(node: ModuleNode, fileInfo: AnalyzerFileInfo) {
        this._write((writer) => setFileInfo(node, fileInfo, writer));
    }

    getCodeFlowExpressions(node: ExecutionScopeNode) {
        return getCodeFlowExpressions(node, this._reader);
    }

    setCodeFlowExpressions(node: ExecutionScopeNode, expressions: Set<string>) {
        this._write((writer) => setCodeFlowExpressions(node, expressions, writer));
    }

    getCodeFlowComplexity(node: ExecutionScopeNode) {
        return getCodeFlowComplexity(node, this._reader);
    }

    setCodeFlowComplexity(node: ExecutionScopeNode, complexity: number) {
        this._write((writer) => setCodeFlowComplexity(node, complexity, writer));
    }

    getDunderAllInfo(node: ModuleNode) {
        return getDunderAllInfo(node, this._reader);
    }

    setDunderAllInfo(node: ModuleNode, names: DunderAllInfo | undefined) {
        this._write((writer) => setDunderAllInfo(node, names, writer));
    }

    getStringAnnotation(node: StringListNode) {
        return getStringAnnotation(node, this._reader);
    }

    setStringAnnotation(node: StringListNode, annotation: ExpressionNode, nestedAnnotations: StringAnnotationInfo) {
        setStringAnnotation(node, annotation, nestedAnnotations, this._reader);
    }

    isCodeUnreachable(node: ParseNode) {
        return isCodeUnreachable(node, this._reader);
    }

    private _getWriter() {
        if (!this._writer) {
            throw new Error('Analyzer node information accessor is read-only');
        }

        return this._writer;
    }

    private _write(callback: (writer: AnalyzerNodeInfoWriter) => void) {
        callback(this._getWriter());
    }
}

export function createAnalyzerNodeInfoAccessor(reader: AnalyzerNodeInfoReader, writer?: AnalyzerNodeInfoWriter) {
    return new AnalyzerNodeInfoAccessor(reader, writer);
}

export function getImportInfo(node: ParseNode, reader: AnalyzerNodeInfoReader): ImportResult | undefined {
    const info = reader.get(node);
    return info?.importInfo;
}

export function setImportInfo(node: ParseNode, importInfo: ImportResult, writer: AnalyzerNodeInfoWriter) {
    const info = writer.getOrCreate(node);
    info.importInfo = importInfo;
}

export function getScope(node: ParseNode, reader: AnalyzerNodeInfoReader): Scope | undefined {
    const info = reader.get(node);
    return info?.scope;
}

export function setScope(node: ParseNode, scope: Scope, writer: AnalyzerNodeInfoWriter) {
    const info = writer.getOrCreate(node);
    info.scope = scope;
}

export function getDeclaration(node: ParseNode, reader: AnalyzerNodeInfoReader): Declaration | undefined {
    const info = reader.get(node);
    return info?.declaration;
}

export function setDeclaration(node: ParseNode, decl: Declaration, writer: AnalyzerNodeInfoWriter) {
    const info = writer.getOrCreate(node);
    info.declaration = decl;
}

export function getStaticConditionValue(node: IfNode, reader: AnalyzerNodeInfoReader): boolean | undefined {
    const info = reader.get(node);
    return info?.staticConditionValue;
}

export function setStaticConditionValue(node: IfNode, value: boolean | undefined, writer: AnalyzerNodeInfoWriter) {
    const info = writer.getOrCreate(node);
    info.staticConditionValue = value;
}

export function getFlowNode(node: ParseNode, reader: AnalyzerNodeInfoReader): FlowNode | undefined {
    if (reader.getFlowNode) {
        return reader.getFlowNode(node);
    }

    const info = reader.get(node);
    return info?.flowNode;
}

export function setFlowNode(node: ParseNode, flowNode: FlowNode, writer: AnalyzerNodeInfoWriter) {
    if (writer.setFlowNode) {
        writer.setFlowNode(node, flowNode);
        return;
    }

    const info = writer.getOrCreate(node);
    info.flowNode = flowNode;
}

export function getAfterFlowNode(node: ParseNode, reader: AnalyzerNodeInfoReader): FlowNode | undefined {
    const info = reader.get(node);
    return info?.afterFlowNode;
}

export function setAfterFlowNode(node: ParseNode, flowNode: FlowNode, writer: AnalyzerNodeInfoWriter) {
    const info = writer.getOrCreate(node);
    info.afterFlowNode = flowNode;
}

export function getStringAnnotation(node: StringListNode, reader: AnalyzerNodeInfoReader): ExpressionNode | undefined {
    // Precedence and tier asymmetry (do not reorder):
    //   Tier 1 - parser-derived quoted annotations (e.g. `x: "Data"`) are established by the
    //            grammar during parsing. They are owner-independent and live on the shared parse
    //            tree's owner key, so they are visible to every Program that reuses the tree.
    //   Tier 2 - semantically-discovered annotations (e.g. `cast("Data", v)`, alias-dependent
    //            forward refs) are owner-specific and stored per-`fileInfo` under the root node.
    // Parser annotations always win: an ordinary string is only consulted against the tier-2
    // store when no tier-1 annotation exists. Merging or reordering these lookups would break
    // cross-owner isolation (two Programs sharing a root could see each other's semantic results).
    const parserAnnotation = getParserStringAnnotation(node);
    if (parserAnnotation) {
        return parserAnnotation;
    }

    const root = getParseTreeRoot(node);
    if (!root) {
        return undefined;
    }

    const fileInfo = getAnalyzerFileInfoIdentity(reader.getFileInfo(node));
    return fileInfo ? reader.get(root)?.stringAnnotations?.get(fileInfo)?.get(node) : undefined;
}

export function setStringAnnotation(
    node: StringListNode,
    annotation: ExpressionNode,
    nestedAnnotations: StringAnnotationInfo,
    reader: AnalyzerNodeInfoReader
) {
    const root = getParseTreeRoot(node);
    const fileInfo = getAnalyzerFileInfoIdentity(reader.getFileInfo(node));
    const rootInfo = root ? reader.get(root) : undefined;
    if (!root || !fileInfo || !rootInfo) {
        throw new Error('String annotations require a bound parse tree');
    }

    rootInfo.stringAnnotations ??= new WeakMap();
    let ownerAnnotations = rootInfo.stringAnnotations.get(fileInfo);
    if (!ownerAnnotations) {
        ownerAnnotations = new WeakMap();
        rootInfo.stringAnnotations.set(fileInfo, ownerAnnotations);
    }

    ownerAnnotations.set(node, annotation);
    nestedAnnotations.forEach((nestedAnnotation, nestedNode) => {
        ownerAnnotations.set(nestedNode, nestedAnnotation);
    });
}

function getAnalyzerFileInfoIdentity(fileInfo: AnalyzerFileInfo | undefined): AnalyzerFileInfo | undefined {
    return fileInfo
        ? ((fileInfo as any)[globalThis.Symbol.for('pyright.analyzerFileInfo.identity')] as
              | AnalyzerFileInfo
              | undefined) ?? fileInfo
        : undefined;
}

export function getFileInfoIfAvailable(node: ParseNode, reader: AnalyzerNodeInfoReader): AnalyzerFileInfo | undefined {
    return reader.getFileInfo(node);
}

export function getFileInfo(node: ParseNode, reader: AnalyzerNodeInfoReader): AnalyzerFileInfo {
    return getFileInfoIfAvailable(node, reader)!;
}

export function setFileInfo(node: ModuleNode, fileInfo: AnalyzerFileInfo, writer: AnalyzerNodeInfoWriter) {
    writer.setFileInfo(node, fileInfo);
}

export function getCodeFlowExpressions(
    node: ExecutionScopeNode,
    reader: AnalyzerNodeInfoReader
): Set<string> | undefined {
    const info = reader.get(node);
    return info?.codeFlowExpressions;
}

export function setCodeFlowExpressions(
    node: ExecutionScopeNode,
    expressions: Set<string>,
    writer: AnalyzerNodeInfoWriter
) {
    const info = writer.getOrCreate(node);
    info.codeFlowExpressions = expressions;
}

export function getCodeFlowComplexity(node: ExecutionScopeNode, reader: AnalyzerNodeInfoReader) {
    const info = reader.get(node);
    return info?.codeFlowComplexity ?? 0;
}

export function setCodeFlowComplexity(node: ExecutionScopeNode, complexity: number, writer: AnalyzerNodeInfoWriter) {
    const info = writer.getOrCreate(node);
    info.codeFlowComplexity = complexity;
}

export function getDunderAllInfo(node: ModuleNode, reader: AnalyzerNodeInfoReader): DunderAllInfo | undefined {
    const info = reader.get(node);
    return info?.dunderAllInfo;
}

export function setDunderAllInfo(node: ModuleNode, names: DunderAllInfo | undefined, writer: AnalyzerNodeInfoWriter) {
    const info = writer.getOrCreate(node);
    info.dunderAllInfo = names;
}

export function isCodeUnreachable(node: ParseNode, reader: AnalyzerNodeInfoReader): boolean {
    let curNode: ParseNode | undefined = node;

    // Walk up the parse tree until we find a node with
    // an associated flow node.
    while (curNode) {
        const flowNode = getFlowNode(curNode, reader);
        if (flowNode) {
            return (flowNode.flags & (FlowFlags.UnreachableStaticCondition | FlowFlags.UnreachableStructural)) !== 0;
        }
        curNode = curNode.parent;
    }

    return false;
}

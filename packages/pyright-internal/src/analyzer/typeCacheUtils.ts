/*
 * typeCacheUtils.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 * Author: Eric Traut
 *
 * Utilities for managing type caches.
 */

import { assert } from '../common/debug';
import { ParseNode } from '../parser/parseNodes';
import * as ParseTreeUtils from './parseTreeUtils';
import { isTypeSame, Type } from './types';

// Interface compatible with Map<number, V> for integer node-ID caches.
export interface NodeIdMap<V> {
    readonly size: number;
    has(id: number): boolean;
    get(id: number): V | undefined;
    set(id: number, value: V): this;
    delete(id: number): boolean;
}

// Two-level packed chunked array keyed by sequential ParseNode.id values.
// Avoids V8 OrderedHashMap hashing/rehashing on hot typeCache reads and writes
// while preserving O(1) lookup, size tracking, and full GC on replacement.
export class NodeIdCache<V> implements NodeIdMap<V> {
    private _chunks: ((V | undefined)[] | undefined)[] = [];
    private _size = 0;

    get size(): number {
        return this._size;
    }

    has(id: number): boolean {
        const chunk = this._chunks[id >>> 10];
        return chunk !== undefined && chunk[id & 1023] !== undefined;
    }

    get(id: number): V | undefined {
        const chunk = this._chunks[id >>> 10];
        return chunk !== undefined ? chunk[id & 1023] : undefined;
    }

    set(id: number, value: V): this {
        const chunkIdx = id >>> 10;
        let chunk = this._chunks[chunkIdx];
        if (chunk === undefined) {
            while (this._chunks.length <= chunkIdx) {
                this._chunks.push(undefined);
            }
            chunk = new Array<V | undefined>(1024).fill(undefined);
            this._chunks[chunkIdx] = chunk;
        }
        const offset = id & 1023;
        if (chunk[offset] === undefined) {
            this._size++;
        }
        chunk[offset] = value;
        return this;
    }

    delete(id: number): boolean {
        const chunk = this._chunks[id >>> 10];
        if (chunk === undefined) {
            return false;
        }
        const offset = id & 1023;
        if (chunk[offset] === undefined) {
            return false;
        }
        chunk[offset] = undefined;
        this._size--;
        return true;
    }
}

// Define an interface to track speculative entries that need to
// be cleaned up when they go out of scope.
interface SpeculativeEntry {
    cache: NodeIdMap<any>;
    id: number;
}

interface SpeculativeContext {
    speculativeRootNode: ParseNode;
    entriesToUndo: SpeculativeEntry[];
    dependentType: Type | undefined;
    allowDiagnostics?: boolean;
}

interface DependentType {
    speculativeRootNode: ParseNode;
    dependentType: Type;
}

export interface TypeResult {
    type: Type;
    isIncomplete?: boolean;
}

export interface ContextualTypeCacheEntry {
    expectedType: Type | undefined;
}

export interface SpeculativeTypeEntry extends ContextualTypeCacheEntry {
    typeResult: TypeResult;
    incompleteGenerationCount: number;
    dependentTypes?: DependentType[];
}

export interface SpeculativeModeOptions {
    // If specified, the type cached speculative result depends on
    // this dependent type.
    dependentType?: Type;

    // Normally, diagnostics are suppressed for nodes under
    // a speculative root, but this can be overridden by specifying
    // this option.
    allowDiagnostics?: boolean;
}

const maxContextualTypeCacheEntriesPerNode = 8;

export function contextualTypeCacheEntryMatches(
    entry: ContextualTypeCacheEntry,
    expectedType: Type | undefined
): boolean {
    if (entry.expectedType === expectedType) {
        return true;
    }

    return expectedType ? !!entry.expectedType && isTypeSame(expectedType, entry.expectedType) : false;
}

export function findContextualTypeCacheEntry<T extends ContextualTypeCacheEntry>(
    cacheEntries: readonly T[] | undefined,
    expectedType: Type | undefined
): T | undefined {
    if (!cacheEntries) {
        return undefined;
    }

    // Contextual entries are appended when added or replaced, so check the newest entries first.
    // The same expected type object is normally reused, which avoids structural type
    // comparison on the common path.
    for (let i = cacheEntries.length - 1; i >= 0; i--) {
        if (cacheEntries[i].expectedType === expectedType) {
            return cacheEntries[i];
        }
    }

    if (!expectedType) {
        return undefined;
    }

    for (let i = cacheEntries.length - 1; i >= 0; i--) {
        const entryExpectedType = cacheEntries[i].expectedType;
        if (entryExpectedType && isTypeSame(expectedType, entryExpectedType)) {
            return cacheEntries[i];
        }
    }

    return undefined;
}

export function addContextualTypeCacheEntry<T extends ContextualTypeCacheEntry>(
    cacheEntries: readonly T[],
    newEntry: T,
    isEntryValid?: (entry: T) => boolean
): T[] {
    let newCacheEntries = cacheEntries.filter(
        (entry) =>
            (!isEntryValid || isEntryValid(entry)) && !contextualTypeCacheEntryMatches(entry, newEntry.expectedType)
    );

    newCacheEntries.push(newEntry);
    if (newCacheEntries.length > maxContextualTypeCacheEntriesPerNode) {
        newCacheEntries = newCacheEntries.slice(newCacheEntries.length - maxContextualTypeCacheEntriesPerNode);
    }

    return newCacheEntries;
}

// Isolate exactly these node IDs for a synchronous operation. Restore entry presence
// and values on exit unless successful results are retained; unrelated writes survive.
export function useNodeCacheIsolation<T, V>(
    cache: NodeIdMap<V>,
    nodeIds: ReadonlySet<number>,
    callback: () => T,
    retain = false
): T {
    const saved = new Map<number, V>();
    nodeIds.forEach((id) => {
        if (cache.has(id)) {
            saved.set(id, cache.get(id)!);
        }
        cache.delete(id);
    });
    let completed = false;
    try {
        const result = callback();
        completed = true;
        return result;
    } finally {
        if (!retain || !completed) {
            nodeIds.forEach((id) => cache.delete(id));
            saved.forEach((value, id) => cache.set(id, value));
        }
    }
}

// This class maintains a stack of "speculative type contexts". When
// a context is popped off the stack, all of the speculative type cache
// entries that were created within that context are removed from the
// corresponding type caches because they are no longer valid.
// The tracker also also contains a map of "speculative types" that are
// contextually evaluated based on an "expected type" and potentially
// one or more "dependent types". The "expected type" applies in cases
// where the speculative root node is being evaluated with bidirectional
// type inference. Dependent types apply in cases where the type of
// many subnodes depends on the expected type of a parent node, as in the
// case of lambda type inference.
export class SpeculativeTypeTracker {
    private _speculativeContextStack: SpeculativeContext[] = [];
    private _speculativeTypeCache = new Map<number, SpeculativeTypeEntry[]>();
    private _activeDependentTypes: DependentType[] = [];

    useSpeculativeTypeCacheIsolation<T>(callback: () => T): T {
        const prevCache = this._speculativeTypeCache;
        this._speculativeTypeCache = new Map<number, SpeculativeTypeEntry[]>();
        try {
            return callback();
        } finally {
            this._speculativeTypeCache = prevCache;
        }
    }

    evictCacheEntries(nodeIds: ReadonlySet<number>) {
        assert(this._speculativeContextStack.length === 0);
        nodeIds.forEach((id) => this._speculativeTypeCache.delete(id));
    }

    clearCache() {
        this._speculativeContextStack = [];
        this._speculativeTypeCache.clear();
        this._activeDependentTypes = [];
    }

    canUseNodeCacheIsolation(root: ParseNode) {
        return this._speculativeContextStack.every(
            (context) =>
                !ParseTreeUtils.isNodeContainedWithin(root, context.speculativeRootNode) &&
                !ParseTreeUtils.isNodeContainedWithin(context.speculativeRootNode, root)
        );
    }

    useNodeCacheIsolation<T>(nodeIds: ReadonlySet<number>, callback: () => T, root?: ParseNode): T {
        assert(root ? this.canUseNodeCacheIsolation(root) : this._speculativeContextStack.length === 0);
        return useNodeCacheIsolation(this._speculativeTypeCache, nodeIds, callback);
    }

    enterSpeculativeContext(speculativeRootNode: ParseNode, options?: SpeculativeModeOptions) {
        this._speculativeContextStack.push({
            speculativeRootNode,
            entriesToUndo: [],
            dependentType: options?.dependentType,
            allowDiagnostics: options?.allowDiagnostics,
        });

        // Retain a list of active dependent types. This information is already
        // contained within the speculative context stack, but we retain a copy
        // in this alternate form for performance reasons.
        if (options?.dependentType) {
            this._activeDependentTypes.push({
                speculativeRootNode,
                dependentType: options.dependentType,
            });
        }
    }

    leaveSpeculativeContext() {
        assert(this._speculativeContextStack.length > 0);
        const context = this._speculativeContextStack.pop();

        if (context?.dependentType) {
            assert(this._activeDependentTypes.length > 0);
            this._activeDependentTypes.pop();
        }

        // Delete all of the speculative type cache entries
        // that were tracked in this context.
        context!.entriesToUndo.forEach((entry) => {
            entry.cache.delete(entry.id);
        });
    }

    isSpeculative(node: ParseNode | undefined, ignoreIfDiagnosticsAllowed = false) {
        if (this._speculativeContextStack.length === 0) {
            return false;
        }

        if (!node) {
            return true;
        }

        for (let i = this._speculativeContextStack.length - 1; i >= 0; i--) {
            const stackEntry = this._speculativeContextStack[i];
            if (ParseTreeUtils.isNodeContainedWithin(node, stackEntry.speculativeRootNode)) {
                if (!ignoreIfDiagnosticsAllowed || !stackEntry.allowDiagnostics) {
                    return true;
                }
            }
        }

        return false;
    }

    trackEntry(cache: NodeIdMap<any>, id: number) {
        const stackSize = this._speculativeContextStack.length;
        if (stackSize > 0) {
            this._speculativeContextStack[stackSize - 1].entriesToUndo.push({
                cache,
                id,
            });
        }
    }

    // Temporarily disables speculative mode, clearing the stack
    // of speculative contexts. It returns the stack so the caller
    // can later restore it by calling enableSpeculativeMode.
    disableSpeculativeMode() {
        const stack = this._speculativeContextStack;
        this._speculativeContextStack = [];
        return stack;
    }

    enableSpeculativeMode(stack: SpeculativeContext[]) {
        assert(this._speculativeContextStack.length === 0);
        this._speculativeContextStack = stack;
    }

    addSpeculativeType(
        node: ParseNode,
        typeResult: TypeResult,
        incompleteGenerationCount: number,
        expectedType: Type | undefined
    ) {
        assert(this._speculativeContextStack.length > 0);

        const newEntry: SpeculativeTypeEntry = {
            typeResult,
            expectedType,
            incompleteGenerationCount,
        };

        if (this._activeDependentTypes.length > 0) {
            newEntry.dependentTypes = Array.from(this._activeDependentTypes);
        }

        const cacheEntries = addContextualTypeCacheEntry(
            this._speculativeTypeCache.get(node.id) ?? [],
            newEntry,
            (entry) => !entry.typeResult.isIncomplete || entry.incompleteGenerationCount === incompleteGenerationCount
        );
        this._speculativeTypeCache.set(node.id, cacheEntries);
    }

    getSpeculativeType(node: ParseNode, expectedType: Type | undefined): SpeculativeTypeEntry | undefined {
        const stackLen = this._speculativeContextStack.length;
        if (stackLen === 0) {
            return undefined;
        }

        const entries = this._speculativeTypeCache.get(node.id);
        if (!entries) {
            return undefined;
        }

        let isContained = false;
        for (let i = 0; i < stackLen; i++) {
            if (ParseTreeUtils.isNodeContainedWithin(node, this._speculativeContextStack[i].speculativeRootNode)) {
                isContained = true;
                break;
            }
        }
        if (!isContained) {
            return undefined;
        }

        for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            if (contextualTypeCacheEntryMatches(entry, expectedType) && this._dependentTypesMatch(entry)) {
                return entry;
            }
        }

        return undefined;
    }

    // Determines whether a cache entry matches the current set of
    // active dependent types. If not, the cache entry can't be used
    // in the current context.
    private _dependentTypesMatch(entry: SpeculativeTypeEntry): boolean {
        const activeLen = this._activeDependentTypes.length;
        const cachedDependentTypes = entry.dependentTypes;
        if (!cachedDependentTypes || cachedDependentTypes.length === 0) {
            return activeLen === 0;
        }

        if (cachedDependentTypes.length !== activeLen) {
            return false;
        }

        for (let i = 0; i < activeLen; i++) {
            const cachedDepType = cachedDependentTypes[i];
            const activeDepType = this._activeDependentTypes[i];
            if (cachedDepType.speculativeRootNode !== activeDepType.speculativeRootNode) {
                return false;
            }

            if (!isTypeSame(cachedDepType.dependentType, activeDepType.dependentType)) {
                return false;
            }
        }

        return true;
    }
}

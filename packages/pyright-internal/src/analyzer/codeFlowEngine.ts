/*
 * codeFlowEngine.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 * Author: Eric Traut
 *
 * Code that traverses the code flow graph to determine the (narrowed)
 * type of a variable or expression or the reachability of a statement.
 *
 * This is largely based on the code flow engine in the
 * TypeScript compiler.
 */

import { ConsoleInterface } from '../common/console';
import { assert, fail } from '../common/debug';
import { convertOffsetToPosition } from '../common/positionUtils';
import { ArgCategory, ExpressionNode, IndexNode, ParseNode, ParseNodeType } from '../parser/parseNodes';
import { OperatorType } from '../parser/tokenizerTypes';
import { AnalyzerNodeInfoAccessor } from './analyzerNodeInfo';
import {
    CodeFlowReferenceExpressionNode,
    createKeyForReference,
    createKeysForReferenceSubexpressions,
    FlowAssignment,
    FlowBranchLabel,
    FlowCall,
    FlowCondition,
    FlowExhaustedMatch,
    FlowFlags,
    FlowLabel,
    FlowNarrowForPattern,
    FlowNode,
    FlowPostContextManagerLabel,
    FlowPostFinally,
    FlowPreFinallyGate,
    FlowVariableAnnotation,
    FlowWildcardImport,
    isCodeFlowSupportedForReference,
} from './codeFlowTypes';
import { formatControlFlowGraph } from './codeFlowUtils';
import { getBoundCallMethod, getBoundNewMethod } from './constructors';
import { DeclarationType } from './declaration';
import {
    getEvaluationScopeNode,
    getTypedDictKeyDeletionCall,
    isImplicitRevealTypeName,
    isMatchingExpression,
    isPartialMatchingExpression,
    printExpression,
} from './parseTreeUtils';
import { getPatternSubtypeNarrowingCallback } from './patternMatching';
import { SpeculativeTypeTracker } from './typeCacheUtils';
import { narrowForKeyAssignment, narrowForKeyDeletion } from './typedDicts';
import { EvalFlags, Reachability, TypeEvaluator, TypeResult } from './typeEvaluatorTypes';
import { applyTypeNarrowingCallback, getTypeNarrowingCallback } from './typeGuards';
import {
    ClassDetailsShared,
    ClassType,
    combineTypes,
    FunctionType,
    isAnyOrUnknown,
    isClass,
    isClassInstance,
    isFunction,
    isFunctionOrOverloaded,
    isInstantiableClass,
    isNever,
    isOverloaded,
    isParamSpec,
    isTypeSame,
    isTypeVar,
    isTypeVarTuple,
    isUnion,
    maxTypeRecursionCount,
    NeverType,
    OverloadedType,
    Type,
    TypeVarType,
    UnboundType,
    UnknownType,
} from './types';
import {
    applySolvedTypeVars,
    buildSolution,
    cleanIncompleteUnknown,
    derivesFromStdlibClass,
    doForEachSubtype,
    isIncompleteUnknown,
    isTypeAliasPlaceholder,
    mapSubtypes,
} from './typeUtils';

export interface FlowNodeTypeResult {
    type: Type | undefined;
    isIncomplete: boolean;
    generationCount: number | undefined;
    incompleteSubtypes: IncompleteSubtypeInfo[] | undefined;
}

export namespace FlowNodeTypeResult {
    export function create(
        type: Type | undefined,
        isIncomplete: boolean,
        generationCount?: number,
        incompleteSubtypes?: IncompleteSubtypeInfo[]
    ): FlowNodeTypeResult {
        return {
            type,
            isIncomplete,
            generationCount,
            incompleteSubtypes,
        };
    }
}

export interface FlowNodeTypeOptions {
    targetSymbolId?: number;
    typeAtStart?: TypeResult;
    skipConditionalNarrowing?: boolean;
}

export interface CodeFlowAnalyzer {
    getTypeFromCodeFlow: (
        flowNode: FlowNode,
        reference: CodeFlowReferenceExpressionNode | undefined,
        options?: FlowNodeTypeOptions,
        precomputedReferenceKey?: string
    ) => FlowNodeTypeResult;
}

export interface CodeFlowEngine {
    createCodeFlowAnalyzer: () => CodeFlowAnalyzer;
    getFlowNodeReachability: (flowNode: FlowNode, sourceFlowNode?: FlowNode, ignoreNoReturn?: boolean) => Reachability;
    narrowConstrainedTypeVar: (flowNode: FlowNode, typeVar: TypeVarType) => Type | undefined;
    isKeyPresentInTypedDict: (node: IndexNode) => boolean;
    printControlFlowGraph: (
        flowNode: FlowNode,
        reference: CodeFlowReferenceExpressionNode | undefined,
        callName: string,
        logger: ConsoleInterface
    ) => void;
    clearCache: () => void;
}

export interface IncompleteSubtypeInfo {
    type: Type;
    isIncomplete: boolean;
    isPending: boolean;
    evaluationCount: number;
}

export interface IncompleteType {
    isIncompleteType?: true;

    // Type computed so far
    type: Type | undefined;

    // Array of incomplete subtypes that have been computed so far
    // (used for loops)
    incompleteSubtypes: IncompleteSubtypeInfo[];

    // Tracks whether something has changed since this cache entry
    // was written that might change the incomplete type; if this
    // doesn't match the global "incomplete generation count", this
    // cached value is stale
    generationCount: number;

    // Indicates that the cache entry represents a sentinel
    // value used to detect and prevent recursion.
    isRecursionSentinel?: boolean;
}

// Define a user type guard function for IncompleteType.
export function isIncompleteType(cachedType: CachedType): cachedType is IncompleteType {
    return !!(cachedType as IncompleteType).isIncompleteType;
}

export type CachedType = Type | IncompleteType;

interface CodeFlowTypeCache {
    cache: Map<number, CachedType | undefined>;
    pendingNodes: Set<number> | undefined;
    closedFinallyGateNodes: Set<number> | undefined;
    // Monotonic per reference; avoids scanning ordinary flow results for this proof.
    mayHaveExactStringFlow: boolean;
}

class CodeFlowAnalyzerImpl implements CodeFlowAnalyzer {
    private _flowNodeTypeCacheSet: Map<string, CodeFlowTypeCache> | undefined;

    constructor(
        private readonly _getTypeFromCodeFlow: (
            flowNodeTypeCacheSet: Map<string, CodeFlowTypeCache>,
            flowNode: FlowNode,
            reference: CodeFlowReferenceExpressionNode | undefined,
            options?: FlowNodeTypeOptions,
            precomputedReferenceKey?: string
        ) => FlowNodeTypeResult
    ) {}

    getTypeFromCodeFlow(
        flowNode: FlowNode,
        reference: CodeFlowReferenceExpressionNode | undefined,
        options?: FlowNodeTypeOptions,
        precomputedReferenceKey?: string
    ): FlowNodeTypeResult {
        this._flowNodeTypeCacheSet ??= new Map<string, CodeFlowTypeCache>();
        return this._getTypeFromCodeFlow(
            this._flowNodeTypeCacheSet,
            flowNode,
            reference,
            options,
            precomputedReferenceKey
        );
    }
}

// This debugging option prints the control flow graph when getTypeFromCodeFlow is called.
const enablePrintControlFlowGraph = false;

// This debugging option prints the results of calls to isCallNoReturn.
const enablePrintCallNoReturn = false;

// Should the code flow engine assume that an unannotated function does not have
// an inferred return type of `NoReturn`, or should it perform code flow analysis
// to determine whether it is `NoReturn`? Enabling this produces more consistent
// and complete results, but it can be very expensive.
const inferNoReturnForUnannotatedFunctions = false;

// In rare circumstances, it's possible for types in a loop not to converge. This
// can happen, for example, if there are many symbols that depend on each other
// and their types depend on complex overloads that can resolve to Any under
// certain circumstances. This defines the max number of times we'll attempt to
// evaluate an antecedent in a loop before we give up and "pin" the evaluated
// type for that antecedent. The number is somewhat arbitrary. Too low and
// it will cause incorrect types to be evaluated even when types could converge.
// Too high, and it will cause long hangs before giving up.
const maxConvergenceAttemptLimit = 256;

// Should a message be logged when the convergence limit is hit? This is useful
// for debugging but not something that is actionable for users, so disable by
// default.
const enablePrintConvergenceLimitHit = false;

const linearFlowRunThreshold = 32;
const linearFlowRunLookupThreshold = 8;

interface LinearFlowRun {
    readonly nodes: FlowNode[];
    readonly offsetsBySymbol: Map<number, number[]>;
    readonly antecedent: FlowNode;
}

export function getCodeFlowEngine(
    evaluator: TypeEvaluator,
    speculativeTypeTracker: SpeculativeTypeTracker,
    nodeInfo: AnalyzerNodeInfoAccessor
): CodeFlowEngine {
    const isReachableRecursionSet = new Set<number>();
    const reachabilityCache = new Map<number, Reachability>();
    const reachabilityFromCache = new Map<number, Map<number, Reachability>>();
    const freePendingNodeSets: Set<number>[] = [];
    const callIsNoReturnCache = new Map<number, boolean>();
    const classNewNotNoReturnCache = new Set<ClassDetailsShared>();
    const isExceptionContextManagerCache = new Map<number, boolean>();
    const linearFlowRuns = new Map<number, { run: LinearFlowRun; offset: number }>();
    let flowIncompleteGeneration = 1;
    let noReturnAnalysisDepth = 0;
    let contextManagerAnalysisDepth = 0;
    let maxConvergenceLimitHit = false;

    function getLinearFlowAntecedent(node: FlowNode): FlowNode | undefined {
        const flags = node.flags;
        if (flags & (FlowFlags.UnreachableStructural | FlowFlags.UnreachableStaticCondition)) {
            return undefined;
        }

        if (flags === FlowFlags.Assignment) {
            const assignmentNode = node as FlowAssignment;
            if (
                assignmentNode.node.nodeType === ParseNodeType.Name ||
                assignmentNode.node.nodeType === ParseNodeType.MemberAccess
            ) {
                return assignmentNode.antecedent;
            }
            return undefined;
        }

        if (flags === FlowFlags.VariableAnnotation || flags === FlowFlags.Mutation) {
            return (node as FlowVariableAnnotation).antecedent;
        }

        if (flags === FlowFlags.Call && noReturnAnalysisDepth === 0) {
            const callFlowNode = node as FlowCall;
            if (
                callIsNoReturnCache.get(callFlowNode.node.id) === false &&
                !getTypedDictKeyDeletionCall(callFlowNode.node)
            ) {
                return callFlowNode.antecedent;
            }
        }

        return undefined;
    }

    function lookupInLinearFlowRun(run: LinearFlowRun, offset: number, symbolId: number): FlowNode {
        const offsets = run.offsetsBySymbol.get(symbolId);
        if (offsets) {
            // Find the largest offset <= current offset (most recent assignment before/at this node).
            let low = 0;
            let high = offsets.length;
            while (low < high) {
                const mid = low + ((high - low) >> 1);
                if (offsets[mid] <= offset) {
                    low = mid + 1;
                } else {
                    high = mid;
                }
            }
            if (low > 0) {
                return run.nodes[offsets[low - 1]];
            }
        }
        return run.antecedent;
    }

    function findInLinearFlowRun(start: FlowNode, symbolId: number): FlowNode {
        let entry = linearFlowRuns.get(start.id);
        if (!entry) {
            const pending: FlowNode[] = [];
            let antecedent: FlowNode = start;
            while (!linearFlowRuns.has(antecedent.id)) {
                const nextAntecedent = getLinearFlowAntecedent(antecedent);
                if (!nextAntecedent) {
                    break;
                }
                pending.push(antecedent);
                antecedent = nextAntecedent;
            }

            if (pending.length === 0) {
                return start;
            }

            // If antecedent is the tip of an existing run, extend that run in place
            // so top-down analysis produces a single run instead of a chain of 32-node runs.
            const prevEntry = linearFlowRuns.get(antecedent.id);
            let run: LinearFlowRun;
            if (prevEntry && prevEntry.offset === prevEntry.run.nodes.length - 1) {
                run = prevEntry.run;
            } else {
                run = { nodes: [], offsetsBySymbol: new Map<number, number[]>(), antecedent };
            }

            // Append oldest-first so nodes[0] is closest to run.antecedent and offsets stay ascending.
            for (let i = pending.length - 1; i >= 0; i--) {
                const node = pending[i];
                const offset = run.nodes.length;
                if (node.flags === FlowFlags.Assignment) {
                    const assignmentNode = node as FlowAssignment;
                    if (assignmentNode.node.nodeType === ParseNodeType.Name) {
                        let offsets = run.offsetsBySymbol.get(assignmentNode.targetSymbolId);
                        if (!offsets) {
                            offsets = [];
                            run.offsetsBySymbol.set(assignmentNode.targetSymbolId, offsets);
                        }
                        offsets.push(offset);
                    }
                }
                run.nodes.push(node);
                linearFlowRuns.set(node.id, { run, offset });
            }

            entry = { run, offset: run.nodes.length - 1 };
        }

        return lookupInLinearFlowRun(entry.run, entry.offset, symbolId);
    }

    function getFlowNodeTypeCacheForReference(
        flowNodeTypeCacheSet: Map<string, CodeFlowTypeCache>,
        referenceKey: string
    ) {
        let flowNodeTypeCache = flowNodeTypeCacheSet.get(referenceKey);
        if (!flowNodeTypeCache) {
            flowNodeTypeCache = {
                cache: new Map<number, CachedType | undefined>(),
                pendingNodes: undefined,
                closedFinallyGateNodes: undefined,
                mayHaveExactStringFlow: false,
            };
            flowNodeTypeCacheSet.set(referenceKey, flowNodeTypeCache);
        }

        return flowNodeTypeCache;
    }

    // Determines whether any calls to getTypeFromCodeFlow are pending
    // for an expression other than referenceKeyFilter. This is important in cases
    // where the type of one expression depends on the type of another
    // in a loop. If there are other pending evaluations, we will mark the
    // current evaluation as incomplete and return back to the pending
    // evaluation.
    function isGetTypeFromCodeFlowPending(
        flowNodeTypeCacheSet: Map<string, CodeFlowTypeCache>,
        referenceKeyFilter: string | undefined
    ): boolean {
        if (!referenceKeyFilter) {
            return false;
        }

        for (const [key, value] of flowNodeTypeCacheSet.entries()) {
            if (key !== referenceKeyFilter && value.pendingNodes && value.pendingNodes.size > 0) {
                return true;
            }
        }

        return false;
    }

    // This function has two primary modes. The first is used to determine
    // the narrowed type of a reference expression based on code flow analysis.
    // The second (when reference is undefined) is used to determine whether
    // the specified flowNode is reachable when "never narrowing" is applied.
    function getTypeFromCodeFlow(
        flowNodeTypeCacheSet: Map<string, CodeFlowTypeCache>,
        flowNode: FlowNode,
        reference: CodeFlowReferenceExpressionNode | undefined,
        options?: FlowNodeTypeOptions,
        precomputedReferenceKey?: string
    ): FlowNodeTypeResult {
        if (enablePrintControlFlowGraph) {
            printControlFlowGraph(flowNode, reference, 'getTypeFromCodeFlow');
        }

        const referenceKey =
            precomputedReferenceKey ?? (reference !== undefined ? createKeyForReference(reference) : undefined);
        const referenceKeyWithSymbolId =
            referenceKey !== undefined && options?.targetSymbolId !== undefined
                ? `${referenceKey}.${options.targetSymbolId}`
                : '.';

        // Fast path: return a complete cached result before entering getTypeFromCodeFlowSlow
        // so we avoid allocating its nested closures and V8 context on cache hits.
        let flowNodeTypeCache = flowNodeTypeCacheSet.get(referenceKeyWithSymbolId);
        if (flowNodeTypeCache) {
            const cache = flowNodeTypeCache.cache;
            if (cache.size > 0 && !flowNodeTypeCache.mayHaveExactStringFlow) {
                const cachedEntry = cache.get(flowNode.id);
                if (cachedEntry !== undefined) {
                    if (!isIncompleteType(cachedEntry)) {
                        return FlowNodeTypeResult.create(cachedEntry, /* isIncomplete */ false);
                    }
                } else if (cache.has(flowNode.id)) {
                    return FlowNodeTypeResult.create(/* type */ undefined, /* isIncomplete */ false);
                }
            }
        } else {
            flowNodeTypeCache = getFlowNodeTypeCacheForReference(flowNodeTypeCacheSet, referenceKeyWithSymbolId);
        }

        return getTypeFromCodeFlowSlow(
            flowNodeTypeCacheSet,
            flowNodeTypeCache,
            flowNode,
            reference,
            referenceKey,
            referenceKeyWithSymbolId,
            options
        );
    }

    function getTypeFromCodeFlowSlow(
        flowNodeTypeCacheSet: Map<string, CodeFlowTypeCache>,
        flowNodeTypeCache: CodeFlowTypeCache,
        flowNode: FlowNode,
        reference: CodeFlowReferenceExpressionNode | undefined,
        referenceKey: string | undefined,
        referenceKeyWithSymbolId: string,
        options?: FlowNodeTypeOptions
    ): FlowNodeTypeResult {
        let subexpressionReferenceKeys: string[] | undefined;
        const nameSymbolId = reference?.nodeType === ParseNodeType.Name ? options?.targetSymbolId : undefined;

        // Caches the type of the flow node in our local cache, keyed by the flow node ID.
        function setCacheEntry(flowNode: FlowNode, type: Type | undefined, isIncomplete: boolean): FlowNodeTypeResult {
            if (!isIncomplete) {
                flowIncompleteGeneration++;
            } else if (type) {
                const prevEntry = flowNodeTypeCache.cache.get(flowNode.id);
                if (prevEntry) {
                    const prevIncompleteType = prevEntry as IncompleteType;

                    if (
                        prevIncompleteType.isIncompleteType &&
                        prevIncompleteType.type &&
                        !isTypeSame(prevIncompleteType.type, type, { honorExactStringFlow: true })
                    ) {
                        flowIncompleteGeneration++;
                    }
                }
            }

            // For speculative or incomplete types, we'll create a separate
            // object. For non-speculative and complete types, we'll store
            // the type directly.
            const entry: CachedType | undefined = isIncomplete
                ? {
                      isIncompleteType: true,
                      type,
                      incompleteSubtypes: [],
                      generationCount: flowIncompleteGeneration,
                  }
                : type;

            flowNodeTypeCache.cache.set(flowNode.id, entry);
            speculativeTypeTracker.trackEntry(flowNodeTypeCache.cache, flowNode.id);

            return FlowNodeTypeResult.create(
                type,
                isIncomplete,
                flowIncompleteGeneration,
                isIncomplete ? [] : undefined
            );
        }

        function setIncompleteSubtype(
            flowNode: FlowNode,
            index: number,
            type: Type,
            isIncomplete: boolean,
            isPending: boolean,
            evaluationCount: number
        ) {
            const cachedEntry = flowNodeTypeCache.cache.get(flowNode.id);
            if (cachedEntry === undefined || !isIncompleteType(cachedEntry)) {
                fail(
                    'setIncompleteSubtype can be called only on a valid incomplete cache entry: ' +
                        `prev cache entry?: ${!cachedEntry} ` +
                        `index=${index} ` +
                        `isPending=${isPending} ` +
                        `evaluationCount=${evaluationCount}`
                );
            }

            const incompleteEntries = cachedEntry.incompleteSubtypes;
            if (index < incompleteEntries.length) {
                const oldEntry = incompleteEntries[index];
                if (
                    oldEntry.isIncomplete !== isIncomplete ||
                    !isTypeSame(oldEntry.type, type, { honorExactStringFlow: true })
                ) {
                    incompleteEntries[index] = { type, isIncomplete, isPending, evaluationCount };
                    flowIncompleteGeneration++;
                } else if (oldEntry.isPending !== isPending) {
                    incompleteEntries[index] = { type, isIncomplete, isPending, evaluationCount };
                }
            } else {
                assert(incompleteEntries.length === index);
                incompleteEntries.push({ type, isIncomplete, isPending, evaluationCount });
                flowIncompleteGeneration++;
            }

            let combinedType: Type | undefined;
            if (cachedEntry.incompleteSubtypes.length > 0) {
                // Recompute the effective type based on all of the incomplete
                // types we've accumulated so far.
                const typesToCombine: Type[] = [];

                cachedEntry.incompleteSubtypes.forEach((t) => {
                    if (t.type) {
                        typesToCombine.push(t.type);
                    }
                });

                combinedType = typesToCombine.length > 0 ? combineTypes(typesToCombine) : undefined;
            }

            cachedEntry.type = combinedType;
            cachedEntry.generationCount = flowIncompleteGeneration;

            return getCacheEntry(flowNode);
        }

        // Cache either contains a type or an object that represents an incomplete type.
        // Incomplete types are types that haven't gone through all flow nodes yet.
        // Incomplete only happens for branch and loop nodes.
        function getCacheEntry(flowNode: FlowNode): FlowNodeTypeResult | undefined {
            const cache = flowNodeTypeCache.cache;
            if (cache.size === 0) {
                return undefined;
            }

            const cachedEntry = cache.get(flowNode.id);
            if (cachedEntry === undefined) {
                return cache.has(flowNode.id)
                    ? FlowNodeTypeResult.create(/* type */ undefined, /* isIncomplete */ false)
                    : undefined;
            }

            if (!isIncompleteType(cachedEntry)) {
                return FlowNodeTypeResult.create(cachedEntry, /* isIncomplete */ false);
            }

            return FlowNodeTypeResult.create(
                cachedEntry.type,
                /* isIncomplete */ true,
                cachedEntry.generationCount,
                cachedEntry.incompleteSubtypes
            );
        }

        function deleteCacheEntry(flowNode: FlowNode) {
            flowNodeTypeCache.cache.delete(flowNode.id);
        }

        // Cleans any "incomplete unknowns" from the specified set of entries
        // to compute the final type.
        function cleanIncompleteUnknownForCacheEntry(cacheEntry: FlowNodeTypeResult): Type | undefined {
            if (!cacheEntry.type) {
                return undefined;
            }

            if (!cacheEntry.incompleteSubtypes || cacheEntry.incompleteSubtypes.length === 0) {
                return cleanIncompleteUnknown(cacheEntry.type);
            }

            const typesToCombine: Type[] = [];

            cacheEntry.incompleteSubtypes?.forEach((entry) => {
                if (entry.type && !isIncompleteUnknown(entry.type)) {
                    typesToCombine.push(cleanIncompleteUnknown(entry.type));
                }
            });

            return combineTypes(typesToCombine);
        }

        function evaluateAssignmentFlowNode(flowNode: FlowAssignment): TypeResult | undefined {
            // For function and class nodes, the reference node is the name
            // node, but we need to use the parent node (the FunctionNode or ClassNode)
            // to access the decorated type in the type cache.
            let nodeForCacheLookup: ParseNode = flowNode.node;
            const parentNode = flowNode.node.parent;
            if (parentNode) {
                if (parentNode.nodeType === ParseNodeType.Function || parentNode.nodeType === ParseNodeType.Class) {
                    nodeForCacheLookup = parentNode;
                }
            }

            return evaluator.evaluateTypeForSubnode(nodeForCacheLookup, () => {
                evaluator.evaluateTypesForStatement(flowNode.node);
            });
        }

        function preventRecursion<T>(flowNode: FlowNode, callback: () => T): T {
            let pendingNodes = flowNodeTypeCache.pendingNodes;
            if (!pendingNodes) {
                pendingNodes = freePendingNodeSets.pop() ?? new Set<number>();
                flowNodeTypeCache.pendingNodes = pendingNodes;
            }
            pendingNodes.add(flowNode.id);

            try {
                const result = callback();
                pendingNodes.delete(flowNode.id);
                if (pendingNodes.size === 0) {
                    flowNodeTypeCache.pendingNodes = undefined;
                    if (freePendingNodeSets.length < 8) {
                        freePendingNodeSets.push(pendingNodes);
                    }
                }
                return result;
            } catch (e) {
                // Don't use a "finally" clause here because the TypeScript
                // debugger doesn't handle "step out" well with finally clauses.
                pendingNodes.delete(flowNode.id);
                if (pendingNodes.size === 0) {
                    flowNodeTypeCache.pendingNodes = undefined;
                    if (freePendingNodeSets.length < 8) {
                        freePendingNodeSets.push(pendingNodes);
                    }
                }
                throw e;
            }
        }

        // If this flow has no knowledge of the target expression, it returns undefined.
        // If the start flow node for this scope is reachable, the typeAtStart value is
        // returned.
        function getTypeFromFlowNode(flowNode: FlowNode): FlowNodeTypeResult {
            let curFlowNode = flowNode;

            // This is a frequently-called routine, so it's a good place to call
            // the cancellation check. If the operation is canceled, an exception
            // will be thrown at this point.
            evaluator.checkForCancellation();

            let unrelatedLinearNodes = 0;
            while (true) {
                if (nameSymbolId !== undefined && unrelatedLinearNodes >= linearFlowRunLookupThreshold) {
                    const existingRunEntry = linearFlowRuns.size > 0 ? linearFlowRuns.get(curFlowNode.id) : undefined;
                    if (existingRunEntry) {
                        const nextNode = lookupInLinearFlowRun(
                            existingRunEntry.run,
                            existingRunEntry.offset,
                            nameSymbolId
                        );
                        if (nextNode !== curFlowNode) {
                            curFlowNode = nextNode;
                            unrelatedLinearNodes = 0;
                            continue;
                        }
                    } else if (unrelatedLinearNodes >= linearFlowRunThreshold) {
                        // Linear nodes (unrelated name/member assignments, annotations, mutations, and
                        // cached non-NoReturn non-TypedDict-deletion calls) cannot cache a result or be
                        // pending for this name.
                        while (
                            linearFlowRuns.has(curFlowNode.id) ||
                            getLinearFlowAntecedent(curFlowNode) !== undefined
                        ) {
                            const nextNode = findInLinearFlowRun(curFlowNode, nameSymbolId);
                            if (nextNode === curFlowNode) {
                                break;
                            }
                            curFlowNode = nextNode;
                        }
                        unrelatedLinearNodes = 0;
                    }
                }

                // Have we already been here? If so, use the cached value.
                const cachedEntry = getCacheEntry(curFlowNode);
                if (cachedEntry) {
                    if (!cachedEntry.isIncomplete) {
                        return cachedEntry;
                    }

                    // If the cached entry is incomplete, we can use it only if nothing
                    // has changed that may cause the previously-reported incomplete type to change.
                    if (cachedEntry.generationCount === flowIncompleteGeneration) {
                        return FlowNodeTypeResult.create(
                            cleanIncompleteUnknownForCacheEntry(cachedEntry),
                            /* isIncomplete */ true
                        );
                    }
                }

                // Check for recursion.
                if (flowNodeTypeCache.pendingNodes?.has(curFlowNode.id)) {
                    return FlowNodeTypeResult.create(
                        cachedEntry?.type ?? UnknownType.create(/* isIncomplete */ true),
                        /* isIncomplete */ true
                    );
                }

                if (curFlowNode.flags & (FlowFlags.UnreachableStaticCondition | FlowFlags.UnreachableStructural)) {
                    // We can get here if there are nodes in a compound logical expression
                    // (e.g. "False and x") that are never executed but are evaluated.
                    return setCacheEntry(curFlowNode, NeverType.createNever(), /* isIncomplete */ false);
                }

                if (
                    curFlowNode.flags & FlowFlags.VariableAnnotation ||
                    (curFlowNode.flags & FlowFlags.Mutation && !(curFlowNode.flags & FlowFlags.Unbind))
                ) {
                    const varAnnotationNode = curFlowNode as FlowVariableAnnotation;
                    if (nameSymbolId !== undefined) {
                        unrelatedLinearNodes++;
                    }
                    curFlowNode = varAnnotationNode.antecedent;
                    continue;
                }

                if (curFlowNode.flags & FlowFlags.Call) {
                    const callFlowNode = curFlowNode as FlowCall;

                    // If this function returns a "NoReturn" type, that means
                    // it always raises an exception or otherwise doesn't return,
                    // so we can assume that the code before this is unreachable.
                    if (isCallNoReturn(evaluator, callFlowNode)) {
                        return setCacheEntry(curFlowNode, /* type */ undefined, /* isIncomplete */ false);
                    }

                    const deletionCall = reference ? getTypedDictKeyDeletionCall(callFlowNode.node) : undefined;
                    if (deletionCall && reference && isMatchingExpression(reference, deletionCall.d.leftExpr)) {
                        const narrowedResult = preventRecursion(callFlowNode, () => {
                            const flowTypeResult = getTypeFromFlowNode(callFlowNode.antecedent);
                            let keyTypeResult: TypeResult | undefined;

                            if (flowTypeResult.type) {
                                flowTypeResult.type = mapSubtypes(flowTypeResult.type, (subtype) => {
                                    if (isClass(subtype) && ClassType.isTypedDictClass(subtype)) {
                                        const keyArg = callFlowNode.node.d.args[0];
                                        if (
                                            (deletionCall.d.member.d.value === 'pop' ||
                                                deletionCall.d.member.d.value === '__delitem__') &&
                                            keyArg &&
                                            keyArg.d.argCategory === ArgCategory.Simple &&
                                            !keyArg.d.name
                                        ) {
                                            keyTypeResult ??= evaluator.getTypeOfExpression(keyArg.d.valueExpr);
                                        }
                                        return narrowForKeyDeletion(
                                            subtype,
                                            keyTypeResult?.type ?? UnknownType.create()
                                        );
                                    }
                                    return subtype;
                                });
                            }

                            if (keyTypeResult?.isIncomplete) {
                                flowTypeResult.isIncomplete = true;
                            }
                            return flowTypeResult;
                        });

                        return setCacheEntry(curFlowNode, narrowedResult?.type, !!narrowedResult?.isIncomplete);
                    }

                    if (
                        nameSymbolId !== undefined &&
                        curFlowNode.flags === FlowFlags.Call &&
                        noReturnAnalysisDepth === 0 &&
                        !deletionCall
                    ) {
                        unrelatedLinearNodes++;
                    } else {
                        unrelatedLinearNodes = 0;
                    }
                    curFlowNode = callFlowNode.antecedent;
                    continue;
                }

                if (curFlowNode.flags & (FlowFlags.Assignment | FlowFlags.Mutation)) {
                    const assignmentFlowNode = curFlowNode as FlowAssignment;
                    const targetNode = assignmentFlowNode.node;

                    // Are we targeting the same symbol? We need to do this extra check because the same
                    // symbol name might refer to different symbols in different scopes (e.g. a list
                    // comprehension introduces a new scope).
                    if (reference) {
                        if (
                            !(curFlowNode.flags & FlowFlags.Mutation) &&
                            options?.targetSymbolId === assignmentFlowNode.targetSymbolId &&
                            isMatchingExpression(reference, targetNode)
                        ) {
                            // Is this a special "unbind" assignment? If so,
                            // we can handle it immediately without any further evaluation.
                            if (curFlowNode.flags & FlowFlags.Unbind) {
                                // Don't treat unbound assignments to indexed expressions (i.e. "del x[0]")
                                // as true deletions. The most common use case for "del x[0]" is in a list,
                                // and the list class treats this as an element deletion, not an assignment.
                                if (reference.nodeType === ParseNodeType.Index) {
                                    // No need to explore further.
                                    return setCacheEntry(curFlowNode, undefined, /* isIncomplete */ false);
                                }

                                // Don't treat unbound assignments to member access expressions (i.e. "del a.x")
                                // as true deletions either. These may go through a descriptor object __delete__
                                // method or a __delattr__ method on the class.
                                if (reference.nodeType === ParseNodeType.MemberAccess) {
                                    // No need to explore further.
                                    return setCacheEntry(curFlowNode, undefined, /* isIncomplete */ false);
                                }

                                return setCacheEntry(curFlowNode, UnboundType.create(), /* isIncomplete */ false);
                            }

                            let flowTypeResult = preventRecursion(curFlowNode, () =>
                                evaluateAssignmentFlowNode(assignmentFlowNode)
                            );

                            if (flowTypeResult) {
                                if (isTypeAliasPlaceholder(flowTypeResult.type)) {
                                    // Don't cache a recursive type alias placeholder.
                                    return FlowNodeTypeResult.create(flowTypeResult.type, /* isIncomplete */ true);
                                } else if (
                                    reference.nodeType === ParseNodeType.MemberAccess &&
                                    evaluator.isAsymmetricAccessorAssignment(targetNode)
                                ) {
                                    // Reset to the read type so subsequent conditions can narrow it.
                                    flowTypeResult = options?.typeAtStart;
                                }
                            }

                            return setCacheEntry(curFlowNode, flowTypeResult?.type, !!flowTypeResult?.isIncomplete);
                        }

                        // Assigning or deleting a TypedDict key changes its known presence.
                        if (
                            targetNode.nodeType === ParseNodeType.Index &&
                            isMatchingExpression(reference, targetNode.d.leftExpr)
                        ) {
                            if (
                                targetNode.d.items.length === 1 &&
                                !targetNode.d.trailingComma &&
                                !targetNode.d.items[0].d.name &&
                                targetNode.d.items[0].d.argCategory === ArgCategory.Simple
                            ) {
                                const keyNode = targetNode.d.items[0].d.valueExpr;
                                const isKeyDeletion = (assignmentFlowNode.flags & FlowFlags.Unbind) !== 0;
                                let keyValue: string | undefined;
                                if (
                                    keyNode.nodeType === ParseNodeType.StringList &&
                                    keyNode.d.strings.length === 1 &&
                                    keyNode.d.strings[0].nodeType === ParseNodeType.String
                                ) {
                                    keyValue = keyNode.d.strings[0].d.value;
                                }

                                if (
                                    isKeyDeletion ||
                                    (targetNode.parent?.nodeType === ParseNodeType.Assignment && keyValue !== undefined)
                                ) {
                                    const narrowedResult = preventRecursion(assignmentFlowNode, () => {
                                        const flowTypeResult = getTypeFromFlowNode(assignmentFlowNode.antecedent);
                                        let keyTypeResult: TypeResult | undefined;

                                        if (flowTypeResult.type) {
                                            flowTypeResult.type = mapSubtypes(flowTypeResult.type, (subtype) => {
                                                if (isClass(subtype) && ClassType.isTypedDictClass(subtype)) {
                                                    if (isKeyDeletion) {
                                                        keyTypeResult ??= evaluator.getTypeOfExpression(keyNode);
                                                        return narrowForKeyDeletion(subtype, keyTypeResult.type);
                                                    } else if (keyValue !== undefined) {
                                                        return narrowForKeyAssignment(subtype, keyValue);
                                                    }
                                                }
                                                return subtype;
                                            });
                                        }

                                        if (keyTypeResult?.isIncomplete) {
                                            flowTypeResult.isIncomplete = true;
                                        }
                                        return flowTypeResult;
                                    });

                                    return setCacheEntry(
                                        curFlowNode,
                                        narrowedResult?.type,
                                        !!narrowedResult?.isIncomplete
                                    );
                                }
                            }
                        }

                        if (
                            !(curFlowNode.flags & FlowFlags.Mutation) &&
                            isPartialMatchingExpression(reference, targetNode)
                        ) {
                            // If the node partially matches the reference, we need to "kill" any narrowed
                            // types further above this point. For example, if we see the sequence
                            //    a.b = 3
                            //    a = Foo()
                            //    x = a.b
                            // The type of "a.b" can no longer be assumed to be Literal[3].
                            return FlowNodeTypeResult.create(
                                options?.typeAtStart?.type,
                                !!options?.typeAtStart?.isIncomplete
                            );
                        }
                    }

                    if (
                        nameSymbolId !== undefined &&
                        curFlowNode.flags === FlowFlags.Assignment &&
                        (targetNode.nodeType === ParseNodeType.Name ||
                            targetNode.nodeType === ParseNodeType.MemberAccess)
                    ) {
                        unrelatedLinearNodes++;
                    } else {
                        unrelatedLinearNodes = 0;
                    }
                    curFlowNode = assignmentFlowNode.antecedent;
                    continue;
                }

                if (curFlowNode.flags & FlowFlags.BranchLabel) {
                    const branchFlowNode = curFlowNode as FlowBranchLabel;

                    if (curFlowNode.flags & FlowFlags.PostContextManager) {
                        // Determine whether any of the context managers support exception
                        // suppression. If not, none of its antecedents are reachable.
                        const contextMgrNode = curFlowNode as FlowPostContextManagerLabel;
                        const contextManagerSwallowsExceptions = contextMgrNode.expressions.some((expr) =>
                            isExceptionContextManager(evaluator, expr, contextMgrNode.isAsync)
                        );

                        if (contextManagerSwallowsExceptions === contextMgrNode.blockIfSwallowsExceptions) {
                            // Do not explore any further along this code flow path.
                            return setCacheEntry(curFlowNode, /* type */ undefined, /* isIncomplete */ false);
                        }
                    }

                    // Is the current symbol modified in any way within the scope of the branch?
                    // If not, we can skip all processing within the branch scope.
                    if (reference && branchFlowNode.preBranchAntecedent && branchFlowNode.affectedExpressions) {
                        if (!subexpressionReferenceKeys) {
                            subexpressionReferenceKeys = createKeysForReferenceSubexpressions(reference);
                        }

                        if (
                            !subexpressionReferenceKeys.some((key) => branchFlowNode.affectedExpressions!.has(key)) &&
                            getFlowNodeReachability(curFlowNode, branchFlowNode.preBranchAntecedent) ===
                                Reachability.Reachable
                        ) {
                            curFlowNode = branchFlowNode.preBranchAntecedent;
                            continue;
                        }
                    }

                    return getTypeFromBranchFlowNode(curFlowNode as FlowLabel);
                }

                if (curFlowNode.flags & FlowFlags.LoopLabel) {
                    const loopNode = curFlowNode as FlowLabel;

                    // Is the current symbol modified in any way within the loop? If not, we can skip all
                    // processing within the loop and assume that the type comes from the first antecedent,
                    // which feeds the loop.
                    if (reference) {
                        if (!subexpressionReferenceKeys) {
                            subexpressionReferenceKeys = createKeysForReferenceSubexpressions(reference);
                        }

                        if (!subexpressionReferenceKeys.some((key) => loopNode.affectedExpressions!.has(key))) {
                            curFlowNode = loopNode.antecedents[0];
                            continue;
                        }
                    }

                    return getTypeFromLoopFlowNode(loopNode, cachedEntry);
                }

                if (curFlowNode.flags & (FlowFlags.TrueCondition | FlowFlags.FalseCondition)) {
                    const conditionalFlowNode = curFlowNode as FlowCondition;

                    if (!options?.skipConditionalNarrowing && reference) {
                        const narrowedResult = preventRecursion(curFlowNode, () => {
                            const typeNarrowingCallback = getTypeNarrowingCallback(
                                evaluator,
                                reference,
                                conditionalFlowNode.expression,
                                !!(
                                    conditionalFlowNode.flags &
                                    (FlowFlags.TrueCondition | FlowFlags.TrueNeverCondition)
                                ),
                                nodeInfo
                            );

                            if (typeNarrowingCallback) {
                                const flowTypeResult = getTypeFromFlowNode(conditionalFlowNode.antecedent);
                                let flowType = flowTypeResult.type;
                                let isIncomplete = flowTypeResult.isIncomplete;

                                if (flowType) {
                                    const flowTypeResult = applyTypeNarrowingCallback(typeNarrowingCallback, flowType);

                                    if (flowTypeResult) {
                                        flowType = flowTypeResult.type;
                                        if (!flowNodeTypeCache.mayHaveExactStringFlow) {
                                            flowNodeTypeCache.mayHaveExactStringFlow = isClassInstance(flowType)
                                                ? !!flowType.priv.isExactStringFlow
                                                : isUnion(flowType) &&
                                                  flowType.priv.subtypes.some(
                                                      (subtype) =>
                                                          isClassInstance(subtype) && !!subtype.priv.isExactStringFlow
                                                  );
                                        }
                                        if (flowTypeResult.isIncomplete) {
                                            isIncomplete = true;
                                        }
                                    }
                                }

                                return setCacheEntry(curFlowNode, flowType, isIncomplete);
                            }

                            return undefined;
                        });

                        if (narrowedResult) {
                            return narrowedResult;
                        }
                    }

                    curFlowNode = conditionalFlowNode.antecedent;
                    continue;
                }

                if (curFlowNode.flags & (FlowFlags.TrueNeverCondition | FlowFlags.FalseNeverCondition)) {
                    const conditionalFlowNode = curFlowNode as FlowCondition;
                    if (!options?.skipConditionalNarrowing && conditionalFlowNode.reference) {
                        // Don't allow apply if the conditional expression references the expression
                        // we're already narrowing. This case will be handled by the TrueCondition
                        // or FalseCondition node.
                        if (createKeyForReference(conditionalFlowNode.reference) !== referenceKey) {
                            // Make sure the reference type has a declared type. If not,
                            // don't bother trying to infer its type because that would be
                            // too expensive.
                            const symbolWithScope = evaluator.lookUpSymbolRecursive(
                                conditionalFlowNode.reference,
                                conditionalFlowNode.reference.d.value,
                                /* honorCodeFlow */ false
                            );

                            if (symbolWithScope && symbolWithScope.symbol.hasTypedDeclarations()) {
                                const result = preventRecursion(curFlowNode, () => {
                                    const typeNarrowingCallback = getTypeNarrowingCallback(
                                        evaluator,
                                        conditionalFlowNode.reference!,
                                        conditionalFlowNode.expression,
                                        !!(
                                            conditionalFlowNode.flags &
                                            (FlowFlags.TrueCondition | FlowFlags.TrueNeverCondition)
                                        ),
                                        nodeInfo
                                    );

                                    if (typeNarrowingCallback) {
                                        const refTypeInfo = evaluator.getTypeOfExpression(
                                            conditionalFlowNode.reference!
                                        );

                                        let narrowedType = refTypeInfo.type;
                                        let isIncomplete = !!refTypeInfo.isIncomplete;

                                        const narrowedTypeResult = applyTypeNarrowingCallback(
                                            typeNarrowingCallback,
                                            refTypeInfo.type
                                        );
                                        if (narrowedTypeResult) {
                                            narrowedType = narrowedTypeResult.type;
                                            if (narrowedTypeResult.isIncomplete) {
                                                isIncomplete = true;
                                            }
                                        }

                                        // If the narrowed type is "never", don't allow further exploration.
                                        if (isNever(narrowedType)) {
                                            return setCacheEntry(curFlowNode, undefined, isIncomplete);
                                        }
                                    }

                                    return undefined;
                                });

                                if (result) {
                                    return result;
                                }
                            }
                        }
                    }

                    curFlowNode = conditionalFlowNode.antecedent;
                    continue;
                }

                if (curFlowNode.flags & FlowFlags.ExhaustedMatch) {
                    const exhaustedMatchFlowNode = curFlowNode as FlowExhaustedMatch;
                    const narrowedTypeResult = evaluator.evaluateTypeForSubnode(exhaustedMatchFlowNode.node, () => {
                        evaluator.evaluateTypesForMatchStatement(exhaustedMatchFlowNode.node);
                    });

                    // If the narrowed type is "never", don't allow further exploration.
                    if (narrowedTypeResult) {
                        if (isNever(narrowedTypeResult.type)) {
                            return setCacheEntry(
                                curFlowNode,
                                narrowedTypeResult.type,
                                !!narrowedTypeResult.isIncomplete
                            );
                        }

                        if (reference) {
                            // See if the reference is a subexpression within the subject expression.
                            const typeNarrowingCallback = getPatternSubtypeNarrowingCallback(
                                evaluator,
                                reference,
                                exhaustedMatchFlowNode.subjectExpression
                            );

                            if (typeNarrowingCallback) {
                                const subexpressionTypeResult = typeNarrowingCallback(narrowedTypeResult.type);

                                if (subexpressionTypeResult) {
                                    return setCacheEntry(
                                        curFlowNode,
                                        subexpressionTypeResult.type,
                                        !!narrowedTypeResult.isIncomplete || !!subexpressionTypeResult.isIncomplete
                                    );
                                }
                            }
                        }
                    }

                    curFlowNode = exhaustedMatchFlowNode.antecedent;
                    continue;
                }

                if (curFlowNode.flags & FlowFlags.NarrowForPattern) {
                    const patternFlowNode = curFlowNode as FlowNarrowForPattern;
                    if (!reference || isMatchingExpression(reference, patternFlowNode.subjectExpression)) {
                        const typeResult = evaluator.evaluateTypeForSubnode(patternFlowNode.statement, () => {
                            if (patternFlowNode.statement.nodeType === ParseNodeType.Case) {
                                evaluator.evaluateTypesForCaseStatement(patternFlowNode.statement);
                            } else {
                                evaluator.evaluateTypesForMatchStatement(patternFlowNode.statement);
                            }
                        });

                        if (typeResult) {
                            if (!reference) {
                                if (isNever(typeResult.type)) {
                                    return setCacheEntry(curFlowNode, /* type */ undefined, !!typeResult.isIncomplete);
                                }
                            } else {
                                return setCacheEntry(curFlowNode, typeResult.type, !!typeResult.isIncomplete);
                            }
                        }
                    } else if (patternFlowNode.statement.nodeType === ParseNodeType.Case) {
                        const caseStatement = patternFlowNode.statement;

                        // See if the reference is a subexpression within the subject expression.
                        const typeNarrowingCallback = getPatternSubtypeNarrowingCallback(
                            evaluator,
                            reference,
                            patternFlowNode.subjectExpression
                        );

                        if (typeNarrowingCallback) {
                            const typeResult = evaluator.evaluateTypeForSubnode(caseStatement, () => {
                                evaluator.evaluateTypesForCaseStatement(caseStatement);
                            });

                            if (typeResult) {
                                const narrowedTypeResult = typeNarrowingCallback(typeResult.type);

                                if (narrowedTypeResult) {
                                    return setCacheEntry(
                                        curFlowNode,
                                        narrowedTypeResult.type,
                                        !!typeResult.isIncomplete || !!narrowedTypeResult.isIncomplete
                                    );
                                }
                            }
                        }
                    }
                    curFlowNode = patternFlowNode.antecedent;
                    continue;
                }

                if (curFlowNode.flags & FlowFlags.PreFinallyGate) {
                    return getTypeFromPreFinallyGateFlowNode(curFlowNode as FlowPreFinallyGate);
                }

                if (curFlowNode.flags & FlowFlags.PostFinally) {
                    return getTypeFromPostFinallyFlowNode(curFlowNode as FlowPostFinally);
                }

                if (curFlowNode.flags & FlowFlags.Start) {
                    return setCacheEntry(curFlowNode, options?.typeAtStart?.type, !!options?.typeAtStart?.isIncomplete);
                }

                if (curFlowNode.flags & FlowFlags.WildcardImport) {
                    const wildcardImportFlowNode = curFlowNode as FlowWildcardImport;
                    if (reference && reference.nodeType === ParseNodeType.Name) {
                        const nameValue = reference.d.value;
                        if (wildcardImportFlowNode.names.some((name) => name === nameValue)) {
                            return preventRecursion(curFlowNode, () => {
                                const type = getTypeFromWildcardImport(wildcardImportFlowNode, nameValue);
                                return setCacheEntry(curFlowNode, type, /* isIncomplete */ false);
                            });
                        }
                    }

                    curFlowNode = wildcardImportFlowNode.antecedent;
                    continue;
                }

                // We shouldn't get here.
                fail('Unexpected flow node flags');
            }
        }

        function getTypeFromBranchFlowNode(branchNode: FlowLabel): FlowNodeTypeResult {
            const typesToCombine: Type[] = [];

            let sawIncomplete = false;

            for (const antecedent of branchNode.antecedents) {
                const flowTypeResult = getTypeFromFlowNode(antecedent);

                if (reference === undefined && flowTypeResult.type && !isNever(flowTypeResult.type)) {
                    // If we're solving for "reachability", and we have now proven
                    // reachability, there's no reason to do more work. The type we
                    // return here doesn't matter as long as it's not undefined.
                    return setCacheEntry(branchNode, UnknownType.create(), /* isIncomplete */ false);
                }

                if (flowTypeResult.isIncomplete) {
                    sawIncomplete = true;
                }

                if (flowTypeResult.type) {
                    typesToCombine.push(flowTypeResult.type);
                }
            }

            const effectiveType = typesToCombine.length > 0 ? combineTypes(typesToCombine) : undefined;

            return setCacheEntry(branchNode, effectiveType, sawIncomplete);
        }

        function getTypeFromLoopFlowNode(
            loopNode: FlowLabel,
            cacheEntry: FlowNodeTypeResult | undefined
        ): FlowNodeTypeResult {
            // The type result from one antecedent may depend on the type
            // result from another, so loop up to one time for each
            // antecedent in the loop.
            const maxAttemptCount = loopNode.antecedents.length;

            if (cacheEntry === undefined) {
                // We haven't been here before, so create a new incomplete cache entry.
                cacheEntry = setCacheEntry(
                    loopNode,
                    reference ? undefined : UnknownType.create(),
                    /* isIncomplete */ true
                );
            } else if (
                cacheEntry.incompleteSubtypes &&
                cacheEntry.incompleteSubtypes.length === loopNode.antecedents.length &&
                cacheEntry.incompleteSubtypes.some((subtype) => subtype.isPending)
            ) {
                // If entries have been added for all antecedents and there are pending entries
                // that have not been evaluated even once, treat it as incomplete. We clean
                // any incomplete unknowns from the type here to assist with type convergence.
                return FlowNodeTypeResult.create(
                    cleanIncompleteUnknownForCacheEntry(cacheEntry),
                    /* isIncomplete */ true
                );
            }

            let attemptCount = 0;

            while (true) {
                let sawIncomplete = false;
                // A reentrant reachability query can start with an existing pending subtype.
                let sawPending =
                    reference === undefined &&
                    (cacheEntry.incompleteSubtypes?.some((subtype) => subtype.isPending) ?? false);
                let isProvenReachable =
                    reference === undefined &&
                    cacheEntry.incompleteSubtypes?.some((subtype) => subtype.type !== undefined);
                let firstAntecedentTypeIsIncomplete = false;
                let firstAntecedentTypeIsPending = false;

                loopNode.antecedents.forEach((antecedent, index) => {
                    // If we've trying to determine reachability and we've already proven
                    // reachability, then we're done.
                    if (reference === undefined && isProvenReachable) {
                        return;
                    }

                    if (firstAntecedentTypeIsPending && index > 0) {
                        return;
                    }

                    cacheEntry = getCacheEntry(loopNode)!;

                    // Is this entry marked "pending"? If so, we have recursed and there
                    // is another call on the stack that is actively evaluating this
                    // antecedent. Skip it here to avoid infinite recursion but note that
                    // we skipped a "pending" antecedent.
                    if (
                        cacheEntry.incompleteSubtypes &&
                        index < cacheEntry.incompleteSubtypes.length &&
                        cacheEntry.incompleteSubtypes[index].isPending
                    ) {
                        // In rare circumstances, it's possible for a code flow graph with
                        // nested loops to hit the case where the first antecedent is marked
                        // as pending. In this case, we'll evaluate only the first antecedent
                        // again even though it's pending. We're guaranteed to make forward
                        // progress with the first antecedent, and that will allow us to establish
                        // an initial type for this expression, but we don't want to evaluate
                        // any other antecedents in this case because this could result in
                        // infinite recursion.
                        if (index === 0) {
                            firstAntecedentTypeIsPending = true;
                        } else {
                            sawIncomplete = true;
                            sawPending = true;
                            return;
                        }
                    }

                    // Have we already been here (i.e. does the entry exist and is
                    // not marked "pending")? If so, we can use the type that was already
                    // computed if it is complete.
                    const subtypeEntry =
                        cacheEntry.incompleteSubtypes !== undefined && index < cacheEntry.incompleteSubtypes.length
                            ? cacheEntry.incompleteSubtypes[index]
                            : undefined;
                    if (subtypeEntry === undefined || (!subtypeEntry?.isPending && subtypeEntry?.isIncomplete)) {
                        const entryEvaluationCount = subtypeEntry === undefined ? 0 : subtypeEntry.evaluationCount;

                        // Does it look like this will never converge? If so, stick with the
                        // previously-computed type for this entry.
                        if (entryEvaluationCount >= maxConvergenceAttemptLimit) {
                            // Log this only once.
                            if (!maxConvergenceLimitHit && enablePrintConvergenceLimitHit) {
                                console.log('Types failed to converge during code flow analysis');
                            }
                            maxConvergenceLimitHit = true;
                            return;
                        }

                        // Set this entry to "pending" to prevent infinite recursion.
                        // We'll mark it "not pending" below.
                        cacheEntry = setIncompleteSubtype(
                            loopNode,
                            index,
                            subtypeEntry?.type ?? UnknownType.create(/* isIncomplete */ true),
                            /* isIncomplete */ true,
                            /* isPending */ true,
                            entryEvaluationCount
                        );

                        try {
                            const flowTypeResult = getTypeFromFlowNode(antecedent);

                            if (flowTypeResult.isIncomplete) {
                                sawIncomplete = true;

                                if (index === 0) {
                                    firstAntecedentTypeIsIncomplete = true;
                                }
                            }

                            cacheEntry = setIncompleteSubtype(
                                loopNode,
                                index,
                                flowTypeResult.type ??
                                    (flowTypeResult.isIncomplete
                                        ? UnknownType.create(/* isIncomplete */ true)
                                        : NeverType.createNever()),
                                flowTypeResult.isIncomplete,
                                /* isPending */ firstAntecedentTypeIsPending,
                                entryEvaluationCount + 1
                            );
                        } catch (e) {
                            cacheEntry = setIncompleteSubtype(
                                loopNode,
                                index,
                                UnknownType.create(/* isIncomplete */ true),
                                /* isIncomplete */ true,
                                /* isPending */ firstAntecedentTypeIsPending,
                                entryEvaluationCount + 1
                            );
                            throw e;
                        }
                    }

                    if (reference === undefined && cacheEntry?.type !== undefined) {
                        isProvenReachable = true;
                    }
                });

                if (isProvenReachable) {
                    // If we saw a pending entry, do not save over the top of the cache
                    // entry because we'll overwrite a pending evaluation. The type that
                    // we return here doesn't matter as long as it's not undefined.
                    return sawPending
                        ? FlowNodeTypeResult.create(UnknownType.create(), /* isIncomplete */ false)
                        : setCacheEntry(loopNode, UnknownType.create(), /* isIncomplete */ false);
                }

                let effectiveType = cacheEntry.type;
                if (sawIncomplete) {
                    // If there is an incomplete "Unknown" type within a union type, remove
                    // it. Otherwise we might end up resolving the cycle with a type
                    // that includes an undesirable unknown.
                    if (effectiveType) {
                        const cleanedType = cleanIncompleteUnknown(effectiveType);
                        if (cleanedType !== effectiveType) {
                            effectiveType = cleanedType;
                        }
                    }
                }

                if (!sawIncomplete || attemptCount >= maxAttemptCount) {
                    // If we were able to evaluate a type along at least one antecedent
                    // path, mark it as complete. If we couldn't evaluate a type along
                    // any antecedent path, assume that some recursive call further
                    // up the stack will be able to produce a valid type.
                    let reportIncomplete = sawIncomplete;
                    if (
                        sawIncomplete &&
                        !sawPending &&
                        !isGetTypeFromCodeFlowPending(flowNodeTypeCacheSet, referenceKeyWithSymbolId) &&
                        effectiveType &&
                        !isIncompleteUnknown(effectiveType) &&
                        !firstAntecedentTypeIsIncomplete
                    ) {
                        reportIncomplete = false;
                    }

                    // If we saw a pending or incomplete entry, do not save over the top
                    // of the cache entry because we'll overwrite the partial result.
                    if (sawPending || sawIncomplete) {
                        if (!reportIncomplete) {
                            // Bump the generation count because we need to recalculate
                            // other incomplete types based on this now-complete type.
                            flowIncompleteGeneration++;
                        }

                        return FlowNodeTypeResult.create(effectiveType, reportIncomplete);
                    }

                    // If the first antecedent was pending, we skipped all of the other
                    // antecedents, so the type is incomplete.
                    if (firstAntecedentTypeIsPending) {
                        return FlowNodeTypeResult.create(effectiveType, /* isIncomplete */ true);
                    }

                    return setCacheEntry(loopNode, effectiveType, /* isIncomplete */ false);
                }

                attemptCount++;
            }
        }

        function getTypeFromPreFinallyGateFlowNode(preFinallyFlowNode: FlowPreFinallyGate): FlowNodeTypeResult {
            // Is the finally gate closed?
            if (flowNodeTypeCache.closedFinallyGateNodes?.has(preFinallyFlowNode.id)) {
                return FlowNodeTypeResult.create(/* type */ undefined, /* isIncomplete */ false);
            }

            const flowTypeResult = getTypeFromFlowNode(preFinallyFlowNode.antecedent);

            // We want to cache the type only if we're evaluating the "gate closed" path.
            deleteCacheEntry(preFinallyFlowNode);

            return FlowNodeTypeResult.create(flowTypeResult.type, flowTypeResult.isIncomplete);
        }

        function getTypeFromPostFinallyFlowNode(postFinallyFlowNode: FlowPostFinally): FlowNodeTypeResult {
            const wasGateClosed = !!flowNodeTypeCache.closedFinallyGateNodes?.has(
                postFinallyFlowNode.preFinallyGate.id
            );
            try {
                let closedGates = flowNodeTypeCache.closedFinallyGateNodes;
                if (!closedGates) {
                    closedGates = new Set<number>();
                    flowNodeTypeCache.closedFinallyGateNodes = closedGates;
                }
                closedGates.add(postFinallyFlowNode.preFinallyGate.id);
                let flowTypeResult: FlowNodeTypeResult | undefined;

                // Use speculative mode for the remainder of the finally suite
                // because the final types within this parse node block should be
                // evaluated when the gate is open.
                evaluator.useSpeculativeMode(postFinallyFlowNode.finallyNode, () => {
                    flowTypeResult = getTypeFromFlowNode(postFinallyFlowNode.antecedent);
                });

                // If the type is incomplete, don't write back to the cache.
                return flowTypeResult!.isIncomplete
                    ? flowTypeResult!
                    : setCacheEntry(postFinallyFlowNode, flowTypeResult!.type, /* isIncomplete */ false);
            } finally {
                if (!wasGateClosed) {
                    const closedGates = flowNodeTypeCache.closedFinallyGateNodes;
                    if (closedGates) {
                        closedGates.delete(postFinallyFlowNode.preFinallyGate.id);
                        if (closedGates.size === 0) {
                            flowNodeTypeCache.closedFinallyGateNodes = undefined;
                        }
                    }
                }
            }
        }

        if (!flowNode) {
            // This should happen only in cases where we're evaluating
            // parse nodes that are created after the initial parse
            // (namely, string literals that are used for forward
            // referenced types).
            return FlowNodeTypeResult.create(options?.typeAtStart?.type, !!options?.typeAtStart?.isIncomplete);
        }

        const result = getTypeFromFlowNode(flowNode);
        // The proof is local to this reference's flow; it must not escape into inferred types.
        if (
            flowNodeTypeCache.mayHaveExactStringFlow &&
            result.type &&
            isClassInstance(result.type) &&
            result.type.priv.isExactStringFlow
        ) {
            result.type = ClassType.cloneExactStringFlow(result.type, false);
        } else if (
            flowNodeTypeCache.mayHaveExactStringFlow &&
            result.type &&
            isUnion(result.type) &&
            result.type.priv.subtypes.some((subtype) => isClassInstance(subtype) && subtype.priv.isExactStringFlow)
        ) {
            result.type = mapSubtypes(
                result.type,
                (subtype) =>
                    isClassInstance(subtype) && subtype.priv.isExactStringFlow
                        ? ClassType.cloneExactStringFlow(subtype, false)
                        : subtype,
                { retainTypeAlias: true }
            );
        }
        return result;
    }

    // Creates a new code flow analyzer that can be used to narrow the types
    // of the expressions within an execution context. Each code flow analyzer
    // instance maintains a cache of types it has already determined.
    function createCodeFlowAnalyzer(): CodeFlowAnalyzer {
        return new CodeFlowAnalyzerImpl(getTypeFromCodeFlow);
    }

    // Proves presence only for this indexed read, without attaching a key/value
    // correlation to types that can escape the guard's execution.
    function isKeyPresentInTypedDict(node: IndexNode): boolean {
        const flowNode = nodeInfo.getFlowNode(node);
        const reference = node.d.leftExpr;
        const key = node.d.items[0].d.valueExpr;
        if (!flowNode || !isCodeFlowSupportedForReference(reference) || !isCodeFlowSupportedForReference(key)) {
            return false;
        }

        function getReferenceRoot(expression: ExpressionNode): ExpressionNode {
            while (expression.nodeType === ParseNodeType.MemberAccess || expression.nodeType === ParseNodeType.Index) {
                expression = expression.d.leftExpr;
            }
            return expression;
        }

        function getRootSymbolId(expression: ExpressionNode): number | undefined {
            expression = getReferenceRoot(expression);
            if (expression.nodeType === ParseNodeType.AssignmentExpression) {
                expression = expression.d.name;
            }
            return expression.nodeType === ParseNodeType.Name
                ? evaluator.lookUpSymbolRecursive(expression, expression.d.value, /* honorCodeFlow */ false)?.symbol.id
                : undefined;
        }

        function getPresenceScope(expression: ParseNode) {
            let scope = getEvaluationScopeNode(expression, nodeInfo).node;
            while (
                scope.nodeType === ParseNodeType.Comprehension &&
                (scope.parent?.nodeType === ParseNodeType.List ||
                    scope.parent?.nodeType === ParseNodeType.Set ||
                    scope.parent?.nodeType === ParseNodeType.Dictionary)
            ) {
                scope = getEvaluationScopeNode(scope.parent, nodeInfo).node;
            }
            return scope;
        }

        function matches(reference: ExpressionNode, expression: ExpressionNode): boolean {
            if (!isMatchingExpression(reference, expression)) {
                return false;
            }
            const symbolId = getRootSymbolId(reference);
            return symbolId !== undefined && symbolId === getRootSymbolId(expression);
        }

        const pending = [flowNode];
        const visited = new Set<number>();
        const maxPresenceFlowNodes = 256;
        const presenceScope = getPresenceScope(node);

        while (pending.length > 0) {
            evaluator.checkForCancellation();
            const current = pending.pop()!;
            if (visited.has(current.id)) {
                continue;
            }
            visited.add(current.id);
            if (visited.size > maxPresenceFlowNodes) {
                return false;
            }

            if (current.flags & (FlowFlags.UnreachableStructural | FlowFlags.UnreachableStaticCondition)) {
                continue;
            }

            if (current.flags & FlowFlags.Call) {
                const call = current as FlowCall;
                const callee = call.node.d.leftExpr;
                // The implicit reveal_type is a checker intrinsic, not a
                // potentially mutating call. Its arguments still precede it.
                if (
                    isImplicitRevealTypeName(callee) &&
                    !evaluator.lookUpSymbolRecursive(callee, callee.d.value, /* honorCodeFlow */ false)
                ) {
                    pending.push(call.antecedent);
                    continue;
                }
                return false;
            }

            if (current.flags & (FlowFlags.TrueCondition | FlowFlags.FalseCondition)) {
                const condition = current as FlowCondition;
                const expression = condition.expression;
                if (
                    expression.nodeType === ParseNodeType.BinaryOperation &&
                    (expression.d.operator === OperatorType.In || expression.d.operator === OperatorType.NotIn) &&
                    matches(key, expression.d.leftExpr) &&
                    matches(reference, expression.d.rightExpr)
                ) {
                    const rightRoot = getReferenceRoot(expression.d.rightExpr);
                    // The left operand was evaluated before any rebinding in the right operand.
                    // A self-assignment is inert, but other assignments may invalidate that key.
                    if (
                        rightRoot.nodeType === ParseNodeType.AssignmentExpression &&
                        !isMatchingExpression(rightRoot.d.name, rightRoot.d.rightExpr)
                    ) {
                        return false;
                    }
                    if (getPresenceScope(expression) !== presenceScope) {
                        return false;
                    }
                    if ((expression.d.operator === OperatorType.In) === !!(current.flags & FlowFlags.TrueCondition)) {
                        continue;
                    }
                    return false;
                }
                pending.push(condition.antecedent);
                continue;
            }

            if (current.flags & (FlowFlags.Assignment | FlowFlags.Mutation)) {
                const assignment = current as FlowAssignment;
                if (
                    current.flags & FlowFlags.Unbind ||
                    matches(reference, assignment.node) ||
                    matches(key, assignment.node) ||
                    isPartialMatchingExpression(reference, assignment.node) ||
                    isPartialMatchingExpression(key, assignment.node) ||
                    // A mutation through an alias can replace part of a member
                    // or indexed reference even if its spelling does not match.
                    ((reference.nodeType !== ParseNodeType.Name || key.nodeType !== ParseNodeType.Name) &&
                        (assignment.node.nodeType === ParseNodeType.MemberAccess ||
                            assignment.node.nodeType === ParseNodeType.Index))
                ) {
                    return false;
                }
                pending.push(assignment.antecedent);
                continue;
            }

            if (current.flags & FlowFlags.BranchLabel && !(current.flags & FlowFlags.PostContextManager)) {
                pending.push(...(current as FlowLabel).antecedents);
                continue;
            }

            if (
                current.flags &
                (FlowFlags.VariableAnnotation | FlowFlags.TrueNeverCondition | FlowFlags.FalseNeverCondition)
            ) {
                pending.push((current as FlowVariableAnnotation | FlowCondition).antecedent);
                continue;
            }

            // Do not carry the proof across calls, loop backedges, scope entries,
            // or exception-handling gates whose effects are not established here.
            return false;
        }
        return true;
    }

    // Determines whether the specified flowNode can be reached by any
    // control flow path within the execution context. If sourceFlowNode
    // is specified, it returns true only if at least one control flow
    // path passes through sourceFlowNode.
    function getFlowNodeReachability(
        flowNode: FlowNode,
        sourceFlowNode?: FlowNode,
        ignoreNoReturn = false
    ): Reachability {
        // Protect against infinite recursion before consulting reachabilityCache
        // so re-entrant calls for the same flow node return Reachable even if a
        // cached entry already exists.
        if (isReachableRecursionSet.has(flowNode.id)) {
            return Reachability.Reachable;
        }

        if (!enablePrintControlFlowGraph && !ignoreNoReturn) {
            if (!sourceFlowNode) {
                const cached = reachabilityCache.get(flowNode.id);
                if (cached !== undefined) {
                    return cached;
                }
            } else {
                const cached = reachabilityFromCache.get(flowNode.id)?.get(sourceFlowNode.id);
                if (cached !== undefined) {
                    return cached;
                }
            }
        }

        const visitedFlowNodeSet = new Set<number>();
        let closedFinallyGateSet: Set<number> | undefined;

        if (enablePrintControlFlowGraph) {
            printControlFlowGraph(flowNode, /* reference */ undefined, 'getFlowNodeReachability');
        }

        function cacheReachabilityResult(targetFlowNode: FlowNode, reachability: Reachability): Reachability {
            // If there is a finally gate set or ignoreNoReturn is set, we will not cache
            // the results because this can affect the reachability.
            if (ignoreNoReturn || (closedFinallyGateSet && closedFinallyGateSet.size > 0)) {
                return reachability;
            }

            if (!sourceFlowNode) {
                reachabilityCache.set(targetFlowNode.id, reachability);
            } else {
                let fromMap = reachabilityFromCache.get(targetFlowNode.id);
                if (!fromMap) {
                    fromMap = new Map<number, Reachability>();
                    reachabilityFromCache.set(targetFlowNode.id, fromMap);
                }
                fromMap.set(sourceFlowNode.id, reachability);
            }

            return reachability;
        }

        function getFlowNodeReachabilityRecursive(flowNode: FlowNode, recursionCount = 0): Reachability {
            // Cut off the recursion at some point to prevent a stack overflow.
            const maxFlowNodeReachableRecursionCount = 64;
            if (recursionCount > maxFlowNodeReachableRecursionCount) {
                return Reachability.Reachable;
            }
            recursionCount++;

            let curFlowNode = flowNode;
            let linearSteps = 0;
            let linearPath: FlowNode[] | undefined;

            function cacheLinearPath(result: Reachability): Reachability {
                if (
                    linearPath &&
                    !sourceFlowNode &&
                    !ignoreNoReturn &&
                    (!closedFinallyGateSet || closedFinallyGateSet.size === 0)
                ) {
                    for (let i = 0; i < linearPath.length; i++) {
                        reachabilityCache.set(linearPath[i].id, result);
                    }
                }
                return result;
            }

            while (true) {
                if (curFlowNode === sourceFlowNode) {
                    return Reachability.Reachable;
                }

                // See if we've already cached this result.
                if (!ignoreNoReturn && (!closedFinallyGateSet || closedFinallyGateSet.size === 0)) {
                    if (!sourceFlowNode) {
                        const cached = reachabilityCache.get(curFlowNode.id);
                        if (cached !== undefined) {
                            return cacheLinearPath(cached);
                        }
                    } else {
                        const reachabilityFrom = reachabilityFromCache.get(curFlowNode.id)?.get(sourceFlowNode.id);
                        if (reachabilityFrom !== undefined) {
                            return reachabilityFrom;
                        }
                    }
                }

                // If we've already visited this node, we can assume
                // it wasn't reachable.
                if (visitedFlowNodeSet.has(curFlowNode.id)) {
                    return Reachability.UnreachableStructural;
                }

                // Note that we've been here before.
                visitedFlowNodeSet.add(curFlowNode.id);

                // If this node is part of a pre-indexed linear flow run, jump directly
                // across the entire run in O(1).
                if (linearSteps >= linearFlowRunLookupThreshold && linearFlowRuns.size > 0) {
                    const runEntry = linearFlowRuns.get(curFlowNode.id);
                    if (runEntry) {
                        if (sourceFlowNode) {
                            const srcEntry = linearFlowRuns.get(sourceFlowNode.id);
                            if (srcEntry && srcEntry.run === runEntry.run && srcEntry.offset <= runEntry.offset) {
                                return Reachability.Reachable;
                            }
                        }
                        curFlowNode = runEntry.run.antecedent;
                        linearSteps = 0;
                        continue;
                    }
                }
                linearSteps++;

                if (curFlowNode.flags & FlowFlags.UnreachableStructural) {
                    return cacheLinearPath(Reachability.UnreachableStructural);
                }

                if (curFlowNode.flags & FlowFlags.UnreachableStaticCondition) {
                    return cacheLinearPath(Reachability.UnreachableStaticCondition);
                }

                if (
                    curFlowNode.flags &
                    (FlowFlags.VariableAnnotation |
                        FlowFlags.Assignment |
                        FlowFlags.Mutation |
                        FlowFlags.WildcardImport |
                        FlowFlags.ExhaustedMatch)
                ) {
                    const typedFlowNode = curFlowNode as
                        | FlowVariableAnnotation
                        | FlowAssignment
                        | FlowWildcardImport
                        | FlowExhaustedMatch;
                    if (
                        !sourceFlowNode &&
                        !ignoreNoReturn &&
                        (!closedFinallyGateSet || closedFinallyGateSet.size === 0)
                    ) {
                        (linearPath ??= []).push(curFlowNode);
                    }
                    curFlowNode = typedFlowNode.antecedent;
                    continue;
                }

                if (curFlowNode.flags & FlowFlags.NarrowForPattern) {
                    const patternFlowNode = curFlowNode as FlowNarrowForPattern;

                    const typeResult = evaluator.evaluateTypeForSubnode(patternFlowNode.statement, () => {
                        if (patternFlowNode.statement.nodeType === ParseNodeType.Case) {
                            evaluator.evaluateTypesForCaseStatement(patternFlowNode.statement);
                        } else {
                            evaluator.evaluateTypesForMatchStatement(patternFlowNode.statement);
                        }
                    });

                    if (typeResult && isNever(typeResult.type)) {
                        return Reachability.UnreachableByAnalysis;
                    }

                    curFlowNode = patternFlowNode.antecedent;
                    continue;
                }

                if (
                    curFlowNode.flags &
                    (FlowFlags.TrueCondition |
                        FlowFlags.FalseCondition |
                        FlowFlags.TrueNeverCondition |
                        FlowFlags.FalseNeverCondition)
                ) {
                    const conditionalFlowNode = curFlowNode as FlowCondition;
                    if (conditionalFlowNode.reference) {
                        // Make sure the reference type has a declared type. If not,
                        // don't bother trying to infer its type because that would be
                        // too expensive.
                        const symbolWithScope = evaluator.lookUpSymbolRecursive(
                            conditionalFlowNode.reference,
                            conditionalFlowNode.reference.d.value,
                            /* honorCodeFlow */ false
                        );

                        if (symbolWithScope && symbolWithScope.symbol.hasTypedDeclarations()) {
                            let isUnreachable = false;

                            const typeNarrowingCallback = getTypeNarrowingCallback(
                                evaluator,
                                conditionalFlowNode.reference!,
                                conditionalFlowNode.expression,
                                !!(
                                    conditionalFlowNode.flags &
                                    (FlowFlags.TrueCondition | FlowFlags.TrueNeverCondition)
                                ),
                                nodeInfo
                            );

                            if (typeNarrowingCallback) {
                                const refTypeInfo = evaluator.getTypeOfExpression(conditionalFlowNode.reference!);

                                const narrowedTypeResult = applyTypeNarrowingCallback(
                                    typeNarrowingCallback,
                                    refTypeInfo.type
                                );
                                const narrowedType = narrowedTypeResult?.type ?? refTypeInfo.type;

                                if (isNever(narrowedType) && !refTypeInfo.isIncomplete) {
                                    isUnreachable = true;
                                }
                            }

                            if (isUnreachable) {
                                return Reachability.UnreachableByAnalysis;
                            }
                        }
                    }

                    curFlowNode = conditionalFlowNode.antecedent;
                    continue;
                }

                if (curFlowNode.flags & FlowFlags.Call) {
                    const callFlowNode = curFlowNode as FlowCall;

                    // If this function returns a "NoReturn" type, that means
                    // it always raises an exception or otherwise doesn't return,
                    // so we can assume that the code before this is unreachable.
                    if (!ignoreNoReturn && isCallNoReturn(evaluator, callFlowNode)) {
                        return cacheLinearPath(Reachability.UnreachableByAnalysis);
                    }

                    if (
                        !sourceFlowNode &&
                        !ignoreNoReturn &&
                        (!closedFinallyGateSet || closedFinallyGateSet.size === 0)
                    ) {
                        (linearPath ??= []).push(curFlowNode);
                    }
                    curFlowNode = callFlowNode.antecedent;
                    continue;
                }

                if (curFlowNode.flags & (FlowFlags.BranchLabel | FlowFlags.LoopLabel)) {
                    if (curFlowNode.flags & FlowFlags.PostContextManager) {
                        // Determine whether any of the context managers support exception
                        // suppression. If not, none of its antecedents are reachable.
                        const contextMgrNode = curFlowNode as FlowPostContextManagerLabel;
                        if (
                            !contextMgrNode.expressions.some((expr) =>
                                isExceptionContextManager(evaluator, expr, contextMgrNode.isAsync)
                            )
                        ) {
                            return Reachability.UnreachableByAnalysis;
                        }
                    }

                    const labelNode = curFlowNode as FlowLabel;
                    let unreachableByType = false;
                    let unreachableByStaticCondition = false;
                    for (const antecedent of labelNode.antecedents) {
                        const reachability = getFlowNodeReachabilityRecursive(antecedent, recursionCount);
                        if (reachability === Reachability.Reachable) {
                            return cacheLinearPath(cacheReachabilityResult(curFlowNode, reachability));
                        } else if (reachability === Reachability.UnreachableByAnalysis) {
                            unreachableByType = true;
                        } else if (reachability === Reachability.UnreachableStaticCondition) {
                            unreachableByStaticCondition = true;
                        }
                    }
                    return unreachableByType
                        ? Reachability.UnreachableByAnalysis
                        : unreachableByStaticCondition
                        ? Reachability.UnreachableStaticCondition
                        : Reachability.UnreachableStructural;
                }

                if (curFlowNode.flags & FlowFlags.Start) {
                    // If we hit the start but were looking for a particular source flow
                    // node, return false. Otherwise, the start is what we're looking for.
                    return sourceFlowNode
                        ? Reachability.UnreachableByAnalysis
                        : cacheLinearPath(Reachability.Reachable);
                }

                if (curFlowNode.flags & FlowFlags.PreFinallyGate) {
                    const preFinallyFlowNode = curFlowNode as FlowPreFinallyGate;
                    if (closedFinallyGateSet?.has(preFinallyFlowNode.id)) {
                        return Reachability.UnreachableByAnalysis;
                    }

                    curFlowNode = preFinallyFlowNode.antecedent;
                    continue;
                }

                if (curFlowNode.flags & FlowFlags.PostFinally) {
                    const postFinallyFlowNode = curFlowNode as FlowPostFinally;
                    const wasGateClosed = !!closedFinallyGateSet?.has(postFinallyFlowNode.preFinallyGate.id);

                    try {
                        closedFinallyGateSet ??= new Set<number>();
                        closedFinallyGateSet.add(postFinallyFlowNode.preFinallyGate.id);
                        return getFlowNodeReachabilityRecursive(postFinallyFlowNode.antecedent, recursionCount);
                    } finally {
                        if (!wasGateClosed) {
                            closedFinallyGateSet?.delete(postFinallyFlowNode.preFinallyGate.id);
                        }
                    }
                }

                // We shouldn't get here.
                fail('Unexpected flow node flags');
                return Reachability.Reachable;
            }
        }

        isReachableRecursionSet.add(flowNode.id);

        try {
            return cacheReachabilityResult(flowNode, getFlowNodeReachabilityRecursive(flowNode));
        } finally {
            isReachableRecursionSet.delete(flowNode.id);
        }
    }

    // Determines whether the specified typeVar, which is assumed to be constrained,
    // can be narrowed to one of its constrained types based on isinstance type
    // guard checks.
    function narrowConstrainedTypeVar(flowNode: FlowNode, typeVar: TypeVarType): ClassType | undefined {
        assert(!isParamSpec(typeVar));
        assert(!isTypeVarTuple(typeVar));
        assert(!TypeVarType.hasBound(typeVar));
        assert(TypeVarType.hasConstraints(typeVar));

        const visitedFlowNodeMap = new Set<number>();
        const startingConstraints: ClassType[] = [];

        for (const constraint of typeVar.shared.constraints) {
            if (isClassInstance(constraint)) {
                startingConstraints.push(constraint);
            } else {
                // If one or more constraints are Unknown, Any, union types, etc.,
                // we can't narrow them.
                return undefined;
            }
        }

        function narrowConstrainedTypeVarRecursive(flowNode: FlowNode, typeVar: TypeVarType): ClassType[] {
            let curFlowNode = flowNode;

            while (true) {
                if (visitedFlowNodeMap.has(curFlowNode.id)) {
                    return startingConstraints;
                }

                if (
                    curFlowNode.flags &
                    (FlowFlags.UnreachableStaticCondition | FlowFlags.UnreachableStructural | FlowFlags.Start)
                ) {
                    return startingConstraints;
                }

                if (
                    curFlowNode.flags &
                    (FlowFlags.VariableAnnotation |
                        FlowFlags.Assignment |
                        FlowFlags.Mutation |
                        FlowFlags.WildcardImport |
                        FlowFlags.TrueNeverCondition |
                        FlowFlags.FalseNeverCondition |
                        FlowFlags.ExhaustedMatch |
                        FlowFlags.PostFinally |
                        FlowFlags.PreFinallyGate |
                        FlowFlags.Call)
                ) {
                    const typedFlowNode = curFlowNode as
                        | FlowVariableAnnotation
                        | FlowAssignment
                        | FlowWildcardImport
                        | FlowExhaustedMatch
                        | FlowPostFinally
                        | FlowPreFinallyGate
                        | FlowCall;
                    curFlowNode = typedFlowNode.antecedent;
                    continue;
                }

                // Handle a case statement with a class pattern.
                if (curFlowNode.flags & FlowFlags.NarrowForPattern) {
                    const narrowForPatternFlowNode = curFlowNode as FlowNarrowForPattern;
                    if (narrowForPatternFlowNode.statement.nodeType === ParseNodeType.Case) {
                        const subjectType = evaluator.getTypeOfExpression(
                            narrowForPatternFlowNode.subjectExpression
                        ).type;

                        if (isCompatibleWithConstrainedTypeVar(subjectType, typeVar)) {
                            const patternNode = narrowForPatternFlowNode.statement.d.pattern;

                            if (
                                patternNode.nodeType === ParseNodeType.PatternAs &&
                                patternNode.d.orPatterns.length === 1 &&
                                patternNode.d.orPatterns[0].nodeType === ParseNodeType.PatternClass
                            ) {
                                const classPatternNode = patternNode.d.orPatterns[0];

                                const classType = evaluator.getTypeOfExpression(
                                    classPatternNode.d.className,
                                    EvalFlags.CallBaseDefaults
                                ).type;

                                if (isInstantiableClass(classType)) {
                                    const priorRemainingConstraints = narrowConstrainedTypeVarRecursive(
                                        narrowForPatternFlowNode.antecedent,
                                        typeVar
                                    );

                                    return priorRemainingConstraints.filter((subtype) =>
                                        ClassType.isSameGenericClass(subtype, ClassType.cloneAsInstance(classType))
                                    );
                                }
                            }
                        }
                    }

                    curFlowNode = narrowForPatternFlowNode.antecedent;
                    continue;
                }

                // Handle an isinstance type guard.
                if (curFlowNode.flags & (FlowFlags.TrueCondition | FlowFlags.FalseCondition)) {
                    const conditionFlowNode = curFlowNode as FlowCondition;
                    const testExpression = conditionFlowNode.expression;
                    const isPositiveTest = (curFlowNode.flags & FlowFlags.TrueCondition) !== 0;

                    if (
                        testExpression.nodeType === ParseNodeType.Call &&
                        testExpression.d.leftExpr.nodeType === ParseNodeType.Name &&
                        testExpression.d.leftExpr.d.value === 'isinstance' &&
                        testExpression.d.args.length === 2
                    ) {
                        const arg0Expr = testExpression.d.args[0].d.valueExpr;

                        const arg0Type = evaluator.getTypeOfExpression(arg0Expr).type;

                        if (isCompatibleWithConstrainedTypeVar(arg0Type, typeVar)) {
                            // Prevent infinite recursion by noting that we've been here before.
                            visitedFlowNodeMap.add(curFlowNode.id);
                            const priorRemainingConstraints = narrowConstrainedTypeVarRecursive(
                                conditionFlowNode.antecedent,
                                typeVar
                            );
                            visitedFlowNodeMap.delete(curFlowNode.id);

                            const arg1Expr = testExpression.d.args[1].d.valueExpr;
                            const arg1Type = evaluator.getTypeOfExpression(
                                arg1Expr,
                                EvalFlags.AllowMissingTypeArgs |
                                    EvalFlags.StrLiteralAsType |
                                    EvalFlags.NoParamSpec |
                                    EvalFlags.NoTypeVarTuple |
                                    EvalFlags.NoFinal |
                                    EvalFlags.NoSpecialize
                            ).type;

                            if (isInstantiableClass(arg1Type)) {
                                return priorRemainingConstraints.filter((subtype) => {
                                    if (ClassType.isSameGenericClass(subtype, ClassType.cloneAsInstance(arg1Type))) {
                                        return isPositiveTest;
                                    } else {
                                        return !isPositiveTest;
                                    }
                                });
                            }
                        }
                    }

                    curFlowNode = conditionFlowNode.antecedent;
                    continue;
                }

                if (curFlowNode.flags & (FlowFlags.BranchLabel | FlowFlags.LoopLabel)) {
                    const labelNode = curFlowNode as FlowLabel;
                    const newConstraints: ClassType[] = [];

                    // Prevent infinite recursion by noting that we've been here before.
                    visitedFlowNodeMap.add(curFlowNode.id);
                    for (const antecedent of labelNode.antecedents) {
                        const constraintsToAdd = narrowConstrainedTypeVarRecursive(antecedent, typeVar);

                        for (const constraint of constraintsToAdd) {
                            if (!newConstraints.some((t) => isTypeSame(t, constraint))) {
                                newConstraints.push(constraint);
                            }
                        }
                    }
                    visitedFlowNodeMap.delete(curFlowNode.id);

                    return newConstraints;
                }

                // We shouldn't get here.
                fail('Unexpected flow node flags');
                return startingConstraints;
            }
        }

        const narrowedConstrainedType = narrowConstrainedTypeVarRecursive(flowNode, typeVar);

        // Have we narrowed the typeVar to a single constraint?
        return narrowedConstrainedType.length === 1 ? narrowedConstrainedType[0] : undefined;
    }

    // Determines whether a specified type is the same as a constrained
    // TypeVar or is conditioned on that same TypeVar or is some union of
    // the above.
    function isCompatibleWithConstrainedTypeVar(type: Type, typeVar: TypeVarType) {
        let isCompatible = true;
        doForEachSubtype(type, (subtype) => {
            if (isTypeVar(subtype)) {
                if (!isTypeSame(subtype, typeVar)) {
                    isCompatible = false;
                }
            } else if (subtype.props?.condition) {
                if (
                    !subtype.props.condition.some(
                        (condition) =>
                            TypeVarType.hasConstraints(condition.typeVar) &&
                            condition.typeVar.priv.nameWithScope === typeVar.priv.nameWithScope
                    )
                ) {
                    isCompatible = false;
                }
            } else {
                isCompatible = false;
            }
        });

        return isCompatible;
    }

    // Determines whether a call associated with this flow node returns a NoReturn
    // type, thus preventing further traversal of the code flow graph.
    function isCallNoReturn(evaluator: TypeEvaluator, flowNode: FlowCall) {
        const node = flowNode.node;

        // See if this information is cached already. Calls within stub files are
        // never added to this cache, so checking it first avoids walking the AST
        // for fileInfo on cache hits.
        const cachedResult = callIsNoReturnCache.get(node.id);
        if (cachedResult !== undefined) {
            if (enablePrintCallNoReturn) {
                console.log(`isCallNoReturn@${flowNode.id} Pre depth ${noReturnAnalysisDepth}`);
                console.log(`isCallNoReturn@${flowNode.id} Post: ${cachedResult ? 'true' : 'false'} (cached)`);
            }

            return cachedResult;
        }

        const fileInfo = nodeInfo.getFileInfo(node);

        // Assume that calls within a pyi file are not "NoReturn" calls.
        if (fileInfo.isStubFile) {
            return false;
        }

        if (enablePrintCallNoReturn) {
            console.log(`isCallNoReturn@${flowNode.id} Pre depth ${noReturnAnalysisDepth}`);
        }

        // See if we've exceeded the max recursion depth.
        if (noReturnAnalysisDepth > maxTypeRecursionCount) {
            return false;
        }

        // Don't attempt to evaluate a lambda call. We need to evaluate these in the
        // context of its arguments.
        if (node.d.leftExpr.nodeType === ParseNodeType.Lambda) {
            return false;
        }

        // Initially set to false to avoid recursion.
        callIsNoReturnCache.set(node.id, false);

        noReturnAnalysisDepth++;

        try {
            let noReturnTypeCount = 0;
            let subtypeCount = 0;

            // Evaluate the call base type.
            const callTypeResult = evaluator.getTypeOfExpression(node.d.leftExpr, EvalFlags.CallBaseDefaults);
            const callType = callTypeResult.type;

            const callSubtypes = isUnion(callType) ? callType.priv.subtypes : [callType];
            for (let callSubtype of callSubtypes) {
                // Track the number of subtypes we've examined.
                subtypeCount++;

                // Any and Unknown can represent callables that return normally, so this call
                // cannot be proven not to return.
                if (isAnyOrUnknown(callSubtype)) {
                    return false;
                }

                const isCallAwaited = node.parent?.nodeType === ParseNodeType.Await;

                let cacheableInstantiableClass: ClassDetailsShared | undefined;
                if (isInstantiableClass(callSubtype)) {
                    const canCacheClass =
                        !isCallAwaited &&
                        !callSubtype.priv.typeArgs &&
                        !callSubtype.priv.includeSubclasses &&
                        noReturnAnalysisDepth === 1;

                    if (canCacheClass && classNewNotNoReturnCache.has(callSubtype.shared)) {
                        continue;
                    }

                    // Does the class have a custom metaclass that implements a `__call__` method?
                    // If so, it will be called instead of `__init__` or `__new__`. We'll assume
                    // in this case that the __call__ method is not a NoReturn type.
                    const metaclassCallResult = getBoundCallMethod(evaluator, node, callSubtype);
                    if (metaclassCallResult) {
                        if (canCacheClass) {
                            classNewNotNoReturnCache.add(callSubtype.shared);
                        }
                        continue;
                    }

                    const newMethodResult = getBoundNewMethod(evaluator, node, callSubtype);
                    if (newMethodResult) {
                        if (isFunctionOrOverloaded(newMethodResult.type)) {
                            if (canCacheClass) {
                                cacheableInstantiableClass = callSubtype.shared;
                            }
                            callSubtype = newMethodResult.type;
                        } else if (canCacheClass) {
                            classNewNotNoReturnCache.add(callSubtype.shared);
                        }
                    } else if (canCacheClass) {
                        classNewNotNoReturnCache.add(callSubtype.shared);
                    }
                } else if (isClassInstance(callSubtype)) {
                    const callMethodType = evaluator.getBoundMagicMethod(callSubtype, '__call__');

                    if (callMethodType) {
                        callSubtype = callMethodType;
                    }
                }

                if (isFunction(callSubtype)) {
                    if (isFunctionNoReturn(callSubtype, isCallAwaited)) {
                        noReturnTypeCount++;
                    } else if (cacheableInstantiableClass) {
                        classNewNotNoReturnCache.add(cacheableInstantiableClass);
                    }
                } else if (isOverloaded(callSubtype)) {
                    let overloadCount = 0;
                    let noReturnOverloadCount = 0;

                    OverloadedType.getOverloads(callSubtype).forEach((overload) => {
                        overloadCount++;

                        if (isFunctionNoReturn(overload, isCallAwaited)) {
                            noReturnOverloadCount++;
                        }
                    });

                    // Was at least one of the overloaded return types NoReturn?
                    if (noReturnOverloadCount > 0) {
                        // Do all of the overloads return NoReturn?
                        if (noReturnOverloadCount === overloadCount) {
                            noReturnTypeCount++;
                        } else {
                            // Perform a more complete evaluation to determine whether
                            // the applicable overload returns a NoReturn.
                            const callResult = evaluator.validateOverloadedArgTypes(
                                node,
                                node.d.args.map((arg) => evaluator.convertNodeToArg(arg)),
                                { type: callSubtype, isIncomplete: callTypeResult.isIncomplete },
                                /* constraints */ undefined,
                                /* skipUnknownArgCheck */ false,
                                /* inferenceContext */ undefined
                            );

                            if (callResult.returnType && isNever(callResult.returnType)) {
                                noReturnTypeCount++;
                            }
                        }
                    } else if (cacheableInstantiableClass) {
                        classNewNotNoReturnCache.add(cacheableInstantiableClass);
                    }
                }
            }

            // The call is considered NoReturn if all subtypes evaluate to NoReturn.
            const callIsNoReturn = subtypeCount > 0 && noReturnTypeCount === subtypeCount;

            // Cache the value for next time.
            callIsNoReturnCache.set(node.id, callIsNoReturn);

            if (enablePrintCallNoReturn) {
                console.log(`isCallNoReturn@${flowNode.id} Post: ${callIsNoReturn ? 'true' : 'false'}`);
            }

            return callIsNoReturn;
        } finally {
            noReturnAnalysisDepth--;
        }
    }

    function isFunctionNoReturn(functionType: FunctionType, isCallAwaited: boolean) {
        const returnType = FunctionType.getEffectiveReturnType(functionType, /* includeInferred */ false);
        if (returnType) {
            if (
                isClassInstance(returnType) &&
                ClassType.isBuiltIn(returnType, ['Coroutine', 'CoroutineType']) &&
                returnType.priv.typeArgs &&
                returnType.priv.typeArgs.length >= 3
            ) {
                if (isNever(returnType.priv.typeArgs[2]) && isCallAwaited) {
                    return true;
                }
            }

            return isNever(returnType);
        } else if (!inferNoReturnForUnannotatedFunctions) {
            return false;
        } else if (functionType.shared.declaration) {
            // If the function is a generator (i.e. it has yield statements)
            // then it is not a "no return" call. Also, don't infer a "no
            // return" type for abstract methods.
            if (
                !functionType.shared.declaration.isGenerator &&
                !FunctionType.isAbstractMethod(functionType) &&
                !FunctionType.isStubDefinition(functionType) &&
                !FunctionType.isPyTypedDefinition(functionType)
            ) {
                // Check specifically for a common idiom where the only statement
                // (other than a possible docstring) is a "raise NotImplementedError".
                const functionStatements = functionType.shared.declaration.node.d.suite.d.statements;

                let foundRaiseNotImplemented = false;
                for (const statement of functionStatements) {
                    if (statement.nodeType !== ParseNodeType.StatementList || statement.d.statements.length !== 1) {
                        break;
                    }

                    const simpleStatement = statement.d.statements[0];
                    if (simpleStatement.nodeType === ParseNodeType.StringList) {
                        continue;
                    }

                    if (simpleStatement.nodeType === ParseNodeType.Raise && simpleStatement.d.expr) {
                        // Check for a raising about 'NotImplementedError' or a subtype thereof.
                        const exceptionType = evaluator.getType(simpleStatement.d.expr);

                        if (
                            exceptionType &&
                            isClass(exceptionType) &&
                            derivesFromStdlibClass(exceptionType, 'NotImplementedError')
                        ) {
                            foundRaiseNotImplemented = true;
                        }
                    }

                    break;
                }

                if (!foundRaiseNotImplemented && !isAfterNodeReachable(evaluator, functionType)) {
                    return true;
                }
            }
        }

        return false;
    }

    function isAfterNodeReachable(evaluator: TypeEvaluator, functionType: FunctionType) {
        if (!functionType.shared.declaration) {
            return true;
        }

        return evaluator.isAfterNodeReachable(functionType.shared.declaration.node);
    }

    // Performs a cursory analysis to determine whether the expression
    // corresponds to a context manager object that supports the swallowing
    // of exceptions. By convention, these objects have an "__exit__" method
    // that returns a bool response (as opposed to a None). This function is
    // called during code flow, so it can't rely on full type evaluation. It
    // makes some simplifying assumptions that work in most cases.
    function isExceptionContextManager(evaluator: TypeEvaluator, node: ExpressionNode, isAsync: boolean) {
        // See if this information is cached already.
        if (isExceptionContextManagerCache.has(node.id)) {
            return isExceptionContextManagerCache.get(node.id);
        }

        // Initially set to false to avoid infinite recursion.
        isExceptionContextManagerCache.set(node.id, false);

        // See if we've exceeded the max recursion depth.
        if (contextManagerAnalysisDepth > maxTypeRecursionCount) {
            return false;
        }

        contextManagerAnalysisDepth++;
        let cmSwallowsExceptions = false;

        try {
            const cmType = evaluator.getTypeOfExpression(node).type;

            if (cmType && isClassInstance(cmType)) {
                const exitMethodName = isAsync ? '__aexit__' : '__exit__';
                const exitType = evaluator.getBoundMagicMethod(cmType, exitMethodName);

                if (exitType && isFunction(exitType) && exitType.shared.declaredReturnType) {
                    let returnType = exitType.shared.declaredReturnType;

                    // If it's an __aexit__ method, its return type will typically be wrapped
                    // in a Coroutine, so we need to extract the return type from the third
                    // type argument.
                    if (isAsync) {
                        if (
                            isClassInstance(returnType) &&
                            ClassType.isBuiltIn(returnType, ['Coroutine', 'CoroutineType']) &&
                            returnType.priv.typeArgs &&
                            returnType.priv.typeArgs.length >= 3
                        ) {
                            returnType = returnType.priv.typeArgs[2];
                        }
                    }

                    // Generic context managers can declare __exit__ as returning a TypeVar
                    // that isn't necessarily the first type parameter. Specialize the declared
                    // return type using the context manager instance's type arguments.
                    if (cmType.shared.typeParams.length > 0 && cmType.priv.typeArgs) {
                        returnType = applySolvedTypeVars(
                            returnType,
                            buildSolution(cmType.shared.typeParams, cmType.priv.typeArgs)
                        );
                    }

                    cmSwallowsExceptions = false;
                    if (isClassInstance(returnType) && ClassType.isBuiltIn(returnType, 'bool')) {
                        if (returnType.priv.literalValue === undefined || returnType.priv.literalValue === true) {
                            cmSwallowsExceptions = true;
                        }
                    }
                }
            }
        } finally {
            contextManagerAnalysisDepth--;
        }

        // Cache the value for next time.
        isExceptionContextManagerCache.set(node.id, cmSwallowsExceptions);

        return cmSwallowsExceptions;
    }

    function getTypeFromWildcardImport(flowNode: FlowWildcardImport, name: string): Type {
        const importInfo = nodeInfo.getImportInfo(flowNode.node.d.module);
        assert(importInfo !== undefined && importInfo.isImportFound);
        assert(flowNode.node.d.isWildcardImport);

        const symbolWithScope = evaluator.lookUpSymbolRecursive(flowNode.node, name, /* honorCodeFlow */ false);
        assert(symbolWithScope !== undefined);
        const decls = symbolWithScope!.symbol.getDeclarations();

        let wildcardDecl = decls.find((decl) => decl.node === flowNode.node);

        // The binder may merge a wildcard-imported module into an existing declaration.
        // Match the exported module using the same identity as the binder, not the local
        // name, which can be an alias (e.g. "np" rather than "numpy").
        if (!wildcardDecl && !importInfo.isNativeLib && importInfo.resolvedUris.length > 0) {
            const resolvedPath = importInfo.resolvedUris[importInfo.resolvedUris.length - 1];
            const importedDecls = nodeInfo
                .getFileInfo(flowNode.node)
                .importLookup(resolvedPath)
                ?.symbolTable.get(name)
                ?.getDeclarations();
            const importedDecl = importedDecls?.[importedDecls.length - 1];

            if (
                importedDecl?.type === DeclarationType.Alias &&
                !importedDecl.symbolName &&
                importedDecl.firstNamePart
            ) {
                wildcardDecl = decls.find(
                    (decl) =>
                        decl.type === DeclarationType.Alias &&
                        !decl.symbolName &&
                        decl.moduleName === importedDecl.moduleName &&
                        decl.firstNamePart === importedDecl.firstNamePart &&
                        decl.loadSymbolsFromPath
                );
            }
        }

        if (!wildcardDecl) {
            return UnknownType.create();
        }

        return evaluator.getInferredTypeOfDeclaration(symbolWithScope!.symbol, wildcardDecl) || UnknownType.create();
    }

    function printControlFlowGraph(
        flowNode: FlowNode,
        reference: CodeFlowReferenceExpressionNode | undefined,
        callName: string,
        logger: ConsoleInterface = console
    ) {
        let referenceText = '';
        if (reference) {
            const fileInfo = nodeInfo.getFileInfo(reference);
            const pos = convertOffsetToPosition(reference.start, fileInfo.lines);
            referenceText = `${printExpression(reference)}[${pos.line + 1}:${pos.character + 1}]`;
        }

        logger.log(`${callName}@${flowNode.id}: ${referenceText || '(none)'}`);
        logger.log(formatControlFlowGraph(flowNode, nodeInfo));
    }

    function clearCache() {
        isReachableRecursionSet.clear();
        reachabilityCache.clear();
        reachabilityFromCache.clear();
        freePendingNodeSets.length = 0;
        callIsNoReturnCache.clear();
        classNewNotNoReturnCache.clear();
        isExceptionContextManagerCache.clear();
        linearFlowRuns.clear();
    }

    return {
        createCodeFlowAnalyzer,
        getFlowNodeReachability,
        narrowConstrainedTypeVar,
        isKeyPresentInTypedDict,
        printControlFlowGraph,
        clearCache,
    };
}

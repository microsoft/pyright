/*
 * returnTypeInference.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 *
 * Contextual return inference using evaluator-owned cache bindings and inference frames.
 */

import { assert } from '../../common/debug';
import {
    ArgCategory,
    ExpressionNode,
    FunctionNode,
    ParamCategory,
    ParameterNode,
    ParseNode,
} from '../../parser/parseNodes';
import * as AnalyzerNodeInfo from '../analyzerNodeInfo';
import { CodeFlowEngine } from '../codeFlowEngine';
import { EvaluatorTypeState } from '../evaluatorTypeState';
import * as ParseTreeUtils from '../parseTreeUtils';
import { makeTupleObject } from '../tuples';
import { SpeculativeTypeTracker } from '../typeCacheUtils';
import { ReturnTypeInferenceContext, TypeCacheEntry, TypeFormTypeCacheEntry } from '../typeEvaluator/internals';
import {
    CallSiteEvaluationInfo,
    EvalFlags,
    FunctionTypeResult,
    TypeEvaluator,
    TypeResult,
    ValidateArgTypeParams,
} from '../typeEvaluatorTypes';
import {
    combineTypes,
    FunctionType,
    isAnyOrUnknown,
    isTypeSame,
    isUnknown,
    removeUnbound,
    TupleTypeArg,
    Type,
    UnknownType,
} from '../types';
import { containsAnyOrUnknown, InferenceContext, stripTypeForm } from '../typeUtils';

interface Context {
    readonly codeFlowEngine: CodeFlowEngine;
    readonly convertSpecialFormToRuntimeValue: (type: Type, flags: EvalFlags, convertModule?: boolean) => Type;
    readonly evaluatorTypeState: EvaluatorTypeState;
    readonly getTupleClassType: TypeEvaluator['getTupleClassType'];
    readonly getTypeOfExpression: TypeEvaluator['getTypeOfExpression'];
    readonly getTypeOfFunction: (node: FunctionNode) => FunctionTypeResult | undefined;
    readonly inferFunctionReturnType: (
        node: FunctionNode,
        isAbstract: boolean,
        callerNode: ExpressionNode | undefined
    ) => TypeResult | undefined;
    readonly maxCallSiteReturnTypeCacheSize: 8;
    readonly maxReturnCallSiteTypeInferenceCodeFlowComplexity: 8;
    readonly maxReturnTypeInferenceArgCount: 6;
    readonly maxReturnTypeInferenceStackSize: 2;
    readonly nodeInfo: AnalyzerNodeInfo.AnalyzerNodeInfoAccessor;
    readonly returnTypeInferenceContextStack: ReturnTypeInferenceContext[];
    returnTypeInferenceTypeCache: Map<number, TypeCacheEntry> | undefined;
    returnTypeInferenceTypeFormTypeCache: Map<number, TypeFormTypeCacheEntry[]> | undefined;
    readonly speculativeTypeTracker: SpeculativeTypeTracker;
    readonly stripLiteralValue: (type: Type) => Type;
    readonly suppressDiagnostics: <T>(
        node: ParseNode,
        callback: () => T,
        diagCallback?: (suppressedDiags: string[]) => void
    ) => T;
    readonly writeTypeCache: (
        node: ParseNode,
        typeResult: TypeResult,
        flags: EvalFlags | undefined,
        inferenceContext?: InferenceContext,
        allowSpeculativeCaching?: boolean
    ) => void;
}

// Infers contextual call-site returns; the evaluator owns the live caches and inference stack.
export function createReturnTypeInference(context: Context) {
    const {
        codeFlowEngine,
        convertSpecialFormToRuntimeValue,
        evaluatorTypeState,
        getTupleClassType,
        getTypeOfExpression,
        getTypeOfFunction,
        inferFunctionReturnType,
        maxCallSiteReturnTypeCacheSize,
        maxReturnCallSiteTypeInferenceCodeFlowComplexity,
        maxReturnTypeInferenceArgCount,
        maxReturnTypeInferenceStackSize,
        nodeInfo,
        returnTypeInferenceContextStack,
        speculativeTypeTracker,
        stripLiteralValue,
        suppressDiagnostics,
        writeTypeCache,
    } = context;

    function isNodeInReturnTypeInferenceContext(node: ParseNode) {
        const stackSize = returnTypeInferenceContextStack.length;
        if (stackSize === 0) {
            return false;
        }

        const contextNode = returnTypeInferenceContextStack[stackSize - 1];

        let curNode: ParseNode | undefined = node;
        while (curNode) {
            if (curNode === contextNode.functionNode) {
                return true;
            }
            curNode = curNode.parent;
        }

        return false;
    }

    function getCodeFlowAnalyzerForReturnTypeInferenceContext() {
        const stackSize = returnTypeInferenceContextStack.length;
        assert(stackSize > 0);
        const contextNode = returnTypeInferenceContextStack[stackSize - 1];
        return contextNode.codeFlowAnalyzer;
    }

    // Determines the type to assume for a parameter that may be supplied by
    // an unpacked "**" argument. The default value can't simply be assumed
    // because the unpacked argument may override it.
    function getUnpackedDictArgType(
        argType: Type,
        unpackedDictSource: 'typedDict' | 'mapping',
        isUnpackedDictEntryRequired: boolean,
        param: ParameterNode,
        paramIndex: number,
        functionType: FunctionType
    ): Type | undefined {
        const isAnnotated = !!(param.d.annotation ?? param.d.annotationComment);

        const getDeclaredOrDefaultType = () => {
            if (isAnnotated && paramIndex < functionType.shared.parameters.length) {
                return FunctionType.getParamType(functionType, paramIndex);
            }

            return param.d.defaultValue ? getTypeOfExpression(param.d.defaultValue).type : UnknownType.create();
        };

        if (unpackedDictSource === 'typedDict') {
            // TypedDict entries have exact per-key types. A key that isn't
            // required may be absent, in which case the default value applies.
            if (isUnpackedDictEntryRequired || !param.d.defaultValue) {
                return argType;
            }

            return combineTypes([argType, getDeclaredOrDefaultType()]);
        }

        // Use the declared type of an annotated parameter. If the mapping's
        // value type is Any or Unknown, use that rather than the default value.
        if (isAnnotated) {
            return getDeclaredOrDefaultType();
        }

        if (isAnyOrUnknown(argType)) {
            return argType;
        }

        // If the mapping's value type includes Any or Unknown (as in "Any | None"),
        // the mapping may supply any value for this parameter, so combine its
        // value type with the default value.
        if (containsAnyOrUnknown(argType, /* recurse */ false)) {
            return param.d.defaultValue ? combineTypes([argType, getDeclaredOrDefaultType()]) : argType;
        }

        // For a mapping with a fully known value type, fall back on the default
        // value. This is an approximation: the mapping may supply this parameter,
        // but its value type applies to all of its keys, and concrete mappings
        // (such as dict literals) usually supply only a few of the callee's
        // parameters. Using the value type for every parameter the mapping could
        // supply produces many false positives.
        return undefined;
    }

    function inferReturnTypeForCallSite(type: FunctionType, callSiteInfo: CallSiteEvaluationInfo): Type | undefined {
        const args = callSiteInfo.args;
        let contextualReturnType: Type | undefined;

        if (!type.shared.declaration) {
            return undefined;
        }
        const functionNode = type.shared.declaration.node;
        const codeFlowComplexity = nodeInfo.getCodeFlowComplexity(functionNode);

        if (codeFlowComplexity >= maxReturnCallSiteTypeInferenceCodeFlowComplexity) {
            return undefined;
        }

        // If an arg hasn't been matched to a specific named parameter,
        // it's an unpacked value that corresponds to multiple parameters.
        // That's an edge case that we don't handle here.
        if (args.some((arg) => !arg.paramName)) {
            return undefined;
        }

        // Detect recurrence. If a function invokes itself either directly
        // or indirectly, we won't attempt to infer contextual return
        // types any further.
        if (returnTypeInferenceContextStack.some((context) => context.functionNode === functionNode)) {
            return undefined;
        }

        const functionTypeResult = getTypeOfFunction(functionNode);
        if (!functionTypeResult) {
            return undefined;
        }

        // Very complex functions with many arguments can take a long time to analyze,
        // so we'll use a heuristic and avoiding this inference technique for any
        // call site that involves too many arguments.
        if (args.length > maxReturnTypeInferenceArgCount) {
            return undefined;
        }

        // Don't explore arbitrarily deep in the call graph.
        if (returnTypeInferenceContextStack.length >= maxReturnTypeInferenceStackSize) {
            return undefined;
        }

        const paramTypes: Type[] = [];
        let isResultFromCache = false;

        // If the call is located in a loop, don't use literal argument types
        // for the same reason we don't do literal math in loops.
        const stripLiteralArgTypes = ParseTreeUtils.isWithinLoop(callSiteInfo.errorNode);

        const stripArgType = (argType: Type) =>
            stripTypeForm(
                convertSpecialFormToRuntimeValue(stripLiteralValue(argType), EvalFlags.None, /* convertModule */ true)
            );

        // Suppress diagnostics because we don't want to generate errors.
        suppressDiagnostics(functionNode, () => {
            // Argument expressions belong to the caller's contextual cache.
            const argTypes = functionNode.d.params.map((param, paramIndex) => {
                const paramName = param.d.name?.d.value;
                if (!paramName) {
                    return undefined;
                }

                if (param.d.category === ParamCategory.ArgsList) {
                    return getVarArgListType(paramName, args, stripLiteralArgTypes ? stripArgType : undefined);
                }

                // Keyword args matched to a **kwargs parameter are labeled with
                // the keyword name rather than the parameter name, so they can't
                // be mapped by name. Leave **kwargs unbound.
                if (param.d.category === ParamCategory.KwargsDict) {
                    return undefined;
                }

                const arg = args.find(
                    (arg) => arg.paramName === paramName && arg.paramCategory !== ParamCategory.KwargsDict
                );

                // A "**" argument whose type is a TypeVar or ParamSpec (e.g. "**kwargs: P.kwargs")
                // doesn't produce synthesized arguments, but it may supply these parameters.
                if (
                    (!arg || arg.isDefaultArg) &&
                    param.d.category === ParamCategory.Simple &&
                    callSiteInfo.typeVarUnpackedDictParamNames?.includes(paramName)
                ) {
                    return getUnpackedDictArgType(
                        UnknownType.create(),
                        /* unpackedDictSource */ 'mapping',
                        /* isUnpackedDictEntryRequired */ false,
                        param,
                        paramIndex,
                        functionTypeResult.functionType
                    );
                }

                if (!arg) {
                    return undefined;
                }

                if (arg.argument.valueExpression) {
                    return getTypeOfExpression(arg.argument.valueExpression).type;
                }

                if (arg.unpackedDictSource && !arg.isDefaultArg && param.d.category === ParamCategory.Simple) {
                    return getUnpackedDictArgType(
                        arg.argument.typeResult?.type ?? UnknownType.create(),
                        arg.unpackedDictSource,
                        !!arg.isUnpackedDictEntryRequired,
                        param,
                        paramIndex,
                        functionTypeResult.functionType
                    );
                }

                return undefined;
            });

            // Allocate a new temporary type cache for the context of just
            // this function so we can analyze it separately without polluting
            // the main type cache.
            const prevTypeCache = context.returnTypeInferenceTypeCache;
            const prevTypeFormTypeCache = context.returnTypeInferenceTypeFormTypeCache;
            returnTypeInferenceContextStack.push({
                functionNode,
                codeFlowAnalyzer: codeFlowEngine.createCodeFlowAnalyzer(),
            });

            try {
                context.returnTypeInferenceTypeCache = new Map<number, TypeCacheEntry>();
                context.returnTypeInferenceTypeFormTypeCache = new Map<number, TypeFormTypeCacheEntry[]>();

                let allArgTypesAreUnknown = true;
                functionNode.d.params.forEach((param, index) => {
                    if (param.d.name) {
                        let paramType = argTypes[index];

                        if (paramType) {
                            if (!isUnknown(paramType)) {
                                allArgTypesAreUnknown = false;
                            }
                        } else if (param.d.defaultValue) {
                            paramType = getTypeOfExpression(param.d.defaultValue).type;
                            if (!isUnknown(paramType)) {
                                allArgTypesAreUnknown = false;
                            }
                        } else if (index === 0) {
                            // If this is an instance or class method, use the implied
                            // parameter type for the "self" or "cls" parameter.
                            if (
                                FunctionType.isInstanceMethod(functionTypeResult.functionType) ||
                                FunctionType.isClassMethod(functionTypeResult.functionType)
                            ) {
                                if (functionTypeResult.functionType.shared.parameters.length > 0) {
                                    if (functionNode.d.params[0].d.name) {
                                        paramType = FunctionType.getParamType(functionTypeResult.functionType, 0);
                                    }
                                }
                            }
                        }

                        if (!paramType) {
                            paramType = UnknownType.create();
                        }

                        if (stripLiteralArgTypes) {
                            paramType = stripArgType(paramType);
                        }

                        paramTypes.push(paramType);
                        writeTypeCache(param.d.name, { type: paramType }, EvalFlags.None);
                    }
                });

                // Don't bother trying to determine the contextual return
                // type if none of the argument types are known.
                if (!allArgTypesAreUnknown) {
                    // See if the return type is already cached. If so, skip the
                    // inference step, which is potentially very expensive.
                    const cachedEntries = evaluatorTypeState.callSiteReturnTypeCache.get(
                        functionTypeResult.functionType.priv
                    );
                    const cacheEntry = cachedEntries?.find((entry) => {
                        return (
                            entry.paramTypes.length === paramTypes.length &&
                            entry.paramTypes.every((t, i) => isTypeSame(t, paramTypes[i]))
                        );
                    });

                    if (cacheEntry) {
                        contextualReturnType = cacheEntry.returnType;
                        isResultFromCache = true;
                    } else {
                        // Speculative results also depend on these temporary parameter bindings,
                        // not just the expected types used during overload resolution.
                        contextualReturnType = speculativeTypeTracker.useSpeculativeTypeCacheIsolation(() =>
                            inferFunctionReturnType(
                                functionNode,
                                FunctionType.isAbstractMethod(type),
                                callSiteInfo?.errorNode
                            )
                        )?.type;
                    }
                }
            } finally {
                returnTypeInferenceContextStack.pop();
                context.returnTypeInferenceTypeCache = prevTypeCache;
                context.returnTypeInferenceTypeFormTypeCache = prevTypeFormTypeCache;
            }
        });

        if (contextualReturnType) {
            contextualReturnType = removeUnbound(contextualReturnType);

            if (!isResultFromCache) {
                // Cache the resulting type.
                let cachedEntries = evaluatorTypeState.callSiteReturnTypeCache.get(
                    functionTypeResult.functionType.priv
                );
                if (!cachedEntries) {
                    cachedEntries = [];
                    evaluatorTypeState.callSiteReturnTypeCache.set(functionTypeResult.functionType.priv, cachedEntries);
                }
                if (cachedEntries.length >= maxCallSiteReturnTypeCacheSize) {
                    cachedEntries = cachedEntries.slice(1);
                    evaluatorTypeState.callSiteReturnTypeCache.set(functionTypeResult.functionType.priv, cachedEntries);
                }
                cachedEntries.push({
                    paramTypes,
                    returnType: contextualReturnType,
                });
            }

            return contextualReturnType;
        }

        return undefined;
    }

    // Builds the tuple bound to a *args parameter from the arguments that map to it.
    // Returns undefined (leaving the parameter Unknown) if no arguments map to it or
    // the arguments can't be represented precisely.
    function getVarArgListType(
        paramName: string,
        args: ValidateArgTypeParams[],
        stripArgType: ((type: Type) => Type) | undefined
    ): Type | undefined {
        const varArgs = args.filter(
            (arg) => arg.paramName === paramName && arg.paramCategory !== ParamCategory.KwargsDict
        );
        if (varArgs.length === 0) {
            return undefined;
        }

        const tupleTypeArgs: TupleTypeArg[] = [];
        for (const arg of varArgs) {
            let entry: TupleTypeArg;

            if (arg.argument.argCategory === ArgCategory.Simple && arg.argument.valueExpression) {
                entry = { type: getTypeOfExpression(arg.argument.valueExpression).type, isUnbounded: false };
            } else if (
                arg.paramCategory === ParamCategory.ArgsList &&
                arg.argument.argCategory === ArgCategory.Simple &&
                !arg.argument.valueExpression &&
                arg.argument.typeResult
            ) {
                // An unpacked iterable argument; its type is the element type.
                entry = { type: arg.argument.typeResult.type, isUnbounded: true };
            } else {
                return undefined;
            }

            if (stripArgType) {
                entry = { ...entry, type: stripArgType(entry.type) };
            }

            tupleTypeArgs.push(entry);
        }

        // If no argument type is known, leave the parameter Unknown. A tuple of
        // Unknowns would count as a known argument type and trigger call-site
        // inference that would otherwise be skipped.
        if (tupleTypeArgs.every((entry) => isUnknown(entry.type))) {
            return undefined;
        }

        // A tuple can contain at most one unbounded entry.
        if (tupleTypeArgs.filter((entry) => entry.isUnbounded).length > 1) {
            return undefined;
        }

        return makeTupleObject({ getTupleClassType }, tupleTypeArgs);
    }

    return {
        isNodeInReturnTypeInferenceContext,
        getCodeFlowAnalyzerForReturnTypeInferenceContext,
        inferReturnTypeForCallSite,
    };
}

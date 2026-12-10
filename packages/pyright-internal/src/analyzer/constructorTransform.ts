/*
 * constructorTransform.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 * Author: Eric Traut
 *
 * Code that transforms a newly-created object after a call to the
 * constructor is evaluated. It allows for special-case behavior that
 * cannot otherwise be described in the Python type system.
 *
 */

import { appendArray } from '../common/collectionUtils';
import { DiagnosticAddendum } from '../common/diagnostic';
import { DiagnosticRule } from '../common/diagnosticRules';
import { LocMessage } from '../localization/localize';
import { ArgCategory, ExpressionNode, ParamCategory } from '../parser/parseNodes';
import { ConstraintTracker } from './constraintTracker';
import { createFunctionFromConstructor } from './constructors';
import { getParamListDetails, ParamKind } from './parameterUtils';
import { getTypedDictMembersForClass } from './typedDicts';
import { Arg, FunctionResult, TypeEvaluator } from './typeEvaluatorTypes';
import { makeTupleObject } from './tuples';
import {
    AnyType,
    ClassType,
    FunctionParam,
    FunctionType,
    FunctionTypeFlags,
    isClassInstance,
    isFunction,
    isInstantiableClass,
    isOverloaded,
    isTypeSame,
    isTypeVar,
    isUnpackedClass,
    isUnpackedTypeVarTuple,
    OverloadedType,
    Type,
    TupleTypeArg,
    TypeVarKind,
    TypeVarType,
    TypedDictEntry,
    isUnpacked,
} from './types';
import {
    convertToInstance,
    isTupleClass,
    lookUpObjectMember,
    makeInferenceContext,
    MemberAccessFlags,
    specializeTupleClass,
} from './typeUtils';

export function hasConstructorTransform(classType: ClassType): boolean {
    if (classType.shared.fullName === 'functools.partial') {
        return true;
    }

    return false;
}

export function applyConstructorTransform(
    evaluator: TypeEvaluator,
    errorNode: ExpressionNode,
    argList: Arg[],
    classType: ClassType,
    result: FunctionResult
): FunctionResult | undefined {
    if (classType.shared.fullName === 'functools.partial') {
        return applyPartialTransform(evaluator, errorNode, argList, result);
    }

    // By default, return the result unmodified.
    return result;
}

// Applies a transform for the functools.partial class constructor.
function applyPartialTransform(
    evaluator: TypeEvaluator,
    errorNode: ExpressionNode,
    argList: Arg[],
    result: FunctionResult
): FunctionResult | undefined {
    // We assume that the normal return result is a functools.partial class instance.
    if (!isClassInstance(result.returnType) || result.returnType.shared.fullName !== 'functools.partial') {
        return undefined;
    }

    const callMemberResult = lookUpObjectMember(result.returnType, '__call__', MemberAccessFlags.SkipInstanceMembers);
    if (!callMemberResult || !isTypeSame(convertToInstance(callMemberResult.classType), result.returnType)) {
        return undefined;
    }

    const callMemberType = evaluator.getTypeOfMember(callMemberResult);
    if (!isFunction(callMemberType) || callMemberType.shared.parameters.length < 1) {
        return undefined;
    }

    if (argList.length < 1) {
        return undefined;
    }

    const origFunctionTypeResult = evaluator.getTypeOfArg(argList[0], /* inferenceContext */ undefined);
    let origFunctionType = origFunctionTypeResult.type;
    const origFunctionTypeConcrete = evaluator.makeTopLevelTypeVarsConcrete(origFunctionType);

    if (isInstantiableClass(origFunctionTypeConcrete)) {
        const constructor = createFunctionFromConstructor(
            evaluator,
            origFunctionTypeConcrete,
            isTypeVar(origFunctionType) ? convertToInstance(origFunctionType) : undefined
        );

        if (constructor) {
            origFunctionType = constructor;
        }
    } else if (isClassInstance(origFunctionTypeConcrete)) {
        const callMethodResult = evaluator.getTypeOfBoundMember(
            errorNode,
            origFunctionTypeConcrete,
            '__call__',
            /* usage */ undefined,
            /* diag */ undefined,
            MemberAccessFlags.SkipInstanceMembers | MemberAccessFlags.SkipAttributeAccessOverride
        );
        if (callMethodResult?.type && (isFunction(callMethodResult.type) || isOverloaded(callMethodResult.type))) {
            origFunctionType = callMethodResult.type;
        }
    }

    // Evaluate the inferred return type if necessary.
    evaluator.inferReturnTypeIfNecessary(origFunctionType);

    // We don't currently handle unpacked arguments.
    if (argList.some((arg) => arg.argCategory !== ArgCategory.Simple)) {
        return undefined;
    }

    // Make sure the first argument is a simple function.
    if (isFunction(origFunctionType)) {
        const transformResult = applyPartialTransformToFunction(
            evaluator,
            errorNode,
            argList,
            callMemberType,
            origFunctionType
        );
        if (!transformResult) {
            return undefined;
        }

        // Create a new copy of the functools.partial class that overrides the __call__ method.
        const newPartialClass = ClassType.cloneForPartial(result.returnType, transformResult.returnType);

        return {
            returnType: newPartialClass,
            isTypeIncomplete: result.isTypeIncomplete,
            argumentErrors: transformResult.argumentErrors,
        };
    }

    if (isOverloaded(origFunctionType)) {
        const applicableOverloads: FunctionType[] = [];
        const overloads = OverloadedType.getOverloads(origFunctionType);
        let sawArgErrors = false;

        // Apply the partial transform to each of the functions in the overload.
        overloads.forEach((overload) => {
            // Apply the transform to this overload, but don't report errors.
            const transformResult = applyPartialTransformToFunction(
                evaluator,
                /* errorNode */ undefined,
                argList,
                callMemberType,
                overload
            );

            if (transformResult) {
                if (transformResult.argumentErrors) {
                    sawArgErrors = true;
                } else if (isFunction(transformResult.returnType)) {
                    applicableOverloads.push(transformResult.returnType);
                }
            }
        });

        if (applicableOverloads.length === 0) {
            if (sawArgErrors && overloads.length > 0) {
                evaluator.addDiagnostic(
                    DiagnosticRule.reportCallIssue,
                    LocMessage.noOverload().format({
                        name: overloads[0].shared.name,
                    }),
                    errorNode
                );
            }

            return undefined;
        }

        let synthesizedCallType: Type;
        if (applicableOverloads.length === 1) {
            synthesizedCallType = applicableOverloads[0];
        } else {
            synthesizedCallType = OverloadedType.create(
                // Set the "overloaded" flag for each of the __call__ overloads.
                applicableOverloads.map((overload) =>
                    FunctionType.cloneWithNewFlags(overload, overload.shared.flags | FunctionTypeFlags.Overloaded)
                )
            );
        }

        // Create a new copy of the functools.partial class that overrides the __call__ method.
        const newPartialClass = ClassType.cloneForPartial(result.returnType, synthesizedCallType);

        return {
            returnType: newPartialClass,
            isTypeIncomplete: result.isTypeIncomplete,
            argumentErrors: false,
        };
    }

    return undefined;
}

function applyPartialTransformToFunction(
    evaluator: TypeEvaluator,
    errorNode: ExpressionNode | undefined,
    argList: Arg[],
    partialCallMemberType: FunctionType,
    origFunctionType: FunctionType
): FunctionResult | undefined {
    // Create a map to track which parameters have supplied arguments.
    const paramMap = new Map<string, boolean>();

    const paramListDetails = getParamListDetails(origFunctionType);

    // Verify the types of the provided arguments.
    let argumentErrors = false;
    let reportedPositionalError = false;
    const constraints = new ConstraintTracker();

    // If the variadic *args parameter is annotated with an unpacked TypeVarTuple,
    // the arguments that map to it are processed separately (see below) because
    // they represent a prefix of the TypeVarTuple's eventual type rather than a
    // complete specialization of it.
    const isVariadicTypeVarTuple =
        paramListDetails.argsIndex !== undefined &&
        isUnpackedTypeVarTuple(
            FunctionType.getParamType(origFunctionType, paramListDetails.params[paramListDetails.argsIndex].index)
        );

    const variadicParamInfo =
        paramListDetails.argsIndex !== undefined ? paramListDetails.params[paramListDetails.argsIndex] : undefined;
    const variadicParamType = variadicParamInfo
        ? FunctionType.getParamType(origFunctionType, variadicParamInfo.index)
        : undefined;
    const variadicBoundArgs: { arg: (typeof argList)[number]; type: Type }[] = [];

    const remainingArgsList = argList.slice(1);
    remainingArgsList.forEach((arg, argIndex) => {
        if (!arg.valueExpression) {
            return;
        }

        // Is it a positional argument or a keyword argument?
        if (!arg.name) {
            // Does this positional argument map to the variadic *args parameter?
            if (
                isVariadicTypeVarTuple &&
                paramListDetails.argsIndex !== undefined &&
                argIndex >= paramListDetails.argsIndex
            ) {
                // Defer the evaluation of arguments that map to an unpacked
                // TypeVarTuple parameter until all of the arguments have been
                // processed. These arguments form a prefix of the eventual
                // TypeVarTuple type.
                // Collect the bound argument's type; it is solved together with the
                // constraints contributed by the non-variadic arguments below.
                const argTypeResult = evaluator.getTypeOfExpression(
                    arg.valueExpression,
                    /* flags */ undefined,
                    /* inferenceContext */ undefined
                );

                variadicBoundArgs.push({ arg, type: argTypeResult.type });
                return;
            }

            // Does this positional argument map to a positional parameter?
            if (
                argIndex >= paramListDetails.params.length ||
                paramListDetails.params[argIndex].kind === ParamKind.Keyword
            ) {
                if (paramListDetails.argsIndex !== undefined) {
                    const paramType = FunctionType.getParamType(
                        origFunctionType,
                        paramListDetails.params[paramListDetails.argsIndex].index
                    );
                    const diag = new DiagnosticAddendum();

                    const argTypeResult = evaluator.getTypeOfExpression(
                        arg.valueExpression,
                        /* flags */ undefined,
                        makeInferenceContext(paramType)
                    );

                    if (!evaluator.assignType(paramType, argTypeResult.type, diag, constraints)) {
                        if (errorNode) {
                            evaluator.addDiagnostic(
                                DiagnosticRule.reportArgumentType,
                                LocMessage.argAssignmentParamFunction().format({
                                    argType: evaluator.printType(argTypeResult.type),
                                    paramType: evaluator.printType(paramType),
                                    functionName: origFunctionType.shared.name,
                                    paramName: paramListDetails.params[paramListDetails.argsIndex].param.name ?? '',
                                }),
                                arg.valueExpression ?? errorNode
                            );
                        }

                        argumentErrors = true;
                    }
                } else {
                    // Don't report multiple positional errors.
                    if (!reportedPositionalError) {
                        if (errorNode) {
                            evaluator.addDiagnostic(
                                DiagnosticRule.reportCallIssue,
                                paramListDetails.positionParamCount === 1
                                    ? LocMessage.argPositionalExpectedOne()
                                    : LocMessage.argPositionalExpectedCount().format({
                                          expected: paramListDetails.positionParamCount,
                                      }),
                                arg.valueExpression ?? errorNode
                            );
                        }
                    }

                    reportedPositionalError = true;
                    argumentErrors = true;
                }
            } else {
                const paramInfo = paramListDetails.params[argIndex];
                const paramType = paramInfo.type;
                const diag = new DiagnosticAddendum();
                const paramName = paramInfo.param.name ?? '';

                const argTypeResult = evaluator.getTypeOfExpression(
                    arg.valueExpression,
                    /* flags */ undefined,
                    makeInferenceContext(paramType)
                );

                if (!evaluator.assignType(paramType, argTypeResult.type, diag, constraints)) {
                    if (errorNode) {
                        evaluator.addDiagnostic(
                            DiagnosticRule.reportArgumentType,
                            LocMessage.argAssignmentParamFunction().format({
                                argType: evaluator.printType(argTypeResult.type),
                                paramType: evaluator.printType(paramType),
                                functionName: origFunctionType.shared.name,
                                paramName,
                            }),
                            arg.valueExpression ?? errorNode
                        );
                    }

                    argumentErrors = true;
                }

                // Mark the parameter as assigned.
                paramMap.set(paramName, false);
            }
        } else {
            const matchingParam = paramListDetails.params.find(
                (paramInfo) => paramInfo.param.name === arg.name?.d.value && paramInfo.kind !== ParamKind.Positional
            );

            if (!matchingParam) {
                // Is there a kwargs parameter?
                if (paramListDetails.kwargsIndex === undefined) {
                    if (errorNode) {
                        evaluator.addDiagnostic(
                            DiagnosticRule.reportCallIssue,
                            LocMessage.paramNameMissing().format({ name: arg.name.d.value }),
                            arg.name
                        );
                    }
                    argumentErrors = true;
                } else {
                    const paramType = FunctionType.getParamType(
                        origFunctionType,
                        paramListDetails.params[paramListDetails.kwargsIndex].index
                    );
                    const diag = new DiagnosticAddendum();

                    const argTypeResult = evaluator.getTypeOfExpression(
                        arg.valueExpression,
                        /* flags */ undefined,
                        makeInferenceContext(paramType)
                    );

                    if (!evaluator.assignType(paramType, argTypeResult.type, diag, constraints)) {
                        if (errorNode) {
                            evaluator.addDiagnostic(
                                DiagnosticRule.reportArgumentType,
                                LocMessage.argAssignmentParamFunction().format({
                                    argType: evaluator.printType(argTypeResult.type),
                                    paramType: evaluator.printType(paramType),
                                    functionName: origFunctionType.shared.name,
                                    paramName: paramListDetails.params[paramListDetails.kwargsIndex].param.name ?? '',
                                }),
                                arg.valueExpression ?? errorNode
                            );
                        }

                        argumentErrors = true;
                    }
                }
            } else {
                const paramName = matchingParam.param.name!;
                const paramType = matchingParam.type;

                if (paramMap.has(paramName)) {
                    if (errorNode) {
                        evaluator.addDiagnostic(
                            DiagnosticRule.reportCallIssue,
                            LocMessage.paramAlreadyAssigned().format({ name: arg.name.d.value }),
                            arg.name
                        );
                    }

                    argumentErrors = true;
                } else {
                    const diag = new DiagnosticAddendum();

                    const argTypeResult = evaluator.getTypeOfExpression(
                        arg.valueExpression,
                        /* flags */ undefined,
                        makeInferenceContext(paramType)
                    );

                    if (!evaluator.assignType(paramType, argTypeResult.type, diag, constraints)) {
                        if (errorNode) {
                            evaluator.addDiagnostic(
                                DiagnosticRule.reportArgumentType,
                                LocMessage.argAssignmentParamFunction().format({
                                    argType: evaluator.printType(argTypeResult.type),
                                    paramType: evaluator.printType(paramType),
                                    functionName: origFunctionType.shared.name,
                                    paramName,
                                }),
                                arg.valueExpression ?? errorNode
                            );
                        }

                        argumentErrors = true;
                    }
                    paramMap.set(paramName, true);
                }
            }
        }
    });

    let functionTypeToSpecialize = origFunctionType;

    if (isVariadicTypeVarTuple && variadicBoundArgs.length > 0 && variadicParamType && variadicParamInfo) {
        // The arguments bound to the TypeVarTuple parameter represent a prefix of its
        // eventual type. Determine the TypeVarTuple's type by solving it based on the
        // other (non-variadic) arguments, then validate the bound arguments against
        // the leading portion of the solution.
        const solvedVariadicType = evaluator.solveAndApplyConstraints(variadicParamType, constraints);

        if (
            isClassInstance(solvedVariadicType) &&
            isTupleClass(solvedVariadicType) &&
            isUnpacked(solvedVariadicType) &&
            solvedVariadicType.priv.tupleTypeArgs
        ) {
            // The TypeVarTuple has been solved (fully or partially) based on the other
            // arguments, so validate the bound arguments against the leading type args
            // of the solution.
            const tupleTypeArgs = solvedVariadicType.priv.tupleTypeArgs;
            let tupleTypeArgIndex = 0;

            variadicBoundArgs.forEach((boundArg) => {
                const typeArg = tupleTypeArgs[tupleTypeArgIndex];
                const isOpenEnded = !!typeArg && (typeArg.isUnbounded || isUnpackedTypeVarTuple(typeArg.type));
                const isCompatible = typeArg
                    ? isOpenEnded ||
                      evaluator.assignType(typeArg.type, boundArg.type, /* diag */ undefined, new ConstraintTracker())
                    : false;

                if (!isCompatible) {
                    if (errorNode) {
                        evaluator.addDiagnostic(
                            DiagnosticRule.reportArgumentType,
                            LocMessage.argAssignmentParamFunction().format({
                                argType: evaluator.printType(boundArg.type),
                                paramType: evaluator.printType(solvedVariadicType),
                                functionName: origFunctionType.shared.name,
                                paramName: variadicParamInfo.param.name ?? '',
                            }),
                            boundArg.arg.valueExpression ?? errorNode
                        );
                    }

                    argumentErrors = true;
                }

                // An unbounded or variadic type arg accounts for the remaining
                // arguments, so don't advance to the next type arg in that case.
                if (typeArg && !typeArg.isUnbounded && !isUnpackedTypeVarTuple(typeArg.type)) {
                    tupleTypeArgIndex += 1;
                }
            });

            // The bound arguments consume the leading type args of the solution, so
            // replace the TypeVarTuple parameter with the type args that remain.
            const remainingTypeArgs = getRemainingVariadicTypeArgs(tupleTypeArgs, variadicBoundArgs.length);
            if (remainingTypeArgs) {
                if (remainingTypeArgs.length === 1 && isUnpackedTypeVarTuple(remainingTypeArgs[0].type)) {
                    functionTypeToSpecialize = replaceVariadicParamType(
                        origFunctionType,
                        variadicParamInfo.index,
                        remainingTypeArgs[0].type
                    );
                } else {
                    functionTypeToSpecialize = replaceVariadicParamType(
                        origFunctionType,
                        variadicParamInfo.index,
                        makeTupleObject(evaluator, remainingTypeArgs, /* isUnpacked */ true)
                    );
                }
            }
        } else if (isUnpackedTypeVarTuple(solvedVariadicType) && solvedVariadicType.priv.scopeId) {
            // The TypeVarTuple wasn't solved by the other arguments, so solve it by
            // prepending the bound arguments and deferring the remaining elements to
            // a new TypeVarTuple that will be solved when the partial object is called.
            const deferredTypeVarTuple = TypeVarType.cloneForScopeId(
                TypeVarType.cloneForUnpacked(
                    TypeVarType.createInstance(`${solvedVariadicType.shared.name}2`, TypeVarKind.TypeVarTuple)
                ),
                solvedVariadicType.priv.scopeId,
                solvedVariadicType.priv.scopeName,
                solvedVariadicType.priv.scopeType
            );

            constraints.setBounds(
                solvedVariadicType,
                makeTupleObject(
                    evaluator,
                    [
                        ...variadicBoundArgs.map((boundArg) => ({ type: boundArg.type, isUnbounded: false })),
                        { type: deferredTypeVarTuple, isUnbounded: false },
                    ],
                    /* isUnpacked */ true
                )
            );

            functionTypeToSpecialize = replaceVariadicParamType(
                origFunctionType,
                variadicParamInfo.index,
                deferredTypeVarTuple
            );
        }
    }

    const specializedFunctionType = evaluator.solveAndApplyConstraints(functionTypeToSpecialize, constraints);

    if (!isFunction(specializedFunctionType)) {
        return undefined;
    }

    // Create a new parameter list that omits parameters that have been
    // populated already.
    const updatedParamList: FunctionParam[] = specializedFunctionType.shared.parameters.map((param, index) => {
        let newType = FunctionType.getParamType(specializedFunctionType, index);

        // Supplied fixed-tuple arguments are tracked by virtual names
        // rather than the raw *args parameter name.
        if (
            param.category === ParamCategory.ArgsList &&
            isUnpackedClass(newType) &&
            newType.priv.tupleTypeArgs &&
            paramListDetails.params
                .filter((entry) => entry.index === index)
                .every((entry) => entry.param.category === ParamCategory.Simple)
        ) {
            newType = specializeTupleClass(
                newType,
                newType.priv.tupleTypeArgs.filter((_, tupleIndex) => !paramMap.has(`${param.name}[${tupleIndex}]`)),
                /* isTypeArgExplicit */ true,
                /* isUnpacked */ true
            );
        }

        // If this is an **kwargs with an unpacked TypedDict, mark the provided
        // TypedDict entries as provided.
        if (
            param.category === ParamCategory.KwargsDict &&
            isClassInstance(newType) &&
            isUnpackedClass(newType) &&
            ClassType.isTypedDictClass(newType)
        ) {
            const typedDictEntries = getTypedDictMembersForClass(evaluator, newType);
            const narrowedEntriesMap = new Map<string, TypedDictEntry>(newType.priv.typedDictNarrowedEntries ?? []);

            typedDictEntries.knownItems.forEach((entry, name) => {
                if (paramMap.has(name)) {
                    narrowedEntriesMap.set(name, { ...entry, isRequired: false });
                }
            });

            newType = ClassType.cloneAsInstance(
                ClassType.cloneForNarrowedTypedDictEntries(newType, narrowedEntriesMap)
            );
        }

        // If it's a keyword parameter that has been assigned a value through
        // the "partial" mechanism, mark it has having a default value.
        let newDefaultType = FunctionType.getParamDefaultType(specializedFunctionType, index);
        if (param.name && paramMap.get(param.name)) {
            newDefaultType = AnyType.create(/* isEllipsis */ true);
        }
        return FunctionParam.create(param.category, newType, param.flags, param.name, newDefaultType);
    });
    const unassignedParamList = updatedParamList.filter((param) => {
        if (param.category === ParamCategory.KwargsDict) {
            return false;
        }
        if (param.category === ParamCategory.ArgsList) {
            return true;
        }
        return !param.name || !paramMap.has(param.name);
    });
    const assignedKeywordParamList = updatedParamList.filter((param) => {
        return param.name && paramMap.get(param.name);
    });
    const kwargsParam = updatedParamList.filter((param) => {
        return param.category === ParamCategory.KwargsDict;
    });

    const newParamList: FunctionParam[] = [];
    appendArray(newParamList, unassignedParamList);
    appendArray(newParamList, assignedKeywordParamList);
    appendArray(newParamList, kwargsParam);

    // Create a new __call__ method that uses the remaining parameters.
    const newCallMemberType = FunctionType.createInstance(
        partialCallMemberType.shared.name,
        partialCallMemberType.shared.fullName,
        partialCallMemberType.shared.moduleName,
        // Preserve the gradual callable form flag if the specialized signature is
        // still gradual (e.g. "(*args: Any, **kwargs: Any)"); otherwise clear it
        // because the synthesized signature isn't a gradual form.
        partialCallMemberType.shared.flags &
            (specializedFunctionType.shared.flags & FunctionTypeFlags.GradualCallableForm
                ? FunctionTypeFlags.GradualCallableForm
                : ~FunctionTypeFlags.GradualCallableForm),
        specializedFunctionType.shared.docString
    );

    if (partialCallMemberType.shared.parameters.length > 0) {
        FunctionType.addParam(newCallMemberType, partialCallMemberType.shared.parameters[0]);
    }
    newParamList.forEach((param) => {
        FunctionType.addParam(newCallMemberType, param);
    });

    newCallMemberType.shared.declaredReturnType = specializedFunctionType.shared.declaredReturnType
        ? FunctionType.getEffectiveReturnType(specializedFunctionType)
        : specializedFunctionType.shared.inferredReturnType?.type;
    newCallMemberType.shared.declaration = partialCallMemberType.shared.declaration;
    newCallMemberType.shared.typeVarScopeId = specializedFunctionType.shared.typeVarScopeId;

    return { returnType: newCallMemberType, isTypeIncomplete: false, argumentErrors };
}

// Replaces the type of the parameter at the specified index with a new type
// while retaining the parameter's other attributes.
function replaceVariadicParamType(funcType: FunctionType, paramIndex: number, newParamType: Type): FunctionType {
    const params = [...funcType.shared.parameters];
    const oldParam = params[paramIndex];
    params[paramIndex] = FunctionParam.create(
        oldParam.category,
        newParamType,
        oldParam.flags,
        oldParam.name,
        oldParam._defaultType,
        oldParam.defaultExpr
    );
    const newFuncType = FunctionType.clone(funcType);
    newFuncType.shared.parameters = params;

    // getParamType prefers the specialized parameter types when present (e.g.
    // for bound methods or previously specialized functions), so update those
    // as well or the replacement would have no effect.
    if (newFuncType.priv.specializedTypes) {
        newFuncType.priv.specializedTypes = {
            ...newFuncType.priv.specializedTypes,
            parameterTypes: newFuncType.priv.specializedTypes.parameterTypes.map((paramType, index) =>
                index === paramIndex ? newParamType : paramType
            ),
        };
    }

    return newFuncType;
}

// Removes the specified number of leading type args from a tuple's type args
// and returns the remaining type args. An unbounded or variadic type arg
// accounts for any number of arguments, so it is retained. Returns undefined
// if more type args are consumed than the tuple contains.
function getRemainingVariadicTypeArgs(
    tupleTypeArgs: TupleTypeArg[],
    consumedCount: number
): TupleTypeArg[] | undefined {
    let remainingCount = consumedCount;
    const remainingTypeArgs: TupleTypeArg[] = [];

    tupleTypeArgs.forEach((typeArg) => {
        if (remainingCount === 0) {
            remainingTypeArgs.push(typeArg);
            return;
        }

        if (typeArg.isUnbounded || isUnpackedTypeVarTuple(typeArg.type)) {
            remainingTypeArgs.push(typeArg);
            remainingCount = 0;
            return;
        }

        remainingCount -= 1;
    });

    return remainingCount > 0 ? undefined : remainingTypeArgs;
}

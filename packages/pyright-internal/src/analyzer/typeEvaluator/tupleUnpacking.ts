/*
 * tupleUnpacking.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 */

import {
    ClassType,
    isClassInstance,
    isInstantiableClass,
    isNever,
    isParamSpec,
    isTypeVar,
    isTypeVarTuple,
    isUnpackedClass,
    isUnpackedTypeVar,
    TupleTypeArg,
    Type,
    TypeVarType,
} from '../types';
import {
    derivesFromClassRecursive,
    doForEachSubtype,
    expandUnpackedTypeVarsInTupleArgs,
    isTupleClass,
} from '../typeUtils';
import { areDisjointBasesIncompatible } from './typeGuardNarrowing';

export function applyUnpackToTupleLike(type: Type): Type | undefined {
    if (isTypeVarTuple(type)) {
        if (!type.priv.isUnpacked) {
            return TypeVarType.cloneForUnpacked(type);
        }

        return undefined;
    }

    if (isParamSpec(type)) {
        return undefined;
    }

    // Is this a TypeVar that has a tuple upper bound?
    if (isTypeVar(type)) {
        const upperBound = type.shared.boundType;

        if (upperBound && isClassInstance(upperBound) && isTupleClass(upperBound)) {
            return TypeVarType.cloneForUnpacked(type);
        }

        return undefined;
    }

    if (isInstantiableClass(type) && !type.priv.includeSubclasses) {
        if (isTupleClass(type)) {
            return ClassType.cloneForUnpacked(type);
        }
    }

    return undefined;
}

interface ClassOverlapInfo {
    classType?: ClassType;
    literalValues?: Set<string | number | bigint | boolean>;
}

// Returns the indices of the first two tuple entries whose boundary is
// ambiguous: an unbounded entry, or one that can be any tuple, follows a run of
// indeterminate length whose type overlaps it.
export function getAmbiguousUnpackedTypeVarIndices(typeArgs: TupleTypeArg[]): [number, number] | undefined {
    if (
        !typeArgs.some(
            (t) =>
                isUnpackedTypeVar(t.type) ||
                (isUnpackedClass(t.type) && t.type.priv.tupleTypeArgs?.some((arg) => isUnpackedTypeVar(arg.type)))
        )
    ) {
        return undefined;
    }

    // The types the run of indeterminate length before the current element can
    // end with, each with the index of the entry that began the run, or
    // undefined if a fixed entry ended the run.
    let tailTypes: { overlapInfo: ClassOverlapInfo[]; entryIndex: number }[] | undefined;

    for (const [entryIndex, typeArg] of typeArgs.entries()) {
        const entries =
            isUnpackedClass(typeArg.type) && typeArg.type.priv.tupleTypeArgs
                ? typeArg.type.priv.tupleTypeArgs
                : [typeArg];

        for (const element of expandUnpackedTypeVarsInTupleArgs(entries)) {
            // A TypeVarTuple, or a TypeVar without a tuple bound, can be any tuple.
            const isAnyTuple = isTypeVarTuple(element.type) || isUnpackedTypeVar(element.type);
            const overlapInfo: ClassOverlapInfo[] = [];

            if (!isNever(element.type)) {
                doForEachSubtype(element.type, (subtype) => {
                    // Only class instances other than protocols and TypedDicts can be disjoint.
                    if (
                        !isClassInstance(subtype) ||
                        ClassType.isProtocolClass(subtype) ||
                        ClassType.isTypedDictClass(subtype)
                    ) {
                        overlapInfo.unshift({});
                        return;
                    }

                    const classType = ClassType.cloneAsInstantiable(subtype);
                    const literalValue = subtype.priv.literalValue;

                    if (literalValue === undefined) {
                        overlapInfo.push({ classType });
                        return;
                    }

                    const key = typeof literalValue === 'object' ? literalValue.getName() : literalValue;
                    const classInfo = overlapInfo.find(
                        (info) =>
                            info.classType &&
                            info.literalValues &&
                            ClassType.isSameGenericClass(info.classType, classType)
                    );

                    if (classInfo?.literalValues) {
                        classInfo.literalValues.add(key);
                    } else {
                        overlapInfo.push({ classType, literalValues: new Set([key]) });
                    }
                });
            }

            const overlappingTail = tailTypes?.find((tail) =>
                tail.overlapInfo.some((info1) =>
                    overlapInfo.some((info2) => {
                        const classType1 = info1.classType;
                        const classType2 = info2.classType;

                        if (!classType1 || !classType2) {
                            return true;
                        }

                        if (
                            derivesFromClassRecursive(classType1, classType2, /* ignoreUnknown */ false) ||
                            derivesFromClassRecursive(classType2, classType1, /* ignoreUnknown */ false)
                        ) {
                            // Literals of the same class overlap only if they share a value.
                            if (
                                !(info1.literalValues && info2.literalValues) ||
                                !ClassType.isSameGenericClass(classType1, classType2)
                            ) {
                                return true;
                            }

                            for (const value of info1.literalValues) {
                                if (info2.literalValues.has(value)) {
                                    return true;
                                }
                            }

                            return false;
                        }

                        return (
                            !(ClassType.isFinal(classType1) || ClassType.isFinal(classType2)) &&
                            !areDisjointBasesIncompatible(classType1, classType2)
                        );
                    })
                )
            );

            if (element.isUnbounded || isAnyTuple) {
                if (overlappingTail) {
                    return [overlappingTail.entryIndex, entryIndex];
                }

                // The run can be empty, so it can still end with the earlier types.
                tailTypes = [{ overlapInfo, entryIndex }, ...(tailTypes ?? [])];
            } else {
                // A fixed entry that overlaps the run can belong to it, so the run
                // now ends with this entry. One that doesn't ends the run.
                tailTypes = overlappingTail ? [{ overlapInfo, entryIndex: overlappingTail.entryIndex }] : undefined;
            }
        }
    }

    return undefined;
}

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
    isUnion,
    isUnpackedClass,
    isUnpackedTypeVar,
    TupleTypeArg,
    Type,
    TypeVarType,
    UnknownType,
} from '../types';
import { derivesFromClassRecursive, expandUnpackedTypeVarsInTupleArgs, isTupleClass } from '../typeUtils';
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

// Returns the indices of the first two tuple entries whose boundary is
// ambiguous: an unbounded entry, or one that can be any tuple, follows a run of
// indeterminate length whose type overlaps it. A fixed entry whose type
// overlaps the run before it extends that run; otherwise it ends the run.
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

    const overlaps = (type1: Type, type2: Type) => {
        if (isNever(type1) || isNever(type2)) {
            return false;
        }

        const [subtypes1, subtypes2] = [type1, type2].map((type) => (isUnion(type) ? type.priv.subtypes : [type]));
        const [classes1, classes2] = [subtypes1, subtypes2].map((subtypes) =>
            subtypes
                .filter(isClassInstance)
                .filter((t) => !ClassType.isProtocolClass(t) && !ClassType.isTypedDictClass(t))
                .map((t) => ClassType.cloneAsInstantiable(t))
        );

        // Only class instances other than protocols and TypedDicts can be disjoint.
        if (classes1.length < subtypes1.length || classes2.length < subtypes2.length) {
            return true;
        }

        return classes1.some((class1) =>
            classes2.some((class2) => {
                if (
                    derivesFromClassRecursive(class1, class2, /* ignoreUnknown */ false) ||
                    derivesFromClassRecursive(class2, class1, /* ignoreUnknown */ false)
                ) {
                    // Two literals of the same class overlap only if their values are the same.
                    return (
                        class1.priv.literalValue === undefined ||
                        class2.priv.literalValue === undefined ||
                        !ClassType.isSameGenericClass(class1, class2) ||
                        ClassType.isLiteralValueSame(class1, class2)
                    );
                }

                return (
                    !ClassType.isFinal(class1) &&
                    !ClassType.isFinal(class2) &&
                    !areDisjointBasesIncompatible(class1, class2)
                );
            })
        );
    };

    // The types the run of indeterminate length before the current element can
    // end with, each with the index of the entry that began the run, or
    // undefined if a fixed entry ended the run.
    let tailTypes: { type: Type; entryIndex: number }[] | undefined;

    for (const [entryIndex, typeArg] of typeArgs.entries()) {
        const entries =
            isUnpackedClass(typeArg.type) && typeArg.type.priv.tupleTypeArgs
                ? typeArg.type.priv.tupleTypeArgs
                : [typeArg];

        for (const element of expandUnpackedTypeVarsInTupleArgs(entries)) {
            // A TypeVarTuple, or a TypeVar without a tuple bound, can be any tuple.
            const isAnyTuple = isTypeVarTuple(element.type) || isUnpackedTypeVar(element.type);
            const type = isAnyTuple ? UnknownType.create() : element.type;
            const overlappingTail = tailTypes?.find((tail) => overlaps(tail.type, type));

            if (element.isUnbounded || isAnyTuple) {
                if (overlappingTail) {
                    return [overlappingTail.entryIndex, entryIndex];
                }

                // The run can be empty, so it can still end with the earlier types.
                tailTypes = [{ type, entryIndex }, ...(tailTypes ?? [])];
            } else {
                tailTypes = overlappingTail ? [{ type, entryIndex: overlappingTail.entryIndex }] : undefined;
            }
        }
    }

    return undefined;
}

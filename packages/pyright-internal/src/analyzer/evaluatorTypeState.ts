/*
 * evaluatorTypeState.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 *
 * Evaluator-owned derived caches and lazy state associated with Type objects.
 * Keeping derived caches out of ClassType/FunctionType instances prevents
 * read-path mutations on shared Type objects and ensures clean disposal
 * per TypeEvaluator lifecycle.
 */

import { appendArray } from '../common/collectionUtils';
import { ExpressionNode } from '../parser/parseNodes';
import { ConstraintTracker } from './constraintTracker';
import { SymbolTable } from './symbol';
import { AssignTypeFlags, TypeEvaluator } from './typeEvaluatorTypes';
import {
    CallSiteInferenceTypeCacheEntry,
    ClassDetailsPriv,
    ClassDetailsShared,
    ClassType,
    DataClassEntry,
    FunctionDetailsPriv,
    isClass,
    isInstantiableClass,
} from './types';

export interface ProtocolCompatibility {
    // Specialized source type or undefined if this entry applies
    // to all specializations.
    srcType: ClassType | undefined;

    // Specialized dest type.
    destType: ClassType;

    flags: AssignTypeFlags;
    preConstraints: ConstraintTracker | undefined;
    postConstraints: ConstraintTracker | undefined;
    isCompatible: boolean;
    isFastRejection: boolean;
}

export class EvaluatorTypeState {
    // Cache of protocol compatibility results per source class.
    protocolCompatibility = new WeakMap<ClassDetailsShared, Map<string, ProtocolCompatibility[]>>();

    // Cache of protocol specializations that every specialization of a class is compatible with.
    universalProtocolCompatibility = new WeakMap<ClassDetailsShared, Map<string, ClassType | undefined>>();

    // Cache of whether instances of a class are hashable (i.e., do not override __hash__ with None).
    isInstanceHashable = new WeakMap<ClassDetailsShared, boolean>();

    // Cache of whether a class is an asymmetric descriptor (__get__ and __set__ types differ).
    isAsymmetricDescriptor = new WeakMap<ClassDetailsPriv, boolean>();

    // Cache of whether a class has asymmetric __getattr__ and __setattr__ signatures.
    isAsymmetricAttributeAccessor = new WeakMap<ClassDetailsPriv, boolean>();

    // Call-site return type inference cache per function instance.
    callSiteReturnTypeCache = new WeakMap<FunctionDetailsPriv, CallSiteInferenceTypeCacheEntry[]>();

    // Deferred dataclass method synthesis callbacks, keyed by ClassDetailsShared so
    // Type objects carry no hidden read-triggered mutation thunks.
    pendingMethodSynthesis = new Map<ClassDetailsShared, () => void>();

    // Deferred dataclass slot calculation callbacks, used to answer disjoint-base queries
    // without triggering full dataclass method synthesis.
    pendingDataClassSlots = new Map<ClassDetailsShared, () => void>();

    // Classes currently undergoing slot-only synthesis; prevents reentrant field annotation
    // reads from triggering full dataclass method synthesis.
    synthesizingDataClassSlots = new Set<ClassDetailsShared>();

    // Memoized full list of inherited __slots__ names for classes limited to slots.
    inheritedSlotsNames = new WeakMap<ClassDetailsShared, string[] | undefined>();

    // Deferred extra_items annotation expression for TypedDict classes (PEP 728),
    // kept out of ClassDetailsShared so Type objects don't hold AST nodes for lazy evaluation.
    typedDictExtraItemsExpr = new WeakMap<ClassDetailsShared, ExpressionNode>();

    dispose() {
        this.protocolCompatibility = new WeakMap<ClassDetailsShared, Map<string, ProtocolCompatibility[]>>();
        this.universalProtocolCompatibility = new WeakMap<ClassDetailsShared, Map<string, ClassType | undefined>>();
        this.isInstanceHashable = new WeakMap<ClassDetailsShared, boolean>();
        this.isAsymmetricDescriptor = new WeakMap<ClassDetailsPriv, boolean>();
        this.isAsymmetricAttributeAccessor = new WeakMap<ClassDetailsPriv, boolean>();
        this.callSiteReturnTypeCache = new WeakMap<FunctionDetailsPriv, CallSiteInferenceTypeCacheEntry[]>();
        this.pendingMethodSynthesis.clear();
        this.pendingDataClassSlots.clear();
        this.synthesizingDataClassSlots.clear();
        this.inheritedSlotsNames = new WeakMap<ClassDetailsShared, string[] | undefined>();
        this.typedDictExtraItemsExpr = new WeakMap<ClassDetailsShared, ExpressionNode>();
    }
}

export type EvaluatorTypeStateSource = TypeEvaluator | EvaluatorTypeState;

const evaluatorTypeStateSymbol = Symbol('evaluatorTypeState');

interface EvaluatorWithTypeState extends TypeEvaluator {
    [evaluatorTypeStateSymbol]?: EvaluatorTypeState;
}

export function registerEvaluatorTypeState(evaluator: TypeEvaluator, state: EvaluatorTypeState): void {
    (evaluator as EvaluatorWithTypeState)[evaluatorTypeStateSymbol] = state;
}

export function getEvaluatorTypeState(source: EvaluatorTypeStateSource): EvaluatorTypeState {
    if (source instanceof EvaluatorTypeState) {
        return source;
    }

    // Symbol property lookup automatically inherits across Object.create(evaluator)
    // prototype delegation (e.g. ITypeServerEvaluator) without a WeakMap or prototype walk.
    const evaluator = source as EvaluatorWithTypeState;
    const existing = evaluator[evaluatorTypeStateSymbol];
    if (existing) {
        return existing;
    }

    const state = new EvaluatorTypeState();
    evaluator[evaluatorTypeStateSymbol] = state;
    return state;
}

export function clearEvaluatorTypeState(evaluator: TypeEvaluator): void {
    const evaluatorWithState = evaluator as EvaluatorWithTypeState;
    const state = evaluatorWithState[evaluatorTypeStateSymbol];
    if (state) {
        state.dispose();
        delete evaluatorWithState[evaluatorTypeStateSymbol];
    }
}

export function registerPendingClassMethodSynthesis(
    source: EvaluatorTypeStateSource,
    classType: ClassType,
    synthesize: () => void
): void {
    getEvaluatorTypeState(source).pendingMethodSynthesis.set(classType.shared, synthesize);
}

export function registerPendingDataClassSlots(
    source: EvaluatorTypeStateSource,
    classType: ClassType,
    synthesizeSlots: () => void
): void {
    getEvaluatorTypeState(source).pendingDataClassSlots.set(classType.shared, synthesizeSlots);
}

export function clearPendingDataClassSlots(source: EvaluatorTypeStateSource, classType: ClassType): void {
    const state = getEvaluatorTypeState(source);
    if (state.pendingDataClassSlots.size > 0) {
        state.pendingDataClassSlots.delete(classType.shared);
    }
}

export function ensureClassMethodsSynthesized(source: EvaluatorTypeStateSource, classType: ClassType): void {
    const state = getEvaluatorTypeState(source);
    if (state.pendingMethodSynthesis.size === 0) {
        return;
    }

    if (state.synthesizingDataClassSlots.size > 0 && state.synthesizingDataClassSlots.has(classType.shared)) {
        return;
    }

    const synthesize = state.pendingMethodSynthesis.get(classType.shared);
    if (synthesize) {
        state.pendingMethodSynthesis.delete(classType.shared);
        synthesize();
    }
}

export function ensureClassHierarchyMethodsSynthesized(source: EvaluatorTypeStateSource, classType: ClassType): void {
    const state = getEvaluatorTypeState(source);
    if (state.pendingMethodSynthesis.size === 0) {
        return;
    }

    ensureClassMethodsSynthesized(state, classType);
    for (const mroClass of classType.shared.mro) {
        if (state.pendingMethodSynthesis.size === 0) {
            return;
        }
        if (isClass(mroClass)) {
            ensureClassMethodsSynthesized(state, mroClass);
        }
    }
}

export function ensureDataClassSlotsSynthesized(source: EvaluatorTypeStateSource, classType: ClassType): void {
    const state = getEvaluatorTypeState(source);
    if (state.pendingDataClassSlots.size === 0) {
        return;
    }

    const synthesizeSlots = state.pendingDataClassSlots.get(classType.shared);
    if (!synthesizeSlots) {
        return;
    }

    state.pendingDataClassSlots.delete(classType.shared);
    state.synthesizingDataClassSlots.add(classType.shared);
    try {
        synthesizeSlots();
    } finally {
        state.synthesizingDataClassSlots.delete(classType.shared);
    }
}

export function getClassSymbolTable(source: EvaluatorTypeStateSource, classType: ClassType): SymbolTable {
    ensureClassMethodsSynthesized(source, classType);
    return classType.shared.fields;
}

export function getDataClassEntries(source: EvaluatorTypeStateSource, classType: ClassType): DataClassEntry[] {
    ensureClassMethodsSynthesized(source, classType);
    return classType.shared.dataClassEntries || [];
}

function isDisjointBaseWithSlots(state: EvaluatorTypeState, classType: ClassType): boolean {
    if (ClassType.isProtocolClass(classType) || ClassType.isTypedDictClass(classType)) {
        return false;
    }

    ensureDataClassSlotsSynthesized(state, classType);
    return ClassType.isDisjointBase(classType);
}

export function getDisjointBase(source: EvaluatorTypeStateSource, classType: ClassType): ClassType | undefined {
    const state = getEvaluatorTypeState(source);
    if (isDisjointBaseWithSlots(state, classType)) {
        return classType;
    }

    const candidates = classType.shared.mro.filter(
        (mroClass): mroClass is ClassType => isInstantiableClass(mroClass) && isDisjointBaseWithSlots(state, mroClass)
    );

    return ClassType.getMostDerivedDisjointBase(candidates);
}

export function getInheritedSlotsNames(source: EvaluatorTypeStateSource, classType: ClassType): string[] | undefined {
    const state = getEvaluatorTypeState(source);

    // First synthesize methods if needed. The slots entries can depend on synthesized methods.
    ensureClassMethodsSynthesized(state, classType);

    if (state.inheritedSlotsNames.has(classType.shared)) {
        return state.inheritedSlotsNames.get(classType.shared);
    }

    // Seed with undefined before recursing to guard against cycles.
    state.inheritedSlotsNames.set(classType.shared, undefined);

    if (classType.shared.localSlotsNames) {
        let isLimitedToSlots = true;
        const extendedSlotsNames = Array.from(classType.shared.localSlotsNames);

        classType.shared.baseClasses.forEach((baseClass) => {
            if (isInstantiableClass(baseClass)) {
                if (
                    !ClassType.isBuiltIn(baseClass, 'object') &&
                    !ClassType.isBuiltIn(baseClass, 'type') &&
                    !ClassType.isBuiltIn(baseClass, 'Generic')
                ) {
                    const inheritedSlotsNames = getInheritedSlotsNames(state, baseClass);
                    if (inheritedSlotsNames) {
                        appendArray(extendedSlotsNames, inheritedSlotsNames);
                    } else {
                        isLimitedToSlots = false;
                    }
                }
            } else {
                isLimitedToSlots = false;
            }
        });

        if (isLimitedToSlots) {
            state.inheritedSlotsNames.set(classType.shared, extendedSlotsNames);
            return extendedSlotsNames;
        }
    }

    return undefined;
}

export function setTypedDictExtraItemsExpr(
    source: EvaluatorTypeStateSource,
    classType: ClassType,
    expr: ExpressionNode
): void {
    getEvaluatorTypeState(source).typedDictExtraItemsExpr.set(classType.shared, expr);
}

export function getTypedDictExtraItemsExpr(
    source: EvaluatorTypeStateSource,
    classType: ClassType
): ExpressionNode | undefined {
    return getEvaluatorTypeState(source).typedDictExtraItemsExpr.get(classType.shared);
}

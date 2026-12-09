/*
 * constraintTracker.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 * Author: Eric Traut
 *
 * Module that tracks the constraints for a set of type variables.
 * It is used by the constraint solver to solve for the type of
 * each type variable.
 */

import { assert } from '../common/debug';
import { getComplexityScoreForType } from './typeComplexity';
import { Type, TypeVarScopeId, TypeVarType, isTypeSame } from './types';

// The maximum number of constraint sets that can be associated
// with a constraint tracker. This equates to the number of overloads
// that can be captured by a ParamSpec (or multiple ParamSpecs).
// We should never hit this limit in practice, but there are certain
// pathological cases where we could, and we need to protect against
// this so it doesn't completely exhaust memory. This was previously
// set to 64, but we have seen cases where a library uses in excess
// of 300 overloads on a single function.
const maxConstraintSetCount = 1024;

// Records constraint information about a single type variable.
export interface TypeVarConstraints {
    typeVar: TypeVarType;

    // Bounds for solved type variable as constraints are added.
    lowerBound?: Type | undefined;
    upperBound?: Type | undefined;

    // Should the lower bound include literal values?
    retainLiterals?: boolean;
}

const constraintSameOptions = { honorIsTypeArgExplicit: true, honorTypeForm: true };

function constraintTypesMatch(type1: Type | undefined, type2: Type | undefined): boolean {
    if (type1 === type2) {
        return true;
    }
    if (!type1 || !type2) {
        return false;
    }

    return isTypeSame(type1, type2, constraintSameOptions);
}

// Records the constraints information for a set of type variables
// associated with a callee's signature.
export class ConstraintSet {
    // Maps type variable IDs to their current constraints. Allocated lazily
    // so empty constraint sets avoid a Map allocation.
    private _typeVarMap: Map<string, TypeVarConstraints> | undefined;
    private _isTypeVarMapShared = false;

    // A set of one or more TypeVar scope IDs that identify this constraint set.
    // This corresponds to the scope ID of the overload signature. Normally
    // there will be only one scope ID associated with each signature, so store
    // a single scope ID inline and only allocate a Set when there are multiple
    // (e.g. when solving for multiple ParamSpecs bound to multiple overloads).
    private _singleScopeId: TypeVarScopeId | undefined;
    private _scopeIds: Set<string> | undefined;
    private _isScopeIdsShared = false;

    clone() {
        const constraintSet = new ConstraintSet();

        if (this._typeVarMap && this._typeVarMap.size > 0) {
            constraintSet._typeVarMap = this._typeVarMap;
            this._isTypeVarMapShared = true;
            constraintSet._isTypeVarMapShared = true;
        }

        if (this._scopeIds) {
            constraintSet._scopeIds = this._scopeIds;
            this._isScopeIdsShared = true;
            constraintSet._isScopeIdsShared = true;
        } else {
            constraintSet._singleScopeId = this._singleScopeId;
        }

        return constraintSet;
    }

    isSame(other: ConstraintSet, includeScopesAndRetainLiterals = false) {
        const thisSize = this._typeVarMap ? this._typeVarMap.size : 0;
        const otherSize = other._typeVarMap ? other._typeVarMap.size : 0;
        if (thisSize !== otherSize) {
            return false;
        }

        if (includeScopesAndRetainLiterals && !this._hasSameScopeIds(other)) {
            return false;
        }

        if (thisSize === 0 || this._typeVarMap === other._typeVarMap) {
            return true;
        }

        const otherMap = other._typeVarMap!;
        for (const [key, value] of this._typeVarMap!) {
            const otherValue = otherMap.get(key);
            if (
                !otherValue ||
                (includeScopesAndRetainLiterals && value.retainLiterals !== otherValue.retainLiterals) ||
                !constraintTypesMatch(value.lowerBound, otherValue.lowerBound) ||
                !constraintTypesMatch(value.upperBound, otherValue.upperBound)
            ) {
                return false;
            }
        }

        return true;
    }

    isEmpty() {
        return !this._typeVarMap || this._typeVarMap.size === 0;
    }

    // Provides a "score" - a value that values completeness (number
    // of type variables that are assigned) and simplicity.
    getScore() {
        if (!this._typeVarMap || this._typeVarMap.size === 0) {
            return 0;
        }

        let score = 0;

        // Sum the scores for the defined type vars.
        this._typeVarMap.forEach((entry) => {
            // Add 1 to the score for each type variable defined.
            score += 1;

            // Add a fractional amount based on the simplicity of the definition.
            // The more complex, the lower the score. In the spirit of Occam's
            // Razor, we always want to favor simple answers.
            const typeVarType = entry.lowerBound ?? entry.upperBound;
            if (typeVarType) {
                score += 1.0 - getComplexityScoreForType(typeVarType);
            }
        });

        return score;
    }

    setBounds(typeVar: TypeVarType, lowerBound: Type | undefined, upperBound?: Type, retainLiterals?: boolean) {
        const key = TypeVarType.getNameWithScope(typeVar);
        let map = this._typeVarMap;
        if (!map) {
            map = new Map<string, TypeVarConstraints>();
            this._typeVarMap = map;
        } else if (this._isTypeVarMapShared) {
            map = new Map(map);
            this._typeVarMap = map;
            this._isTypeVarMapShared = false;
        }
        map.set(key, {
            typeVar,
            lowerBound,
            upperBound,
            retainLiterals,
        });
    }

    doForEachTypeVar(cb: (entry: TypeVarConstraints) => void) {
        this._typeVarMap?.forEach(cb);
    }

    getTypeVar(typeVar: TypeVarType): TypeVarConstraints | undefined {
        if (!this._typeVarMap || this._typeVarMap.size === 0) {
            return undefined;
        }
        const key = TypeVarType.getNameWithScope(typeVar);
        return this._typeVarMap.get(key);
    }

    getTypeVars(): TypeVarConstraints[] {
        const entries: TypeVarConstraints[] = [];

        this._typeVarMap?.forEach((entry) => {
            entries.push(entry);
        });

        return entries;
    }

    addScopeId(scopeId: TypeVarScopeId) {
        if (this._scopeIds) {
            if (this._scopeIds.has(scopeId)) {
                return;
            }
            if (this._isScopeIdsShared) {
                this._scopeIds = new Set(this._scopeIds);
                this._isScopeIdsShared = false;
            }
            this._scopeIds.add(scopeId);
        } else if (this._singleScopeId === undefined) {
            this._singleScopeId = scopeId;
        } else if (this._singleScopeId !== scopeId) {
            this._scopeIds = new Set<string>([this._singleScopeId, scopeId]);
            this._singleScopeId = undefined;
        }
    }

    hasScopeId(scopeId: TypeVarScopeId) {
        if (this._scopeIds) {
            return this._scopeIds.has(scopeId);
        }

        return this._singleScopeId === scopeId;
    }

    getScopeIds() {
        if (this._scopeIds) {
            return new Set(this._scopeIds);
        }
        return this._singleScopeId !== undefined ? new Set([this._singleScopeId]) : new Set<string>();
    }

    hasUnificationVars() {
        if (!this._typeVarMap || this._typeVarMap.size === 0) {
            return false;
        }

        for (const entry of this._typeVarMap.values()) {
            if (TypeVarType.isUnification(entry.typeVar)) {
                return true;
            }
        }

        return false;
    }

    private _hasSameScopeIds(other: ConstraintSet): boolean {
        if (this._scopeIds === other._scopeIds) {
            return this._scopeIds !== undefined || this._singleScopeId === other._singleScopeId;
        }

        if (!this._scopeIds || !other._scopeIds) {
            return false;
        }

        if (this._scopeIds.size !== other._scopeIds.size) {
            return false;
        }

        const otherIter = other._scopeIds.values();
        for (const scopeId of this._scopeIds) {
            if (scopeId !== otherIter.next().value) {
                return false;
            }
        }

        return true;
    }
}

export class ConstraintTracker {
    private _constraintSets: ConstraintSet[];

    constructor(constraintSets?: ConstraintSet[]) {
        this._constraintSets = constraintSets ?? [new ConstraintSet()];
    }

    clone() {
        const sets = this._constraintSets;
        const len = sets.length;
        const clonedSets = new Array<ConstraintSet>(len);
        for (let i = 0; i < len; i++) {
            clonedSets[i] = sets[i].clone();
        }
        return new ConstraintTracker(clonedSets);
    }

    cloneWithSignature(scopeId: TypeVarScopeId): ConstraintTracker {
        if (scopeId) {
            const sets = this._constraintSets;
            let filteredSets: ConstraintSet[] | undefined;
            for (let i = 0; i < sets.length; i++) {
                if (sets[i].hasScopeId(scopeId)) {
                    (filteredSets ??= []).push(sets[i]);
                }
            }

            if (filteredSets) {
                return new ConstraintTracker(filteredSets);
            }

            const cloned = this.clone();
            for (let i = 0; i < cloned._constraintSets.length; i++) {
                cloned._constraintSets[i].addScopeId(scopeId);
            }
            return cloned;
        }

        return this.clone();
    }

    // Copies a cloned type var context back into this object.
    copyFromClone(clone: ConstraintTracker) {
        const sets = clone._constraintSets;
        const len = sets.length;
        const copied = new Array<ConstraintSet>(len);
        for (let i = 0; i < len; i++) {
            copied[i] = sets[i].clone();
        }
        this._constraintSets = copied;
    }

    copyBounds(entry: TypeVarConstraints) {
        this._constraintSets.forEach((set) => {
            set.setBounds(entry.typeVar, entry.lowerBound, entry.upperBound, entry.retainLiterals);
        });
    }

    // Copy the specified constraint sets into this type var context.
    addConstraintSets(contexts: ConstraintSet[]) {
        assert(contexts.length > 0);

        // Limit the number of constraint sets. There are rare circumstances
        // where this can grow to unbounded numbers and exhaust memory.
        if (contexts.length < maxConstraintSetCount) {
            this._constraintSets = Array.from(contexts);
        }
    }

    isSame(other: ConstraintTracker, includeScopesAndRetainLiterals = false) {
        const sets = this._constraintSets;
        const otherSets = other._constraintSets;
        if (otherSets.length !== sets.length) {
            return false;
        }

        for (let i = 0; i < sets.length; i++) {
            if (!sets[i].isSame(otherSets[i], includeScopesAndRetainLiterals)) {
                return false;
            }
        }

        return true;
    }

    isEmpty() {
        const sets = this._constraintSets;
        for (let i = 0; i < sets.length; i++) {
            if (!sets[i].isEmpty()) {
                return false;
            }
        }
        return true;
    }

    setBounds(typeVar: TypeVarType, lowerBound: Type | undefined, upperBound?: Type, retainLiterals?: boolean) {
        return this._constraintSets.forEach((set) => {
            set.setBounds(typeVar, lowerBound, upperBound, retainLiterals);
        });
    }

    getScore() {
        let total = 0;

        this._constraintSets.forEach((set) => {
            total += set.getScore();
        });

        // Return the average score among all constraint sets.
        return total / this._constraintSets.length;
    }

    getMainConstraintSet() {
        return this._constraintSets[0];
    }

    getConstraintSets() {
        return this._constraintSets;
    }

    doForEachConstraintSet(callback: (constraintSet: ConstraintSet, index: number) => void) {
        this.getConstraintSets().forEach((set, index) => {
            callback(set, index);
        });
    }

    getConstraintSet(index: number) {
        assert(index >= 0 && index < this._constraintSets.length);
        return this._constraintSets[index];
    }
}

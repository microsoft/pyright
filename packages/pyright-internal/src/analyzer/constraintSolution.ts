/*
 * constraintSolution.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 * Author: Eric Traut
 *
 * Data structure that holds one or more constraint solutions for a set
 * of type variables.
 */

import { assert } from '../common/debug';
import { FunctionType, ParamSpecType, Type, TypeVarType } from './types';

// Records the types associated with a set of type variables.
export class ConstraintSolutionSet {
    // Fast inline slot for the common 0- or 1-entry case (e.g. Self or single-TypeVar generics),
    // lazily promoted to a Map only when a second distinct TypeVar is inserted.
    private _hasSingle = false;
    private _singleKey: string | undefined;
    private _singleType: Type | undefined;
    // Indexed by TypeVar ID.
    private _typeVarMap: Map<string, Type | undefined> | undefined;

    isEmpty() {
        return this._typeVarMap ? this._typeVarMap.size === 0 : !this._hasSingle;
    }

    getType(typeVar: ParamSpecType): FunctionType | undefined;
    getType(typeVar: TypeVarType): Type | undefined;
    getType(typeVar: TypeVarType): Type | undefined {
        if (this._typeVarMap) {
            const key = TypeVarType.getNameWithScope(typeVar);
            return this._typeVarMap.get(key);
        }
        if (!this._hasSingle) {
            return undefined;
        }
        const key = TypeVarType.getNameWithScope(typeVar);
        return key === this._singleKey ? this._singleType : undefined;
    }

    setType(typeVar: TypeVarType, type: Type | undefined) {
        this.setTypeByKey(TypeVarType.getNameWithScope(typeVar), type);
    }

    setTypeByKey(key: string, type: Type | undefined) {
        if (this._typeVarMap) {
            this._typeVarMap.set(key, type);
            return;
        }
        if (!this._hasSingle || this._singleKey === key) {
            this._hasSingle = true;
            this._singleKey = key;
            this._singleType = type;
            return;
        }
        const map = new Map<string, Type | undefined>();
        map.set(this._singleKey!, this._singleType);
        map.set(key, type);
        this._typeVarMap = map;
        this._hasSingle = false;
        this._singleKey = undefined;
        this._singleType = undefined;
    }

    hasType(typeVar: TypeVarType): boolean {
        if (this._typeVarMap) {
            const key = TypeVarType.getNameWithScope(typeVar);
            return this._typeVarMap.has(key);
        }
        if (!this._hasSingle) {
            return false;
        }
        const key = TypeVarType.getNameWithScope(typeVar);
        return key === this._singleKey;
    }

    doForEachTypeVar(callback: (type: Type, typeVarId: string) => void) {
        if (this._typeVarMap) {
            this._typeVarMap.forEach((type, key) => {
                if (type) {
                    callback(type, key);
                }
            });
            return;
        }
        if (this._hasSingle && this._singleType) {
            callback(this._singleType, this._singleKey!);
        }
    }
}

export class ConstraintSolution {
    private _solutionSets: ConstraintSolutionSet[];

    constructor(solutionSets?: ConstraintSolutionSet[]) {
        this._solutionSets =
            solutionSets && solutionSets.length > 0 ? [...solutionSets] : [new ConstraintSolutionSet()];
    }

    isEmpty() {
        const sets = this._solutionSets;
        if (sets.length === 1) {
            return sets[0].isEmpty();
        }
        for (let i = 0; i < sets.length; i++) {
            if (!sets[i].isEmpty()) {
                return false;
            }
        }
        return true;
    }

    setType(typeVar: TypeVarType, type: Type) {
        const key = TypeVarType.getNameWithScope(typeVar);
        this.setTypeByKey(key, type);
    }

    setTypeByKey(key: string, type: Type) {
        const sets = this._solutionSets;
        for (let i = 0; i < sets.length; i++) {
            sets[i].setTypeByKey(key, type);
        }
    }

    getMainSolutionSet() {
        return this.getSolutionSet(0);
    }

    getSolutionSets() {
        return this._solutionSets;
    }

    doForEachSolutionSet(callback: (solutionSet: ConstraintSolutionSet, index: number) => void) {
        const sets = this._solutionSets;
        for (let i = 0; i < sets.length; i++) {
            callback(sets[i], i);
        }
    }

    getSolutionSet(index: number) {
        assert(index >= 0 && index < this._solutionSets.length);
        return this._solutionSets[index];
    }
}

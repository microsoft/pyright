/*
 * scope.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 * Author: Eric Traut
 *
 * Represents an evaluation scope and its defined symbols.
 * It also contains a link to a parent scope (except for the
 * top-most built-in scope).
 */

import { fail } from '../common/debug';
import { DeclarationType } from './declaration';
import { Symbol, SymbolFlags, SymbolTable } from './symbol';

export const enum ScopeType {
    // Used for PEP 695-style type parameters.
    TypeParameter,

    // Used for comprehension nodes.
    Comprehension,

    // Function scopes are used for lambdas and functions.
    Function,

    // Class scopes are used for classes.
    Class,

    // Module scopes are used for modules.
    Module,

    // Built-in scopes are used for all ambient symbols provided
    // by the Python environment.
    Builtin,
}

export const enum NameBindingType {
    // With "nonlocal" keyword
    Nonlocal,

    // With "global" keyword
    Global,
}

// Provides information for recursive scope lookups.
export interface SymbolWithScope {
    // Found symbol
    symbol: Symbol;

    // Scope in which symbol was found
    scope: Scope;

    // Indicates that the recursion needed to proceed
    // outside of the module's scope into the builtins
    // scope.
    isOutsideCallerModule: boolean;

    // Indicates that the recursion needed to proceed
    // to a scope that is beyond the current execution
    // scope. An execution scope is defined as a function,
    // module, or lambda. Classes are not considered execution
    // scopes because they are "executed" immediately as
    // part of the scope in which they are contained.
    isBeyondExecutionScope: boolean;

    // The symbol was accessed through a nonlocal or global binding.
    usesNonlocalBinding: boolean;
    usesGlobalBinding: boolean;
}

export interface GlobalScopeResult {
    scope: Scope;
    isBeyondExecutionScope: boolean;
}

export interface LookupSymbolOptions {
    isOutsideCallerModule?: boolean;
    isBeyondExecutionScope?: boolean;
    useProxyScope?: boolean;
    useChainedModuleLevelScopes?: boolean;
    usesNonlocalBinding?: boolean;
    usesGlobalBinding?: boolean;
}

export interface ChainedModuleLevelLookupContext {
    isOutsideCallerModule?: boolean;
    isBeyondExecutionScope?: boolean;
    usesNonlocalBinding?: boolean;
    usesGlobalBinding?: boolean;
}

export type ScopeChainedModuleLevelLookup = (
    name: string,
    context?: ChainedModuleLevelLookupContext
) => SymbolWithScope | undefined;

export class Scope {
    // Class-local bindings in dead code affect name lookup but create no attributes.
    // Undefined entries exclude names declared nonlocal in dead code.
    private _unreachableSymbols: Map<string, Symbol | undefined> | undefined;

    // The scope type, as defined in the enumeration.
    readonly type: ScopeType;

    // The next scope in the hierarchy or undefined if it's the
    // top-most scope.
    readonly parent: Scope | undefined;

    // An alternate parent scope that can be used to resolve symbols
    // in certain contexts. Used for TypeParam scopes.
    readonly proxy: Scope | undefined;

    // An optional lookup for chained module-level scopes (notebook cells)
    // consulted after the current scope is checked.
    readonly chainedModuleLevelScopeLookup: ScopeChainedModuleLevelLookup | undefined;

    // Association between names and symbols.
    readonly symbolTable: SymbolTable = new Map<string, Symbol>();

    // Names within this scope that are bound to other scopes
    // (either nonlocal or global). Lazily allocated because most scopes
    // have no nonlocal/global declarations.
    private _notLocalBindings: Map<string, NameBindingType> | undefined;

    // Names defined by __slots__ within this scope (used only
    // for class scopes).
    slotsNames: string[] | undefined;

    // Indicates that __slots__ definitely contains at least one name,
    // even if the complete set of names is unknown.
    hasNonEmptySlots = false;

    // Indicates that the class body contains an assignment target that
    // cannot be represented as a statically-known class symbol or exposes
    // its namespace to runtime mutation.
    hasPotentiallyDynamicSymbolTable = false;

    constructor(
        type: ScopeType,
        parent?: Scope,
        proxy?: Scope,
        chainedModuleLevelScopeLookup?: ScopeChainedModuleLevelLookup
    ) {
        this.type = type;
        this.parent = parent;
        this.proxy = proxy;
        this.chainedModuleLevelScopeLookup = chainedModuleLevelScopeLookup;
    }

    getGlobalScope(): GlobalScopeResult {
        let curScope: Scope | undefined = this;
        let isBeyondExecutionScope = false;

        while (curScope) {
            if (curScope.type === ScopeType.Module || curScope.type === ScopeType.Builtin) {
                return { scope: curScope, isBeyondExecutionScope };
            }

            if (curScope.type === ScopeType.Function) {
                isBeyondExecutionScope = true;
            }

            curScope = curScope.parent;
        }

        fail('failed to find scope');
        return { scope: this, isBeyondExecutionScope };
    }

    // Independently-executable scopes are those that are executed independently
    // of their parent scopes. Classes are executed in the context of their parent
    // scope, so they don't fit this category.
    isIndependentlyExecutable(): boolean {
        return this.type === ScopeType.Module || this.type === ScopeType.Function;
    }

    lookUpSymbol(name: string): Symbol | undefined {
        return this.symbolTable.get(name);
    }

    lookUpSymbolRecursive(name: string, options?: LookupSymbolOptions): SymbolWithScope | undefined {
        let effectiveScope: Scope = this;
        let symbol = this.symbolTable.get(name) ?? this._unreachableSymbols?.get(name);

        if (!symbol && options?.useProxyScope && this.proxy) {
            symbol = this.proxy.symbolTable.get(name) ?? this.proxy._unreachableSymbols?.get(name);
            effectiveScope = this.proxy;
        }

        if (symbol) {
            // If we're searching outside of the original caller's module (global) scope,
            // hide any names that are not meant to be visible to importers.
            if (options?.isOutsideCallerModule && symbol.isExternallyHidden()) {
                return undefined;
            }

            // Member-only declarations are not lexical class locals.
            const decls = symbol.getDeclarations();
            if (
                decls.length > 0 &&
                decls.every((decl) => decl.type === DeclarationType.Variable && decl.isDefinedByMemberAccess)
            ) {
                symbol = effectiveScope._unreachableSymbols?.get(name);
            }

            if (symbol) {
                if (symbol === effectiveScope._unreachableSymbols?.get(name)) {
                    // Resolve lexical-only class locals before annotation evaluation,
                    // which can bypass the usual code-flow-based global fallback.
                    const globalScopeResult = effectiveScope.getGlobalScope();
                    return globalScopeResult.scope.lookUpSymbolRecursive(name, {
                        ...options,
                        isBeyondExecutionScope:
                            !!options?.isBeyondExecutionScope || globalScopeResult.isBeyondExecutionScope,
                    });
                }

                return {
                    symbol,
                    isOutsideCallerModule: !!options?.isOutsideCallerModule,
                    isBeyondExecutionScope: !!options?.isBeyondExecutionScope,
                    scope: effectiveScope,
                    usesNonlocalBinding: !!options?.usesNonlocalBinding,
                    usesGlobalBinding: !!options?.usesGlobalBinding,
                };
            }
        }

        let parentScope: Scope | undefined;
        let isNextScopeBeyondExecutionScope = options?.isBeyondExecutionScope || this.isIndependentlyExecutable();

        const notLocalBinding = this._notLocalBindings?.get(name);
        if (notLocalBinding === NameBindingType.Global) {
            const globalScopeResult = this.getGlobalScope();
            if (globalScopeResult.scope !== this) {
                parentScope = globalScopeResult.scope;
                if (globalScopeResult.isBeyondExecutionScope) {
                    isNextScopeBeyondExecutionScope = true;
                }
            }
        } else {
            parentScope = this.parent;
        }

        if (options?.useChainedModuleLevelScopes && this.chainedModuleLevelScopeLookup) {
            const fallbackResult = this.chainedModuleLevelScopeLookup(name, {
                isOutsideCallerModule: !!options?.isOutsideCallerModule,
                isBeyondExecutionScope: isNextScopeBeyondExecutionScope,
                usesNonlocalBinding: notLocalBinding === NameBindingType.Nonlocal || !!options?.usesNonlocalBinding,
                usesGlobalBinding: notLocalBinding === NameBindingType.Global || !!options?.usesGlobalBinding,
            });

            if (fallbackResult) {
                return fallbackResult;
            }
        }

        if (parentScope) {
            // If our recursion is about to take us outside the scope of the current
            // module (i.e. into a built-in scope), indicate as such with the second
            // parameter.
            return parentScope.lookUpSymbolRecursive(name, {
                isOutsideCallerModule: !!options?.isOutsideCallerModule || this.type === ScopeType.Module,
                isBeyondExecutionScope: isNextScopeBeyondExecutionScope,
                useChainedModuleLevelScopes: !!options?.useChainedModuleLevelScopes,
                usesNonlocalBinding: notLocalBinding === NameBindingType.Nonlocal || !!options?.usesNonlocalBinding,
                usesGlobalBinding: notLocalBinding === NameBindingType.Global || !!options?.usesGlobalBinding,
            });
        }

        return undefined;
    }

    addSymbol(name: string, flags: SymbolFlags): Symbol {
        const symbol = new Symbol(flags);
        this.symbolTable.set(name, symbol);
        return symbol;
    }

    addUnreachableSymbol(name: string): Symbol | undefined {
        this._unreachableSymbols ??= new Map<string, Symbol | undefined>();
        if (!this._unreachableSymbols.has(name)) {
            this._unreachableSymbols.set(name, new Symbol(SymbolFlags.InitiallyUnbound));
        }
        return this._unreachableSymbols.get(name);
    }

    excludeUnreachableSymbol(name: string) {
        this._unreachableSymbols ??= new Map<string, Symbol | undefined>();
        this._unreachableSymbols.set(name, undefined);
    }

    getBindingType(name: string) {
        return this._notLocalBindings?.get(name);
    }

    setBindingType(name: string, bindingType: NameBindingType) {
        this._notLocalBindings ??= new Map<string, NameBindingType>();
        return this._notLocalBindings.set(name, bindingType);
    }

    setSlotsNames(names: string[]) {
        this.slotsNames = names;
    }

    getSlotsNames(): string[] | undefined {
        return this.slotsNames;
    }

    setHasNonEmptySlots(value: boolean) {
        this.hasNonEmptySlots = value;
    }
}

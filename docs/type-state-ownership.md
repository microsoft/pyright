# Type state ownership and mutation boundaries

This guide documents the invariants, gotchas, and roadmap for reducing distributed mutations across Pyright's shared
`Type` structures (`ClassType`, `FunctionType`, `TypedDict`, etc.) so changes are easier to reason about and less prone
to unforeseen side effects.

## Architectural invariants

1. **No evaluator-dependent caches, deferred mutation thunks, or lazy AST references on `Type` objects (`analyzer/types.ts`).**
   - Use a two-tier ownership model for derived caches:
     - **Evaluator-dependent caches and deferred state** (protocol compatibility, hashability, descriptor/accessor
       asymmetry, call-site return type caches, deferred synthesis callbacks, inherited slots memoization, and deferred
       AST expressions such as `typedDictExtraItemsExpr`) live in `analyzer/evaluatorTypeState.ts`
       (`EvaluatorTypeState`) and are reset in `dispose()`.
     - **Evaluator-independent conversion and specialization memoization** (`TypeBase.cached`:
       `instantiableType`/`instanceType`, `typeBaseInstantiableType`/`typeBaseInstanceType`, and
       `requiresSpecialization`) stays inline on `TypeBase` (and is cleared on `TypeBase.cloneType`). Keeping it inline
       avoids module-global `WeakMap` lookup, ephemeron table, and V8 identity-hash overhead on every `Type` object,
       which added ~10% CPU time and ~8% live heap overhead in benchmarks.
   - Keep immutable creation-time facts on `Type` objects (for example, `ClassDetailsPriv.isPropertyAsymmetricDescriptor`
     for synthesized `@property` classes). Only move read-time evaluator-dependent caches and deferred evaluation state
     into `EvaluatorTypeState`.

2. **Getters in `analyzer/types.ts` must stay pure.**
   - `ClassType.getSymbolTable`, `ClassType.getDataClassEntries`, `ClassType.isDisjointBase`, and
     `ClassType.getTypedDictEntries` read existing fields without triggering synthesis or mutating state.
   - Code paths that can inspect a class with deferred dataclass synthesis must explicitly go through
     `evaluatorTypeState.ts` (`getClassSymbolTable`, `getDataClassEntries`, `getDisjointBase`,
     `getInheritedSlotsNames`, `ensureClassMethodsSynthesized`, `ensureClassHierarchyMethodsSynthesized`).

3. **Keep domain rules and queries in a single owning module.**
   - Feature-specific option parsing, flag mutation, finalization, and semantic entry queries belong in the domain
     module (for example, `analyzer/typedDicts.ts` owns all `TypedDict` keyword parsing, finalization across class,
     functional, and inline builders, and entry/extra-items queries; no file outside `types.ts` reads
     `.shared.typedDictEntries` directly).
   - Apply the same single-owner pattern when simplifying other class/function features (`dataClasses.ts`,
     `namedTuples.ts`, `enums.ts`, `protocols.ts`).

4. **Preserve the public `TypeEvaluator` API (`analyzer/typeEvaluatorTypes.ts`).**
   - Internal evaluator-owned state is attached via `registerEvaluatorTypeState` / `getEvaluatorTypeState` rather than
     widening `TypeEvaluator`.

## Implementation gotchas

- **`ITypeServerEvaluator` prototype delegation:** Type-server evaluators wrap `TypeEvaluator` via
  `Object.create(evaluator)`. `EvaluatorTypeState` is attached via a non-enumerable `Symbol` property on the underlying
  `TypeEvaluator` (`evaluatorTypeStateSymbol`), so prototype delegation inherits the state automatically without a
  `WeakMap` lookup or `Object.getPrototypeOf` walk. Any additional `WeakMap<TypeEvaluator, ...>` side table would need
  to walk `Object.getPrototypeOf` explicitly.
- **Removing a read-triggered side effect will not fail TypeScript compilation:** Making a getter pure (such as
  `ClassType.getSymbolTable`) compiles cleanly even when callers silently stop triggering deferred dataclass synthesis.
  Whenever removing a lazy side effect, audit every read site across `analyzer/`, `languageService/`, and `typeServer/`
  (especially override/abstract/variance checks in `checker.ts`, `protocols.ts`, `properties.ts`,
  `packageTypeVerifier.ts`, `typeDocStringUtils.ts`, and `completionProvider.ts`).
- **Slot-only vs. full dataclass synthesis reentrancy:** Disjoint-base checks must synthesize dataclass `__slots__`
  without triggering full dataclass method synthesis while reading field annotations. Preserve the
  `synthesizingDataClassSlots` guard in `EvaluatorTypeState` and keep the
  `DisjointBaseDoesNotSynthesizeDataClassMethods` regression test passing.
- **Module layering and import cycles:** `types.ts` is the bottom layer, and `typeUtils.ts` cannot import domain
  modules such as `typedDicts.ts` or `dataClasses.ts` without introducing cycles. Place cross-cutting state and
  evaluator-backed class helpers in `evaluatorTypeState.ts` (which depends only on `types.ts` and
  `typeEvaluatorTypes.ts`) and keep feature rules in their domain modules.
- **Hot-path `WeakMap` lookups:** Resolve `const state = getEvaluatorTypeState(source)` once before loops or MRO/base
  recursions (passing `state` into recursive helpers) instead of re-resolving the evaluator map on every step. Verify
  any broad state-ownership refactor against the CI type-checker benchmark suite.

## Continuation roadmap

Completed stages:

- **Stage 1 — Evict derived lazy caches off `Type` objects:** Moved `TypeBase.cached`, protocol compatibility caches,
  `isInstanceHashable`, lazy descriptor/accessor asymmetry caches, and `callSiteReturnTypeCache` out of `types.ts` and
  removed manual cache-stripping workarounds.
- **Stage 2 — Remove read-triggered mutation thunks from `types.ts`:** Moved `synthesizeMethodsDeferred`,
  `synthesizeDataClassSlotsDeferred`, `calculateInheritedSlotsNamesDeferred`, and `inheritedSlotsNamesCached` into
  `EvaluatorTypeState` and made `ClassType` getters pure.
- **Stage 3 — `TypedDict` single-owner facade & unified finalization:** Moved `typedDictExtraItemsExpr` to
  `EvaluatorTypeState`, encapsulated `typedDictEntries`, and consolidated option parsing, finalization, and entry
  queries into `typedDicts.ts`.

Next stages to continue simplifying Pyright:

- **Stage 4 — Phase-separated `ClassType` construction and domain finalizers:** Today `getTypeOfClass` and class
  decorators/special forms (`@dataclass`, `@final`, `@disjoint_base`, `@deprecated`, `Enum`, `NamedTuple`) mutate
  roughly two dozen fields on `ClassDetailsShared` across multiple files in an implicit order. Follow the
  `finalizeTypedDictClass` pattern by extracting explicit per-domain finalizers so class metadata settles in a clear,
  documented order.
- **Stage 5 — Consolidate `FunctionType` mutation ownership:** Unravel multi-file in-place mutations on
  `FunctionDetailsShared` and `FunctionDetailsPriv` across decorator application, `functionTransform.ts`,
  `constructorTransform.ts`, method binding, and specialization into explicit transform helpers with narrow write
  surfaces.

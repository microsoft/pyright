# Type evaluator architecture

The evaluator refactor is based on upstream
`b57fefae2650597bd1a0f7fb3ce821015c25d317`, not on the older evaluator implementation.
Current upstream typing behavior, diagnostics and feature support supersede the
algorithms on `bschnurr/pyright`'s `typeEval-explained` branch.

## Ownership and dependency direction

`analyzer/typeEvaluator.ts` remains the entry point. `createTypeEvaluator` owns
the evaluator interface, caches, speculative state, cancellation state and code
flow engine. `typeEvaluatorTypes.ts` retains its upstream public API.

Topic factories in `analyzer/typeEvaluator/` receive private, typed dependency
contexts once per evaluator. Immutable dependencies are captured once. Mutable
bindings such as prefetched builtins and contextual-return inference caches use
live getters and, where necessary, setters into the original evaluator closure.
Collections that are mutated in place retain their original identity.

Functions within one topic call each other directly. Prefer direct calls from
the main evaluator to topic entry points rather than adding forwarding declarations.
Some facade and dispatch bridges remain, including `getTypeOfEllipsis` and
`getTypeOfTypeVarTupleCall`; these are not direct private topic calls.
Frequently used entry points can be destructured once after factory initialization
to keep call sites short without introducing wrappers or duplicate signatures.
Injected dependencies use direct producer references when the producer is
already initialized; genuine initialization or re-entry dependencies retain
lazy evaluator-owned callbacks. Extracted modules must not import `typeEvaluator.ts`;
the code flow engine must not acquire an evaluator implementation dependency.
Private shared contracts live in `internals.ts`. The existing `EvaluatorOptions`
and `MemberAccessTypeResult` exports remain available from `typeEvaluator.ts`.
Stateless literal, unpacking and index-access name helpers use ordinary module
exports. `getIndexAccessMagicMethodName` belongs to expression evaluation and is
shared directly with the main evaluator; it has no factory context or forwarding
callback.

Factory return objects expose only entry points needed outside their topic.
Internal helpers for comprehension entries, diagnostic suppression, flow
analyzers, Annotated metadata and compatibility remain closure-local.
Argument expansion owns `expandArgType`; member resolution owns its asymmetric
accessor cache helper; TypeVar handling owns condition filtering and boolean
option parsing. None requires an exported entry point, context dependency or
facade forwarding function.
Contexts derive matching public callback signatures from `TypeEvaluator`, such
as `TypeEvaluator['assignType']`, rather than repeating them. This is a type-only
dependency; it does not grant the context the full evaluator interface.
Common expression-evaluation, diagnostic and type-printing callback signatures
also use their public contracts. Internal signatures with additional parameters
remain distinct.
Self and TypeForm creation callbacks derive their signatures from their owning
special-form factory.

Pass only the capabilities a shared helper needs. `makeTupleObject` requires
only `getTupleClassType`, so special-form creation and TypeVar handling pass
their existing contexts rather than retaining the full evaluator interface.
This lookup uses the same evaluator-owned callback and remains lazy; it does
not add a wrapper, construct a per-call adapter, or remove recursive evaluation.
Likewise, `getBoundInitMethod` needs only `getTypeOfBoundMember`; member resolution
passes its existing context and no longer retains the full evaluator interface.
`getFunctionInfoFromDecorators` requires only `getTypeOfExpression`, so Self
construction passes the special-form context without gaining the full interface.
Diagnostic decorator inspection likewise passes its existing context, which
provides `getTypeOfExpression`, rather than retaining the full evaluator interface.

The module-level narrowing matchers called from `typeGuards.ts` differ from the
per-evaluator topic factories. Their temporary capability contexts are constructed
per uncached narrowing attempt, including attempts that reject a match. This adds
fixed object and closure creation work, not a new subtype traversal. Its impact
requires measurement; passing CI benchmarks does not establish negligible overhead
or equivalent warm-editor behavior.

## Initialization and re-entry contracts

Topic factories must be inert during construction: capture dependency functions
and live accessors, then return entry points without evaluating nodes or calling
injected callbacks. The interface and code flow engine exist before several
callback targets. A factory that begins evaluating during setup changes the
lifecycle contract and can reach an uninitialized topic.

Deferred callbacks postpone cross-topic lookup until invocation. Direct producer
references are different: `collectionInference` receives
`evaluatorCore.isTypeHashable`, so core must be initialized before collection
inference. Keep evaluator extension and test-hook installation after every topic
has been initialized; installed callbacks may immediately start evaluation.
Core's missing-argument path calls back into special-form specialization, which
is initialized later. Its dependency is a lazy setup callback whose type is
derived from the owning factory entry point. This is a genuine recursive bridge,
not another handwritten specialization signature or per-call adapter.

Do not destructure mutable bindings such as prefetched builtins or contextual
return caches into snapshots. Disposal and contextual inference replace these
bindings. Preserve live accessors, inference-stack identity, speculative cache
isolation and `try/finally` restoration.

The injected callback graph is not the complete evaluation graph. External
helpers can call back through the evaluator or a narrower capability:

| Helper path | Indirect evaluator dependency |
| --- | --- |
| `constructors.ts` -> `getBoundInitMethod` | Bound member lookup -> member resolution and receiver specialization |
| `tuples.ts` -> `makeTupleObject` | Lazy tuple-class lookup -> core |
| `typedDicts.ts` -> member inference and assignment | Evaluator-backed entry evaluation, specialization and compatibility |
| `constraintSolver.ts` -> constraint solving | Evaluator-backed compatibility and specialization |

These are evaluation dependencies, not ES-module import cycles. Narrow a helper
contract only after tracing its actual use; do not conceal remaining re-entry
with a cast or force legitimate recursive evaluation into an acyclic graph.

## Topic boundaries

| Module | Responsibility |
| --- | --- |
| `literalTypes.ts` | Literal, TypeGuard and TypeIs normalization |
| `tupleUnpacking.ts` | Stateless tuple-like unpacking |
| `diagnostics.ts` | Evaluator diagnostics and diagnostic context |
| `flowAnalysis.ts` | Reachability and code flow adapters |
| `evaluatorNarrowing.ts` | Evaluator truthiness and assignment narrowing |
| `typeGuardNarrowing.ts` | Conditional and type guard narrowing helpers |
| `collectionInference.ts` | Lists, sets, dictionaries and comprehensions |
| `specialFormCreation.ts` | Class specialization dispatch, special typing forms, Self and Literal construction |
| `typeVarHandling.ts` | Type variables, defaults, variance, condition filtering and specialization |
| `overrideValidation.ts` | Method and attribute override compatibility |
| `memberResolution.ts` | Member access, declarations and symbol resolution |
| `boundMethodSpecialization.ts` | Current bound receiver and method specialization |
| `classConstruction.ts` | Class synthesis and effective metaclass selection |
| `returnTypeInference.ts` | Contextual call-site return inference and inference-frame queries |
| `expressionEvaluation.ts` | Expression evaluation and argument handling |
| `typeCompatibility.ts` | Class, union, parameter and callable type compatibility |
| `evaluatorCore.ts` | Remaining evaluator lookup, validation and type-alias helpers |
| `internals.ts` | Private contracts shared by implementation modules |

The two narrowing modules are separate layers: `evaluatorNarrowing.ts` provides
truthiness and assignment primitives; `typeGuardNarrowing.ts` applies conditional
and type guard tests using those primitives. Scalar string evaluation and
forward-annotation parsing belong to `expressionEvaluation.ts`, while callable
parameter packing is private to `typeCompatibility.ts`.

IntFlag callable return refinement runs in `typeCompatibility.ts` after parameter
compatibility succeeds. The main evaluator retains validated call-argument
refinement and correlated packed-argument expansion; its original argument list
is carried in the private `MatchArgsToParamsResult` contract in `internals.ts`.

## Where to start

This is a navigation map, not an acyclic dependency graph. Start in
`typeEvaluator.ts` for dispatch, orchestration and evaluator state, then follow
the operation to its topic:

| Operation | Implementation path |
| --- | --- |
| Expression or call argument | Expression dispatch -> `expressionEvaluation.ts` |
| List, set, dictionary or comprehension | `collectionInference.ts`, including entry inference and clause evaluation |
| Dictionary entry inference | Expected-type or unconstrained inference -> `inferDictionaryEntries` -> key/value entries, mapping expansion or comprehension |
| Member access or declaration lookup | `memberResolution.ts` -> receiver binding in `boundMethodSpecialization.ts` |
| Class type arguments and defaults | `specialFormCreation.ts` -> `createSpecializedClassType` -> private `resolveClassTypeArguments` |
| Special forms, Self or Literal | `specialFormCreation.ts`; the dispatcher and construction helpers call locally |
| TypeVar and TypeVarTuple defaults | `typeVarHandling.ts`; constructor dispatch retains main-evaluator bridges, while PEP 695 evaluation also calls topic entry points directly |
| Call matching and overload selection | Main evaluator -> argument expansion in `expressionEvaluation.ts` -> `typeCompatibility.ts` |
| Conditional or type guard test | `typeGuards.ts` -> `typeGuardNarrowing.ts` -> evaluator narrowing primitives |
| Contextual return type at a call site | `returnTypeInference.ts`; ordinary function return inference remains in the main evaluator |

Each factory's returned functions are private implementation entry points.
Some back public evaluator methods through the facade, but those methods are
defined by `TypeEvaluator` in `typeEvaluatorTypes.ts`. A topic export does not
itself extend that interface.

Dictionary entry inference owns its key/value result arrays and reports
incompleteness and type errors separately from the final dictionary type.
`inferDictionaryKeyEntry` handles expected value types and literal-key replacement;
`tryInferDictionaryExpansion` handles mapping and TypedDict unpacking. The entry
sampling limit restricts retained types, not evaluation or diagnostics.

`createSpecializedClassType` handles special forms and validates supplied
arguments and normalizes ParamSpecs before resolving general class arguments.
It lives beside its handlers in `specialFormCreation.ts`, including Self,
Literal and Literal's private builtin-cloning helper. The `TypedDict`, `Literal`
and `TypeAlias` diagnostic cases remain nonterminal: they invalidate type-form
metadata and continue general argument processing rather than returning early.
Its private `resolveClassTypeArguments` phase constructs ParamSpec values and
solves defaults in parameter order using the same constraint tracker. Recorded
earlier bindings inform later default solutions. The phase returns its resolved
type array without a result adapter.
The caller keeps the normalized argument nodes, checks compatibility and
variance, and constructs the specialized class. Missing argument nodes still
invalidate type-form metadata rather than silently indicating successful
validation.
Argument/default resolution and argument compatibility are private phases in
that same factory, not callback boundaries.

Type-variable default parsing and bound/constraint validation live beside
TypeVar construction in `typeVarHandling.ts`. The compatibility check calls
TypeVar concretization locally and retains lazy callbacks for constraint
solving and tuple-class lookup. Both constructor syntax and PEP 695 syntax use
the same implementations without facade forwarding signatures.

`returnTypeInference.ts` uses the original evaluator-owned inference stack and
live cache getters/setters. It does not own replacement evaluator state.
`evaluatorCore.ts` is a remaining-helper group, not a cohesive architectural
layer or a destination for new unrelated helpers. Callback dependencies may
still form cycles; these topic boundaries do not imply an acyclic call graph.

The remaining closure-local functions are intentional. This migration reproduces
the old branch's completed boundaries using current code; it does not redesign
the remaining evaluator state or attempt to move every upstream function.

## Tuple navigation

Tuple behavior spans operations; this map is not a proposal to put them in one module.
Trace the changed operation and its consumers rather than assuming a tuple helper covers all forms.

| Concern | Starting point | Boundary to check |
| --- | --- | --- |
| Literal construction and expected-type inference | `tuples.ts` | Preserve element positions, length, unpacking and the contextual type. |
| Type representation and specialization | `types.ts`, `typeUtils.ts` | Preserve tuple arguments and their fixed or unbounded shape when cloning or specializing. |
| Tuple-like unpacking | `typeEvaluator/tupleUnpacking.ts` and expression evaluation | Distinguish tuple types, bounded TypeVars and variadic forms; follow the unpacked result into its consumer. |
| Ordering | `tupleComparison.ts` and `operations.ts` | Preserve lexicographic dispatch, reachable element pairs and the actual operation result type. |
| Sequence pattern matching | `patternMatching.ts` | Preserve tuple-subclass identity and avoid mutating shared shape while narrowing. |
| Assignment, compatibility and conditional narrowing | `typeEvaluator/typeCompatibility.ts`, `typeEvaluator/evaluatorNarrowing.ts`, `typeEvaluator/typeGuardNarrowing.ts` | Check the relevant caller and both branches; tuple shape and element correlations may be consumed separately. |

## Maintenance acceptance

Use a real cross-topic feature change, such as #11933, to check maintenance cost.
`expandArgList` has one owning declaration in `expressionEvaluation.ts`; argument
matching calls it directly. Adding parameters changes that declaration and its
real call sites, not a second facade signature or injected declaration.

Count exported entry points, injected callbacks and duplicate signatures as well
as affected files. A feature spanning argument matching, tuple indexing,
special forms, callable compatibility, override checks and narrowing genuinely
crosses topic boundaries. Do not force it into two files or move unrelated core
helpers merely to reduce a module's size.

## Historical migration

The migration covers the final architectural outcomes of all 135 source commits
and all 206 old evaluator delegators. There are 205 surviving current-code
equivalents. Bound-method specialization is also extracted, inference frame push
and pop operations retain their current inline implementation, and obsolete
message-formatting scaffolding is not restored. The old `isTypeFormSupported`
helper is absent from current upstream and is not resurrected.

Intermediate moves, corrections, redundant wrappers and public-interface
scaffolding are represented by their final architectural outcome, not replayed
as historical patches, not one-for-one cherry-picks.

## Validation

Use the current pnpm workspace commands:

```powershell
pnpm run typecheck
pnpm run check
pnpm --dir packages\pyright-internal test --maxWorkers=2
pnpm run build:cli:dev
```

Check moved bodies against the chosen upstream revision after normalizing only
explicit dependency plumbing. Preserve existing test expectations and inferred
type precision. Run relevant tests and lint before each refactor commit, and the
full suite after integration. Clean benchmarks are separate evidence: passing
tests and equivalent source bodies do not establish performance equivalence.

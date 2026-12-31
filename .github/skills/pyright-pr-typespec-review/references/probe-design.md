# Choosing adversarial probes

Use the probe menu after tracing the diff, not as a mandatory list of language features. The
[repair-completion checkpoint](#repair-completion-checkpoint) applies when repairing shared inference or narrowing logic.

Select dimensions for each concrete hypothesis using [discovery-coverage.md](discovery-coverage.md). A feature appearing in one probe does not establish coverage of its interactions with another failure condition. Preserve the same intended-safe or intended-unsafe relation when testing a new representation.

| Changed area | Useful probes | Failure to look for |
|---|---|---|
| TypeVar inference/constraints | Explicit versus synthesized constraints; bound/unbound controls; `Never`/`NoReturn`, `Any`/`Unknown`; reordered constraints; repeated and reordered arguments; expected return context | No-match sentinel becomes a real match, a real solution is discarded, or later inference widens an invariant argument |
| Generic containers | Fresh literal versus pre-typed alias; mutable list/dict/custom box; read-only Sequence; nested containers; covariance and contravariance | Acceptance succeeds for an empty example but permits incompatible writes through a live alias |
| `Self` and member assignment | Class versus instance receiver; base/child/grandchild; `T` and `type[T]`; concrete/union receivers; properties, descriptors, methods; tuple/chained targets | Wrong receiver substitution, leakage between union branches, setter context or method binding |
| Union helpers and short-circuiting | Every caller; singleton/nonempty union; failing member first/middle/last; `Any`, `Unknown`, `Never`; conditional members | Predicate return value changes, skipped side effects, order dependence or changed reachability |
| Narrowing and match cases | Positive/negative branches; union alternatives; aliases and intervening mutation; unknown/custom equality; class versus instance values | Reachable values eliminated, stale narrowing retained, or branch inferred as unreachable |
| Unreachable local bindings | Assignment and declaration forms; capture patterns including mapping rest `case {**x}`; nested-scope boundaries; reachable reads before unreachable bindings | A missed binding makes a reachable read incorrectly resolve to an outer variable; distinguish incomplete fixes from introduced regressions |
| Callables and overloads | Positional/keyword forms; `*args`/`**kwargs`; overload order; Any arguments; callback parameter/return variance; ParamSpec controls | Successful inference masks an incompatible call shape or selects an unjustified overload |
| Call-domain and binding changes | Cross the relevant receiver bindings with the same overlapping or disjoint call shapes; consider naming, defaults, argument channels, and ordering together | A change in binding or spelling hides a shared call, or an unrelated safe control is mistaken for coverage of the unsafe pattern |
| Variadic arity and specialization | Boundary pack lengths; fixed and variable regions; inferred and explicit gradual types; concrete and generic representations; distinct element types where alignment matters | A minimum-arity proof fails at an empty instantiation, positional alignment changes, or an erased distinction hides an incompatible argument |
| Type precision and summaries | Shape, element position/type, optionality and correlations; constrained consumers and element operations; fresh, aliased, annotated and inferred inputs | The motivating operation improves while another consumer loses necessary information or accepts an invalid use |
| Operator and fallback dispatch | Actual method-result contract; direct/reflected alternatives; scalar and nested operands; deciding and non-deciding prefixes when short-circuiting applies | A callable method is mistaken for a completed operation, the result type is discarded, or later checks contradict the information established by an earlier check |
| Parser/diagnostic changes | Adjacent syntax forms; implicit versus explicit operations; supported language versions; valid neighboring constructs | Wrong diagnostic category/range, duplicate errors, accepting syntax CPython rejects |
| Metadata flags | Construction by each syntax; clone/specialization paths; reset/replacement of underlying data; recursion | Stale or absent flag changes behavior far from the declaration |

## Boundary recipes

Review feedback on open PRs repeatedly found defects at these boundaries after the motivating case passed. Use a recipe
only when the changed decision reaches its boundary. Derive the expectation and reachable forms from the implementation
and language semantics; a recipe is not a requirement to test every syntax.

### Analysis boundaries

- **Flow-fact lifetime:** Identify where a fact is established, which reads it applies to, and where paths join or
  execution is deferred. Pair a read on an executed path with a later consumer after a potentially skipped path.
  When applicable, check zero iterations and a generator before it is advanced as well as a nonempty or consumed
  control. Assert the post-boundary diagnostic or reachable branch, not just the type inside the body.
- **Shared state and metadata:** Identify the owner, mutation and restoration paths, and whether clones or caches share
  the changed object. Compare an independent later consumer with and without the triggering evaluation under the same
  configuration. When state can cross files, include that form; vary evaluation order if it can change the result.
  Do not assume a standalone consumer or a fresh evaluator exposes a leak.
- **Operator dispatch:** Trace the actual direct and reflected operations, including their result types and the
  conditions under which a fallback is attempted. Where Python permits it, include refusal via `NotImplemented`,
  right-hand or inherited implementations, and a nearby unrelated-operand control. Test the consumer that uses the
  dispatch result for narrowing or diagnostics. Do not assume every successful comparison returns `bool` or that
  all operators follow the same fallback rules.
- **Effective binding:** When a change recognizes a name, import, or declaration, verify the binding in effect at the
  use site rather than a matching spelling or a declaration elsewhere. Pair the recognized form with an equivalent
  spelling that must also qualify, such as a qualified builtin or an import alias, and a rebinding that must not:
  reassignment, a shadowing parameter, or a conditional or never-executed declaration. Include nested and type-parameter
  scopes when lookup crosses scopes. Where state can change the value, include a mutable value mutated before use.
- **Class objects and metaclasses:** When behavior depends on special-method lookup, such as truthiness, comparison,
  or calls, distinguish class-object receivers from instances. Include a metaclass that defines the method, an instance
  attribute or annotation-only declaration that Python does not use for dispatch, and a `type[T]` or TypeVar-bound
  receiver when reachable. A rule correct for instances may be unsound for class objects.
- **Absent, empty, and placeholder values:** When a change treats a value as known, missing, or default, separate
  "not present" from an explicit empty value, `...`, a gradual form, and `Unknown`. Check that each keeps its existing
  meaning, including inherited fallbacks and preserved gradual flags in synthesized types. An absent-value fallback
  must not replace an explicit value.
- **Inference gates and fallbacks:** When a change alters whether inference proceeds, completes, or falls back, such as
  complexity limits, caching, or incomplete-type handling, include generic and nested-scope consumers as well as the
  motivating concrete case. Treat changed ecosystem or `mypy_primer` diagnostics as hypotheses. Reduce each material
  difference to an explained intended change or a standalone repro; do not dismiss it as noise without evidence.
- **Import resolution:** When a change merges or prioritizes import results, include stub and runtime files for the same
  module, namespace-package portions in different orders, wildcard imports, and custom `__builtins__`. Check that stubs
  still take precedence and that an invalid use through the import keeps its diagnostic.

### Service and tooling boundaries

- **Language-server lifecycle:** Test what a client observes through completion. Include open unsaved buffers, a pending
  `didOpen` or settings refresh, cancellation during a wait, initialization replaced before it resolves, and the end of
  progress reporting. Check list completeness flags such as `isIncomplete` against a client that does not re-query.
  Include every server entry point that shares the changed path.
- **Reports and generated artifacts:** When a producer changes an output schema, check its existing consumers and stored
  history, including older or unversioned results. Test failure and missing-data paths as well as successful output,
  and confirm the documented fields appear.

For tuple-related changes, use the [tuple navigation map](../../../../docs/type-evaluator-architecture.md#tuple-navigation)
to find the relevant owner and downstream consumers. This is a starting point, not a claim that all tuple operations
share one implementation or that every mapped module needs a probe.

## Repair completion checkpoint

Apply this bounded check as part of the existing repair self-review, not as a second review workflow. It does not require
another agent, a new reviewer panel, an exhaustive matrix, or repeating compatible completed checks.

1. Revisit the original behavior change and the repair, not only the reported reproductions. Identify changed decisions,
   newly admitted or skipped inputs, and type information added, removed, or no longer correlated. Check what each
   predicate actually establishes against what its callers conclude.
2. Select a small set of discriminating combinations for uncovered decisions and consumers using the menu above and,
   where applicable, the narrowing recipe below. Testing relevant dimensions separately does not cover their interaction.
   Include a valid consumer, a nearby invalid consumer that must retain its diagnostic, and an unaffected control.
3. Derive expectations independently of the repaired output. Compare exact revealed types and diagnostic identities on
   the pre-repair and repaired snapshots; also use the pre-PR baseline when needed to attribute a change to the PR.
   Carry forward relevant findings and controls using the
   [regression ledger](discovery-coverage.md#carry-evidence-across-repair-rounds); replay cases affected by the new
   repair and reuse existing comparisons when revisions, configuration, and affected paths remain compatible.
   State missing evidence.
4. Reuse or maintain the compact [coverage record](discovery-coverage.md#coverage-belongs-to-a-hypothesis-and-a-combination).
   Link each selected decision/combination to its expected consumer behavior and actual execution evidence. Mark it
   executed, excluded with a code-based reason, or untested; a case count or passing suite is not evidence for a missing
   combination.
5. Before reporting completion, reconcile that record against the original change and repair. Report remaining failures,
   material coverage gaps, and precision or policy tradeoffs rather than treating them as passing. New findings do not
   authorize expanding the repair scope or weakening existing expectations.

## Verify that a test demonstrates its claim

For a claimed regression test, compare the exact assertion, diagnostic rule and location, or revealed type on the
pre-change and candidate snapshots with matching settings. The relevant obligation should fail before and pass after;
an unrelated error elsewhere in the sample, or an aggregate error count that matches on both revisions, is not a
failing-before result. If it passes on both, retain it as an
unchanged-behavior control rather than evidence for the fix. Report an unavailable comparison explicitly.

For assertions in conditionally reachable code, verify that the checker actually reaches the assertion on each
revision. Inspect a reveal or diagnostic at that location, or use an isolated scratch probe with a deliberately
incorrect type assertion and confirm its diagnostic appears there. Do not alter the checked-in expectation merely to
prove reachability. If the baseline incorrectly considers the branch unreachable, record that observation and use a
reachability-specific diagnostic or an independently reachable consumer to demonstrate the change; the missing
assertion diagnostic alone is not a pass. If the intended behavior is that the branch is unreachable, use a
reachability-specific check instead; do not make a deliberately bad assertion in that branch the success criterion.

## Narrowing and union interactions

For changes to narrowing, containment, or equality, select relevant combinations from the touched branches. These are
probes for particular hypotheses, not a universal narrowing policy or a requirement to fix unrelated baseline behavior.

- Distinguish an `Any`/`Unknown` guarded value from an `Any`/`Unknown` element or key in one container alternative. When
  optionality is affected, combine those inputs with a known `None` alternative. Obtain `Unknown` through real inference
  and inspect the resolved input types; a test's annotations or similar syntax do not prove it exercised that path.
- Check explicitly optional inputs separately from optionality newly introduced by the guard. Do not assume a `None`
  alternative is redundant merely because `Any` or `Unknown` also survives. Retain material losses of partial information
  as policy tradeoffs even when the remaining gradual type permits the runtime operation.
- Separate equality from runtime type identity. When relevant, use equal values from different built-in classes, such as
  `float`/`int` or `set`/`frozenset`, and compare literal with nonliteral cases. Matching a value by equality does not by
  itself establish the matching element's runtime class.
- Exercise positive and negative guard outcomes, relevant compound-condition merges, and alternative order when different
  paths or early exits can change the result. Pair fully known inputs with the corresponding gradual or mixed union.
- Use ordinary consumers as well as revealed types. For a float equal to an integer literal, `value.hex()` distinguishes
  preserving the float from replacing it with an integer literal; `value.bit_length()` tests the opposite error. For
  optionality, pair the valid member access being repaired with a case whose reachable `None` access must still warn.
  Justify static expectations separately from runtime witnesses; failure through an explicitly gradual type alone does
  not establish a typing violation.

## Example of a useful mutation test

For a change involving constrained TypeVars and a bottom type, testing only `extract(Box[Never]())` checks the intended inference. Also test whether combining arguments can invalidate a pre-existing object's element type:

```python
from typing import Never, TypeVar, assert_never

T = TypeVar("T", int, Never)

def append_one(items: list[T], value: T) -> None:
    items.append(value)

items: list[Never] = []
append_one(items, 1)  # Must not be accepted by widening the list's type.
assert_never(items[0])
```

Run a related control without the changed feature and test read-only covariance separately. If a baseline already has a similar hole in another configuration, describe it without erasing the newly changed behavior in the reproduction. Do not infer that every use of Never, generic inference or mutation is broken.

## Avoid weak success criteria

- “The file has an error” is insufficient if the intended bad call is silently accepted and a separate declaration fails.
- “All assert_type calls passed” is insufficient if earlier Never inference made them unreachable.
- “Fewer diagnostics” is insufficient if invalid programs are newly accepted.
- “Python ran it” is insufficient for annotations: inspect the operational consequence, and use typing semantics for static compatibility.
- “The full suite passed” does not replace a test for a new interaction absent from that suite.
- A large matrix of repeated shapes is not exhaustive coverage. Explain which semantic branches it exercises.
- Testing dimensions separately is not coverage of their relevant combinations under the same hypothesis. Preserve links from each coverage claim to the cases that actually establish it.

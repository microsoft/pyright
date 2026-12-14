---
name: pyright-test-policy
description: Enforces Pyright test policy, preserving type precision and requiring justification for test changes.
---

# Pyright Test Policy

Existing tests are the default regression baseline for Pyright behavior, not an unchallengeable specification when an issue or maintainer explicitly disputes that behavior.

Agents must **not modify tests simply to make CI pass**.

The goal is to **preserve or improve type precision** unless a justified upstream change or maintainer decision requires otherwise.

---

# Test Provenance

Do not treat every existing test as having equal authority when a test conflicts with a reported issue:

- Inspect the test's commit history (`git log` / `git blame`) before assuming its expected type or diagnostic is settled design.
- Tests introduced in commits with an agent/AI `Co-authored-by:` trailer—or tests added to pin a prior fix's incidental output—do **not** carry default specification authority over the typing specification, CPython runtime semantics, pre-regression Pyright history, or maintainer intent.
- When a conflicting test encodes disputed or incidental behavior, evaluate the underlying semantics independently and surface the tradeoff for human review rather than constraining the fix solely to preserve the pinned test.

---

# Allowed Changes

Agents may modify tests only when one of the following is true:

1. A **typeshed stub change** legitimately alters the expected type.
2. A **Pyright diagnostic message format** changed but the semantic meaning is the same.
3. A test relied on unstable formatting or ordering.
4. A **test expectation directly disputed by the issue or a maintainer** is shown—via the typing specification, CPython semantics, pre-regression history, or (when the typing spec is silent) a soundness/scope counterexample or substantiated cross-checker evidence—to encode buggy, unintended, or incidental behavior (especially when introduced in an agent-coauthored commit or an incidental-output pin). Such changes require explicit justification and human review.

---

# Precision Regression Rule (Default)

Any change that makes types less precise is considered a **regression by default**.

Examples:

- `T → Unknown`
- `T → Any`
- container precision loss  
  `list[int] → list[Any]`
- literal widening  
  `Literal["x"] → str`

These regressions are **allowed only with justification**. If an issue or maintainer specifically disputes a pinned precision expectation (for example, an incidental output pinned by a prior agent-coauthored commit), do not treat that pinned test as ruling out the fix automatically—evaluate the typing-spec and soundness tradeoff explicitly, report it under `# Precision Regression Reporting`, count it toward `# Review Gate`, and request human review.

---

# Allowed Regression With Evidence

`Unknown` or `Any` changes may be accepted **only if the PR includes**:

1. **Evidence**
   - the relevant typeshed stub diff  
   - or an upstream typing change  
   - or, for a disputed/unsound prior test expectation, the test's provenance plus typing-spec, CPython runtime, pre-regression, or soundness-counterexample evidence

2. **Reasoning**
   - why Pyright cannot infer the previous precision (or why the previous pinned expectation was unsound/unintended)

3. **Classification**
   - A) typeshed became less precise  
   - B) Pyright limitation  
   - C) test fragility  
   - D) harness issue  
   - E) disputed/unsound prior test expectation

4. **Mitigation**
   When possible:
   - open a typeshed issue/PR
   - or add a TODO referencing the issue

---

# Forbidden Changes

Agents must NOT:

- blindly replace expected types with `Unknown` or `Any`
- remove diagnostics
- delete `reveal_type` checks
- suppress errors to make tests pass

without the justification process above.

---

# Preferred Fix Order

Agents must attempt fixes in this order:

1. **Fix Pyright behavior**
2. **Fix incorrect typeshed stub**
3. **Adjust tests (last resort)**

---

# Precision Regression Reporting

If a regression is introduced, the agent must include a report in the PR:

Example:

Precision Regression Report

Test | Before | After | Reason
---- | ---- | ---- | ----
test_numpy_array | ndarray[int] | ndarray[Any] | typeshed change in numpy/__init__.pyi

This ensures reviewers can quickly understand the impact.

---

# Review Gate

If more than **2 precision regressions** occur in a single PR, the agent must stop and request human review.

---

# Commit Message Requirements

Each fix must include:

- failure classification (A/B/C/D/E)
- relevant typeshed commit or disputed-test provenance (if applicable)
- explanation of how the change preserves or justifies type precision

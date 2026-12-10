# Copilot Instructions for Pyright

Pyright is a static type checker for Python, written in TypeScript. It ships as an npm CLI (`pyright`), an LSP language server (`pyright-langserver`), and a VS Code extension (`vscode-pyright`).

## Issue Agents

When helping a person prepare a Pyright issue report, use the
[Pyright Report Issue skill](skills/pyright-report-issue/SKILL.md). The reporter must review and own the report, and
AI-generated text must follow [AI_POLICY.md](../AI_POLICY.md).

Use `pyright-issue-reviewer` to investigate an issue and draft a maintainer response without editing,
executing commands, or publishing. Copilot may select the reviewer automatically for issue-analysis tasks.
Manually select `pyright-issue-fixer` to investigate and implement a justified fix with
regression coverage. Supply the issue URL or number, repro, and relevant configuration.
Both agents use `.github/skills/pyright-issue-analysis/SKILL.md` for the shared evidence-based workflow.
For example: "Use pyright-issue-reviewer to analyze <issue URL> and draft a response" or
"Use pyright-issue-fixer to fix <issue URL>; prepare a patch and PR description, but do not publish."
Posting comments, committing/pushing, or creating a PR requires explicit authorization; reviewer mode never publishes.
In fixer mode, complete the skill's pre-handoff self-review: compare focused baseline and fixed behavior where feasible,
check nearby invalid and unchanged cases, and assess architecture, type precision, and performance before reporting.

## PR Reviews

Select `pyright-pr-review` for the coordinated review workflow described in
[PR review agents](../docs/pr-review-agents.md). Its five independent specialists include the ordinary
`pyright-pr-monkey` adversarial reviewer and a dedicated `pyright-pr-safety-reviewer` using the
[PR type-specification review skill](skills/pyright-pr-typespec-review/SKILL.md) for an additional investigation and example-led feedback.
For a quick, read-only check of local changes or a draft PR, ask `pyright-pr-review` for an
[author preflight](../docs/pr-review-agents.md#preflight-for-authors). It uses the same skill without launching the
review panel. The skill also supports standalone assessments and QA callers with their own execution and result contracts.
Specialists return evidence and drafts; the coordinator owns the final assessment and explicitly authorized publication.

## Build and Test

```bash
# Install all packages (from repo root)
pnpm install

# Build the core library
cd packages/pyright-internal && pnpm run build

# Run all tests (builds test server first)
cd packages/pyright-internal && pnpm test

# Run all tests without rebuilding the test server (faster iteration)
cd packages/pyright-internal && pnpm run test:norebuild

# Run a single test file
cd packages/pyright-internal && pnpm exec jest typeEvaluator1.test --forceExit

# Run a single test by name
cd packages/pyright-internal && pnpm exec jest -t "Generic1" --forceExit

# Build the CLI (webpack bundle)
pnpm run build:cli:dev

# Build the VS Code extension (webpack bundle)
pnpm run build:extension:dev
```

### Linting

```bash
# Run all checks (syncpack + eslint + prettier)
pnpm run check

# Individual checks
pnpm run check:eslint
pnpm run check:prettier

# Auto-fix
pnpm run fix:eslint
pnpm run fix:prettier
```

## Architecture

### Package Structure

- **`packages/pyright-internal`** — Core library: parser, binder, type evaluator, checker, language service. All logic lives here. This is the only package with tests.
- **`packages/pyright`** — CLI wrapper. Webpack-bundles `pyright-internal` into a distributable npm package with `pyright` and `pyright-langserver` entry points.
- **`packages/vscode-pyright`** — VS Code extension client that communicates with the language server.

### Analysis Pipeline

Source files are processed through these phases in order:

1. **Tokenizer** (`parser/tokenizer.ts`) — text → token stream
2. **Parser** (`parser/parser.ts`) — tokens → parse tree (AST)
3. **Binder** (`analyzer/binder.ts`) — builds scopes, symbol tables, and reverse code flow graphs
4. **Checker** (`analyzer/checker.ts`) — walks every node, triggering type evaluation and reporting diagnostics
5. **Type Evaluator** (`analyzer/typeEvaluator.ts`) — performs type inference, constraint solving, type narrowing, and overload resolution

### Key Design Patterns

**Type Evaluator ownership pattern**: `typeEvaluator.ts` keeps evaluator state in the `createTypeEvaluator()` closure. Topic modules in `analyzer/typeEvaluator/` receive narrow private contexts; mutable bindings use live accessors rather than snapshots. Keep the public `TypeEvaluator` API in `typeEvaluatorTypes.ts` unchanged, and do not back-import `typeEvaluator.ts` from extracted modules or `codeFlowEngine.ts`. See the [architecture guide](../docs/type-evaluator-architecture.md). Current upstream implementations supersede historical refactor algorithms.

**Type state ownership & mutation boundaries**: Keep `Type` objects (`analyzer/types.ts`) free of derived read caches, deferred mutation thunks, and lazy AST references; store evaluator-scoped lazy state in `analyzer/evaluatorTypeState.ts` (`EvaluatorTypeState`), keep `types.ts` getters pure, and keep feature rules/queries in their owning domain module (e.g., `typedDicts.ts`). See [type state ownership](../docs/type-state-ownership.md) for invariants, gotchas, and the continuation roadmap.

**Service → Program → SourceFile**: A `Service` manages a `Program`, which tracks `SourceFile` instances. The `Program` coordinates analysis ordering, prioritizing open editor files and their dependencies.

**Typeshed fallback**: `packages/pyright-internal/typeshed-fallback/` contains a bundled copy of typeshed stubs. This provides the Python stdlib type stubs when no external typeshed is available.

**Localized diagnostics**: All user-facing diagnostic messages come from `localization/localize.ts`, not inline strings.

**CLI contracts**: Preserve documented exit statuses and JSON output schemas in `packages/pyright-internal/src/pyright.ts`.

### Evaluation tracing

For type-inference/cache regressions, unexpected diagnostics, speculative or
reentrant evaluation, and repeated evaluator work, use the
[evaluation-tracing skill](skills/evaluation-tracing/SKILL.md). It points to the
[canonical local tracing manual](../docs/evaluation-traces.md); traces explain
observed behavior, while performance claims require separate clean measurements.

## Test Conventions

### Test Structure

Tests live in `packages/pyright-internal/src/tests/`. There are two main patterns:

**Sample-based tests** (`typeEvaluator*.test.ts`, `checker.test.ts`):
- Each test calls `TestUtils.typeAnalyzeSampleFiles(['sampleName.py'])` to analyze a Python file from `src/tests/samples/`.
- Results are validated with `TestUtils.validateResults(results, errorCount, warningCount, infoCount, unusedCode, unreachableCode, deprecated)`.
- Sample `.py` files use comments like `# This should generate an error` to document expected diagnostics, but the actual assertion is the count passed to `validateResults`.

**Fourslash tests** (`src/tests/fourslash/`):
- Simulate LSP interactions (completions, hover, go-to-definition, rename, etc.).
- Use `// @filename:` markers to define virtual files and `///` prefix for embedded Python content.

### Adding a Test

1. Create a `.py` sample file in `src/tests/samples/` following the naming pattern (e.g., `newFeature1.py`).
2. Add a test case in the appropriate `*.test.ts` file calling `typeAnalyzeSampleFiles` and `validateResults`.
3. Test files are split across `typeEvaluator1.test.ts` through `typeEvaluator8.test.ts` for parallel execution.

### Test Policy

Tests are the specification for Pyright behavior. Never modify tests just to make CI pass. Any change that makes types less precise (e.g., `T → Unknown`, `list[int] → list[Any]`, `Literal["x"] → str`) is a regression by default and requires explicit justification. See `.github/agents/pyright-test-policy.md` for details.

For repairs to shared inference or narrowing logic, apply the
[bounded repair-completion checkpoint](skills/pyright-pr-typespec-review/references/probe-design.md#repair-completion-checkpoint)
as part of the existing self-review, including ordinary fixes outside a PR review. Reuse compatible evidence; this does
not require another reviewer panel.

## Code Style

- **Formatting**: Prettier with 4-space indentation, single quotes, 120-char print width.
- **Private members**: Must have leading underscore (`_privateMethod`). Protected and public must not.
- **Class member order**: fields → constructor → public getters/setters → public methods → protected → private (enforced by ESLint).
- **Imports**: Sorted by `simple-import-sort` ESLint plugin.
- **No explicit `public`**: The `public` keyword is forbidden on class members (use implicit public).
- **Strict TypeScript**: `strict: true`, `noImplicitReturns`, `noImplicitOverride`, target ES2020.

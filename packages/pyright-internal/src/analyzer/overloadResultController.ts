/*
 * overloadResultController.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 *
 * Bounded local overload alternatives and operation control.
 */

import { assert } from '../common/debug';
import { Diagnostic, DiagnosticCategory } from '../common/diagnostic';
import { TextRangeDiagnosticSink } from '../common/diagnosticSink';
import {
    AssignmentNode,
    CallNode,
    ExpressionNode,
    FunctionNode,
    isExpressionNode,
    ModuleNode,
    NameNode,
    ParseNode,
    ParseNodeType,
} from '../parser/parseNodes';
import { AnalyzerFileInfo } from './analyzerFileInfo';
import { AnalyzerNodeInfoAccessor, AnalyzerNodeInfoReader, createAnalyzerNodeInfoAccessor } from './analyzerNodeInfo';
import {
    admitLocalOverloadResults,
    collectOverloadResultNodes,
    LocalOverloadAdmission,
    OverloadResultAdmissionLimit,
} from './overloadResultAdmission';
import {
    AutomaticOverloadSelection,
    findAutomaticOverloadSeeds,
    hasNestedOverloadAny,
    isAutomaticOverloadSeedSyntax,
    isFixedOverloadArgumentShape,
    OverloadSelectionBudget,
} from './overloadResultSelector';
import {
    EvalFlags,
    EvaluationCacheIsolation,
    EvaluationOperationController,
    EvaluationOperationRequest,
    TypeEvaluator,
    TypeResult,
} from './typeEvaluatorTypes';
import { isClassInstance, isOverloadResult, isTypeSame, OverloadResultType, Type, TypeCategory } from './types';
import { InferenceContext } from './typeUtils';

export interface OverloadResultLimits {
    nodes: number;
    records: number;
    rootNodes: number;
    graphUnits: number;
    candidates: number;
    calls: number;
    proofUnits: number;
}

export interface FixedOverloadResultSeed {
    node: CallNode;
    // The injection contract supplies complete ordinary return alternatives,
    // not Types containing a buried carrier.
    candidates: (evaluator: TypeEvaluator) => readonly Type[];
    uncertainty: TypeCategory.Any | TypeCategory.Unknown;
}

export interface ExperimentalOverloadResultOptions {
    seeds?: (module: ModuleNode) => readonly FixedOverloadResultSeed[];
    automatic?: boolean;
    limits?: Partial<OverloadResultLimits>;
    producerCalls?: number;
    consumerCalls?: number;
    // Separate test-only experiment; never implied by automatic activation.
    checkerHandoff?: boolean;
    observe?: (event: OverloadResultEvent) => void;
}

export type OverloadResultEvent =
    | { kind: 'activationProbe'; node: CallNode; selection: AutomaticOverloadSelection }
    | { kind: 'selection'; node: CallNode; selection: AutomaticOverloadSelection }
    | { kind: 'scan'; module: ModuleNode; nodes: number; seeds: number; cutoff: boolean }
    | { kind: 'admission'; module: ModuleNode; admission: LocalOverloadAdmission }
    | { kind: 'enter'; module: ModuleNode; root: ParseNode; mode: OperationMode }
    | {
          kind: 'trial';
          root: ParseNode;
          mode: OperationMode;
          result?: TypeResult;
          diagnostics: readonly Diagnostic[];
          failed: boolean;
          retained: boolean;
          nestedSpeculative: boolean;
          exception: boolean;
      }
    | { kind: 'value'; root: ParseNode; canonical: TypeResult; baseline: TypeResult; cutoff: boolean }
    | { kind: 'project'; node: ExpressionNode; source: Type; result: TypeResult; mode: OperationMode }
    | { kind: 'publish'; root: ParseNode; diagnostics: readonly Diagnostic[] }
    | { kind: 'retire'; module: ModuleNode; outcomes: number }
    | { kind: 'context'; node: ExpressionNode; flags: EvalFlags; context?: InferenceContext; result: TypeResult }
    | { kind: 'beforeCall'; node: CallNode; mode: OperationMode; seen: ReadonlyMap<ParseNode, TypeResult> };

export interface LocalOverloadOperation {
    root: ParseNode;
    statement: AssignmentNode | ExpressionNode;
    expression: ExpressionNode;
    assignment?: AssignmentNode;
    target?: NameNode;
    annotated: boolean;
    fn: FunctionNode;
    nodes: readonly ParseNode[];
    ids: ReadonlySet<number>;
    valueNodes: ReadonlySet<ParseNode>;
    seed?: FixedOverloadResultSeed & { automatic?: boolean };
    admitted: boolean;
    reader: boolean;
    flags?: EvalFlags;
    context?: InferenceContext;
}

type OperationMode =
    | 'baseline'
    | 'candidate'
    | 'reader'
    | 'check-baseline'
    | 'check-candidate'
    | 'materialize-baseline'
    | 'materialize-witness'
    | 'context';
interface Use {
    node: ExpressionNode;
    value: TypeResult;
}
interface Inputs {
    uses: readonly Use[];
    alternative?: Use;
}
interface OrdinaryOutcome {
    result: TypeResult;
    diagnostics: Diagnostic[];
    failed: boolean;
}
interface Outcome {
    baseline: OrdinaryOutcome;
    canonical: TypeResult;
    value?: TypeResult;
    inputs: Inputs;
    successes: { candidate: Type; outcome: OrdinaryOutcome }[];
}
interface Reservation {
    used: number;
    attempts: number;
    limit: number;
}
export interface OverloadResultWork {
    candidateCalls: number;
    candidateTrials: number;
    ordinaryCalls: number;
    ordinaryRequests: number;
    projectionSetup: number;
    contextualRequests: number;
    retryReservations: number;
    checkerHandoffs: number;
}
interface Generation {
    module: ModuleNode;
    file: AnalyzerFileInfo;
    admission: LocalOverloadAdmission;
    outcomes: Map<LocalOverloadOperation, Outcome>;
    variants: Map<ParseNode, Map<EvalFlags, LocalOverloadOperation>>;
    slots: Map<string, Reservation>;
    interrupted: Set<Reservation>;
    building: Set<LocalOverloadOperation>;
    preparing: boolean;
    published: Set<LocalOverloadOperation>;
    ordinaryQueryCaches: Map<NameNode, () => boolean>;
    work: OverloadResultWork;
}
interface ActiveOperation {
    generation: Generation;
    record: LocalOverloadOperation;
    parent?: ActiveOperation;
    previousSink: TextRangeDiagnosticSink;
    mode: OperationMode;
    inputs: ReadonlyMap<ParseNode, Use>;
    candidate?: Type;
    reservation?: Reservation;
    seen: Map<ParseNode, TypeResult>;
}
const defaultLimits: Readonly<OverloadResultLimits> = {
    nodes: 4096,
    records: 256,
    rootNodes: 256,
    graphUnits: 32768,
    candidates: 32,
    calls: 256,
    proofUnits: 512,
};
class CandidateCutoff extends Error {}
class ActivationRestart extends Error {}

export class ExperimentalOverloadResultController implements EvaluationOperationController {
    readonly roots = new Map<ParseNode, ReadonlySet<number>>();
    private readonly _limits: OverloadResultLimits;
    private readonly _info: AnalyzerNodeInfoAccessor;
    private readonly _generations = new Map<string, Generation>();
    private readonly _emptyModules = new WeakSet<ModuleNode>();
    private readonly _expiredModules = new WeakSet<ModuleNode>();
    private _active?: ActiveOperation;
    private _disposed = false;
    private _activationBoundary = false;
    private _activationCanRestart = false;
    private _canActivate?: () => boolean;
    private _flushActivation?: () => void;
    private _discovering = false;
    private readonly _activationChecked = new WeakSet<CallNode>();
    private readonly _activated = new WeakSet<CallNode>();
    private readonly _pendingActivation = new Set<CallNode>();
    private _cacheIsolation?: EvaluationCacheIsolation;
    private _select?: (node: CallNode, limit: number, proofUnits: number) => AutomaticOverloadSelection;
    private _captureQueryCache?: (root: ParseNode, node: NameNode) => (() => boolean) | undefined;
    private _checkerHandoff?: (
        root: ParseNode,
        expression: ExpressionNode,
        result: TypeResult,
        callback: () => void
    ) => boolean;
    private _automaticWork = {
        modules: 0,
        nodes: 0,
        scanCutoffs: 0,
        seeds: 0,
        graphAdmitted: 0,
        selections: 0,
        selected: 0,
        proofUnits: 0,
        activationArgumentChecks: 0,
        activationProbes: 0,
        activationProofUnits: 0,
        activations: 0,
        reasons: new Map<string, number>(),
    };

    constructor(
        private _options: ExperimentalOverloadResultOptions,
        private _evaluator: (() => TypeEvaluator) | undefined,
        reader: AnalyzerNodeInfoReader
    ) {
        this._limits = { ...defaultLimits, ..._options.limits };
        assert(!_options.automatic || !_options.seeds, 'Automatic discovery cannot use injected seeds');
        for (const key of Object.keys(defaultLimits) as (keyof OverloadResultLimits)[]) {
            const value = this._limits[key];
            assert(Number.isInteger(value) && value >= 0 && value <= defaultLimits[key], `Invalid ${key} limit`);
        }
        for (const value of [_options.producerCalls, _options.consumerCalls]) {
            assert(value === undefined || (Number.isInteger(value) && value >= 0 && value <= defaultLimits.calls));
        }
        this._info = createAnalyzerNodeInfoAccessor(reader);
    }

    get isAutomatic() {
        return !!this._options.automatic;
    }

    get hasPendingActivation() {
        return this._pendingActivation.size > 0;
    }

    installCacheIsolation = (isolation: EvaluationCacheIsolation) => {
        assert(!this._cacheIsolation && !this._disposed);
        this._cacheIsolation = isolation;
    };

    installSelector = (select: (node: CallNode, limit: number, proofUnits: number) => AutomaticOverloadSelection) => {
        this._select = select;
    };

    installActivationBoundary = (canActivate: () => boolean, flush: () => void) => {
        this._canActivate = canActivate;
        this._flushActivation = flush;
    };

    installQueryCache = (capture: (root: ParseNode, node: NameNode) => (() => boolean) | undefined) => {
        this._captureQueryCache = capture;
    };

    installCheckerHandoff = (
        handoff: (root: ParseNode, expression: ExpressionNode, result: TypeResult, callback: () => void) => boolean
    ) => {
        this._checkerHandoff = handoff;
    };

    getAutomaticStats() {
        return { ...this._automaticWork, reasons: Object.fromEntries(this._automaticWork.reasons) };
    }

    getDiagnosticSink(node: ParseNode) {
        const active = this._active;
        const record = active?.generation.admission.byNode.get(node);
        if (
            !active ||
            !record ||
            this._isEnabled(active.generation, record) ||
            record.fn !== active.record.fn ||
            record.root.start >= active.record.root.start
        ) {
            return undefined;
        }
        // Earlier ordinary flow prerequisites keep their native caches. Their
        // diagnostics must likewise outlive this operation's private trial.
        let outer = active;
        while (outer.parent?.generation === active.generation) {
            outer = outer.parent;
        }
        return outer.previousSink;
    }

    needsActivationBoundary() {
        return this._options.automatic && !this._activationBoundary && !this._active;
    }

    runWithActivation<T>(callback: () => T): T {
        assert(!this._disposed, 'Retired overload-result controller');
        assert(!this._activationBoundary);
        this._activationBoundary = true;
        try {
            this._activationCanRestart = this._canActivate!();
            while (true) {
                try {
                    if (this._activationCanRestart && this.hasPendingActivation) {
                        this._flushActivation!();
                    }
                    return callback();
                } catch (error) {
                    if (!(error instanceof ActivationRestart)) {
                        throw error;
                    }
                }
            }
        } finally {
            this._activationBoundary = false;
            this._activationCanRestart = false;
        }
    }

    considerActivation(node: CallNode, args: readonly { argType: Type }[]) {
        if (
            !this._options.automatic ||
            (this._active &&
                (!this._activationCanRestart ||
                    this._active.parent ||
                    this._active.mode !== 'baseline' ||
                    this._active.record.ids.has(node.id))) ||
            this._discovering ||
            !this._activationBoundary ||
            this._activationChecked.has(node) ||
            !isAutomaticOverloadSeedSyntax(node)
        ) {
            return;
        }
        this._automaticWork.activationArgumentChecks++;
        if (
            !args.some(
                (arg) =>
                    isClassInstance(arg.argType) &&
                    arg.argType.priv.typeArgs?.length &&
                    isFixedOverloadArgumentShape(arg.argType, new OverloadSelectionBudget(this._limits.proofUnits)) &&
                    hasNestedOverloadAny(arg.argType)
            )
        ) {
            return;
        }
        this._discovering = true;
        try {
            if (!findAutomaticOverloadSeeds([node], this._getEvaluator()).length) {
                return;
            }
            const selection = this._select!(node, this._limits.candidates, this._limits.proofUnits);
            this._automaticWork.activationProbes++;
            this._automaticWork.activationProofUnits += selection.units;
            this._emit({ kind: 'activationProbe', node, selection });
            if (selection.reason === 'selected') {
                this._activationChecked.add(node);
                this._pendingActivation.add(node);
                // Unwind native speculation before it can publish or cache
                // further uses of the provisional ordinary result.
                if (this._activationCanRestart) {
                    throw new ActivationRestart();
                }
            }
        } finally {
            this._discovering = false;
        }
    }

    finishActivation() {
        if (this._active || this._discovering || !this._pendingActivation.size) {
            return;
        }
        let activated = false;
        this._discovering = true;
        try {
            for (const node of this._pendingActivation) {
                this._activated.add(node);
                const generation = this._ensure(node, true);
                const record = generation?.admission.byNode.get(node);
                if (generation && record?.admitted && record.seed?.node === node) {
                    this._reserveGeneration(generation);
                    this._automaticWork.activations++;
                    activated = true;
                } else {
                    this._activated.delete(node);
                }
            }
            this._pendingActivation.clear();
        } finally {
            this._discovering = false;
        }
        if (activated) {
            throw new ActivationRestart();
        }
    }

    dispose = () => {
        for (const generation of this._generations.values()) {
            this._retire(generation);
        }
        this._generations.clear();
        this._pendingActivation.clear();
        this._active = undefined;
        this._canActivate = undefined;
        this._flushActivation = undefined;
        this._cacheIsolation = undefined;
        this._select = undefined;
        this._captureQueryCache = undefined;
        this._checkerHandoff = undefined;
        this._evaluator = undefined;
        this._disposed = true;
    };

    dispatch = (_node: ExpressionNode, _flags: EvalFlags, _context?: InferenceContext): TypeResult | undefined =>
        undefined;

    route = (request: EvaluationOperationRequest): { result?: TypeResult } | undefined => {
        assert(!this._disposed, 'Retired overload-result controller');
        if (request.kind !== 'statement') {
            const result = this._query(
                request.node,
                request.kind === 'expression' ? request.flags : EvalFlags.None,
                request.kind === 'expression' ? request.context : undefined,
                request.kind === 'query'
            );
            return result ? { result } : undefined;
        }
        const generation = this._ensure(request.node);
        const record = generation?.admission.byNode.get(request.node);
        if (
            !generation ||
            !record ||
            !this._isEnabled(generation, record) ||
            record.assignment !== request.node ||
            this._active?.record === record
        ) {
            return undefined;
        }
        assert(!generation.building.has(record));
        const outcome = this._build(generation, record);
        const selected = record.annotated || outcome.baseline.failed ? outcome.successes[0] : undefined;
        this._trial(
            generation,
            record,
            selected ? 'materialize-witness' : 'materialize-baseline',
            outcome.inputs,
            selected?.candidate,
            request.evaluate,
            true
        );
        return {};
    };

    project = (node: ExpressionNode, result: TypeResult): TypeResult => {
        const active = this._active;
        if (!active) {
            return result;
        }
        if (active.record.seed?.node === node && active.candidate) {
            result = { ...result, type: active.candidate };
        }
        const use = active.inputs.get(node);
        // Contextual requests use ordinary assignment restoration, not value
        // substitution that could overwrite a flag-sensitive Name failure.
        if (use && !active.record.reader && active.mode !== 'context') {
            const value = use.value.type;
            result = {
                ...result,
                type: isOverloadResult(value) ? active.candidate ?? value.priv.baselineType : value,
            };
            this._emit({ kind: 'project', node, source: value, result, mode: active.mode });
        }
        if (active.record.ids.has(node.id)) {
            active.seen.set(node, result);
        }
        return result;
    };

    beforeCall = (node: CallNode) => {
        const active = this._active;
        if (!active) {
            return;
        }
        this._emit({ kind: 'beforeCall', node, mode: active.mode, seen: active.seen });
        if (active.mode === 'candidate') {
            const reservation = active.reservation!;
            if (reservation.used >= reservation.limit) {
                throw new CandidateCutoff();
            }
            reservation.used++;
            active.generation.work.candidateCalls++;
        } else {
            active.generation.work.ordinaryCalls++;
        }
    };

    check = (module: ModuleNode) => {
        const initialGeneration = this._ensure(module);
        if (!initialGeneration && !this._options.automatic) {
            return undefined;
        }
        initialGeneration?.published.clear();
        const walk = (node: ParseNode, callback: () => void): void => {
            if (node.nodeType === ParseNodeType.StatementList && this.needsActivationBoundary()) {
                return this.runWithActivation(() => walk(node, callback));
            }
            const generation = this._ensure(module);
            const record = generation?.admission.records.get(node);
            if (this._active || !generation || !record || !this._isEnabled(generation, record)) {
                callback();
                return;
            }
            let handedOff: OrdinaryOutcome | undefined;
            const canHandoff =
                this._options.automatic &&
                this._options.checkerHandoff === true &&
                !this._options.observe &&
                !record.assignment &&
                !record.seed &&
                !record.reader &&
                !record.context &&
                !record.flags &&
                record.root.nodeType === ParseNodeType.StatementList &&
                record.statement === record.expression &&
                record.expression.nodeType === ParseNodeType.Call;
            const output = this._build(
                generation,
                record,
                canHandoff
                    ? (inputs, candidate, result, diagnostics) => {
                          if (diagnostics.length || result.typeErrors || result.isIncomplete) {
                              return;
                          }
                          this._checkerHandoff?.(record.root, record.expression, result, () => {
                              handedOff = this._trial(
                                  generation,
                                  record,
                                  'check-candidate',
                                  inputs,
                                  candidate,
                                  callback,
                                  false,
                                  undefined,
                                  undefined,
                                  true
                              );
                              generation.work.checkerHandoffs++;
                          });
                      }
                    : undefined
            );
            const selected = output.successes[0];
            const mode = record.reader ? 'reader' : selected ? 'check-candidate' : 'check-baseline';
            const committed =
                handedOff ?? this._trial(generation, record, mode, output.inputs, selected?.candidate, callback);
            assert(!generation.published.has(record));
            generation.published.add(record);
            committed.diagnostics.forEach((d) => generation.file.diagnosticSink.addDiagnostic(d));
            this._emit({ kind: 'publish', root: record.root, diagnostics: committed.diagnostics });
        };
        return {
            walk,
            dispose: () => {},
        };
    };

    evict(module: ModuleNode) {
        assert(!this._active);
        const generation = this._ensure(module);
        generation?.admission.records.forEach((record) => {
            if (this._isEnabled(generation, record)) {
                this._cacheIsolation!.evict(record.root);
            }
        });
    }

    getStats(module: ModuleNode) {
        if (this._disposed) {
            return undefined;
        }
        const generation = this._generations.get(this._info.getFileInfo(module).fileUri.key);
        if (!generation || generation.module !== module) {
            return undefined;
        }
        return {
            ...generation.work,
            records: generation.admission.records.size,
            outcomes: generation.outcomes.size,
            variants: [...generation.variants.values()].reduce((n, v) => n + v.size, 0),
            slots: generation.slots.size,
            candidateCallCeiling: [...generation.slots.values()].reduce((n, s) => n + s.limit, 0),
            interruptedSlots: generation.interrupted.size,
        };
    }

    private _getEvaluator(): TypeEvaluator {
        assert(this._evaluator, 'Retired overload-result controller');
        return this._evaluator();
    }

    private _emit(event: OverloadResultEvent) {
        this._options.observe?.(event);
    }

    private _retire(generation: Generation) {
        this._emit({ kind: 'retire', module: generation.module, outcomes: generation.outcomes.size });
        this._expiredModules.add(generation.module);
        generation.admission.records.forEach((record) => this.roots.delete(record.root));
        generation.variants.forEach((_, node) => this.roots.delete(node));
        generation.outcomes.clear();
        generation.variants.clear();
        generation.slots.clear();
        generation.interrupted.clear();
        generation.ordinaryQueryCaches.clear();
    }

    private _ensure(node: ParseNode, activate = false): Generation | undefined {
        if (this._options.automatic && !activate && !this._generations.size) {
            return undefined;
        }
        let root = node;
        while (root.parent) {
            root = root.parent;
        }
        if (root.nodeType !== ParseNodeType.Module || this._emptyModules.has(root)) {
            return undefined;
        }
        assert(!this._expiredModules.has(root), 'Expired overload-result parse generation');
        const file = this._info.getFileInfo(root);
        const old = this._generations.get(file.fileUri.key);
        if (old?.module === root) {
            return old;
        }
        if (old) {
            this._retire(old);
            this._generations.delete(file.fileUri.key);
        }
        if (this._options.automatic && !activate) {
            return undefined;
        }
        let seeds = this._options.seeds?.(root) ?? [];
        if (this._options.automatic) {
            let nodes: ParseNode[] = [];
            let cutoff = false;
            try {
                nodes = collectOverloadResultNodes(root, this._limits.nodes);
                seeds = findAutomaticOverloadSeeds(nodes, this._getEvaluator()).map((node) => ({
                    node,
                    uncertainty: TypeCategory.Any,
                    automatic: true,
                    candidates: () => {
                        const selection = this._select!(node, this._limits.candidates, this._limits.proofUnits);
                        this._automaticWork.selections++;
                        this._automaticWork.selected += selection.reason === 'selected' ? 1 : 0;
                        this._automaticWork.proofUnits += selection.units;
                        const reasons = this._automaticWork.reasons;
                        reasons.set(selection.reason, (reasons.get(selection.reason) ?? 0) + 1);
                        this._emit({ kind: 'selection', node, selection });
                        return selection.candidates;
                    },
                }));
            } catch (error) {
                if (!(error instanceof OverloadResultAdmissionLimit)) {
                    throw error;
                }
                cutoff = true;
            }
            this._automaticWork.modules++;
            this._automaticWork.nodes += cutoff ? this._limits.nodes + 1 : nodes.length;
            this._automaticWork.seeds += seeds.length;
            this._automaticWork.scanCutoffs += cutoff ? 1 : 0;
            this._emit({ kind: 'scan', module: root, nodes: nodes.length, seeds: seeds.length, cutoff });
        }
        if (!seeds.length) {
            this._emptyModules.add(root);
            return undefined;
        }
        const admission = admitLocalOverloadResults(root, seeds, this._getEvaluator(), this._info, this._limits);
        if (this._options.automatic) {
            this._automaticWork.graphAdmitted += [...admission.records.values()].filter(
                (r) => r.seed && r.admitted
            ).length;
            for (const decision of admission.decisions.values()) {
                for (const reason of decision) {
                    const key = `admission:${reason}`;
                    this._automaticWork.reasons.set(key, (this._automaticWork.reasons.get(key) ?? 0) + 1);
                }
            }
            if (!admission.complete) {
                const key = `admission:${admission.reason}`;
                this._automaticWork.reasons.set(key, (this._automaticWork.reasons.get(key) ?? 0) + 1);
            }
        }
        const generation: Generation = {
            module: root,
            file,
            admission,
            outcomes: new Map(),
            variants: new Map(),
            slots: new Map(),
            interrupted: new Set(),
            building: new Set(),
            preparing: false,
            published: new Set(),
            ordinaryQueryCaches: new Map(),
            work: {
                candidateCalls: 0,
                candidateTrials: 0,
                ordinaryCalls: 0,
                ordinaryRequests: 0,
                projectionSetup: 0,
                contextualRequests: 0,
                retryReservations: 0,
                checkerHandoffs: 0,
            },
        };
        this._emit({ kind: 'admission', module: root, admission });
        this._generations.set(file.fileUri.key, generation);
        this._reserveGeneration(generation);
        return generation;
    }

    private _isEnabled(generation: Generation, record: LocalOverloadOperation) {
        return (
            record.admitted &&
            (!this._options.automatic ||
                [...(generation.admission.dependencies.get(record) ?? [])].every(
                    (origin) => !!origin.seed && this._activated.has(origin.seed.node)
                ))
        );
    }

    private _reserveGeneration(generation: Generation) {
        const reserve = (node: ParseNode, flags: EvalFlags, seed: boolean) => {
            const key = this._key(node, flags);
            if (!generation.slots.has(key)) {
                generation.slots.set(key, {
                    used: 0,
                    attempts: 0,
                    limit: (seed ? this._options.producerCalls : this._options.consumerCalls) ?? this._limits.calls,
                });
            }
        };
        for (const record of generation.admission.records.values()) {
            if (!this._isEnabled(generation, record)) {
                continue;
            }
            this.roots.set(record.root, record.ids);
            reserve(record.root, EvalFlags.None, !!record.seed);
            for (const value of record.valueNodes) {
                if (isExpressionNode(value)) {
                    const seed = record.seed?.node;
                    const containsSeed =
                        !!seed && seed.start >= value.start && seed.start + seed.length <= value.start + value.length;
                    reserve(value, EvalFlags.None, containsSeed);
                    reserve(value, EvalFlags.NoSpecialize, containsSeed);
                }
            }
        }
    }

    private _key(node: ParseNode, flags = EvalFlags.None) {
        return `${node.id}:${flags}`;
    }

    private _definition(generation: Generation, node: NameNode) {
        return generation.admission.definitions.get(node) ?? generation.admission.reaching.get(node);
    }

    private _inputs(generation: Generation, record: LocalOverloadOperation): Inputs {
        const uses: Use[] = [];
        if (record.reader && record.seed && record.expression.nodeType === ParseNodeType.Call) {
            const value = record.expression.d.args[0]?.d.valueExpr;
            if (value) {
                const input = this._variant(generation, record, value, EvalFlags.None);
                const outcome = this._build(generation, input);
                if (!outcome.canonical.isIncomplete && (!outcome.baseline.failed || outcome.successes.length > 0)) {
                    uses.push({ node: value, value: outcome.canonical });
                }
            }
        }
        for (const node of record.nodes) {
            if (node.nodeType !== ParseNodeType.Name || node === record.target) {
                continue;
            }
            const producer = this._definition(generation, node);
            if (!producer || !this._isEnabled(generation, producer) || producer === record) {
                continue;
            }
            const value = this._build(generation, producer).value;
            if (value) {
                uses.push({ node, value });
            }
        }
        const alternatives = uses.filter((use) => isOverloadResult(use.value.type));
        assert(alternatives.length <= 1, 'Prepublication admission invariant');
        return { uses, alternative: alternatives[0] };
    }

    private _trial(
        generation: Generation,
        record: LocalOverloadOperation,
        mode: OperationMode,
        inputs: Inputs,
        candidate?: Type,
        callback?: () => void,
        retain = false,
        reservation?: Reservation,
        continuation?: (result: TypeResult, diagnostics: readonly Diagnostic[]) => void,
        liveCheckerCache = false
    ): OrdinaryOutcome {
        const evaluator = this._getEvaluator();
        const parent = this._active;
        const previousSink = generation.file.diagnosticSink;
        const sink = new TextRangeDiagnosticSink(generation.file.lines);
        const nestedSpeculative = !!parent && evaluator.isSpeculativeModeInUse(undefined);
        assert(!nestedSpeculative || retain);
        assert(
            !liveCheckerCache ||
                (parent?.record === record &&
                    parent.mode === 'candidate' &&
                    mode === 'check-candidate' &&
                    !nestedSpeculative &&
                    !retain &&
                    !reservation)
        );
        const projections = new Map(inputs.uses.map((use) => [use.node, use]));
        generation.work.projectionSetup += projections.size;
        assert(projections.size <= this._limits.rootNodes);
        const active: ActiveOperation = {
            generation,
            record,
            parent,
            previousSink,
            mode,
            inputs: projections,
            candidate,
            reservation,
            seen: new Map(),
        };
        if (mode === 'candidate') {
            generation.work.candidateTrials++;
        } else {
            generation.work.ordinaryRequests++;
        }
        this._active = active;
        generation.file.diagnosticSink = sink;
        let result: TypeResult | undefined;
        let diagnostics: Diagnostic[] = [];
        let completed = false;
        try {
            this._emit({ kind: 'enter', module: generation.module, root: record.root, mode });
            const evaluate = () => {
                if (callback) {
                    callback();
                } else if (record.assignment) {
                    evaluator.evaluateTypesForStatement(record.assignment);
                } else {
                    return evaluator.getTypeOfExpression(
                        record.expression,
                        record.flags ?? EvalFlags.None,
                        record.context
                    );
                }
                return evaluator.getTypeOfExpression(record.expression, record.flags ?? EvalFlags.None, record.context);
            };
            const evaluateAndContinue = () => {
                const value = evaluate();
                if (continuation) {
                    diagnostics = sink.fetchAndClear();
                    continuation(value, diagnostics);
                }
                return value;
            };
            result =
                nestedSpeculative || liveCheckerCache
                    ? evaluateAndContinue()
                    : this._cacheIsolation!.isolate(record.root, evaluateAndContinue, retain);
            completed = true;
        } finally {
            diagnostics.push(...sink.fetchAndClear());
            generation.file.diagnosticSink = previousSink;
            this._active = parent;
            this._emit({
                kind: 'trial',
                root: record.root,
                mode,
                result,
                diagnostics,
                failed: !!result?.typeErrors || diagnostics.some((d) => d.category === DiagnosticCategory.Error),
                retained: retain,
                nestedSpeculative,
                exception: !completed,
            });
        }
        return {
            result,
            diagnostics,
            failed: !!result.typeErrors || diagnostics.some((d) => d.category === DiagnosticCategory.Error),
        };
    }

    private _build(
        generation: Generation,
        record: LocalOverloadOperation,
        checkerContinuation?: (
            inputs: Inputs,
            candidate: Type,
            result: TypeResult,
            diagnostics: readonly Diagnostic[]
        ) => void
    ): Outcome {
        const cached = generation.outcomes.get(record);
        if (cached) {
            return cached;
        }
        if (!this._active && !generation.building.size && !generation.preparing) {
            // A cold read can ask code flow about earlier calls that do not
            // return. Their speculative checks may restore earlier assignments.
            // Complete those static local records before entering a trial, so
            // reentry restores owned outcomes rather than discovering new ones
            // inside somebody else's speculative context.
            generation.preparing = true;
            try {
                for (const prior of generation.admission.records.values()) {
                    if (
                        this._isEnabled(generation, prior) &&
                        prior.fn === record.fn &&
                        prior.root.start < record.root.start
                    ) {
                        this._build(generation, prior);
                    }
                }
            } finally {
                generation.preparing = false;
            }
        }
        if (!this._active && !generation.building.size) {
            for (const slot of generation.interrupted) {
                slot.used = 0;
                slot.attempts = 0;
                generation.work.retryReservations++;
            }
            generation.interrupted.clear();
        }
        const reservation = generation.slots.get(this._key(record.root, record.flags));
        assert(reservation && !generation.interrupted.has(reservation));
        assert(!generation.building.has(record));
        generation.building.add(record);
        try {
            const inputs = this._inputs(generation, record);
            const inlineReader = record.reader && !!record.seed;
            const baseline = this._trial(generation, record, inlineReader ? 'reader' : 'baseline', inputs);
            const alias =
                !!record.target &&
                !record.annotated &&
                record.expression === inputs.alternative?.node &&
                !baseline.failed;
            const successes: Outcome['successes'] = [];
            let candidates: readonly Type[] = [];
            let cutoff = false;
            const nestedSeed = record.seed && record.expression !== record.seed.node;
            if (
                !alias &&
                !record.reader &&
                (!record.target || !baseline.failed || record.annotated || nestedSeed) &&
                !baseline.result.isIncomplete
            ) {
                const alternative = inputs.alternative?.value.type;
                try {
                    if (record.seed && (!baseline.failed || nestedSeed)) {
                        if (record.seed.automatic) {
                            // Discovery runs inside the same private ordinary cache
                            // and diagnostic transaction as the complete operation.
                            const discovery = this._trial(
                                generation,
                                nestedSeed
                                    ? this._variant(generation, record, record.seed.node, EvalFlags.None)
                                    : record,
                                'candidate',
                                inputs,
                                undefined,
                                () => {
                                    candidates = record.seed!.candidates(this._getEvaluator());
                                },
                                false,
                                reservation
                            );
                            if (discovery.failed || discovery.result.isIncomplete) {
                                candidates = [];
                            }
                        } else {
                            candidates = record.seed.candidates(this._getEvaluator());
                        }
                    } else if (alternative && isOverloadResult(alternative)) {
                        candidates = alternative.priv.candidates;
                    }
                    if (candidates.length > this._limits.candidates) {
                        throw new CandidateCutoff();
                    }
                    for (const [index, candidate] of candidates.entries()) {
                        assert(!isOverloadResult(candidate), 'Fixed seeds must be ordinary root alternatives');
                        if (reservation.used >= reservation.limit) {
                            throw new CandidateCutoff();
                        }
                        assert(reservation.attempts < this._limits.candidates);
                        reservation.attempts++;
                        const outcome = this._trial(
                            generation,
                            record,
                            'candidate',
                            inputs,
                            candidate,
                            undefined,
                            false,
                            reservation,
                            checkerContinuation && !successes.length && index === candidates.length - 1
                                ? (result, diagnostics) => checkerContinuation(inputs, candidate, result, diagnostics)
                                : undefined
                        );
                        if (outcome.result.isIncomplete) {
                            throw new CandidateCutoff();
                        }
                        if (!outcome.failed) {
                            successes.push({ candidate, outcome });
                        }
                    }
                } catch (error) {
                    if (!(error instanceof CandidateCutoff)) {
                        throw error;
                    }
                    successes.length = 0;
                    cutoff = true;
                }
            }
            let canonical = baseline.result;
            if (record.reader && !inlineReader) {
                canonical = this._trial(generation, record, 'reader', inputs).result;
            } else if (alias) {
                canonical = inputs.alternative!.value;
            } else if (successes.length) {
                const source = inputs.alternative?.value.type;
                const uncertainty =
                    record.seed?.uncertainty ??
                    (source && isOverloadResult(source) ? source.priv.uncertaintyKind : TypeCategory.Any);
                const resultTypes = successes.map((s) => s.outcome.result.type);
                // Only a directly seeded operation proves that every retained alternative was tried.
                // Projected carriers can contain a successful subset, so equivalent results there
                // must keep their uncertainty.
                const equivalentCompleteResults =
                    !!record.seed &&
                    candidates.length > 1 &&
                    successes.length === candidates.length &&
                    resultTypes.every((type) => isTypeSame(type, resultTypes[0]));
                // An inline operation can fail for the first receiver but succeed for another.
                // Later uses must project that successful result, not the failed Unknown.
                canonical = {
                    ...(baseline.failed ? successes[0].outcome.result : baseline.result),
                    type: equivalentCompleteResults
                        ? resultTypes[0]
                        : OverloadResultType.create(
                              resultTypes,
                              baseline.failed ? successes[0].outcome.result.type : baseline.result.type,
                              uncertainty
                          ),
                };
            }
            let value: TypeResult | undefined;
            if (record.target) {
                value =
                    record.annotated && successes.length
                        ? successes[0].outcome.result
                        : !baseline.failed || successes.length
                        ? canonical
                        : undefined;
            }
            const outcome = { baseline, canonical, value, inputs, successes };
            generation.outcomes.set(record, outcome);
            this._emit({ kind: 'value', root: record.root, canonical, baseline: baseline.result, cutoff });
            return outcome;
        } catch (error) {
            generation.interrupted.add(reservation);
            throw error;
        } finally {
            generation.building.delete(record);
        }
    }

    private _variant(generation: Generation, record: LocalOverloadOperation, node: ExpressionNode, flags: EvalFlags) {
        let variants = generation.variants.get(node);
        if (!variants) {
            variants = new Map();
            generation.variants.set(node, variants);
        }
        let variant = variants.get(flags);
        if (!variant) {
            variant = this._expressionRecord(record, node, flags);
            variants.set(flags, variant);
            this.roots.set(node, variant.ids);
        }
        return variant;
    }

    private _expressionRecord(
        record: LocalOverloadOperation,
        node: ExpressionNode,
        flags: EvalFlags,
        context?: InferenceContext
    ) {
        const nodes = collectOverloadResultNodes(node, this._limits.rootNodes);
        const ordinaryContext =
            context &&
            (isOverloadResult(context.expectedType) ||
                (context.returnTypeOverride && isOverloadResult(context.returnTypeOverride)))
                ? {
                      ...context,
                      expectedType: isOverloadResult(context.expectedType)
                          ? context.expectedType.priv.baselineType
                          : context.expectedType,
                      returnTypeOverride:
                          context.returnTypeOverride && isOverloadResult(context.returnTypeOverride)
                              ? context.returnTypeOverride.priv.baselineType
                              : context.returnTypeOverride,
                  }
                : context;
        return {
            ...record,
            root: node,
            statement: node,
            expression: node,
            nodes,
            ids: new Set(nodes.map((n) => n.id)),
            assignment: undefined,
            target: undefined,
            annotated: false,
            reader: record.reader && node === record.expression,
            seed: record.seed && nodes.includes(record.seed.node) ? record.seed : undefined,
            flags,
            context: ordinaryContext,
        };
    }

    private _queryOutcome(generation: Generation, record: LocalOverloadOperation, queryNode?: NameNode): TypeResult {
        const outcome = this._build(generation, record);
        if (!isOverloadResult(outcome.canonical.type) && !outcome.inputs.alternative) {
            if (queryNode && generation.ordinaryQueryCaches.get(queryNode)?.()) {
                return outcome.canonical;
            }
            // A declined operation still owns its diagnostics. Restore ordinary
            // subnode caches privately rather than bypassing evaluation or
            // replaying its diagnostics into a public query's live sink.
            const result = this._trial(
                generation,
                record,
                'materialize-baseline',
                outcome.inputs,
                undefined,
                undefined,
                true
            ).result;
            if (queryNode) {
                generation.ordinaryQueryCaches.delete(queryNode);
                const guard = !result.isIncomplete && this._captureQueryCache?.(record.root, queryNode);
                if (guard) {
                    generation.ordinaryQueryCaches.set(queryNode, guard);
                }
            }
            return result;
        }
        return outcome.canonical;
    }

    private _query(
        node: ExpressionNode,
        flags: EvalFlags,
        context?: InferenceContext,
        publicQuery = false
    ): TypeResult | undefined {
        const isCanonicalContext =
            (flags === EvalFlags.None || flags === EvalFlags.NoSpecialize) &&
            (!context || node.nodeType === ParseNodeType.Name);
        if (this._active) {
            // Diagnostic readers also evaluate type arguments. Leave their
            // flag-sensitive validation to the ordinary evaluator in this owner.
            return this._active.mode === 'reader' && isCanonicalContext
                ? this._active.inputs.get(node)?.value
                : undefined;
        }
        const generation = this._ensure(node);
        const record = generation?.admission.byNode.get(node);
        if (!generation || !record || !this._isEnabled(generation, record) || !record.valueNodes.has(node)) {
            return undefined;
        }
        if (!isCanonicalContext) {
            // Context-dependent requests are complete ordinary operations, not
            // canonical memo entries. Their actual flags and context never key a
            // persistent table or change the context-free published value.
            const contextual = this._expressionRecord(record, node, flags, context);
            const prior = this.roots.get(node);
            this.roots.set(node, contextual.ids);
            try {
                generation.work.contextualRequests++;
                const result = this._trial(
                    generation,
                    contextual,
                    'context',
                    this._inputs(generation, contextual)
                ).result;
                this._emit({ kind: 'context', node, flags, context, result });
                return result;
            } finally {
                if (prior) {
                    this.roots.set(node, prior);
                } else {
                    this.roots.delete(node);
                }
            }
        }
        // Name evaluation does not use an expected type. Its value is the
        // canonical reaching definition under both supported value flags.
        if (node.nodeType === ParseNodeType.Name) {
            if (node.parent?.nodeType === ParseNodeType.MemberAccess && node.parent.d.member === node) {
                // A member token represents its enclosing access, not a local.
                return this._query(node.parent, flags, context);
            }
            const definition = this._definition(generation, node);
            const value =
                definition && this._isEnabled(generation, definition)
                    ? this._build(generation, definition).value
                    : undefined;
            if (value && !isOverloadResult(value.type)) {
                // Only public context-free Name readers can reuse a previously
                // owned restoration. The ordinary reader still returns the
                // actual cache entry; expression/flag requests always evaluate.
                this._queryOutcome(generation, record, publicQuery ? node : undefined);
            }
            return value && isOverloadResult(value.type) ? value : undefined;
        }
        if (flags === EvalFlags.None && (node === record.expression || node === record.statement)) {
            return this._queryOutcome(generation, record);
        }
        if (
            flags === EvalFlags.NoSpecialize ||
            node.nodeType === ParseNodeType.Call ||
            node.nodeType === ParseNodeType.MemberAccess ||
            node.nodeType === ParseNodeType.Ternary
        ) {
            return this._queryOutcome(generation, this._variant(generation, record, node, flags));
        }
        return undefined;
    }
}

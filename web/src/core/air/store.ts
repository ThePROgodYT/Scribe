// AIR document store (blueprint §6 "The edit model", §13).
// - Typed ops are the ONLY way state changes; the log is append-only.
// - Every op stores its inverse, so undo/redo are just more ops.
// - The op log is hash-chained like the ledger (tamper-evident): the hash covers
//   every recorded field. Ops and nodes are deep-frozen, so logged content cannot
//   be mutated through a shared reference.
// - Starting a new document (reset) logs deletes; it never clears the op log.
// - In exam modes every touched or downstream node must be reproducible from the
//   words it cites (grounding.ts), or the whole group is refused.
// - A dependency DAG (derived_from) means an edit re-validates and
//   re-renders only the edited node and its downstream nodes.

import { Ledger } from './ledger';
import { sha256 } from './sha256';
import { validateOp } from './policy';
import { canonical, clone, deepFreeze } from './canonical';
import type { StoreLock } from './lock';
import { GroundingCtx, GroundingRule, groundingFault } from './grounding';
import { AirNode, Check, Mode, Op, OpSpec, PolicyError, Verdict } from './types';

export type Validator = (node: AirNode, store: AirStore) => { status: Verdict; checks: Check[] };

export interface ChangeSummary {
  group: number;
  label: string;
  nodes: string[]; // nodes directly changed
  refreshed: string[]; // nodes re-validated because they depend on a changed node
}

const GENESIS = '0'.repeat(64);

/** Hash of EVERYTHING recorded about an op (all fields except the hash itself). */
export function opHash(op: Omit<Op, 'hash'>): string {
  const { hash: _drop, ...rest } = op as Op;
  return sha256(canonical(rest));
}

/** What is wrong with an op log (recomputed from the ops alone), or undefined. */
export function opLogFault(ops: readonly Op[], head?: string): string | undefined {
  let prev = GENESIS;
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    if (o.seq !== i + 1) return `op ${i + 1} is numbered ${o.seq}`;
    if (o.prevHash !== prev) return `op ${i + 1} does not follow the op before it`;
    if (opHash(o) !== o.hash) return `op ${i + 1} was altered`;
    prev = o.hash;
  }
  return head !== undefined && head !== prev ? 'it does not end at the recorded head' : undefined;
}

const NO_VERDICT = { status: 'unchecked' as Verdict, checks: [] as Check[] };

let idCounter = 0;
export function newId(prefix = 'n'): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36).slice(-4)}${idCounter.toString(36).padStart(3, '0')}`;
}

export class AirStore {
  readonly ledger = new Ledger();
  private nodes = new Map<string, AirNode>();
  private log: Op[] = [];
  private undoStack: number[] = []; // groups
  private redoStack: number[] = [];
  private groupCounter = 0;
  private headHash = GENESIS; // anchors the tail: a truncated log no longer matches
  private validators = new Map<string, Validator>();
  private grounding = new Map<string, GroundingRule>();
  private listeners = new Set<() => void>();
  lastChange?: ChangeSummary;
  lastTouched?: string;
  version = 0;

  #mode: Mode;
  #lock?: StoreLock;
  #admitted = 0;

  constructor(mode: Mode = 'practice') {
    this.#mode = mode;
  }

  get mode(): Mode {
    return this.#mode;
  }
  set mode(mode: Mode) {
    this.requireUnlocked('Changing the mode');
    this.#mode = mode;
  }

  // ------------------------------------------------------------ exam lock
  /** Lock this store to an exam session (see lock.ts). It cannot be undone. */
  attachLock(lock: StoreLock) {
    this.requireUnlocked('Replacing the exam lock');
    this.ledger.attachGuard((text, opts) => {
      const why = this.closedReason();
      if (!why) return;
      lock.late({ text, channel: opts.kind ?? 'dictation', layer: opts.layer, source: opts.source });
      throw new PolicyError('session_closed', why);
    });
    Object.defineProperty(this, 'ledger', { value: this.ledger, writable: false, configurable: false, enumerable: true });
    this.#lock = Object.freeze({ ...lock });
  }
  get locked(): boolean {
    return !!this.#lock;
  }
  /** Why input is closed, or undefined when it is open (or nothing is locked). */
  closedReason(): string | undefined {
    return this.#admitted ? undefined : this.#lock?.closed();
  }
  /** Keep words that were refused (session log, not the answer). */
  refuseWords(input: Parameters<StoreLock['late']>[0]) {
    this.#lock?.late(input);
  }
  /**
   * Run one synchronous user action that began while input was open. It is judged
   * once, at the start, so the clock cannot run out between saving the words and
   * formatting them.
   */
  admit<T>(run: () => T): T {
    this.requireOpen('input');
    this.#admitted++;
    try {
      return run();
    } finally {
      this.#admitted--;
    }
  }
  requireUnlocked(what: string) {
    if (!this.#lock) return;
    this.#lock.refused(what);
    throw new PolicyError('policy_forbidden', `${what} is not allowed in an exam.`);
  }
  private requireOpen(what: string) {
    const why = this.closedReason();
    if (!why) return;
    this.#lock!.refused(what);
    throw new PolicyError('session_closed', why);
  }

  // ------------------------------------------------------------ reading
  get(id: string): AirNode | undefined {
    return this.nodes.get(id);
  }
  all(): AirNode[] {
    return [...this.nodes.values()].sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
  }
  childrenOf(parent: string | null): AirNode[] {
    return this.all().filter((n) => n.parent === parent);
  }
  ops(): readonly Op[] {
    return [...this.log];
  }
  headSeq(): number {
    return this.log.length;
  }
  /** Hash of the last op: the head of the op-log chain. */
  head(): string {
    return this.headHash;
  }

  // ------------------------------------------------------------ subscriptions
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    this.version++;
    for (const l of this.listeners) l();
  }

  registerValidator(typePrefix: string, v: Validator) {
    this.requireUnlocked('Changing the checks');
    this.validators.set(typePrefix, v);
  }

  /** Exam-mode content rule for one exact node type. Types without a rule are refused. */
  registerGrounding(type: string, rule: GroundingRule) {
    this.requireUnlocked('Changing the grounding rules');
    this.grounding.set(type, rule);
  }

  private groundingCtx(): GroundingCtx {
    return { entry: (seq) => this.ledger.get(seq), entries: () => this.ledger.all(), nodes: () => this.all(), mode: this.mode };
  }

  /** Why a node may not be shown in this mode, or undefined. Practice mode withholds nothing. */
  withheld(id: string): string | undefined {
    const n = this.nodes.get(id);
    if (!n || this.mode === 'practice') return undefined;
    return groundingFault(n, this.grounding, this.groundingCtx());
  }

  /**
   * Changing mode is an undo boundary: inverse ops recorded under one mode's
   * rules must not bring content back under another's.
   */
  setMode(mode: Mode) {
    this.requireUnlocked('Changing the mode');
    if (mode !== this.mode) {
      this.undoStack = [];
      this.redoStack = [];
    }
    this.mode = mode;
    this.revalidate(this.all().map((n) => n.id));
    this.emit();
  }

  // ------------------------------------------------------------ ordering
  private orderCounter = 0;
  nextOrder(): string {
    this.orderCounter += 1;
    return `a${this.orderCounter.toString().padStart(6, '0')}`;
  }

  // ------------------------------------------------------------ dependency DAG
  downstream(ids: string[]): string[] {
    const out = new Set<string>();
    const queue = [...ids];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const n of this.nodes.values()) {
        if (n.derived_from.includes(cur) && !out.has(n.id) && !ids.includes(n.id)) {
          out.add(n.id);
          queue.push(n.id);
        }
      }
    }
    return [...out];
  }

  revalidate(ids: string[]) {
    for (const id of ids) {
      const n = this.nodes.get(id);
      if (!n) continue;
      const v = [...this.validators.entries()].find(([prefix]) => n.type.startsWith(prefix))?.[1];
      if (v) this.nodes.set(id, deepFreeze({ ...n, validation: clone(v(n, this)) }));
    }
  }

  // ------------------------------------------------------------ applying ops
  private applyRaw(spec: OpSpec): unknown {
    const { kind, target } = spec;
    switch (kind) {
      case 'insert': {
        if (!spec.node) throw new Error('insert needs a node');
        if (spec.node.id !== target) throw new Error('insert target and node id differ');
        if (this.nodes.has(target)) throw new Error(`node ${target} exists`);
        this.nodes.set(target, deepFreeze(clone(spec.node)));
        return undefined;
      }
      case 'delete': {
        const n = this.nodes.get(target);
        if (!n) throw new Error(`no node ${target}`);
        this.nodes.delete(target);
        // a locked exam log records content only, never a verdict on it
        return clone(this.#lock ? { ...n, validation: NO_VERDICT } : n);
      }
      case 'replace_subtree': {
        const n = this.nodes.get(target);
        if (!n) throw new Error(`no node ${target}`);
        this.nodes.set(target, deepFreeze({ ...n, payload: clone(spec.after), version: n.version + 1 }));
        return clone(n.payload);
      }
      case 'set_attr': {
        const n = this.nodes.get(target);
        if (!n || !spec.attr) throw new Error(`bad set_attr on ${target}`);
        this.nodes.set(target, deepFreeze({ ...n, [spec.attr]: clone(spec.after), version: n.version + 1 }));
        return clone((n as unknown as Record<string, unknown>)[spec.attr]);
      }
      case 'move': {
        const n = this.nodes.get(target);
        if (!n) throw new Error(`no node ${target}`);
        this.nodes.set(target, deepFreeze({ ...n, order: String(spec.after) }));
        return n.order;
      }
    }
  }

  private inverseOf(spec: OpSpec, before: unknown): OpSpec {
    const base = { target: spec.target, transform: spec.transform, actor: spec.actor, label: `undo: ${spec.label ?? spec.kind}` };
    switch (spec.kind) {
      case 'insert':
        return { ...base, kind: 'delete' };
      case 'delete':
        return { ...base, kind: 'insert', node: before as AirNode };
      case 'replace_subtree':
        return { ...base, kind: 'replace_subtree', after: before, path: spec.path };
      case 'set_attr':
        return { ...base, kind: 'set_attr', attr: spec.attr, after: before };
      case 'move':
        return { ...base, kind: 'move', after: before };
    }
  }

  private record(spec: OpSpec, before: unknown, group: number): Op {
    const op: Omit<Op, 'hash'> = clone({
      ...spec,
      seq: this.log.length + 1,
      group,
      before,
      inverse: this.inverseOf(spec, before),
      ts: Date.now(),
      prevHash: this.headHash,
    });
    const full = deepFreeze({ ...op, hash: opHash(op) }) as Op;
    this.log.push(full);
    this.headHash = full.hash;
    return full;
  }

  /**
   * Apply a group of ops atomically (one user action). Every op passes the op
   * validator first; if any is rejected, nothing is applied.
   * `baseSeq` (optional) guards against stale edits.
   */
  apply(specs: OpSpec[], label: string, opts: { baseSeq?: number; skipUndo?: boolean } = {}): ChangeSummary {
    this.requireOpen(`change "${label}"`);
    if (this.#lock) specs = specs.map((s) => (s.kind === 'insert' && s.node ? { ...s, node: { ...s.node, validation: NO_VERDICT } } : s));
    if (opts.baseSeq !== undefined && opts.baseSeq !== this.log.length) {
      throw new PolicyError('stale_base', `Your edit was based on version ${opts.baseSeq}, but the document is at ${this.log.length}.`);
    }
    const grounded = (seq: number) => !!this.ledger.get(seq);
    for (const s of specs) validateOp(s, this.mode, grounded);

    // Apply to the working document, check the result, and only then write to
    // the log. Nodes are immutable, so a shallow copy of the map is a full snapshot.
    const saved = new Map(this.nodes);
    const done: { spec: OpSpec; before: unknown }[] = [];
    try {
      for (const s of specs) done.push({ spec: s, before: this.applyRaw(s) });
      if (this.mode !== 'practice') this.requireGrounded(specs, saved);
    } catch (e) {
      this.nodes = saved;
      throw e;
    }
    const group = ++this.groupCounter;
    for (const d of done) this.record(d.spec, d.before, group);
    if (!opts.skipUndo) {
      this.undoStack.push(group);
      this.redoStack = [];
    }
    return this.afterChange(group, label, specs);
  }

  /** Exam modes: every node touched by these ops, or downstream of them, must be reproducible. */
  private requireGrounded(specs: OpSpec[], saved: Map<string, AirNode>) {
    for (const s of specs) {
      const n = s.kind === 'insert' ? this.nodes.get(s.target) : undefined;
      if (!n) continue;
      if (n.original !== undefined && canonical(n.original) !== canonical(s.node!.payload)) {
        throw new PolicyError('ungrounded', `Refused: "${n.type}" declares an original that differs from its content (grounding check).`);
      }
      // verdicts come from the validators, never from the caller
      this.nodes.set(n.id, deepFreeze({ ...n, validation: { status: 'unchecked', checks: [] } }));
    }
    const touched = [...new Set(specs.map((s) => s.target))].filter((id) => this.nodes.has(id));
    const ctx = this.groundingCtx();
    for (const id of [...touched, ...this.downstream(touched)]) {
      const n = this.nodes.get(id)!;
      const fault = groundingFault(n, this.grounding, ctx);
      if (!fault) continue;
      // an untouched node that was already withheld stays withheld; it need not block the student
      if (!touched.includes(id) && groundingFault(saved.get(id)!, this.grounding, { ...ctx, nodes: () => [...saved.values()] })) continue;
      throw new PolicyError('ungrounded', `Refused in ${this.mode} mode. Every output must map to the student’s own words, and for "${n.type}" ${fault} (grounding check).`);
    }
  }

  private afterChange(group: number, label: string, specs: readonly Pick<OpSpec, 'kind' | 'target'>[]): ChangeSummary {
    const targets = [...new Set(specs.map((s) => s.target))];
    const direct = targets.filter((id) => this.nodes.has(id));
    // also downstream of what was deleted: a verdict must not outlive what it was about
    const refreshed = this.downstream(targets);
    this.revalidate([...direct, ...refreshed]);
    this.lastChange = { group, label, nodes: direct, refreshed };
    this.lastTouched = this.touchedBy(specs, direct);
    this.emit();
    return this.lastChange;
  }

  /**
   * What "it" means after a change: the last object whose content changed, and an object the student authored before
   * one derived from it. When all that is left of the change is a deletion, "it" means nothing, and is asked about.
   */
  private touchedBy(specs: readonly Pick<OpSpec, 'kind' | 'target'>[], direct: string[]): string | undefined {
    const content = specs.filter((s) => s.kind !== 'set_attr' && this.nodes.has(s.target)).map((s) => s.target);
    const authored = content.filter((id) => !this.nodes.get(id)!.role?.startsWith('projection.'));
    const id = authored[authored.length - 1] ?? content[content.length - 1];
    if (id) return id;
    if (specs.some((s) => s.kind === 'delete')) return undefined;
    return direct[direct.length - 1] ?? this.lastTouched;
  }

  /** Several groups undone or redone by one command are one change. */
  private merged(groups: ChangeSummary[]): ChangeSummary | undefined {
    if (groups.length < 2) return groups[0];
    const nodes = [...new Set(groups.flatMap((g) => g.nodes))].filter((id) => this.nodes.has(id));
    const refreshed = [...new Set(groups.flatMap((g) => g.refreshed))].filter((id) => this.nodes.has(id) && !nodes.includes(id));
    this.lastChange = { ...groups[groups.length - 1], nodes, refreshed };
    return this.lastChange;
  }

  /** How many user actions can be undone. */
  undoDepth() {
    return this.undoStack.length;
  }
  redoDepth() {
    return this.redoStack.length;
  }
  canUndo() {
    return this.undoStack.length > 0;
  }
  canRedo() {
    return this.redoStack.length > 0;
  }

  /** Undo the last `count` user actions by appending their inverse ops. */
  undo(count = 1): ChangeSummary | undefined {
    this.requireOpen('undo');
    const groups: ChangeSummary[] = [];
    for (let i = 0; i < count && this.undoStack.length; i++) {
      const g = this.undoStack.pop()!;
      const ops = this.log.filter((o) => o.group === g).reverse();
      const group = ++this.groupCounter;
      for (const o of ops) {
        const before = this.applyRaw(o.inverse);
        this.record({ ...o.inverse, label: `undo ${o.label ?? o.kind}` }, before, group);
      }
      this.redoStack.push(g);
      groups.push(this.afterChange(group, `undo ${ops[0]?.label ?? ''}`.trim(), ops.map((o) => o.inverse)));
    }
    return this.merged(groups);
  }

  redo(count = 1): ChangeSummary | undefined {
    this.requireOpen('redo');
    const groups: ChangeSummary[] = [];
    for (let i = 0; i < count && this.redoStack.length; i++) {
      const g = this.redoStack.pop()!;
      const ops = this.log.filter((o) => o.group === g);
      const group = ++this.groupCounter;
      for (const o of ops) {
        const spec: OpSpec = { kind: o.kind, target: o.target, node: o.node, path: o.path, attr: o.attr, after: o.after, transform: o.transform, actor: o.actor, label: o.label };
        const before = this.applyRaw(spec);
        this.record({ ...spec, label: `redo ${o.label ?? o.kind}` }, before, group);
      }
      this.undoStack.push(g);
      groups.push(this.afterChange(group, `redo ${ops[0]?.label ?? ''}`.trim(), ops));
    }
    return this.merged(groups);
  }

  /** Recompute the op-log hash chain over every recorded field. */
  verifyLog(): boolean {
    return opLogFault(this.log, this.headHash) === undefined;
  }

  /** Deep snapshot of current nodes (for tests and AIR JSON export). */
  snapshot(): AirNode[] {
    return clone(this.all());
  }

  /**
   * Start a new document. The removal is logged as ordinary delete ops, so the
   * op log stays one unbroken chain beside the ledger, which is never edited.
   * It is an undo boundary (the old document is in the log, not on the stack).
   */
  reset(mode?: Mode) {
    this.requireUnlocked('Starting a new document');
    const group = ++this.groupCounter;
    for (const n of this.all()) {
      const spec: OpSpec = { kind: 'delete', target: n.id, transform: 'T0', actor: 'student', label: 'new document' };
      this.record(spec, this.applyRaw(spec), group);
    }
    this.undoStack = [];
    this.redoStack = [];
    this.lastChange = undefined;
    this.lastTouched = undefined;
    if (mode) this.mode = mode;
    this.emit();
  }
}

export function makeNode<P>(partial: Partial<AirNode<P>> & { type: string; payload: P }, store: AirStore): AirNode<P> {
  return {
    id: partial.id ?? newId(),
    type: partial.type,
    parent: partial.parent ?? null,
    order: partial.order ?? store.nextOrder(),
    role: partial.role,
    spoken_names: partial.spoken_names ?? [],
    payload: partial.payload,
    claims: partial.claims ?? [],
    derived_from: partial.derived_from ?? [],
    source: partial.source ?? { utterances: [], transform: 'T0' },
    validation: partial.validation ?? { status: 'unchecked', checks: [] },
    confidence: partial.confidence ?? { parse: 1 },
    version: 1,
    amber: partial.amber,
    original: partial.original ?? clone(partial.payload),
    aiTouched: partial.aiTouched,
  };
}

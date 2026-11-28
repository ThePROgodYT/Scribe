// AIR document store (blueprint §6 "The edit model", §13).
// - Typed ops are the ONLY way state changes; the log is append-only.
// - Every op stores its inverse, so undo/redo are just more ops.
// - The op log is hash-chained like the ledger (tamper-evident).
// - A dependency DAG (derived_from) means an edit re-validates and
//   re-renders only the edited node and its downstream nodes.

import { Ledger } from './ledger';
import { sha256 } from './sha256';
import { validateOp } from './policy';
import { AirNode, Check, Mode, Op, OpSpec, PolicyError, Verdict } from './types';

export type Validator = (node: AirNode, store: AirStore) => { status: Verdict; checks: Check[] };

export interface ChangeSummary {
  group: number;
  label: string;
  nodes: string[]; // nodes directly changed
  refreshed: string[]; // nodes re-validated because they depend on a changed node
}

const clone = <T,>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)));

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
  private validators = new Map<string, Validator>();
  private listeners = new Set<() => void>();
  lastChange?: ChangeSummary;
  lastTouched?: string;
  version = 0;

  constructor(public mode: Mode = 'practice') {}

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
    return this.log;
  }
  headSeq(): number {
    return this.log.length;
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
    this.validators.set(typePrefix, v);
  }

  setMode(mode: Mode) {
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
      if (v) n.validation = v(n, this);
    }
  }

  // ------------------------------------------------------------ applying ops
  private applyRaw(spec: OpSpec): unknown {
    const { kind, target } = spec;
    switch (kind) {
      case 'insert': {
        if (!spec.node) throw new Error('insert needs a node');
        if (this.nodes.has(target)) throw new Error(`node ${target} exists`);
        this.nodes.set(target, clone(spec.node));
        return undefined;
      }
      case 'delete': {
        const n = this.nodes.get(target);
        if (!n) throw new Error(`no node ${target}`);
        this.nodes.delete(target);
        return clone(n);
      }
      case 'replace_subtree': {
        const n = this.nodes.get(target);
        if (!n) throw new Error(`no node ${target}`);
        const before = clone(n.payload);
        n.payload = clone(spec.after);
        n.version += 1;
        return before;
      }
      case 'set_attr': {
        const n = this.nodes.get(target);
        if (!n || !spec.attr) throw new Error(`bad set_attr on ${target}`);
        const before = clone((n as unknown as Record<string, unknown>)[spec.attr]);
        (n as unknown as Record<string, unknown>)[spec.attr] = clone(spec.after);
        n.version += 1;
        return before;
      }
      case 'move': {
        const n = this.nodes.get(target);
        if (!n) throw new Error(`no node ${target}`);
        const before = n.order;
        n.order = String(spec.after);
        return before;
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
    const prevHash = this.log.length ? this.log[this.log.length - 1].hash : '0'.repeat(64);
    const seq = this.log.length + 1;
    const op: Omit<Op, 'hash'> = {
      ...clone(spec),
      seq,
      group,
      before,
      inverse: this.inverseOf(spec, before),
      ts: Date.now(),
      prevHash,
    };
    const hash = sha256(prevHash + JSON.stringify({ seq, kind: spec.kind, target: spec.target, transform: spec.transform, actor: spec.actor }));
    const full = { ...op, hash } as Op;
    this.log.push(full);
    return full;
  }

  /**
   * Apply a group of ops atomically (one user action). Every op passes the op
   * validator first; if any is rejected, nothing is applied.
   * `baseSeq` (optional) guards against stale edits.
   */
  apply(specs: OpSpec[], label: string, opts: { baseSeq?: number; skipUndo?: boolean } = {}): ChangeSummary {
    if (opts.baseSeq !== undefined && opts.baseSeq !== this.log.length) {
      throw new PolicyError('stale_base', `Your edit was based on version ${opts.baseSeq}, but the document is at ${this.log.length}.`);
    }
    const grounded = (seq: number) => !!this.ledger.get(seq);
    for (const s of specs) validateOp(s, this.mode, grounded);

    const group = ++this.groupCounter;
    const applied: Op[] = [];
    try {
      for (const s of specs) {
        const before = this.applyRaw(s);
        applied.push(this.record(s, before, group));
      }
    } catch (e) {
      // roll back partial application
      for (const op of applied.reverse()) this.applyRaw(op.inverse);
      this.log.splice(this.log.length - applied.length, applied.length);
      throw e;
    }
    if (!opts.skipUndo) {
      this.undoStack.push(group);
      this.redoStack = [];
    }
    return this.afterChange(group, label, specs.map((s) => s.target));
  }

  private afterChange(group: number, label: string, targets: string[]): ChangeSummary {
    const direct = [...new Set(targets)].filter((id) => this.nodes.has(id));
    const refreshed = this.downstream(direct);
    this.revalidate([...direct, ...refreshed]);
    this.lastChange = { group, label, nodes: direct, refreshed };
    if (direct.length) this.lastTouched = direct[direct.length - 1];
    this.emit();
    return this.lastChange;
  }

  canUndo() {
    return this.undoStack.length > 0;
  }
  canRedo() {
    return this.redoStack.length > 0;
  }

  /** Undo the last `count` user actions by appending their inverse ops. */
  undo(count = 1): ChangeSummary | undefined {
    let summary: ChangeSummary | undefined;
    for (let i = 0; i < count && this.undoStack.length; i++) {
      const g = this.undoStack.pop()!;
      const ops = this.log.filter((o) => o.group === g).reverse();
      const group = ++this.groupCounter;
      for (const o of ops) {
        const before = this.applyRaw(o.inverse);
        this.record({ ...o.inverse, label: `undo ${o.label ?? o.kind}` }, before, group);
      }
      this.redoStack.push(g);
      summary = this.afterChange(group, `undo ${ops[0]?.label ?? ''}`.trim(), ops.map((o) => o.target));
    }
    return summary;
  }

  redo(count = 1): ChangeSummary | undefined {
    let summary: ChangeSummary | undefined;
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
      summary = this.afterChange(group, `redo ${ops[0]?.label ?? ''}`.trim(), ops.map((o) => o.target));
    }
    return summary;
  }

  /** Recompute the op-log hash chain. */
  verifyLog(): boolean {
    let prev = '0'.repeat(64);
    for (const o of this.log) {
      if (o.prevHash !== prev) return false;
      const h = sha256(prev + JSON.stringify({ seq: o.seq, kind: o.kind, target: o.target, transform: o.transform, actor: o.actor }));
      if (h !== o.hash) return false;
      prev = o.hash;
    }
    return true;
  }

  /** Deep snapshot of current nodes (for tests and AIR JSON export). */
  snapshot(): AirNode[] {
    return clone(this.all());
  }

  /** Remove everything (new document). Ledger is kept: Layer A is never edited. */
  reset(mode?: Mode) {
    this.nodes.clear();
    this.log = [];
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

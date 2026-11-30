// Layer A: append-only, SHA-256 hash-chained record of exactly what the student
// typed or said, and which input layer delivered it. Nothing ever edits it.

import { sha256 } from './sha256';
import { PolicyError } from './types';

export type InputLayer = 'L1' | 'L2' | 'L3' | 'L4';

export interface LedgerEntry {
  readonly seq: number;
  readonly ts: number;
  readonly layer: InputLayer;
  readonly source: string; // "keyboard text", "in-app speech (Web Speech API)", "demo script"
  readonly kind: 'dictation' | 'command' | 'answer';
  readonly text: string;
  readonly prevHash: string;
  readonly hash: string;
}

export const GENESIS = '0'.repeat(64);

export interface AppendOpts {
  layer?: InputLayer;
  source?: string;
  kind?: LedgerEntry['kind'];
  ts?: number;
}

const ENTRY_KEYS = new Set(['seq', 'ts', 'layer', 'source', 'kind', 'text', 'prevHash', 'hash']);

/** Hash of one entry, chained to the one before it. */
export const entryHash = (prev: string, { seq, ts, layer, source, kind, text }: Omit<LedgerEntry, 'prevHash' | 'hash'>): string =>
  sha256(prev + JSON.stringify({ seq, ts, layer, source, kind, text }));

/** What is wrong with a chain of entries (recomputed from the entries alone), or undefined. */
export function ledgerFault(entries: readonly LedgerEntry[], head?: string): string | undefined {
  let prev = GENESIS;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const { seq } = e;
    const extra = Object.keys(e).find((k) => !ENTRY_KEYS.has(k));
    if (extra) return `entry ${i + 1} has an unknown field "${extra}"`;
    if (seq !== i + 1) return `entry ${i + 1} is numbered ${seq}`;
    if (e.prevHash !== prev) return `entry ${i + 1} does not follow the entry before it`;
    if (entryHash(prev, e) !== e.hash) return `entry ${i + 1} was altered`;
    prev = e.hash;
  }
  return head !== undefined && head !== prev ? 'it does not end at the recorded head' : undefined;
}

export class Ledger {
  private entries: LedgerEntry[] = [];
  #guard?: (text: string, opts: AppendOpts) => void;

  /** Exam lock: called before every append, and throws to refuse it. Set once, never removed. */
  attachGuard(guard: (text: string, opts: AppendOpts) => void) {
    if (this.#guard) throw new PolicyError('policy_forbidden', 'This ledger is already locked to an exam session.');
    this.#guard = guard;
  }

  append(text: string, opts: AppendOpts = {}): LedgerEntry {
    this.#guard?.(text, opts);
    const prevHash = this.entries.length ? this.entries[this.entries.length - 1].hash : GENESIS;
    const body = {
      seq: this.entries.length + 1,
      ts: opts.ts ?? Date.now(),
      layer: opts.layer ?? 'L1',
      source: opts.source ?? 'keyboard text',
      kind: opts.kind ?? 'dictation',
      text,
    };
    const hash = entryHash(prevHash, body);
    const entry: LedgerEntry = Object.freeze({ ...body, prevHash, hash });
    this.entries.push(entry);
    return entry;
  }

  get(seq: number): LedgerEntry | undefined {
    return this.entries[seq - 1];
  }

  all(): readonly LedgerEntry[] {
    return [...this.entries];
  }

  head(): string {
    return this.entries.length ? this.entries[this.entries.length - 1].hash : GENESIS;
  }

  /** Recompute the whole chain; false if any entry was altered. */
  verify(): boolean {
    return ledgerFault(this.entries) === undefined;
  }
}

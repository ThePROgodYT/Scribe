// Layer A: append-only, SHA-256 hash-chained record of exactly what the student
// typed or said, and which input layer delivered it. Nothing ever edits it.

import { sha256 } from './sha256';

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

export class Ledger {
  private entries: LedgerEntry[] = [];

  append(text: string, opts: { layer?: InputLayer; source?: string; kind?: LedgerEntry['kind']; ts?: number } = {}): LedgerEntry {
    const prevHash = this.entries.length ? this.entries[this.entries.length - 1].hash : GENESIS;
    const body = {
      seq: this.entries.length + 1,
      ts: opts.ts ?? Date.now(),
      layer: opts.layer ?? 'L1',
      source: opts.source ?? 'keyboard text',
      kind: opts.kind ?? 'dictation',
      text,
    };
    const hash = sha256(prevHash + JSON.stringify(body));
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
    let prev = GENESIS;
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      const { seq, ts, layer, source, kind, text } = e;
      if (seq !== i + 1 || e.prevHash !== prev) return false;
      if (sha256(prev + JSON.stringify({ seq, ts, layer, source, kind, text })) !== e.hash) return false;
      prev = e.hash;
    }
    return true;
  }
}

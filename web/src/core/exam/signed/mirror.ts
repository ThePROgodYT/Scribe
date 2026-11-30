// The outbox of one question: what was said and changed here, sent to the server in order, one thing at a time.
//
//  - Words first, then the changes that cite them. A retry sends exactly the same request with the same key.
//  - The server's answer must continue its own chain and hold exactly what was sent. If it does not, or it refuses
//    for good, mirroring of this question STOPS: it is "out of step with the signed record". The words stay here.
//  - Words that reach the server after it closed go to its late record, outside the answer.
//  - Words refused here are offered to the late record too, but only while the server is known to be closed.

import { GENESIS, LedgerEntry } from '../../air/ledger';
import type { AirStore } from '../../air/store';
import type { Op } from '../../air/types';
import type { Json, Reply } from './server';
import { checkOps, checkWords, specOf } from './verify';

/** What the mirror asks of the sitting. */
export interface Link {
  /** May something be sent now? */
  ready(): boolean;
  /** Is the server known to be closed for words, with its log still open? */
  serverClosed(): boolean;
  call(path: string, body: Json, idempotencyKey?: string): Promise<Reply>;
  /** No answer, or an answer that is not SCRIBE's. The sitting calls `kick` when the server is back. */
  lost(): void;
  /** The candidate's token was refused. The sitting calls `kick` when there is a new one. */
  tokenRefused(detail: string): void;
  /** The server said it is closed. */
  closedByServer(state: string): void;
  /** Something about this question changed. */
  changed(): void;
  /** Try again after a pause (the server is busy). */
  later(fn: () => void, attempt: number): void;
}

type Item = { k: 'words'; entry: LedgerEntry } | { k: 'ops'; ops: Op[]; key: string };

interface Late {
  body: Json;
  text: string;
  /** the Layer A entry these words are, when they were accepted here */
  seq?: number;
}

/** Client sequence numbers of words refused here start at this, so they never meet a Layer A number. */
const LATE_BASE = 1_000_000_000;
const TOKEN_REASONS = ['token_missing', 'token_expired', 'token_revoked', 'token_stale_policy'];
export const isTokenReason = (reason: string | undefined): boolean => !!reason && TOKEN_REASONS.includes(reason);

export interface MirrorStatus {
  id: string;
  number: string;
  /** why this question is out of step with the signed record, or undefined */
  outOfStep?: string;
  /** words on this device that the server has not confirmed as part of the answer */
  words: string[];
  /** of those, words the server keeps in its late record */
  keptLate: string[];
  /** changes the server has not confirmed */
  changes: number;
  /** words refused here that the server's late record does not hold yet */
  lateWaiting: string[];
  /** words refused here that the server would not keep */
  lateLost: string[];
  /** why nothing is being sent at the moment */
  note?: string;
  /** there is something still to be sent */
  sending: boolean;
}

const wordsBody = (e: LedgerEntry): Json => ({ text: e.text, client_seq: e.seq, input_layer: e.layer, input_source: e.source, kind: e.kind });

export class QuestionMirror {
  #queue: Item[] = [];
  #late: Late[] = [];
  #lateSeq = 0;
  #lateLost: string[] = [];
  #kept = new Set<number>();
  #queuedWords = 0;
  #queuedOps = 0;
  #wordsHead = GENESIS;
  #opsHead = GENESIS;
  #words = 0; // confirmed
  #ops = 0; // confirmed
  #outOfStep?: string;
  #busy = false;
  #lateBusy = false;
  #lateWaiters: (() => void)[] = [];
  #attempt = 0;
  #note?: string;
  #waiting = false;
  #nonce: string;

  constructor(readonly id: string, public number: string, readonly documentId: string, private readonly storeOf: () => AirStore, private readonly link: Link, nonce: string) {
    this.#nonce = nonce;
  }

  private get store(): AirStore {
    return this.storeOf();
  }

  // ---------------------------------------------------------------- reading
  get outOfStep(): string | undefined {
    return this.#outOfStep;
  }
  /** The heads the server has confirmed. */
  heads() {
    return { id: this.id, ledgerCount: this.#words, ledgerHead: this.#wordsHead, opCount: this.#ops, opHead: this.#opsHead };
  }
  status(): MirrorStatus {
    const rest = this.store.ledger.all().slice(this.#words);
    return {
      id: this.id, number: this.number, outOfStep: this.#outOfStep,
      words: rest.map((e) => e.text), keptLate: rest.filter((e) => this.#kept.has(e.seq)).map((e) => e.text),
      changes: this.store.headSeq() - this.#ops,
      lateWaiting: this.#late.filter((l) => l.seq === undefined).map((l) => l.text), lateLost: [...this.#lateLost],
      sending: this.#queue.length > 0, note: this.#note,
    };
  }

  // ---------------------------------------------------------------- filling
  /** Queues what the store holds and the queue does not. Words go before changes, so citations resolve. */
  collect(): void {
    if (this.#outOfStep) return;
    for (const entry of this.store.ledger.all().slice(this.#queuedWords)) {
      this.#queue.push({ k: 'words', entry });
      this.#queuedWords = entry.seq;
    }
    for (const op of this.store.ops().slice(this.#queuedOps)) {
      const last = this.#queue[this.#queue.length - 1];
      if (last?.k === 'ops' && last.ops[0].group === op.group) last.ops.push(op);
      else this.#queue.push({ k: 'ops', ops: [op], key: `${this.#nonce}-${op.seq}` });
      this.#queuedOps = op.seq;
    }
    this.kick();
  }

  /** Words refused here: they are never part of the answer, and they are offered to the server's late record. */
  addLate(text: string, layer: string, source: string, channel: string): void {
    this.#late.push({ text, body: { text, client_seq: LATE_BASE + ++this.#lateSeq, input_layer: layer, input_source: source, kind: channel } });
    this.kick();
  }

  // ---------------------------------------------------------------- sending
  kick(): void {
    if (this.#waiting) return;
    void this.#pump();
    void this.#pumpLate();
  }

  /** Stops mirroring. Nothing already said is thrown away: it stays in the store, and is reported as not signed. */
  stop(why: string): void {
    if (this.#outOfStep) return;
    this.#outOfStep = why;
    this.#queue = [];
    this.link.changed();
  }

  #wait(detail: string): void {
    this.#waiting = true;
    this.#note = `the server cannot take it now (${detail}) and will be asked again.`;
    this.link.later(() => {
      this.#waiting = false;
      this.kick();
    }, ++this.#attempt);
    this.link.changed();
  }

  async #pump(): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    try {
      while (this.#queue.length && !this.#outOfStep && this.link.ready()) {
        if (!(await this.#send(this.#queue[0]))) return;
      }
    } finally {
      this.#busy = false;
    }
  }

  /** One thing. true: go on with the next. */
  async #send(item: Item): Promise<boolean> {
    const r = item.k === 'words'
      ? await this.link.call(`/documents/${this.documentId}/utterances`, wordsBody(item.entry))
      : await this.link.call(`/documents/${this.documentId}/ops`, { base_seq: item.ops[0].seq - 1, ops: item.ops.map(specOf) }, item.key);
    if (this.#outOfStep || this.#queue[0] !== item) return false; // stopped while waiting
    switch (r.k) {
      case 'network':
      case 'odd':
        this.link.lost();
        return false;
      case 'busy':
        this.#wait(r.detail);
        return false;
      case 'refused':
        this.#refused(item, r);
        return false;
      case 'ok': {
        this.#attempt = 0;
        this.#note = undefined;
        const c = item.k === 'words' ? checkWords(r.body, item.entry, this.#wordsHead) : checkOps(r.body, item.ops, this.#opsHead);
        if ('fault' in c) {
          this.stop(`${cap(c.fault)}. What the server holds for this question is not what was written here.`);
          return false;
        }
        if (item.k === 'words') {
          this.#words = item.entry.seq;
          this.#wordsHead = c.hash;
        } else {
          this.#ops = item.ops[item.ops.length - 1].seq;
          this.#opsHead = c.hash;
        }
        this.#queue.shift();
        this.link.changed();
        return true;
      }
    }
  }

  #refused(item: Item, r: Extract<Reply, { k: 'refused' }>): void {
    if (r.code === 'policy_forbidden' && isTokenReason(r.reason)) {
      this.link.tokenRefused(r.detail);
      return;
    }
    if (r.code === 'session_closed') {
      // Too late for the answer. The words still go to the server, in order, for its late record.
      const state = typeof r.body.state === 'string' ? r.body.state : 'closed';
      const words = this.#queue.filter((i) => i.k === 'words');
      const keptFirst = item.k === 'words' && r.body.words_kept === true;
      for (const w of words) {
        if (w === item && keptFirst) this.#kept.add(w.entry.seq);
        else if (state !== 'signed_off') this.#late.push({ text: w.entry.text, seq: w.entry.seq, body: wordsBody(w.entry) });
      }
      this.stop(item.k === 'words'
        ? `These words reached the server after it had closed input, so they are not part of the signed answer${keptFirst ? ' (the server keeps them in its late record)' : ''}.`
        : 'A change reached the server after it had closed input, so it is not part of the signed answer.');
      this.link.closedByServer(state);
      void this.#pumpLate();
      return;
    }
    if (r.code === 'stale_base') this.stop(`The server’s copy of this question is at version ${String(r.body.head_seq)}, not at ${item.k === 'ops' ? item.ops[0].seq - 1 : this.#ops} as it should be.`);
    else this.stop(`The server refused ${item.k === 'words' ? 'the words' : 'a change'}: ${r.detail}`);
  }

  /** The late record: sent only while the server is known to be closed, or the words would become part of the answer. */
  async #pumpLate(): Promise<void> {
    if (this.#lateBusy) return;
    this.#lateBusy = true;
    try {
      while (this.#late.length && this.link.ready() && this.link.serverClosed()) {
        const item = this.#late[0];
        const r = await this.link.call(`/documents/${this.documentId}/utterances`, item.body);
        if (r.k === 'network' || r.k === 'odd') return this.link.lost();
        if (r.k === 'busy') return this.#wait(r.detail);
        if (r.k === 'refused' && isTokenReason(r.reason)) return this.link.tokenRefused(r.detail);
        this.#late.shift();
        if (r.k === 'refused' && r.code === 'session_closed' && r.body.words_kept === true) {
          if (item.seq !== undefined) this.#kept.add(item.seq);
        } else if (r.k === 'ok') {
          this.stop(`The server took words as part of the answer that were refused here: “${item.text}”.`);
        } else if (item.seq === undefined) this.#lateLost.push(item.text);
        this.link.changed();
      }
    } finally {
      this.#lateBusy = false; // in the same step as the last look at the queue, so nothing is left behind
      for (const f of this.#lateWaiters.splice(0)) f();
    }
  }

  /** Waits until no late words are on their way. */
  async lateIdle(): Promise<void> {
    if (this.#lateBusy) await new Promise<void>((r) => this.#lateWaiters.push(r));
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

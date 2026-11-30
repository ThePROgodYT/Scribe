// The SCRIBE engine: input routing (dictation vs command), Speak-to-Edit
// command compiler (blueprint §4.5, §8), clarification answers, read-back.
// Everything here works offline; nothing calls a network service. (A Result may carry words the student agreed to
// send to Claude, in practice mode: see reading.ts. The page sends them, or does not.)

import { AirStore, ChangeSummary } from './air/store';
import { AirNode, Mode, OpSpec, PolicyError } from './air/types';
import { can, requireCap } from './air/policy';
import { InputLayer, LedgerEntry } from './air/ledger';
import { StoreLock } from './air/lock';
import { MathNode, stripIds } from './math/ast';
import { parseMath, ParseError } from './math/parser';
import { equivalent, factorOut } from './math/cas';
import { speak, SpeechLevel, toPlain } from './math/print';
import { GroundingRule } from './air/grounding';
import { canonical } from './air/canonical';
import { MAX_WORDS, Reading, ReadingOutcome, ReadingRequest, distinctReadings, parseAskClaude, readingChoice } from './reading';
import { answerIndex, applyPartEdit, choiceNumber, entryBody, isChoiceAnswer, isNo, isYes, normaliseCommand, ordinalWord, parsePartEdit, parsePartRef, parseRef, parseUndo, partChoice, PartRef, pickPart, stripPrefix } from './edit';

export type Politeness = 'polite' | 'assertive';

export interface Result {
  ok: boolean;
  say: string; // what is spoken / announced
  politeness: Politeness;
  kind: 'dictation' | 'command' | 'answer' | 'confirm' | 'error' | 'question';
  change?: ChangeSummary;
  code?: string; // RFC 9457-style problem code on errors
  lang?: string; // BCP 47 language for read-back (e.g. 'ta-IN'); default is the TTS setting
  askClaude?: ReadingRequest; // practice only, and only after a yes: the page sends these words
}

/** A subject module plugs its compiler, validator and read-back into the engine. */
export interface SubjectModule {
  id: string;
  compile: (text: string, entry: import('./air/ledger').LedgerEntry, store: AirStore) => OpSpec[];
  validatorPrefix: string[];
  validator: import('./air/store').Validator;
  describe: (node: AirNode, level: SpeechLevel, store: AirStore) => string;
  /** read/replace the main maths expression of a node, if it has one */
  getExpr?: (node: AirNode) => MathNode | undefined;
  setExpr?: (node: AirNode, expr: MathNode) => unknown; // returns new payload
  /** subject-specific commands; return undefined if not handled */
  command?: (text: string, engine: Engine) => Result | undefined;
  summary?: (store: AirStore) => string;
  /** exam modes: how each node type is recomputed from the ledger (no rule: refused) */
  grounding?: Record<string, GroundingRule>;
  /** ops that recompile the document under a newly selected mode's rules */
  onModeChange?: (store: AirStore) => OpSpec[];
  /** subject-specific read-back after a dictation was applied; return undefined for the default */
  afterDictation?: (change: ChangeSummary, engine: Engine) => Result | undefined;
  /** what changed between two versions of the document, in words, and the nodes those words speak for. No verdicts. */
  diff?: (before: AirNode[], after: AirNode[]) => { say: string; covers: string[] };
  /** "ask Claude to read this": the unread words of a node, and the ops that use a reading the student picked */
  reading?: {
    words: (node: AirNode) => string | undefined;
    ops: (node: AirNode, reading: Reading, by: { answer: LedgerEntry; index: number; of: number; model?: string }, store: AirStore) => OpSpec[];
  };
}

/** The document a reading belongs to. Any change to it, or to the mode, makes the reading stale. */
interface ReadingFor {
  node: string;
  words: string;
  version: number;
  subject?: SubjectModule;
}

interface PendingConfirm {
  say: string;
  run: () => Result;
  head?: number;
  /** what the question is about, when it is not a delete */
  claude?: { node: string };
}

const VERDICT_WORD: Record<string, string> = {
  verified: 'Verified',
  consistent: 'Consistent',
  unchecked: 'Not checked',
  conflict: 'Conflict',
  invalid: 'Invalid',
};

/** Commands that only read, so they stay available when an exam's input is closed. */
export const isReadOnlyCommand = (t: string): boolean => /^(read( .*)?|what (has )?changed|(go|jump|move|take me) to .*|go into .*|(next|previous)( .*)?|where am i|status|what['’]?s left to review|what is left to review|review)$/i.test(normaliseCommand(t));

export class Engine {
  store = new AirStore('practice');
  /** a delete, or words for Claude, that wait for a spoken "yes"; any other input cancels it */
  pendingConfirm?: PendingConfirm;
  /** the words the page was told to send to Claude, until the answer arrives or is no longer wanted */
  private inFlight?: ReadingFor & ReadingRequest;
  /** the readings that came back, until one is picked, all are turned down, or the document changes */
  private offered?: ReadingFor & { readings: Reading[]; say: string; model?: string };
  private readingCount = 0;
  /** where the page sends the words, as said to the student */
  readingService = 'the SCRIBE service on this computer';
  /** "which one do you mean?": what an answer does, or undefined when the input is not an answer to it */
  private pendingChoice?: (body: string) => ((answer: LedgerEntry) => Result) | undefined;
  /** the document before and after the last change, for "read what changed" */
  private lastDiff?: { before: AirNode[]; after: AirNode[]; change: ChangeSummary };
  private subject?: SubjectModule;

  setSubject(m: SubjectModule) {
    this.store.requireUnlocked('Changing the subject');
    if (m !== this.subject) this.dropReading();
    this.subject = m;
    this.dropPending();
    for (const p of m.validatorPrefix) this.store.registerValidator(p, m.validator);
    for (const [type, rule] of Object.entries(m.grounding ?? {})) this.store.registerGrounding(type, rule);
  }

  /** Lock this engine to an exam session (air/lock.ts). The store and subject can no longer be swapped. */
  lock(lock: StoreLock) {
    this.store.attachLock(lock);
    for (const k of ['store', 'subject'] as const) Object.defineProperty(this, k, { value: this[k], writable: false, configurable: false, enumerable: true });
  }

  /** Runs a user action, or refuses it (keeping the words) when an exam's input is closed. */
  private guarded(text: string, meta: { channel: 'dictation' | 'command' | 'answer'; layer?: InputLayer; source?: string }, run: () => Result): Result {
    const why = this.store.closedReason();
    if (!why) return this.store.admit(() => this.tracked(run));
    this.store.refuseWords({ text, ...meta });
    return {
      ok: false,
      say: `${why} Your words were kept in the session record as a refused attempt. They are not part of your answer.`,
      politeness: 'assertive',
      kind: 'error',
      code: 'session_closed',
    };
  }

  /** Remembers what a user action changed, so that it can be read back. */
  private tracked(run: () => Result): Result {
    const before = this.store.all();
    const head = this.store.headSeq();
    let r = run();
    // the document moved on under the readings: they are not kept, and that is said
    if (this.offered && !this.stillFor(this.offered)) r = { ...r, say: `${r.say} ${this.dropReading()}` };
    if (this.store.headSeq() !== head && this.store.lastChange) this.lastDiff = { before, after: this.store.all(), change: this.store.lastChange };
    if (this.pendingConfirm && this.pendingConfirm.head === undefined) this.pendingConfirm.head = this.store.headSeq();
    return r;
  }

  /** Forget what SCRIBE was asking. Returns the words that say so, or nothing. */
  dropPending(): string {
    const asked = this.pendingConfirm;
    this.pendingConfirm = undefined;
    this.pendingChoice = undefined;
    return !asked ? '' : asked.claude ? 'Nothing was sent to Claude. ' : 'Delete cancelled. ';
  }

  // ------------------------------------------------------------------ readings by Claude (practice mode only)
  /** The document, the mode and the subject are exactly what they were when the words were read out. */
  private stillFor(r: ReadingFor): boolean {
    return can(this.mode, 'content_proposals') && !this.store.locked && this.store.version === r.version && this.subject === r.subject && this.unreadWords(r.node) === r.words;
  }

  private unreadWords(id: string): string | undefined {
    const n = this.store.get(id);
    return n && this.subject?.reading?.words(n);
  }

  /** Could Claude be asked about this object, here and now? Asks nothing. */
  canAskClaude(node: AirNode): boolean {
    return can(this.mode, 'content_proposals') && !this.store.locked && this.unreadWords(node.id) !== undefined;
  }

  /** What the page shows about readings: a question before sending, a wait, or the readings to pick from. */
  get reading(): { node: string; state: 'confirm' | 'waiting' } | { node: string; state: 'choose'; readings: Reading[]; model?: string } | undefined {
    const c = this.pendingConfirm;
    if (c?.claude && c.head === this.store.headSeq() && can(this.mode, 'content_proposals')) return { node: c.claude.node, state: 'confirm' };
    if (this.inFlight) return this.stillFor(this.inFlight) ? { node: this.inFlight.node, state: 'waiting' } : undefined;
    const o = this.offered;
    return o && this.stillFor(o) ? { node: o.node, state: 'choose', readings: o.readings, model: o.model } : undefined;
  }

  /** The request the page should still be waiting for. */
  get readingInFlight(): number | undefined {
    return this.inFlight?.id;
  }

  /** Forget a request and any readings. Returns the words that say so, or nothing. */
  dropReading(): string {
    const said = this.inFlight ? 'What Claude reads is no longer wanted and will be thrown away.' : this.offered ? 'Claude’s readings were put away.' : '';
    this.inFlight = undefined;
    this.offered = undefined;
    return said;
  }

  private askClaude(ref: string): Result {
    if (this.store.locked) this.store.requireUnlocked('Asking Claude to read your words');
    requireCap(this.mode, 'content_proposals', 'Asking Claude to read your words');
    const no = (say: string): Result => ({ ok: false, say, politeness: 'polite', kind: 'error' });
    const reader = this.subject?.reading;
    if (!reader) return no('Claude can only be asked to read maths, in the maths demo.');
    if (this.inFlight && !this.stillFor(this.inFlight)) this.inFlight = undefined; // its answer would be thrown away
    if (this.inFlight) return no('Claude is already reading something. Say cancel to stop waiting.');
    const q = this.pendingQuestionNode();
    if (q) return no(`Answer the open question about ${this.handleOf(q)} first.`);
    const unread = this.store.all().filter((n) => reader.words(n) !== undefined);
    if (!unread.length) return no('There are no unread words here. Claude is only asked about words SCRIBE kept as typed.');
    return this.withNode(ref, (node) => {
      const words = reader.words(node);
      const name = this.handleOf(node);
      if (words === undefined) return no(`SCRIBE read ${name} itself. Claude is only asked about words kept as typed: ${listWords(unread.slice(0, 6).map((n) => this.handleOf(n)), 'or')}.`);
      if (words.length > MAX_WORDS) return no(`${cap(name)} is longer than ${MAX_WORDS} characters, so it was not sent.`);
      this.offered = undefined;
      const at: ReadingFor = { node: node.id, words, version: this.store.version, subject: this.subject };
      const say = `This sends the words “${words}” to ${this.readingService}, and from there over the internet to Anthropic, whose AI, Claude, suggests how to read them. Nothing else you wrote is sent. Say yes to send, or no.`;
      this.pendingConfirm = {
        say,
        claude: { node: node.id },
        run: () => {
          requireCap(this.mode, 'content_proposals', 'Asking Claude to read your words');
          if (!this.stillFor(at)) return this.staleReading('nothing was sent');
          this.inFlight = { ...at, id: ++this.readingCount, text: words };
          return { ok: true, say: 'Asking Claude. Your words stay as typed while it reads. Say cancel to stop waiting.', politeness: 'polite', kind: 'command', askClaude: { id: this.inFlight.id, text: words } };
        },
      };
      return { ok: true, say, politeness: 'assertive', kind: 'confirm' };
    });
  }

  private staleReading(so: string): Result {
    return { ok: false, say: `The document or the mode changed since you asked, so ${so}. Ask again if you still want it.`, politeness: 'assertive', kind: 'error', code: 'stale_base' };
  }

  /** The answer to a request. Nothing in it changes the document; undefined when it is no longer waited for. */
  finishReading(id: number, out: ReadingOutcome): Result | undefined {
    const asked = this.inFlight;
    if (asked?.id !== id) return undefined;
    this.inFlight = undefined;
    if (!this.stillFor(asked)) return this.staleReading('what Claude read was thrown away and nothing was changed');
    const kept = 'Your words are kept as typed.';
    if (!out.ok) return { ok: false, say: `${out.message} ${kept}`, politeness: 'assertive', kind: 'error' };
    const { readings, invalid, same } = distinctReadings(out.candidates);
    if (!readings.length) return { ok: false, say: `Claude gave no reading that SCRIBE can use. ${kept}`, politeness: 'assertive', kind: 'error', code: 'unparseable' };
    const bad = invalid + (Number.isInteger(out.dropped) && out.dropped! > 0 ? Math.min(out.dropped!, 99) : 0);
    const left = `${bad ? ` ${bad} more did not pass SCRIBE’s checks.` : ''}${same ? ` ${same} more meant the same.` : ''}`;
    const list = readings.map((r, i) => `${cap(ordinalWord(i + 1))}: ${r.label}.`).join(' ');
    const how = readings.length > 1 ? `Say ${listWords(readings.map((_, i) => ordinalWord(i + 1)), 'or')} to use one, or none` : 'Say first to use it, or none';
    const say = `Claude, an AI, suggests ${readings.length === 1 ? 'one reading' : `${readings.length} readings`} of “${asked.words}”. ${list}${left} ${how} to keep your words as typed. Nothing was changed.`;
    this.offered = { node: asked.node, words: asked.words, version: asked.version, subject: asked.subject, readings, say, model: out.model };
    return { ok: true, say, politeness: 'assertive', kind: 'question' };
  }

  /** The student's whole input, as an answer to the readings on offer. */
  private answerReading(body: string, answered: () => LedgerEntry): Result | undefined {
    const o = this.offered;
    const k = o && this.stillFor(o) ? readingChoice(body) : undefined;
    if (!o || k === undefined) return undefined;
    const answer = answered();
    if (k < 0 || k > o.readings.length) return { ok: false, say: `There ${o.readings.length === 1 ? 'is only one reading' : `are only ${o.readings.length} readings`}. ${o.say}`, politeness: 'assertive', kind: 'question', code: 'ambiguous_reference' };
    this.offered = undefined;
    if (k === 0) return { ok: true, say: 'Okay. None was used. Your words are kept as typed.', politeness: 'polite', kind: 'answer' };
    try {
      requireCap(this.mode, 'content_proposals', 'Using an AI reading');
      const specs = this.subject!.reading!.ops(this.store.get(o.node)!, o.readings[k - 1], { answer, index: k, of: o.readings.length, model: o.model }, this.store);
      const change = this.store.apply(specs, 'use an AI reading');
      const made = this.store.get(change.nodes[0])!;
      return { ok: true, say: `${this.describe(made)} Say undo to go back to your words as typed.`, politeness: 'polite', kind: 'answer', change };
    } catch (e) {
      return this.fail(e);
    }
  }

  get mode(): Mode {
    return this.store.mode;
  }

  setMode(mode: Mode): Result {
    const changed = mode !== this.store.mode;
    const touched = this.store.lastTouched;
    let dropped = '';
    try {
      this.store.setMode(mode);
    } catch (e) {
      if (!(e instanceof PolicyError)) throw e;
      return this.fail(e);
    }
    if (changed) {
      const specs = this.subject?.onModeChange?.(this.store) ?? [];
      // best effort: whatever cannot be recompiled stays withheld (store.withheld)
      if (specs.length) {
        try {
          this.store.apply(specs, 'recompile for mode', { skipUndo: true });
        } catch (e) {
          if (!(e instanceof PolicyError)) throw e;
        }
      }
      // what was asked, or read back, under one mode's rules is not carried into another's
      this.dropPending();
      dropped = this.dropReading();
      this.store.lastChange = undefined;
      this.store.lastTouched = touched && this.store.get(touched) ? touched : undefined;
    }
    const say =
      mode === 'practice'
        ? 'Practice mode. Checking and questions are on.'
        : `${mode === 'scribe' ? 'Scribe' : 'Assessment'} mode. Notation checks only. No feedback, no tutoring, nothing is submitted automatically.`;
    return { ok: true, say: dropped ? `${say} ${dropped}` : say, politeness: dropped ? 'assertive' : 'polite', kind: 'command' };
  }

  // ------------------------------------------------------------------ input routing
  /** Route one chunk of text. `asCommand` = the Dictate/Command toggle. */
  handle(text: string, opts: { asCommand?: boolean; layer?: InputLayer; source?: string } = {}): Result {
    if (!text.trim()) return { ok: false, say: 'Nothing to add.', politeness: 'polite', kind: 'error' };
    const { prefixed, body } = stripPrefix(text);
    const isCommand = !!opts.asCommand || prefixed;
    if (isCommand && isReadOnlyCommand(body) && this.store.closedReason()) return this.commandNow(body);
    return this.guarded(text, { channel: isCommand ? 'command' : 'dictation', layer: opts.layer, source: opts.source }, () => this.route(text, body, isCommand, opts));
  }

  /** `text` is the input exactly as received, and is what Layer A keeps; `body` is what it says. */
  private route(text: string, body: string, isCommand: boolean, opts: { layer?: InputLayer; source?: string }): Result {
    const pendingQ = this.pendingQuestionNode();
    const answered = () => this.store.ledger.append(text, { kind: 'answer', layer: opts.layer, source: opts.source });
    const { pendingConfirm, pendingChoice } = this;

    // Only the whole input is an answer: words that merely begin with "yes", "no" or "first" are the student's own.
    if (pendingConfirm && (isYes(body) || isNo(body))) {
      answered();
      this.dropPending();
      const { claude } = pendingConfirm;
      if (isNo(body)) return { ok: true, say: claude ? 'Okay. Nothing was sent to Claude.' : 'Cancelled. Nothing was deleted.', politeness: 'polite', kind: 'command' };
      if (pendingConfirm.head !== undefined && pendingConfirm.head !== this.store.headSeq()) {
        if (claude) return this.staleReading('nothing was sent');
        return { ok: false, say: 'The document changed since you were asked, so nothing was deleted. Say the command again.', politeness: 'assertive', kind: 'error', code: 'stale_base' };
      }
      try {
        return pendingConfirm.run();
      } catch (e) {
        return this.fail(e);
      }
    }
    if (pendingChoice) {
      const go = pendingChoice(body);
      if (go || isNo(body)) {
        const entry = answered();
        this.dropPending();
        if (!go) return { ok: true, say: 'Okay. Nothing was changed.', politeness: 'polite', kind: 'command' };
        try {
          return go(entry);
        } catch (e) {
          return this.fail(e);
        }
      }
    }
    const note = this.dropPending();
    const picked = this.answerReading(body, answered);
    if (picked) return note ? { ...picked, say: note + picked.say } : picked;
    if (this.inFlight && isNo(body)) {
      answered();
      this.dropReading();
      return { ok: true, say: `${note}Okay. Claude’s answer will be thrown away if it comes. The words had already been sent.`, politeness: 'polite', kind: 'command' };
    }
    const r = this.routeOn(text, body, isCommand, pendingQ, opts);
    return note ? { ...r, say: note + r.say } : r;
  }

  private routeOn(text: string, body: string, isCommand: boolean, pendingQ: AirNode | undefined, opts: { layer?: InputLayer; source?: string }): Result {
    if (pendingQ && isChoiceAnswer(body)) {
      const entry = this.store.ledger.append(text, { kind: 'answer', layer: opts.layer, source: opts.source });
      return this.answer(pendingQ, entryBody(entry), entry.seq);
    }
    if (isCommand) {
      const entry = this.store.ledger.append(text, { kind: 'command', layer: opts.layer, source: opts.source });
      if (body) return this.command(entryBody(entry));
      return { ok: false, say: 'I heard “Scribe” and no command. Say, for example, “Scribe, where am I”.', politeness: 'polite', kind: 'error', code: 'unparseable' };
    }
    return this.dictate(text, opts.layer, opts.source);
  }

  dictate(text: string, layer: InputLayer = 'L1', source = 'keyboard text'): Result {
    return this.guarded(text, { channel: 'dictation', layer, source }, () => this.dictateNow(text, layer, source));
  }

  private dictateNow(text: string, layer: InputLayer, source: string): Result {
    if (!this.subject) return { ok: false, say: 'Choose a demo first.', politeness: 'polite', kind: 'error' };
    const entry = this.store.ledger.append(text, { kind: 'dictation', layer, source });
    try {
      const specs = this.subject.compile(text, entry, this.store);
      if (!specs.length) return { ok: true, say: 'Saved to the transcript. Nothing new to format.', politeness: 'polite', kind: 'dictation' };
      const change = this.store.apply(specs, 'dictation');
      const custom = this.subject.afterDictation?.(change, this);
      if (custom) return custom;
      const q = this.pendingQuestionNode();
      if (q) {
        const question = q.validation.checks.find((c) => c.question)?.question ?? 'Which did you mean?';
        // words dictated while a question is open are saved, not taken for its answer
        const say = change.nodes.includes(q.id) ? question : `${this.savedSummary(change)} Still waiting for your answer about ${this.handleOf(q)}: ${question}`;
        return { ok: true, say, politeness: 'assertive', kind: 'question', change };
      }
      return { ok: true, say: this.savedSummary(change), politeness: 'polite', kind: 'dictation', change };
    } catch (e) {
      return this.fail(e);
    }
  }

  private savedSummary(change: ChangeSummary): string {
    const nodes = change.nodes.map((id) => this.store.get(id)!).filter(Boolean);
    const counts: Record<string, number> = {};
    for (const n of nodes) counts[n.validation.status] = (counts[n.validation.status] ?? 0) + 1;
    const review = this.reviewQueue().length;
    const parts = Object.entries(counts).map(([k, v]) => `${v} ${VERDICT_WORD[k].toLowerCase()}`);
    const extra = this.subject?.summary?.(this.store);
    return `Saved. ${nodes.length} object${nodes.length === 1 ? '' : 's'}: ${parts.join(', ')}.${review ? ` ${review} item${review === 1 ? '' : 's'} to review.` : ''}${extra ? ` ${extra}` : ''}`;
  }

  fail(e: unknown): Result {
    if (e instanceof PolicyError) return { ok: false, say: e.message, politeness: 'assertive', kind: 'error', code: e.code };
    if (e instanceof ParseError) return { ok: false, say: `I couldn't read that: ${e.message}.`, politeness: 'assertive', kind: 'error', code: 'unparseable' };
    return { ok: false, say: (e as Error).message ?? 'Something went wrong.', politeness: 'assertive', kind: 'error' };
  }

  // ------------------------------------------------------------------ queries
  pendingQuestionNode(): AirNode | undefined {
    return this.store.all().find((n) => n.validation.checks.some((c) => c.question && c.checker.startsWith('ambiguity')));
  }

  reviewQueue(): AirNode[] {
    return this.store.all().filter((n) => n.amber || n.validation.status === 'conflict' || n.validation.checks.some((c) => c.question));
  }

  /** Resolve "step 3", "the final answer", "it", "equation 1", "the problem". */
  resolve(ref: string | undefined): AirNode | undefined {
    const found = this.find(ref);
    return found.length === 1 ? found[0] : undefined;
  }

  /** Every object a reference could mean. "It" is the last touched object, or nothing: it is never guessed. */
  find(ref: string | undefined): AirNode[] {
    const r = parseRef(ref);
    if (!r) {
      const n = this.store.lastTouched ? this.store.get(this.store.lastTouched) : undefined;
      return n ? [n] : [];
    }
    const all = this.store.all();
    let hits = all.filter((n) => r.names.some((x) => n.spoken_names.includes(x)));
    if (!hits.length && r.nth === undefined) {
      // "the first X" may itself be a name
      const whole = (ref ?? '').toLowerCase().trim();
      hits = all.filter((n) => n.spoken_names.includes(whole));
    }
    if (r.nth !== undefined) return hits[r.nth - 1] ? [hits[r.nth - 1]] : hits;
    // the steps of one derivation may each have been "the final answer" when they were said: the last one is
    if (hits.length > 1 && r.names.includes('the final answer') && hits.every((n) => JSON.stringify(n.derived_from) === JSON.stringify(hits[0].derived_from))) return hits.slice(-1);
    return hits;
  }

  /** A name that picks out one object: "step 4", or "the second unread text". */
  handleOf(n: AirNode): string {
    const name = n.spoken_names[0] ?? n.type;
    const same = this.store.all().filter((x) => x.spoken_names.includes(name));
    return same.length > 1 ? `the ${ordinalWord(same.findIndex((x) => x.id === n.id) + 1)} ${name.replace(/^the /, '')}` : name;
  }

  /** The object an answer to "which one do you mean?" names, or undefined when it is not such an answer. */
  private chosen(nodes: AirNode[], body: string): AirNode | undefined {
    const words = normaliseCommand(body);
    const named = this.find(words).filter((n) => parseRef(words) && nodes.some((x) => x.id === n.id));
    if (named.length === 1) return named[0];
    const k = choiceNumber(body);
    return k === undefined ? undefined : nodes[k - 1];
  }

  private offer(nodes: AirNode[], run: (node: AirNode) => Result) {
    this.pendingChoice = (body) => {
      const node = this.chosen(nodes, body);
      return node && (() => run(this.store.get(node.id) ?? node));
    };
  }

  /** An unclear reference: ask, with candidates, in the assertive live region. Nothing is guessed. */
  private ask(ref: string | undefined, hits: AirNode[], run?: (node: AirNode) => Result): Result {
    const all = this.store.all();
    const err = (say: string): Result => ({ ok: false, say, politeness: 'assertive', kind: 'error', code: 'ambiguous_reference' });
    if (!all.length) return err('The document is empty, so there is nothing to refer to.');
    if (hits.length > 1) {
      if (run) this.offer(hits, run);
      const list = hits.slice(0, 6).map((n, i) => `${ordinalWord(i + 1)}, ${this.handleOf(n)}: ${this.describe(n, 'structural', false)}`);
      return err(`“${ref}” could mean ${hits.length} objects. Which do you mean? ${list.join(' ')} Say, for example, “${this.handleOf(hits[0])}”.`);
    }
    const top = all.filter((n) => n.parent === null);
    const names = `${listWords(top.slice(0, 10).map((n) => this.handleOf(n)), 'or')}${top.length > 10 ? `, or one of ${top.length - 10} more` : ''}`;
    if (!parseRef(ref)) {
      if (run) this.offer(top, run);
      return err(`“${ref?.trim() || 'It'}” does not refer to anything now. Which do you mean: ${names}?`);
    }
    return err(`I can't find ${ref}. Which do you mean: ${names}? Say the command again with that name.`);
  }

  /** Run something on the one object a reference means, or ask. */
  private withNode(ref: string | undefined, run: (node: AirNode) => Result): Result {
    const hits = this.find(ref);
    return hits.length === 1 ? run(hits[0]) : this.ask(ref, hits, run);
  }

  describe(node: AirNode, level: SpeechLevel = 'brief', withVerdict = true): string {
    if (this.store.withheld(node.id)) return `${cap(node.spoken_names[0] ?? 'This object')} is withheld in ${this.mode} mode, because it does not map to your own words.`;
    const base = this.subject?.describe(node, level, this.store) ?? node.type;
    if (!withVerdict) return base;
    const v = node.validation;
    const conflict = v.checks.find((c) => c.verdict === 'conflict');
    if (conflict) return `${base} Conflict: ${conflict.detail}`;
    return `${base} ${VERDICT_WORD[v.status]}.`;
  }

  // ------------------------------------------------------------------ answers to clarification
  /** `text` is what ledger entry `seq` says; the whole entry is cited. */
  answer(node: AirNode, text: string, seq: number): Result {
    return this.guarded(text, { channel: 'answer' }, () => this.answerNow(node, text, seq));
  }

  private answerNow(node: AirNode, text: string, seq: number): Result {
    const p = node.payload as { pending?: { readings: { ast: MathNode; label: string }[] } };
    if (!p.pending) return { ok: false, say: 'There is no open question.', politeness: 'polite', kind: 'error' };
    const chosen = p.pending.readings[answerIndex(text)];
    const next = { ...(node.payload as object), expr: chosen.ast, pending: undefined };
    // the answer itself becomes a source of this node (grounding), via an op
    const source = { ...node.source, utterances: [...node.source.utterances, { id: seq, span: [0, (this.store.ledger.get(seq)?.text ?? text).length] as [number, number] }] };
    const change = this.store.apply(
      [
        { kind: 'replace_subtree', target: node.id, after: next, transform: 'T0', actor: 'student', label: `clarified: ${chosen.label}` },
        { kind: 'set_attr', target: node.id, attr: 'source', after: source, transform: 'T0', actor: 'student', label: 'record answer as source' },
      ],
      `clarified: ${chosen.label}`,
    );
    const n = this.store.get(node.id)!;
    const next1 = this.pendingQuestionNode(); // another question may still be open
    const more = next1 ? ` Next question, about ${this.handleOf(next1)}: ${next1.validation.checks.find((c) => c.question)!.question}` : '';
    return { ok: true, say: `Got it: ${chosen.label}. ${this.describe(n)}${this.refreshedText(change)}${more}`, politeness: more ? 'assertive' : 'polite', kind: more ? 'question' : 'answer', change };
  }

  /** A voice edit makes the command itself a source of the node, so the edit can be replayed. */
  private citeCommand(node: AirNode, entries: LedgerEntry[]): OpSpec {
    const source = { ...node.source, utterances: [...node.source.utterances, ...entries.map((e) => ({ id: e.seq, span: [0, e.text.length] as [number, number] }))] };
    return { kind: 'set_attr', target: node.id, attr: 'source', after: source, transform: 'T0', actor: 'student', label: 'record command as source' };
  }

  // ------------------------------------------------------------------ commands
  /** `text` must be what the last ledger entry says (handle() appends it, as received). */
  command(text: string): Result {
    if (isReadOnlyCommand(text) && this.store.closedReason()) return this.commandNow(text);
    return this.guarded(text, { channel: 'command' }, () => this.commandNow(text));
  }

  private commandNow(text: string): Result {
    const r = this.commandRun(text);
    // a question about what was meant is always heard at once
    return r.code === 'ambiguous_reference' ? { ...r, politeness: 'assertive' } : r;
  }

  /** "undo the last three" and "redo", done; or the answer that says why not; or undefined for any other command. */
  undoStep(t: string): { redo: boolean; label: string; change: ChangeSummary } | Result | undefined {
    const u = parseUndo(t);
    if (!u) return undefined;
    const word = u.redo ? 'redo' : 'undo';
    const no = (say: string, code?: string): Result => ({ ok: false, say, politeness: 'polite', kind: 'error', code });
    if (Number.isNaN(u.count)) return no(`I did not understand how many changes to ${word} in “${t}”, so nothing was changed. Say “${word}”, or “${word} the last three”.`, 'unparseable');
    const have = u.redo ? this.store.redoDepth() : this.store.undoDepth();
    if (!have) return no(`Nothing to ${word}.`);
    const change = (u.redo ? this.store.redo(u.count) : this.store.undo(u.count))!;
    const done = u.redo ? 'Redone' : 'Undone';
    const label = u.count > have ? `${done} all ${have} change${have === 1 ? '' : 's'} there ${have === 1 ? 'was' : 'were'}: fewer than you asked for.` : u.count > 1 ? `${done} ${u.count} changes.` : `${done}.`;
    return { redo: u.redo, label, change };
  }

  private commandRun(text: string): Result {
    const t = normaliseCommand(text);
    const entries = this.store.ledger.all();
    const entry = entries[entries.length - 1];
    try {
      const claude = parseAskClaude(t);
      if (claude) return this.askClaude(claude.ref);
      if (this.offered && /^(?:read|repeat) (?:the |these )?(?:readings|choices|options)(?: again)?$/i.test(t)) return { ok: true, say: this.offered.say, politeness: 'assertive', kind: 'question' };
      const sub = this.subject?.command?.(t, this);
      if (sub) return sub;

      let m: RegExpMatchArray | null;
      // ---- undo / redo
      const before = this.store.all();
      const u = this.undoStep(t);
      if (u && 'ok' in u) return u;
      if (u) return { ok: true, say: `${u.label} ${this.diffText(before, this.store.all(), u.change)}`, politeness: 'polite', kind: 'command', change: u.change };
      // ---- where am I / status
      if (/^where am i$/i.test(t)) return { ok: true, say: this.whereAmI(), politeness: 'polite', kind: 'command' };
      if (/^(status|what'?s left to review|what is left to review|review)$/i.test(t)) {
        const q = this.reviewQueue();
        return { ok: true, say: q.length ? `${q.length} item${q.length === 1 ? '' : 's'} to review: ${q.map((n) => n.spoken_names[0]).join(', ')}.` : 'Nothing to review.', politeness: 'polite', kind: 'command' };
      }
      // ---- read what changed
      if (/^(?:read (?:back )?)?what (?:has )?changed(?: in detail| briefly| slowly| structurally)?$/i.test(t)) return { ok: true, say: this.readWhatChanged(), politeness: 'polite', kind: 'command' };
      // ---- navigate
      if ((m = t.match(/^(?:go|jump|move|take me) to (.+)$/i)) && /^(?:the )?(?:start|beginning|top|first object|end|bottom|last object)$/i.test(m[1])) return this.goAlong(/start|beginning|top|first/i.test(m[1]) ? 'first' : 'last');
      if ((m = t.match(/^(?:go to |read )?(?:the )?(next|previous)(?: (one|object|item|block|step|equation|paragraph|heading))?$/i))) return this.goAlong(m[1].toLowerCase() as 'next' | 'previous', m[2]);
      if ((m = t.match(/^(?:(?:go|jump|move|take me) to|go into) (.+)$/i))) {
        const part = parsePartRef(m[1]);
        return part ? this.readPart(part, 'brief') : this.readNode(m[1], 'brief');
      }
      // ---- read
      if ((m = t.match(/^read(?: back)?(?: (.+?))??(?: (slowly|in detail|detailed|structurally|structure|briefly))?$/i))) {
        const level: SpeechLevel = !m[2] ? 'brief' : /detail|slow/i.test(m[2]) ? 'detailed' : /struct/i.test(m[2]) ? 'structural' : 'brief';
        const what = (m[1] ?? '').trim();
        if (!what || /^(everything|all|my answer|the answer|the whole answer|the document)$/i.test(what)) {
          const nodes = this.store.all().filter((n) => n.parent === null);
          if (!nodes.length) return { ok: true, say: 'The document is empty.', politeness: 'polite', kind: 'command' };
          return { ok: true, say: nodes.map((n) => this.describe(n, level)).join(' '), politeness: 'polite', kind: 'command' };
        }
        const part = parsePartRef(what);
        return part ? this.readPart(part, level) : this.readNode(what, level);
      }
      // ---- check / explain (practice only). The refusal comes before anything is looked up.
      if ((m = t.match(/^(?:check|explain)(?: (.+))?$/i) ?? t.match(/^why is (.+?) flagged$/i) ?? t.match(/^is (.+?) (?:right|correct|wrong|okay|ok)$/i))) {
        requireCap(this.mode, 'consistency_feedback', 'Checking your answer');
        const what = m[1] ?? '';
        if (!what || /^why is (this|it|that) flagged$/i.test(t) || /^(everything|all|(my|the) (answer|work|whole answer)s?)$/i.test(what)) {
          const flagged = this.store.all().filter((n) => n.validation.status === 'conflict' || n.validation.status === 'invalid');
          if (!flagged.length) {
            const verified = this.store.all().filter((n) => n.validation.status === 'verified').length;
            return { ok: true, say: `No conflicts found. ${verified} object${verified === 1 ? ' is' : 's are'} verified by a deterministic checker.`, politeness: 'polite', kind: 'command' };
          }
          return { ok: true, say: flagged.map((n) => this.describe(n)).join(' '), politeness: 'assertive', kind: 'command' };
        }
        return this.withNode(what, (n) => ({
          ok: true,
          say: `${cap(this.handleOf(n))}: ${VERDICT_WORD[n.validation.status]}. ${n.validation.checks.map((c) => c.detail).join(' ') || 'No checker applies.'}`,
          politeness: n.validation.status === 'conflict' || n.validation.status === 'invalid' ? 'assertive' : 'polite',
          kind: 'command',
        }));
      }
      if (/^(?:ask me (?:about (?:this|it|that|my answer)|a question)|test me|(?:start (?:the |an )?)?oral defen[cs]e|defend my answer)$/i.test(t)) {
        requireCap(this.mode, 'oral_defence', 'Oral defence');
        return { ok: false, say: 'I have no question planned for this answer. Oral defence is built for the physics demo only.', politeness: 'polite', kind: 'error' };
      }
      // ---- change the denominator / numerator / exponent of X to Y
      const edit = parsePartEdit(t);
      if (edit) {
        const editNode = (node: AirNode, nth = edit.nth, words = [entry]): Result => {
          const name = this.handleOf(node);
          const expr = this.subject?.getExpr?.(node);
          if (!expr) return { ok: false, say: `${cap(name)} has no expression to edit.`, politeness: 'polite', kind: 'error' };
          const role = edit.role;
          const done = applyPartEdit(expr, { ...edit, nth });
          if (!done) return { ok: false, say: `${cap(name)} has no ${role}.`, politeness: 'polite', kind: 'error', code: 'ambiguous_reference' };
          if ('parts' in done) {
            // the answer is cited beside the command, so that the edit can be replayed from both
            if (words.length === 1) this.pendingChoice = (body) => {
              const k = partChoice(body, role);
              return k !== undefined && done.parts[k - 1] ? (answer) => editNode(this.store.get(node.id) ?? node, k, [entry, answer]) : undefined;
            };
            return this.askPart(name, role, done.parts);
          }
          const { next, replacement } = done;
          const change = this.store.apply(
            [
              { kind: 'replace_subtree', target: node.id, path: done.subId, after: this.subject!.setExpr!(node, next), transform: 'T0', actor: 'student', label: `${role} of ${node.spoken_names[0]} → ${toPlain(replacement)}` },
              this.citeCommand(node, words),
            ],
            `change ${role}`,
          );
          const n = this.store.get(node.id)!;
          return { ok: true, say: `${cap(name)}: ${nth === undefined ? role : `the ${ordinalWord(nth)} ${role}`} is now ${speak(replacement)}. ${this.describe(n)}${this.refreshedText(change)}`, politeness: 'polite', kind: 'command', change };
        };
        return this.withNode(edit.ref, (node) => editNode(node));
      }
      // ---- take X common / factor out X  (machine algebra: practice only)
      if ((m = t.match(/^(?:in (.+?),?\s+)?(?:take (.+?) common|factor out (.+?))(?: in (.+))?$/i))) {
        requireCap(this.mode, 'algebra_rewrite', 'Rewriting algebra for you');
        const factorText = m[2] ?? m[3];
        return this.withNode(m[1] ?? m[4] ?? 'the final answer', (node) => {
          const name = this.handleOf(node);
          const expr = this.subject?.getExpr?.(node);
          if (!expr) return { ok: false, say: `${cap(name)} has no expression.`, politeness: 'polite', kind: 'error' };
          const factor = stripIds(parseMath(factorText));
          const next = factorOut(stripIds(expr), factor);
          if (!next) return { ok: false, say: `${toPlain(factor)} is not a common factor of ${name}.`, politeness: 'polite', kind: 'error' };
          const eqv = equivalent(stripIds(expr), next);
          if (eqv.verdict === 'conflict') return { ok: false, say: 'That rewrite would change the value, so I did not apply it.', politeness: 'assertive', kind: 'error' };
          const change = this.store.apply(
            [
              { kind: 'replace_subtree', target: node.id, after: this.subject!.setExpr!(node, next), transform: 'T1', actor: 'student', label: `take ${toPlain(factor)} common` },
              this.citeCommand(node, [entry]),
            ],
            `take ${toPlain(factor)} common`,
          );
          const word = eqv.verdict === 'verified' ? 'Verified equivalent' : 'Equivalent at every probed point (numeric, not a proof)';
          return { ok: true, say: `${cap(name)} is now ${speak(next)}. ${word} to what you had.${this.refreshedText(change)}`, politeness: 'polite', kind: 'command', change };
        });
      }
      // ---- delete
      if ((m = t.match(/^delete (.+)$/i))) {
        const what = m[1];
        const remove = (targets: AirNode[]): Result => {
          const names = targets.filter((n) => n.parent === null || targets.length === 1).map((n) => this.handleOf(n));
          const specs: OpSpec[] = targets.map((n) => ({ kind: 'delete', target: n.id, transform: 'T0', actor: 'student', label: `delete ${n.spoken_names[0]}` }));
          const change = this.store.apply(specs, `delete ${what}`);
          const k = targets.length;
          return { ok: true, say: `Deleted ${k} object${k === 1 ? '' : 's'}: ${names.length > 8 ? `${listWords(names.slice(0, 8))}, and more` : listWords(names)}. Say undo to bring ${k === 1 ? 'it' : 'them'} back.${this.refreshedText(change)}`, politeness: 'polite', kind: 'command', change };
        };
        if (!/^(everything|all|the whole answer)$/i.test(what)) return this.withNode(what, (n) => remove([n]));
        const targets = this.store.all();
        if (!targets.length) return this.ask(what, []);
        if (targets.length === 1) return remove(targets);
        this.pendingConfirm = { say: `This deletes ${targets.length} objects. Say yes to confirm.`, run: () => remove(targets) };
        return { ok: true, say: this.pendingConfirm.say, politeness: 'assertive', kind: 'confirm' };
      }
      // ---- a short answer when nothing was asked
      if (/^(okay|ok)$/i.test(t)) return { ok: true, say: 'Okay. Nothing was waiting for an answer.', politeness: 'polite', kind: 'command' };
      if (isYes(t) || isNo(t)) return { ok: false, say: `Nothing is waiting for a ${isYes(t) ? 'yes' : 'no'}.`, politeness: 'polite', kind: 'error' };
      return { ok: false, say: `I didn't understand the command "${t}". Your words are kept in the transcript, and nothing was changed. Try "read my answer", "undo", or "where am I".`, politeness: 'polite', kind: 'error', code: 'unparseable' };
    } catch (e) {
      return this.fail(e);
    }
  }

  // ------------------------------------------------------------------ reading and moving
  private readNode(ref: string, level: SpeechLevel): Result {
    return this.withNode(ref, (node) => {
      this.store.lastTouched = node.id;
      return { ok: true, say: this.describe(node, level), politeness: 'polite', kind: 'command' };
    });
  }

  private readPart(p: PartRef, level: SpeechLevel): Result {
    return this.withNode(p.ref, (node) => {
      if (this.store.withheld(node.id)) return { ok: true, say: this.describe(node), politeness: 'polite', kind: 'command' };
      const name = this.handleOf(node);
      const expr = this.subject?.getExpr?.(node);
      const part = expr && pickPart(expr, p);
      if (!part) return { ok: false, say: `${cap(name)} has no ${p.role}.`, politeness: 'polite', kind: 'error', code: 'ambiguous_reference' };
      if (Array.isArray(part)) {
        this.pendingChoice = (body) => {
          const k = partChoice(body, p.role);
          return k !== undefined && part[k - 1] ? () => this.readPart({ ...p, ref: name, nth: k }, level) : undefined;
        };
        return this.askPart(name, p.role, part);
      }
      this.store.lastTouched = node.id;
      return { ok: true, say: `${cap(name)}, the ${p.role}: ${speak(part, level)}.`, politeness: 'polite', kind: 'command' };
    });
  }

  private askPart(name: string, role: string, parts: MathNode[]): Result {
    const list = parts.slice(0, 6).map((p, i) => `the ${ordinalWord(i + 1)} ${role} is ${speak(p)}`);
    return { ok: false, say: `${cap(name)} has ${parts.length} of those: ${list.join('; ')}. Which do you mean? Say, for example, “the first” or “the first ${role} of ${name}”. Nothing was changed.`, politeness: 'assertive', kind: 'error', code: 'ambiguous_reference' };
  }

  /** "next", "previous", "go to the start": along the objects of the document, or those of one kind ("next step"). */
  private goAlong(way: 'next' | 'previous' | 'first' | 'last', noun?: string): Result {
    const kind = noun && !/^(one|object|item|block)$/i.test(noun) ? noun.toLowerCase() : undefined;
    const top = this.store.all().filter((n) => n.parent === null);
    const list = kind ? top.filter((n) => n.spoken_names.some((x) => new RegExp(`^${kind} \\d+$`).test(x))) : top;
    if (!list.length) return { ok: false, say: top.length ? `There is no ${kind} in this answer.` : 'The document is empty.', politeness: 'polite', kind: 'error' };
    let cur = this.store.lastTouched ? this.store.get(this.store.lastTouched) : undefined;
    while (cur?.parent) cur = this.store.get(cur.parent);
    const here = cur?.order;
    const target =
      way === 'first' ? list[0]
      : way === 'last' ? list[list.length - 1]
      : way === 'next' ? (here === undefined ? list[0] : list.find((n) => n.order > here))
      : here === undefined ? list[list.length - 1] : [...list].reverse().find((n) => n.order < here);
    if (!target) return { ok: false, say: `That is the ${way === 'next' ? 'last' : 'first'} ${kind ?? 'object'}. You are on ${this.handleOf(cur!)}.`, politeness: 'polite', kind: 'error' };
    this.store.lastTouched = target.id;
    return { ok: true, say: this.describe(target), politeness: 'polite', kind: 'command' };
  }

  // ------------------------------------------------------------------ read-back of changes
  /** " Refreshed: step 2 and step 3.": the objects that were re-checked because they depend on the change. */
  private refreshedText(ch: ChangeSummary, also: string[] = []): string {
    const ids = [...new Set([...also, ...ch.refreshed])].filter((id) => this.store.get(id) && (also.includes(id) || !ch.nodes.includes(id)));
    return ids.length ? ` Refreshed: ${listWords(ids.map((id) => this.handleOf(this.store.get(id)!)))}.` : '';
  }

  /** Only what changed between two versions of the document, and what was refreshed because of it. */
  diffText(before: AirNode[], after: AirNode[], ch: ChangeSummary): string {
    const old = new Map(before.map((n) => [n.id, n]));
    const now = new Map(after.map((n) => [n.id, n]));
    const d = this.subject?.diff?.(before, after);
    const covers = new Set(d?.covers ?? []);
    const parts = d?.say ? [d.say] : [];
    const added: AirNode[] = [];
    const derived: string[] = [];
    for (const n of after) {
      const o = old.get(n.id);
      if (covers.has(n.id) || (o && canonical(o.payload) === canonical(n.payload))) continue;
      if (!o) added.push(n);
      else if (n.role?.startsWith('projection.')) derived.push(n.id);
      else parts.push(`${cap(this.handleOf(n))} now reads: ${this.describe(this.store.get(n.id) ?? n)}`);
    }
    if (added.length > 4) parts.push(`Added ${added.length} objects: ${listWords(added.map((n) => n.spoken_names[0] ?? n.type))}.`);
    else for (const n of added) parts.push(`Added: ${this.describe(this.store.get(n.id) ?? n)}`);
    const gone = before.filter((n) => !now.has(n.id) && !covers.has(n.id)).map((n) => n.spoken_names[0] ?? n.type);
    if (gone.length) parts.push(`${cap(listWords(gone))} ${gone.length === 1 ? 'is' : 'are'} gone.`);
    if (!parts.length && !derived.length) parts.push('The answer reads as it did.');
    const spoken = { ...ch, nodes: after.filter((n) => { const o = old.get(n.id); return !o || canonical(o.payload) !== canonical(n.payload); }).map((n) => n.id) };
    return `${parts.join(' ')}${this.refreshedText(spoken, derived)}`.trim();
  }

  private readWhatChanged(): string {
    const ch = this.store.lastChange;
    if (!ch) return 'Nothing has changed yet.';
    const d = this.lastDiff;
    return d && d.change.group === ch.group ? this.diffText(d.before, d.after, { ...ch, refreshed: d.change.refreshed }) : this.readChange(ch);
  }

  readChange(ch: ChangeSummary): string {
    const changed = ch.nodes.map((id) => this.store.get(id)).filter(Boolean) as AirNode[];
    const parts = changed.map((n) => `${cap(n.spoken_names[0] ?? n.type)} now reads: ${this.describe(n)}`);
    if (!changed.length) return 'The change removed those objects.';
    return parts.join(' ') + this.refreshedText(ch);
  }

  whereAmI(): string {
    const n = this.store.lastTouched ? this.store.get(this.store.lastTouched) : undefined;
    const q = this.reviewQueue().length;
    const all = this.store.all();
    const open = this.pendingQuestionNode()?.validation.checks.find((c) => c.question)?.question;
    const here = n ? `You are on ${this.handleOf(n)}.` : all.length ? 'You are not on any object.' : 'The document is empty.';
    return `${cap(this.mode)} mode. ${here} ${all.length} objects. ${q ? `${q} to review.` : 'Nothing to review.'}${open ? ` SCRIBE is waiting for your answer: ${open}` : ''}`;
  }
}

function listWords(xs: string[], word = 'and'): string {
  return xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${word} ${xs[xs.length - 1]}`;
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export { can };

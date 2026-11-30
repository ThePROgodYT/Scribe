// One exam sitting (build-spec M9, blueprint §10 "Examiner workflow").
//
//   draft -> questions_approved -> live <-> paused -> time_up -> submitted -> signed_off
//
//  - Each question has its own Engine, store and ledger, locked (air/lock.ts) from
//    the moment it is created, for good.
//  - Time comes only from the injected clock. `tick()` can end the writing time; it
//    can never submit. Only submit request + confirm, both by the candidate, can.
//  - Examiner actions take the examiner's name. Nothing here authenticates it: the
//    signed policy token of the backend is the place for that.
//  - In a SIGNED sitting (exam/signed) an `authority` is given: examiner actions and submission are refused
//    here unless the server has accepted them first, only the server can end the writing time, and input is
//    closed when either side says so. Without an authority nothing about the sitting changes.

import { canonical, clone, deepFreeze } from '../air/canonical';
import { ledgerFault } from '../air/ledger';
import type { InputLayer } from '../air/ledger';
import type { RefusedInput, StoreLock } from '../air/lock';
import { sha256 } from '../air/sha256';
import { PolicyError } from '../air/types';
import { stripPrefix } from '../edit';
import { Engine, Result, SubjectModule, isReadOnlyCommand } from '../engine';
import { AnswerBundle, buildBundle, verifyBundle } from './bundle';
import { ExamCommand, parseExamCommand, questionNumber } from './commands';
import { ExamActor, SessionEntry, SessionKind, SessionLog, SessionLogView } from './log';
import {
  ExamClock, ExamEvent, ExamMode, ExamState, PaperInput, PaperRecord, Question, QuestionHeads, QuestionInput,
  SignOffResult, Timing, compensatoryRule, defaultCompensatory, formatDuration, systemClock,
} from './types';

export const questionHash = (q: Question): string => sha256(canonical(q));

export type IntegrityKind = 'focus_lost' | 'focus_regained' | 'offline' | 'online' | 'input_source_changed';

const INTEGRITY: readonly string[] = ['focus_lost', 'focus_regained', 'offline', 'online', 'input_source_changed'];
const DRIFT_MS = 5000;

const CLOSED: Record<Exclude<ExamState, 'live'>, string> = {
  draft: 'The exam has not started.',
  questions_approved: 'The exam has not started.',
  paused: 'The exam is paused, so input is closed.',
  time_up: 'Time is up, so input is closed. Nothing has been submitted.',
  submitted: 'The answers have been submitted, so input is closed.',
  signed_off: 'The exam has been signed off, so input is closed.',
};

interface Slot {
  q: Question;
  approved?: string; // question hash that was approved
  engine: Engine;
}

/** A signed sitting: the server decides, this session follows. Given at creation and never removed. */
export interface ServerAuthority {
  /** Why the server's side is closed for words, or undefined while it is open. */
  readonly closed: () => string | undefined;
  /** True only while something the server has accepted is being applied here. */
  readonly applying: () => boolean;
}

export interface ExamOptions {
  modules: Record<string, SubjectModule>;
  clock?: ExamClock;
  authority?: ServerAuthority;
}

export interface HandleOpts {
  asCommand?: boolean;
  layer?: InputLayer;
  source?: string;
}

export class ExamSession {
  #state: ExamState = 'draft';
  #meta: { title: string; examiningBody: string; mode: ExamMode; baseMinutes: number; override?: number };
  #slots: Slot[] = [];
  #current = 0;
  #log = new SessionLog();
  #clock: ExamClock;
  #modules: Record<string, SubjectModule>;
  #authority?: ServerAuthority;
  #origin: number;
  #lastMono = -Infinity;
  #drift?: { wall: number; mono: number };
  #extra: { minutes: number; reason: string; by: string }[] = [];
  #usedMs = 0; // finished running stretches
  #runningFrom?: number;
  #half = 0;
  #warned = new Set<string>();
  #pendingSubmit = false;
  #input?: string;
  #nextId = 0;
  #listeners = new Set<(e: ExamEvent) => void>();

  constructor(paper: PaperInput, opts: ExamOptions) {
    this.#modules = { ...opts.modules };
    this.#clock = opts.clock ?? systemClock;
    this.#authority = opts.authority && Object.freeze({ ...opts.authority });
    this.#origin = this.#mono();
    this.#meta = this.#checkMeta({ title: paper.title, examiningBody: paper.examiningBody, mode: paper.mode, baseMinutes: paper.baseMinutes, override: paper.compensatoryMinutes });
    this.#write('created', 'system', { ...this.#metaRecord() });
    for (const q of paper.questions) this.#insertQuestion(q, 'system');
  }

  // ------------------------------------------------------------------ reading
  get state(): ExamState {
    this.tick();
    return this.#state;
  }
  get mode(): ExamMode {
    return this.#meta.mode;
  }
  get log(): SessionLogView {
    const log = this.#log;
    return { all: () => log.all(), head: () => log.head(), verify: () => log.verify() };
  }
  /** Everything, for the examiner. A candidate view must not show question text before the start. */
  paper(): PaperRecord {
    return deepFreeze(clone({ ...this.#metaRecord(), questions: this.#slots.map((s) => s.q) }));
  }
  questions(): { question: Question; approved: boolean; answered: boolean; current: boolean }[] {
    return this.#slots.map((s, i) => ({ question: s.q, approved: s.approved === questionHash(s.q), answered: this.#answered(s), current: i === this.#current }));
  }
  get currentQuestion(): Question | undefined {
    return this.#slots[this.#current]?.q;
  }
  /** The engine of one question (default: the current one). */
  engine(id?: string): Engine {
    return (id === undefined ? this.#need() : this.#slot(id)).engine;
  }
  get awaitingSubmitConfirm(): boolean {
    this.tick();
    return this.#pendingSubmit;
  }
  timing(): Timing {
    this.tick();
    const totalMs = this.#totalMs();
    const usedMs = Math.min(this.#used(), totalMs);
    const comp = this.#comp();
    return {
      baseMinutes: this.#meta.baseMinutes, compensatoryMinutes: comp, rule: compensatoryRule(this.#meta.baseMinutes, this.#meta.override),
      extra: clone(this.#extra), totalMs, usedMs, remainingMs: totalMs - usedMs, running: this.#state === 'live',
    };
  }
  timeLeftText(): string {
    const t = this.timing();
    switch (this.#state) {
      case 'draft':
      case 'questions_approved': return `The exam has not started. You will have ${formatDuration(t.totalMs)}, including ${t.compensatoryMinutes} minutes of compensatory time.`;
      case 'live': return `${formatDuration(t.remainingMs)} left.`;
      case 'paused': return `The clock is stopped. ${formatDuration(t.remainingMs)} left.`;
      case 'time_up': return 'Time is up. Nothing has been submitted.';
      default: return 'The answers have been submitted.';
    }
  }
  /** The question exactly as approved, for reading aloud. Never anything else: no hints. */
  questionText(id?: string): string {
    const { q } = id === undefined ? this.#need() : this.#slot(id);
    return `Question ${q.number}${q.marks === undefined ? '' : `, ${q.marks} mark${q.marks === 1 ? '' : 's'}`}. ${q.text}`;
  }
  subscribe(fn: (e: ExamEvent) => void): () => void {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }

  // ------------------------------------------------------------------ examiner: the paper
  editPaper(patch: { title?: string; examiningBody?: string; mode?: ExamMode; baseMinutes?: number; compensatoryMinutes?: number | null }, by: string): void {
    this.#examiner(by);
    this.#require(['draft', 'questions_approved'], 'change the paper');
    const { compensatoryMinutes, ...rest } = patch;
    const known = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
    const next = this.#checkMeta({ ...this.#meta, ...known, override: compensatoryMinutes === undefined ? this.#meta.override : compensatoryMinutes ?? undefined });
    const rebuild = next.mode !== this.#meta.mode;
    this.#meta = next;
    if (rebuild) for (const s of this.#slots) s.engine = this.#engineFor(s.q);
    this.#write('paper_edited', 'examiner', { ...this.#metaRecord() }, by);
  }
  addQuestion(q: QuestionInput, by: string): Question {
    this.#examiner(by);
    this.#require(['draft', 'questions_approved'], 'add a question');
    const out = this.#insertQuestion(q, 'examiner', by);
    this.#recompute(by);
    return out;
  }
  /** Editing a question always revokes its approval. */
  editQuestion(id: string, patch: Partial<Omit<QuestionInput, 'id'>>, by: string): Question {
    this.#examiner(by);
    this.#require(['draft', 'questions_approved'], 'edit a question');
    const s = this.#slot(id);
    const known = Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== undefined && ['number', 'text', 'marks', 'module'].includes(k)));
    const q = this.#checkQuestion({ ...s.q, ...known }, id);
    if (q.module !== s.q.module) s.engine = this.#engineFor(q);
    const had = s.approved !== undefined;
    s.q = q;
    s.approved = undefined;
    this.#write('question_edited', 'examiner', { question: q, approvalRevoked: had }, by);
    this.#recompute(by);
    return q;
  }
  removeQuestion(id: string, by: string): void {
    this.#examiner(by);
    this.#require(['draft', 'questions_approved'], 'remove a question');
    const s = this.#slot(id);
    this.#slots = this.#slots.filter((x) => x !== s);
    this.#current = 0;
    this.#write('question_removed', 'examiner', { question: s.q }, by);
    this.#recompute(by);
  }
  approveQuestion(id: string, by: string): void {
    this.#examiner(by);
    this.#require(['draft'], 'approve a question');
    const s = this.#slot(id);
    s.approved = questionHash(s.q);
    this.#write('question_approved', 'examiner', { id, number: s.q.number, hash: s.approved }, by);
    this.#recompute(by);
  }

  // ------------------------------------------------------------------ examiner: the sitting
  start(by: string): void {
    this.#examiner(by);
    this.#require(['questions_approved'], 'start before every question is approved');
    if (!this.#slots.length || this.#slots.some((s) => s.approved !== questionHash(s.q))) {
      throw new PolicyError('policy_forbidden', 'The exam cannot start until every question is approved.');
    }
    this.#half = this.#totalMs() / 2;
    this.#runningFrom = this.#mono();
    this.#drift = { wall: this.#clock.wall(), mono: this.#runningFrom };
    this.#state = 'live';
    this.#write('start', 'examiner', { paper: this.paper(), question: this.#slots[0].q.id }, by);
    this.#emitState(`The exam has started. ${this.timeLeftText()}`);
  }
  pause(reason: string, by: string): void {
    this.#examiner(by);
    this.#require(['live'], 'pause');
    this.#stopClock();
    this.#state = 'paused';
    this.#dropPending('paused');
    this.#write('pause', 'examiner', { reason, remainingMs: this.#remaining() }, by);
    this.#emitState(`The exam is paused. ${this.timeLeftText()}`);
  }
  resume(by: string): void {
    this.#examiner(by);
    this.#require(['paused'], 'resume');
    this.#startClock();
    this.#write('resume', 'examiner', { remainingMs: this.#remaining() }, by);
    this.#emitState(`The exam has resumed. ${this.timeLeftText()}`);
  }
  addExtraTime(minutes: number, reason: string, by: string): void {
    this.#examiner(by);
    this.#require(['live', 'paused', 'time_up'], 'add extra time');
    if (!Number.isFinite(minutes) || minutes <= 0) throw new PolicyError('policy_forbidden', 'Extra time must be more than zero minutes.');
    if (!reason?.trim()) throw new PolicyError('policy_forbidden', 'Extra time needs a reason.');
    const from = this.#state;
    this.#extra.push({ minutes, reason: reason.trim(), by: by.trim() });
    if (from === 'time_up') this.#startClock();
    const left = this.#remaining();
    for (const k of [...this.#warned]) if (k !== 'half' && left > Number(k) * 60000) this.#warned.delete(k);
    this.#write('extra_time', 'examiner', { minutes, reason: reason.trim(), from, remainingMs: left }, by);
    this.#emitState(`${minutes} minute${minutes === 1 ? '' : 's'} of extra time added. ${this.timeLeftText()}`);
  }
  /** Only after submission, and only if every chain verifies. A failure is reported, never repaired. */
  signOff(by: string): SignOffResult {
    this.#examiner(by);
    this.#require(['submitted'], 'sign off');
    const problems = this.verify();
    const withheld = this.withheld();
    if (problems.length) {
      this.#write('sign_off_refused', 'examiner', { problems }, by);
      this.#emitState('');
      return { ok: false, problems, withheld };
    }
    this.#state = 'signed_off';
    this.#write('sign_off', 'examiner', { heads: this.heads(), withheld }, by);
    this.#emitState('The exam has been signed off.');
    return { ok: true, problems: [], withheld };
  }

  // ------------------------------------------------------------------ integrity
  recordIntegrity(kind: IntegrityKind, detail: string = ''): void {
    if (!INTEGRITY.includes(kind)) throw new PolicyError('policy_forbidden', 'Unknown integrity event.');
    this.tick();
    this.#write(kind, 'system', { detail, state: this.#state });
  }
  heads(): QuestionHeads[] {
    return this.#slots.map((s) => ({
      id: s.q.id, ledgerCount: s.engine.store.ledger.all().length, ledgerHead: s.engine.store.ledger.head(),
      opCount: s.engine.store.ops().length, opHead: s.engine.store.head(),
    }));
  }
  /** Answer objects that do not map to the candidate's words. The words themselves are in the transcript. */
  withheld(): { id: string; number: string; count: number }[] {
    return this.#slots.map((s) => ({ id: s.q.id, number: s.q.number, count: s.engine.store.all().filter((n) => s.engine.store.withheld(n.id)).length })).filter((w) => w.count);
  }
  /** Every chain, checked now. After submission it also checks the whole answer script. Empty means all verify. */
  verify(): string[] {
    const out: string[] = [];
    if (!this.#log.verify()) out.push('The session log does not verify.');
    for (const s of this.#slots) {
      const fault = ledgerFault(s.engine.store.ledger.all());
      if (fault) out.push(`Question ${s.q.number}: the Layer A ledger does not verify (${fault}).`);
      if (!s.engine.store.verifyLog()) out.push(`Question ${s.q.number}: the op log does not verify.`);
      if (s.engine.mode !== this.#meta.mode) out.push(`Question ${s.q.number}: the mode is ${s.engine.mode}, not ${this.#meta.mode}.`);
    }
    if (this.#state === 'submitted' || this.#state === 'signed_off') {
      try {
        const script = this.bundle();
        for (const p of verifyBundle(script).problems) if (!out.includes(p)) out.push(p);
        // the stored answer itself, not only its replay
        for (const s of this.#slots) {
          const held = new Set(s.engine.store.all().filter((n) => s.engine.store.withheld(n.id)).map((n) => n.id));
          const live = s.engine.store.snapshot().filter((n) => !held.has(n.id)).map(({ validation: _v, ...n }) => n);
          const scripted = script.questions.find((q) => q.id === s.q.id)!.answer;
          if (canonical(live) !== canonical(scripted)) out.push(`Question ${s.q.number}: the document on screen is not what its op log produces.`);
        }
      } catch (e) {
        out.push(`The answer script could not be rebuilt (${(e as Error).message}).`);
      }
    }
    return out;
  }
  /** The answer script bundle (bundle.ts). Only after submission. */
  bundle(): AnswerBundle {
    this.#require(['submitted', 'signed_off'], 'export the answer script');
    return buildBundle({
      session: this.#log.all(),
      generatedAt: this.#clock.wall(),
      questions: this.#slots.map(({ q, engine: { store } }) => ({
        id: q.id, transcript: store.ledger.all(), ops: store.ops(),
        withheld: store.all().filter((n) => store.withheld(n.id)).map((n) => n.id),
      })),
    });
  }

  // ------------------------------------------------------------------ time
  /** Call often (the UI does, every second). Every input and every query also calls it. Never submits. */
  tick(): void {
    const now = this.#mono();
    if (this.#drift && this.#state !== 'signed_off') {
      const wall = this.#clock.wall();
      const off = wall - this.#drift.wall - (now - this.#drift.mono);
      if (Math.abs(off) > DRIFT_MS) {
        this.#drift = { wall, mono: now };
        this.#write('clock_drift', 'system', { byMs: Math.round(off), note: 'The device clock and the exam timer disagree (clock changed, or the device slept). The timer was not adjusted.' });
      }
    }
    if (this.#state !== 'live') return;
    const left = this.#remaining();
    if (left <= 0) {
      if (!this.#authority) this.#timeUp(); // in a signed sitting input is closed (see #closed) and the server is asked
      return;
    }
    const due = [...[10, 5, 1].map((m) => [String(m), m * 60000] as const), ['half', this.#half] as const].filter(([k, ms]) => left <= ms && (k === 'half' || ms < this.#totalMs()) && !this.#warned.has(k));
    if (!due.length) return;
    for (const [k] of due) this.#warned.add(k);
    const onlyHalf = due.every(([k]) => k === 'half');
    const entry = this.#write('time_warning', 'system', { thresholds: due.map(([k]) => k), remainingMs: left });
    this.#emit({ type: 'time_warning', say: `${onlyHalf ? 'Half of your time has gone. ' : ''}${formatDuration(left)} left.`, entry });
  }

  /** Signed sittings: the server has ended the writing time. */
  endTime(): void {
    this.#accepted('Ending the writing time');
    this.tick();
    if (this.#state === 'live') this.#timeUp();
  }
  #timeUp() {
    this.#stopClock();
    this.#usedMs = this.#totalMs();
    this.#state = 'time_up';
    this.#dropPending('time up');
    const entry = this.#write('time_up', 'system', { submitted: false });
    this.#emit({ type: 'time_up', say: 'Time is up. Input is closed. Nothing has been submitted. Say submit when you are ready.', entry });
  }

  // ------------------------------------------------------------------ candidate: navigation
  next(): Result {
    return this.#candidate(() => this.#go(this.#current + 1, 'That is the last question.'));
  }
  previous(): Result {
    return this.#candidate(() => this.#go(this.#current - 1, 'That is the first question.'));
  }
  goTo(number: string): Result {
    return this.#candidate(() => {
      const want = questionNumber(number);
      const i = this.#slots.findIndex((s) => questionNumber(s.q.number) === want);
      if (i < 0) return this.#say(`There is no question ${number}. The questions are ${this.#slots.map((s) => s.q.number).join(', ')}.`, { ok: false, code: 'ambiguous_reference' });
      return this.#go(i, '');
    });
  }
  #go(i: number, edge: string): Result {
    if (!this.#started()) return this.#notStarted();
    const s = this.#slots[i];
    if (!s) return this.#say(`${edge} You are on question ${this.#need().q.number}.`, { ok: false });
    const from = this.#need().q.id;
    this.#current = i;
    this.#write('navigate', 'candidate', { from, to: s.q.id });
    this.#emitState('');
    return this.#say(`${this.questionText()} ${this.#answered(s) ? 'You have an answer here.' : 'No answer yet.'}`);
  }

  // ------------------------------------------------------------------ candidate: submission (two steps)
  requestSubmit(): Result {
    return this.#candidate(() => {
      this.#accepted('Submission');
      this.#require(['live', 'time_up'], 'submit');
      const empty = this.#slots.filter((s) => !this.#answered(s)).map((s) => s.q.number);
      this.#pendingSubmit = true;
      for (const s of this.#slots) s.engine.pendingConfirm = undefined; // a "yes" must mean one thing only
      this.#write('submit_requested', 'candidate', { state: this.#state, unanswered: empty });
      this.#emitState('');
      const n = this.#slots.length;
      return this.#say(
        `You are about to hand in ${n} question${n === 1 ? '' : 's'}. ${empty.length ? `No answer yet for question${empty.length === 1 ? '' : 's'} ${empty.join(', ')}. ` : ''}${this.timeLeftText()} Say “confirm submit” to hand in, or “cancel”. After that nothing can be changed.`,
        { kind: 'confirm', politeness: 'assertive' },
      );
    });
  }
  confirmSubmit(): Result {
    return this.#candidate(() => {
      this.#accepted('Submission');
      this.#require(['live', 'time_up'], 'submit');
      if (!this.#pendingSubmit) throw new PolicyError('policy_forbidden', 'Nothing was submitted. Say “submit” first, then “confirm submit”.');
      this.#stopClock();
      this.#pendingSubmit = false;
      this.#state = 'submitted';
      this.#dropPending('submitted');
      this.#write('submit', 'candidate', { heads: this.heads(), withheld: this.withheld() });
      this.#emitState('');
      return this.#say('Your answers are submitted. The examiner will sign off.', { politeness: 'assertive' });
    });
  }
  cancelSubmit(): Result {
    return this.#candidate(() => {
      if (!this.#pendingSubmit) return this.#say('There is nothing to cancel.', { ok: false });
      this.#dropPending('cancelled');
      this.#emitState('');
      return this.#say('Submit cancelled. Nothing was handed in.');
    });
  }

  // ------------------------------------------------------------------ candidate: one chunk of input
  /** Exam commands (Command toggle or "Scribe," prefix) first; everything else goes to the current question. */
  handle(text: string, opts: HandleOpts = {}): Result {
    return this.#candidate(() => {
      const trimmed = text.trim();
      if (!trimmed) return this.#say('Nothing to add.', { ok: false, kind: 'error' });
      this.#noteInput(opts);
      const { prefixed, body } = stripPrefix(trimmed);
      let cmd = opts.asCommand || prefixed ? parseExamCommand(body) : undefined;
      // a bare "yes" or "no" is about submission only while submission is being confirmed
      if (cmd && (cmd.k === 'confirm' || cmd.k === 'cancel') && !cmd.explicit && !this.#pendingSubmit) cmd = undefined;
      let note = '';
      if (this.#pendingSubmit && cmd?.k !== 'confirm' && cmd?.k !== 'cancel' && cmd?.k !== 'submit') {
        this.#dropPending('other input');
        note = 'Submit cancelled. ';
      }
      // an exam command is "any other input" for whatever the question's engine was asking
      if (cmd && cmd.k !== 'where' && cmd.k !== 'status') note += this.#slots[this.#current]?.engine.dropPending() ?? '';
      // words the question's own ledger will not hold go in the session log
      const closedRead = this.#closed() !== undefined && (opts.asCommand || prefixed) && isReadOnlyCommand(body);
      if ((cmd && cmd.k !== 'where' && cmd.k !== 'status') || closedRead) this.#write('command', 'candidate', { text, question: this.currentQuestion?.id ?? null, layer: opts.layer ?? 'L1', source: opts.source ?? 'keyboard text' });
      const r = cmd ? this.#examCommand(cmd, text, opts) : this.#toEngine(text, opts);
      return note ? { ...r, say: note + r.say } : r;
    });
  }

  #examCommand(cmd: ExamCommand, text: string, opts: HandleOpts): Result {
    switch (cmd.k) {
      case 'next': return this.next();
      case 'previous': return this.previous();
      case 'goto': return this.goTo(cmd.number);
      case 'time': return this.#say(this.timeLeftText());
      case 'submit': return this.requestSubmit();
      case 'confirm': return this.confirmSubmit();
      case 'cancel': return this.cancelSubmit();
      case 'examiner':
        this.#write('refused', 'candidate', { what: cmd.what, state: this.#state });
        throw new PolicyError('policy_forbidden', `${cmd.what} is for the examiner.`);
    }
    if (!this.#started()) return this.#notStarted();
    switch (cmd.k) {
      case 'read': {
        if (cmd.number === undefined) return this.#say(this.questionText());
        const s = this.#slots.find((x) => questionNumber(x.q.number) === cmd.number);
        return s ? this.#say(this.questionText(s.q.id)) : this.#say(`There is no question ${cmd.number}.`, { ok: false, code: 'ambiguous_reference' });
      }
      case 'list':
        return this.#say(this.#slots.map((s) => `Question ${s.q.number}${s.q.marks === undefined ? '' : `, ${s.q.marks} mark${s.q.marks === 1 ? '' : 's'}`}: ${this.#answered(s) ? 'answered' : 'no answer yet'}.`).join(' '));
      case 'which': return this.#say(this.#position());
      case 'where':
      case 'status': {
        const r = this.#toEngine(text, opts);
        const done = this.#slots.filter((s) => this.#answered(s)).length;
        return { ...r, say: `${cmd.k === 'where' ? this.#position() : `${done} of ${this.#slots.length} questions have an answer.`} ${this.timeLeftText()} ${r.say}` };
      }
    }
  }
  #position(): string {
    return `Question ${this.#need().q.number}, ${this.#current + 1} of ${this.#slots.length}.`;
  }
  #toEngine(text: string, opts: HandleOpts): Result {
    const r = this.#need().engine.handle(text, opts);
    this.#emitState('');
    return r;
  }
  #candidate(run: () => Result): Result {
    try {
      this.tick();
      return run();
    } catch (e) {
      if (!(e instanceof PolicyError)) throw e;
      return { ok: false, say: e.message, politeness: 'assertive', kind: 'error', code: e.code };
    }
  }
  #say(say: string, over: Partial<Result> = {}): Result {
    return { ok: true, say, politeness: 'polite', kind: over.ok === false ? 'error' : 'command', ...over };
  }
  #started(): boolean {
    return this.#state !== 'draft' && this.#state !== 'questions_approved';
  }
  #notStarted(): Result {
    return this.#say(CLOSED.draft, { ok: false, code: 'session_closed' });
  }
  #noteInput(opts: HandleOpts) {
    const now = `${opts.layer ?? 'L1'}: ${opts.source ?? 'keyboard text'}`;
    if (now === this.#input) return;
    this.#write('input_source_changed', 'system', { from: this.#input ?? null, to: now });
    this.#input = now;
  }

  // ------------------------------------------------------------------ inside
  #answered(s: Slot): boolean {
    return s.engine.store.all().some((n) => !s.engine.store.withheld(n.id));
  }
  #need(): Slot {
    const s = this.#slots[this.#current];
    if (!s) throw new PolicyError('ambiguous_reference', 'There is no question yet.');
    return s;
  }
  #slot(id: string): Slot {
    const s = this.#slots.find((x) => x.q.id === id);
    if (!s) throw new PolicyError('ambiguous_reference', `There is no question with id ${id}.`);
    return s;
  }
  #engineFor(q: Question): Engine {
    const e = new Engine();
    e.setSubject(this.#modules[q.module]);
    e.setMode(this.#meta.mode);
    const lock: StoreLock = {
      closed: () => this.#closed(),
      late: (i: RefusedInput) => {
        this.#write(this.#started() ? 'late_attempt' : 'early_attempt', 'candidate', {
          question: q.id, text: i.text, channel: i.channel, layer: i.layer ?? 'L1', source: i.source ?? 'keyboard text', state: this.#state, note: 'Refused. Not part of the answer.',
        });
      },
      refused: (what: string) => {
        this.#write('refused', 'candidate', { question: q.id, what, state: this.#state });
      },
    };
    e.lock(lock);
    return e;
  }
  #checkMeta(m: { title: string; examiningBody: string; mode: ExamMode; baseMinutes: number; override?: number }) {
    if (m.mode !== 'scribe' && m.mode !== 'assessment') throw new PolicyError('policy_forbidden', 'An exam runs in scribe or assessment mode only.');
    if (!Number.isFinite(m.baseMinutes) || m.baseMinutes <= 0) throw new PolicyError('policy_forbidden', 'The base time must be more than zero minutes.');
    if (m.override !== undefined && (!Number.isFinite(m.override) || m.override < 0)) throw new PolicyError('policy_forbidden', 'Compensatory time cannot be negative.');
    if (!m.title?.trim()) throw new PolicyError('policy_forbidden', 'The paper needs a title.');
    return { title: m.title, examiningBody: m.examiningBody, mode: m.mode, baseMinutes: m.baseMinutes, override: m.override };
  }
  #metaRecord() {
    const m = this.#meta;
    return { title: m.title, examiningBody: m.examiningBody, mode: m.mode, baseMinutes: m.baseMinutes, compensatoryMinutes: this.#comp(), compensatoryRule: compensatoryRule(m.baseMinutes, m.override) };
  }
  #checkQuestion(q: QuestionInput, id: string): Question {
    const number = (q.number ?? String(this.#slots.length + 1)).trim();
    if (!number || !q.text?.trim()) throw new PolicyError('policy_forbidden', 'A question needs a number and text.');
    if (!Object.hasOwn(this.#modules, q.module)) throw new PolicyError('policy_forbidden', `There is no subject module "${q.module}".`);
    if (q.marks !== undefined && (!Number.isFinite(q.marks) || q.marks < 0)) throw new PolicyError('policy_forbidden', 'Marks cannot be negative.');
    if (this.#slots.some((s) => s.q.id !== id && questionNumber(s.q.number) === questionNumber(number))) throw new PolicyError('policy_forbidden', `There is already a question ${number}.`);
    return deepFreeze({ id, number, text: q.text, ...(q.marks === undefined ? {} : { marks: q.marks }), module: q.module });
  }
  #insertQuestion(input: QuestionInput, actor: ExamActor, by?: string): Question {
    let id = input.id;
    while (!id || (!input.id && this.#slots.some((s) => s.q.id === id))) id = `q${++this.#nextId}`;
    if (this.#slots.some((s) => s.q.id === id)) throw new PolicyError('policy_forbidden', `There is already a question with id ${id}.`);
    const q = this.#checkQuestion(input, id);
    this.#slots.push({ q, engine: this.#engineFor(q) });
    this.#write('question_added', actor, { question: q }, by);
    return q;
  }
  #recompute(by: string) {
    const all = this.#slots.length > 0 && this.#slots.every((s) => s.approved === questionHash(s.q));
    const was = this.#state;
    this.#state = all ? 'questions_approved' : 'draft';
    if (all && was !== 'questions_approved') this.#write('all_approved', 'examiner', { count: this.#slots.length }, by);
    this.#emitState('');
  }
  #examiner(by: string) {
    if (!by?.trim()) throw new PolicyError('policy_forbidden', 'An examiner action needs the examiner’s name.');
    this.#accepted('An examiner action');
  }
  /** In a signed sitting nothing happens here that the server has not accepted. */
  #accepted(what: string) {
    if (this.#authority && !this.#authority.applying()) throw new PolicyError('policy_forbidden', `${what} in a signed sitting goes to the server first.`);
  }
  /** Why words are refused now: this session's state, the server's, or the writing time having run out. */
  #closed(): string | undefined {
    this.tick();
    if (this.#state !== 'live') return CLOSED[this.#state];
    if (!this.#authority) return undefined;
    return this.#authority.closed() ?? (this.#remaining() <= 0 ? 'The writing time has run out by this device’s count, so input is closed until the server confirms.' : undefined);
  }
  #require(states: ExamState[], what: string) {
    this.tick();
    if (states.includes(this.#state)) return;
    const over = this.#state === 'submitted' || this.#state === 'signed_off';
    throw new PolicyError(over ? 'session_closed' : 'policy_forbidden', `You cannot ${what} now (${this.#state.replace('_', ' ')}).`);
  }
  #comp(): number {
    return this.#meta.override ?? defaultCompensatory(this.#meta.baseMinutes);
  }
  #totalMs(): number {
    return (this.#meta.baseMinutes + this.#comp() + this.#extra.reduce((a, x) => a + x.minutes, 0)) * 60000;
  }
  #mono(): number {
    const t = this.#clock.mono();
    if (Number.isFinite(t) && t > this.#lastMono) this.#lastMono = t;
    return this.#lastMono;
  }
  #used(): number {
    return this.#usedMs + (this.#runningFrom === undefined ? 0 : this.#mono() - this.#runningFrom);
  }
  #remaining(): number {
    return this.#totalMs() - this.#used();
  }
  #stopClock() {
    this.#usedMs = Math.min(this.#used(), this.#totalMs());
    this.#runningFrom = undefined;
  }
  #startClock() {
    this.#runningFrom = this.#mono();
    this.#state = 'live';
  }
  /** Leaving live: nothing half-confirmed survives. */
  #dropPending(why: string) {
    if (this.#pendingSubmit) {
      this.#pendingSubmit = false;
      this.#write('submit_cancelled', 'candidate', { why });
    }
    if (this.#state !== 'live') for (const s of this.#slots) s.engine.pendingConfirm = undefined;
  }
  #write(kind: SessionKind, actor: ExamActor, data: Record<string, unknown>, by?: string): SessionEntry {
    const entry = this.#log.append({ ts: this.#clock.wall(), elapsed: Math.round(this.#mono() - this.#origin), actor, ...(by === undefined ? {} : { by: by.trim() }), kind, data });
    this.#emit({ type: 'log', say: '', entry });
    return entry;
  }
  #emitState(say: string) {
    this.#emit({ type: 'state', say });
  }
  #emit(e: { type: ExamEvent['type']; say: string; entry?: SessionEntry }) {
    const full: ExamEvent = { ...e, politeness: 'polite', state: this.#state, remainingMs: Math.max(0, this.#remaining()) };
    for (const l of [...this.#listeners]) l(full);
  }
}

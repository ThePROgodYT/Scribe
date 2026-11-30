// A signed sitting (M11): the local session does the compiling and the full grounding check, the server keeps the
// signed record, and this class holds the two together.
//
//  - Examiner actions and submission go to the server first. They are applied here only when it accepted them.
//  - The server's state and clock are followed. Input is closed when either side says so. Nothing is ever submitted
//    by this class on its own.
//  - What cannot be explained stops the sitting or the question, in words. It never carries on as if it were signed.
//  - Credentials: the examiner's secret is an argument of one call and is kept nowhere. Tokens are private fields.
//    Handing over to the candidate drops the examiner's token.

import { stripPrefix } from '../../edit';
import { canonical } from '../../air/canonical';
import { PolicyError } from '../../air/types';
import type { Result, SubjectModule } from '../../engine';
import { parseExamCommand, questionNumber } from '../commands';
import type { SessionEntry } from '../log';
import { ExamSession, HandleOpts, IntegrityKind } from '../session';
import { ExamClock, ExamState, PaperInput, QuestionHeads, QuestionInput, SignOffResult, Timing, systemClock } from '../types';
import { Link, MirrorStatus, QuestionMirror, isTokenReason } from './mirror';
import { Json, Probe, Reply, ScribeServer, ServerKey, Timers, isJson, systemTimers, tokenFault } from './server';
import { Envelope, RecordCheck, WITHHELD_UNKNOWN, checkRecord, isEnvelope } from './verify';

const POLL_MS = 3000;
const SYNC_MS = 500; // differences below this are the network, not the clock
const FLUSH_MS = 6000;
const BACKOFF = [1000, 2000, 4000, 8000, 15000, 30000];
const backoff = (attempt: number): number => BACKOFF[Math.min(attempt, BACKOFF.length) - 1];

/** The local clock of a signed sitting. Its monotonic count is moved to agree with the server's. */
export class FollowingClock implements ExamClock {
  #offset = 0;
  constructor(private readonly inner: ExamClock = systemClock) {}
  wall = (): number => this.inner.wall();
  mono = (): number => this.inner.mono() + this.#offset;
  shift(ms: number): void {
    this.#offset += ms;
  }
}

export type LinkState = 'up' | 'down' | 'wrong_service';

export interface Missing {
  id: string;
  number: string;
  words: string[];
  keptLate: string[];
  changes: number;
  why?: string;
}

export interface SignedStatus {
  link: LinkState;
  /** why the link is not up, in words */
  linkText: string;
  /** why the whole sitting stopped being signed, or undefined */
  halted?: string;
  /** the candidate's token is missing or was refused */
  needsToken?: string;
  serverState: ExamState;
  questions: MirrorStatus[];
  /** the whole status as one sentence or two, for the page and for speech */
  text: string;
  tone: 'ok' | 'waiting' | 'bad';
}

interface ServerView {
  id: string;
  mode: string;
  state: ExamState;
  timing: Timing;
  awaitingSubmitConfirm: boolean;
  paper: Json;
  questions?: (Json & { id: string; number: string; document_id: string; approved?: boolean })[];
}

const STATES: readonly string[] = ['draft', 'questions_approved', 'live', 'paused', 'time_up', 'submitted', 'signed_off'];

function readView(b: Json): ServerView | undefined {
  const t = b.timing as Json | undefined;
  if (typeof b.id !== 'string' || typeof b.mode !== 'string' || typeof b.state !== 'string' || !STATES.includes(b.state)) return undefined;
  if (!isJson(t) || typeof t.usedMs !== 'number' || typeof t.totalMs !== 'number' || !Array.isArray(t.extra) || !isJson(b.paper) || typeof b.awaitingSubmitConfirm !== 'boolean') return undefined;
  if (b.questions !== undefined && (!Array.isArray(b.questions) || b.questions.some((q) => !isJson(q) || typeof q.id !== 'string' || typeof q.document_id !== 'string'))) return undefined;
  return b as unknown as ServerView;
}

/** An examiner action whose answer never came. */
interface Unknown {
  what: string;
  accepted: (v: ServerView) => boolean;
  apply: () => void;
}

export class SittingError extends Error {}

export interface CreateOptions {
  server: ScribeServer;
  paper: PaperInput;
  modules: Record<string, SubjectModule>;
  candidate: string;
  /** The examiner's secret: used for this call only. */
  secret: string;
  timers?: Timers;
  clock?: ExamClock;
  /** random text for idempotency keys (tests) */
  nonce?: string;
}

export interface SittingEvent {
  say: string; // empty: nothing to announce
  politeness: 'polite' | 'assertive';
}

const probeMessage = (p: Probe): string => (p.ok ? '' : p.message);
const answerless = (r: Reply): boolean => r.k === 'network' || r.k === 'odd' || r.k === 'busy';
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export class SignedSitting {
  readonly session: ExamSession;
  readonly id: string;
  readonly candidate: string;
  readonly server: ScribeServer;
  readonly key: ServerKey;
  #timers: Timers;
  #clock: FollowingClock;
  #examinerToken?: string;
  #candidateToken?: string;
  #needsToken?: string;
  #docs = new Map<string, string>();
  #mirrors = new Map<string, QuestionMirror>();
  #integrity: { kind: IntegrityKind; detail: string }[] = [];
  #integrityBusy = false;
  #integritySeq = 0;
  #nonce: string;
  #applying = false;
  #opening = false;
  #serverState: ExamState;
  #link: LinkState = 'up';
  #linkText = '';
  #halted?: string;
  #disposed = false;
  #tail: Promise<unknown> = Promise.resolve();
  #unknown?: Unknown;
  #confirmSent = false;
  #missingAccepted?: string;
  #offer?: Missing[];
  #retry?: unknown;
  #attempts = 0;
  #recovering = false;
  #pollTimer?: unknown;
  #listeners = new Set<(e: SittingEvent) => void>();
  #lastText = '';
  #lastSay = '';
  #unsubscribe: () => void = () => {};
  #receipt?: Envelope;
  #record?: { envelope: Envelope; check: RecordCheck };

  private constructor(o: CreateOptions, view: ServerView, token: string, key: ServerKey) {
    this.server = o.server;
    this.key = key;
    this.id = view.id;
    this.candidate = o.candidate;
    this.#timers = o.timers ?? systemTimers;
    this.#clock = new FollowingClock(o.clock);
    this.#examinerToken = token;
    this.#serverState = view.state;
    this.#nonce = o.nonce ?? crypto.randomUUID();
    const qs = view.questions ?? [];
    this.session = new ExamSession(
      { ...o.paper, questions: o.paper.questions.map((q, i) => ({ ...q, id: qs[i]?.id })) },
      { modules: o.modules, clock: this.#clock, authority: { closed: () => this.#closedReason(), applying: () => this.#applying } },
    );
    this.#learnDocs(view);
    this.#unsubscribe = this.session.subscribe((e) => this.#onSession(e.entry));
  }

  /** Makes the session on the server, then the local one that follows it. Throws with words that can be shown. */
  static async create(o: CreateOptions): Promise<SignedSitting> {
    const p = await o.server.probe();
    if (!p.ok) throw new SittingError(`${probeMessage(p)} No signed sitting was made.`);
    const { paper } = o;
    const r = await o.server.call('POST', '/exam-sessions', {
      secret: o.secret,
      body: {
        title: paper.title, examiningBody: paper.examiningBody, mode: paper.mode, baseMinutes: paper.baseMinutes, candidate: o.candidate,
        ...(paper.compensatoryMinutes === undefined ? {} : { compensatoryMinutes: paper.compensatoryMinutes }),
        questions: paper.questions.map(({ number, text, marks, module }) => ({ text, module, ...(number === undefined ? {} : { number }), ...(marks === undefined ? {} : { marks }) })),
      },
    });
    if (r.k !== 'ok') throw new SittingError(`${refusalText(r)} No signed sitting was made here.`);
    const view = readView(r.body);
    if (!view || view.mode !== paper.mode || view.state !== 'draft') throw new SittingError('The server’s answer is not a new SCRIBE exam session. No signed sitting was made.');
    const bad = await tokenFault(r.body.examiner_token, p.key, { sid: view.id, role: 'examiner', mode: paper.mode, candidate: o.candidate });
    if (bad) throw new SittingError(`The server’s answer cannot be trusted: ${bad}. No signed sitting was made.`);
    const s = new SignedSitting(o, view, r.body.examiner_token as string, p.key);
    const diff = s.#differs(view);
    if (diff) {
      s.dispose();
      throw new SittingError(`The server made something else than was asked (${diff}). No signed sitting was made.`);
    }
    s.#schedulePoll();
    return s;
  }

  // ---------------------------------------------------------------- reading
  get hasExaminer(): boolean {
    return this.#examinerToken !== undefined;
  }
  get hasCandidate(): boolean {
    return this.#candidateToken !== undefined && !this.#needsToken;
  }
  get halted(): string | undefined {
    return this.#halted;
  }
  /** After a refused submission: exactly what would be missing, if the candidate chooses to go on. */
  get offer(): readonly Missing[] | undefined {
    return this.#offer;
  }
  /** The candidate keeps writing instead. */
  clearOffer(): void {
    this.#offer = undefined;
    this.#changed();
  }
  get receipt(): Envelope | undefined {
    return this.#receipt;
  }
  get record(): { envelope: Envelope; check: RecordCheck } | undefined {
    return this.#record;
  }
  subscribe(fn: (e: SittingEvent) => void): () => void {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }

  /** What is on this device and not in the signed answer. Empty: everything is confirmed. */
  missing(): Missing[] {
    this.collect();
    return [...this.#mirrors.values()]
      .map((m) => m.status())
      .filter((q) => q.words.length || q.changes || q.outOfStep)
      .map((q) => ({ id: q.id, number: q.number, words: q.words, keptLate: q.keptLate, changes: q.changes, ...(q.outOfStep ? { why: q.outOfStep } : {}) }));
  }

  status(): SignedStatus {
    const questions = [...this.#mirrors.values()].map((m) => m.status());
    const broken = questions.filter((q) => q.outOfStep);
    const words = questions.reduce((n, q) => n + (q.outOfStep ? 0 : q.words.length), 0);
    const changes = questions.reduce((n, q) => n + (q.outOfStep ? 0 : q.changes), 0);
    const late = questions.reduce((n, q) => n + q.lateWaiting.length, 0);
    const waiting = [words ? `${plural(words, 'piece')} of dictation` : '', changes ? plural(changes, 'change') : ''].filter(Boolean).join(' and ');
    const parts: string[] = [];
    if (this.#halted) parts.push(`This sitting is no longer signed. ${this.#halted} Everything said and written is kept on this device, and is not signed.`);
    else {
      if (this.#link !== 'up') parts.push(`${this.#linkText} You can go on. Nothing more reaches the signed record until it is back; the server stamps words when they arrive, and words that arrive after it closes are not part of the signed answer.`);
      if (this.#needsToken) parts.push(this.#needsToken);
      if (waiting) parts.push(`${waiting} still to be sent to the server.`);
      if (late) parts.push(`${plural(late, 'refused attempt')} still to be sent to the server’s late record.`);
      for (const q of questions) if (q.note && !q.outOfStep) parts.push(`Question ${q.number}: ${q.note}`);
      for (const q of broken) parts.push(`Question ${q.number} is out of step with the signed record. ${q.outOfStep} Your words are kept on this device and are not part of the signed answer from there on.`);
      if (!parts.length) parts.push(this.#mirrors.size ? 'Signed sitting: everything so far is in the server’s record.' : 'Signed sitting: the server has this paper.');
    }
    return {
      link: this.#link, linkText: this.#linkText, halted: this.#halted, needsToken: this.#needsToken, serverState: this.#serverState, questions,
      text: parts.join(' '), tone: this.#halted || broken.length ? 'bad' : this.#link !== 'up' || this.#needsToken || waiting || late ? 'waiting' : 'ok',
    };
  }

  // ---------------------------------------------------------------- credentials
  /** A new examiner token. The one before it stops working everywhere: the server replaces it. */
  async unlockConsole(secret: string): Promise<void> {
    this.#examinerToken = await this.#issue('examiner', secret);
    this.#changed();
    void this.poll();
  }
  /** A new candidate token. The one before it stops working everywhere. Uses the secret once. */
  async admitCandidate(secret: string): Promise<void> {
    this.#candidateToken = await this.#issue('candidate', secret);
    this.#needsToken = undefined;
    this.#changed();
    this.#kick();
  }
  /** Hand-over to the candidate: from here on the page holds no examiner authority. */
  dropExaminer(): void {
    if (this.#unknown) throw new SittingError(`${this.#unknown.what}: it is still not known whether the server accepted it. Wait for the answer before handing over.`);
    this.#examinerToken = undefined;
    this.#changed();
  }
  async #issue(role: 'candidate' | 'examiner', secret: string): Promise<string> {
    if (this.#halted) throw new SittingError(this.#halted);
    const p = await this.server.probe(); // the secret goes only to the server this sitting was made on
    if (!p.ok) {
      if (p.kind === 'other_key') this.#halt(p.message);
      throw new SittingError(probeMessage(p));
    }
    const r = await this.server.call('POST', `/exam-sessions/${this.id}/tokens`, { secret, body: { role } });
    if (r.k !== 'ok') throw new SittingError(refusalText(r));
    const bad = await tokenFault(r.body.token, this.key, { sid: this.id, role, mode: this.session.mode, candidate: this.candidate });
    if (bad || r.body.role !== role) throw new SittingError(`The server’s answer cannot be trusted: ${bad ?? 'the token is for another role'}.`);
    return r.body.token as string;
  }

  // ---------------------------------------------------------------- the examiner: server first
  editPaper(patch: { title?: string; examiningBody?: string; baseMinutes?: number; compensatoryMinutes?: number | null }, by: string): Promise<void> {
    const { title, examiningBody, baseMinutes, compensatoryMinutes } = patch;
    const body = { title, examiningBody, baseMinutes, compensatoryMinutes };
    return this.#act('The paper settings', 'PATCH', '/paper', { ...body, by }, (v) => (title === undefined || v.paper.title === title) && (examiningBody === undefined || v.paper.examiningBody === examiningBody)
      && (baseMinutes === undefined || v.paper.baseMinutes === baseMinutes) && (compensatoryMinutes == null || v.paper.compensatoryMinutes === compensatoryMinutes), () => {
      this.session.editPaper(body, by);
      this.#candidateToken = undefined; // it carries the compensatory time, so the server would refuse it
    });
  }
  async addQuestion(q: QuestionInput, by: string): Promise<void> {
    this.#sameNumber(q.number);
    const before = this.session.questions().length;
    let id: string | undefined;
    await this.#act('Adding the question', 'POST', '/questions', { ...questionBody(q), by }, (v) => {
      id = v.questions?.[before]?.id;
      return v.questions?.length === before + 1;
    }, () => void this.session.addQuestion({ ...q, id }, by));
  }
  async editQuestion(id: string, patch: Partial<Omit<QuestionInput, 'id'>>, by: string): Promise<void> {
    this.#sameNumber(patch.number, id);
    const want = questionBody(patch);
    await this.#act('The edit of the question', 'PATCH', `/questions/${id}`, { ...want, by }, (v) => {
      const q = v.questions?.find((x) => x.id === id);
      return !!q && q.approved === false && Object.entries(want).every(([k, x]) => q[k] === (typeof x === 'string' && k === 'number' ? x.trim() : x));
    }, () => void this.session.editQuestion(id, patch, by));
  }
  removeQuestion(id: string, by: string): Promise<void> {
    return this.#act('Removing the question', 'POST', `/questions/${id}:remove`, { by }, (v) => !v.questions?.some((q) => q.id === id), () => this.session.removeQuestion(id, by));
  }
  approveQuestion(id: string, by: string): Promise<void> {
    return this.#act('The approval', 'POST', `/questions/${id}:approve`, { by }, (v) => v.questions?.find((q) => q.id === id)?.approved === true, () => this.session.approveQuestion(id, by));
  }
  start(by: string): Promise<void> {
    return this.#act('The start', 'POST', ':start', { by }, (v) => v.state !== 'draft' && v.state !== 'questions_approved', () => this.session.start(by), true);
  }
  pause(reason: string, by: string): Promise<void> {
    return this.#act('The pause', 'POST', ':pause', { reason, by }, (v) => v.state === 'paused', () => this.session.pause(reason, by));
  }
  resume(by: string): Promise<void> {
    return this.#act('The resumption', 'POST', ':resume', { by }, (v) => v.state !== 'paused', () => this.session.resume(by), true);
  }
  addExtraTime(minutes: number, reason: string, by: string): Promise<void> {
    const before = this.session.timing().extra.length;
    return this.#act('The extra time', 'POST', ':extend', { minutes, reason, by }, (v) => v.timing.extra.length > before, () => this.session.addExtraTime(minutes, reason, by), true);
  }

  /** The server signs first. Then this device checks its own copy, then the signed record is fetched and compared. */
  signOff(by: string): Promise<SignOffResult & { local?: SignOffResult }> {
    return this.#serial(async () => {
      const token = this.#needExaminer();
      const r = await this.server.call('POST', `/exam-sessions/${this.id}:sign-off`, { token, body: { by } });
      if (r.k !== 'ok') this.#examinerRefused(r, { what: 'The sign-off', accepted: (v) => v.state === 'signed_off', apply: () => void this.session.signOff(by) });
      if (r.body.ok !== true) return { ok: false, problems: Array.isArray(r.body.problems) ? r.body.problems.map(String) : ['The server refused.'], withheld: this.session.withheld() };
      if (isEnvelope(r.body.receipt)) this.#receipt = r.body.receipt;
      this.#serverState = 'signed_off';
      const local = this.#apply(() => this.session.signOff(by));
      await this.#fetchRecord(token);
      this.#changed();
      return { ok: true, problems: [], withheld: local.withheld, local };
    });
  }
  /** Downloads the signed record again and checks it. */
  fetchRecord(): Promise<RecordCheck> {
    return this.#serial(async () => {
      await this.#fetchRecord(this.#needExaminer());
      return this.#record!.check;
    });
  }
  async #fetchRecord(token: string): Promise<void> {
    const r = await this.server.call('GET', `/exam-sessions/${this.id}/bundle`, { token });
    if (r.k !== 'ok') throw new SittingError(`The signed record could not be downloaded. ${refusalText(r)}`);
    const check = await checkRecord(r.body, { key: this.key, pinned: this.server.pinned, sessionId: this.id, candidate: this.candidate, session: this.session, receipt: this.#receipt });
    if (!isEnvelope(r.body)) throw new SittingError(check.problems.join(' '));
    this.#record = { envelope: r.body, check };
    this.#changed();
  }

  #sameNumber(number: string | undefined, id?: string): void {
    // the client also reads number words ("two" is "2"); the server would take it, and the two would part
    if (number !== undefined && this.session.paper().questions.some((q) => q.id !== id && questionNumber(q.number) === questionNumber(number))) {
      throw new SittingError(`There is already a question ${number}.`);
    }
  }
  #needExaminer(): string {
    if (this.#halted) throw new SittingError(this.#halted);
    if (!this.#examinerToken) throw new SittingError('The console is locked. Type the examiner’s secret to open it.');
    if (this.#unknown) throw new SittingError(`${this.#unknown.what}: it is still not known whether the server accepted it. The page is asking. Nothing else is sent meanwhile.`);
    return this.#examinerToken;
  }
  /** Throws, in words. A lost answer is remembered, and the server is asked what happened. */
  #examinerRefused(r: Exclude<Reply, { k: 'ok' }>, unknown: Unknown): never {
    if (answerless(r)) {
      this.#unknown = unknown;
      this.#noAnswer(r);
      throw new SittingError(`${unknown.what}: the server did not answer, so it is not known whether it was accepted. Nothing was changed here. The page will ask the server.`);
    }
    if (r.k === 'refused' && (isTokenReason(r.reason) || r.reason === 'wrong_role')) {
      this.#examinerToken = undefined;
      this.#changed();
      throw new SittingError(`${r.detail} Type the examiner’s secret again.`);
    }
    throw new SittingError(refusalText(r));
  }
  #act(what: string, method: 'POST' | 'PATCH', path: string, body: Json, accepted: (v: ServerView) => boolean, apply: () => void, opens = false): Promise<void> {
    return this.#serial(async () => {
      const token = this.#needExaminer();
      if (opens) {
        // words for the late record must not be on their way while the server reopens
        this.#opening = true;
        await Promise.all([...this.#mirrors.values()].map((m) => m.lateIdle()));
      }
      try {
        const r = await this.server.call(method, `/exam-sessions/${this.id}${path}`, { token, body });
        if (r.k !== 'ok') this.#examinerRefused(r, { what, accepted, apply });
        const v = readView(r.body);
        if (!v || v.id !== this.id) {
          this.#halt('The server’s answer to an examiner action was not a SCRIBE exam session.');
          throw new SittingError(this.#halted!);
        }
        accepted(v); // an added question takes its id from here
        this.#learnDocs(v);
        this.#serverState = v.state;
        this.#apply(apply);
        this.#follow(v);
      } finally {
        this.#opening = false;
        this.#changed();
      }
      if (this.#halted) throw new SittingError(this.#halted);
    });
  }
  /** Runs a local change the server has accepted. If it is refused here, the two have parted: stop. */
  #apply<T>(fn: () => T): T {
    this.#applying = true;
    try {
      return fn();
    } catch (e) {
      this.#halt(`The server accepted something this device refuses (${(e as Error).message}).`);
      throw new SittingError(this.#halted!);
    } finally {
      this.#applying = false;
    }
  }

  // ---------------------------------------------------------------- the candidate
  /** Like ExamSession.handle; submission goes to the server first, so it answers later. */
  handle(text: string, opts: HandleOpts = {}): Result | Promise<Result> {
    const trimmed = text.trim();
    const p = stripPrefix(trimmed);
    const isCommand = !!opts.asCommand || p.prefixed;
    const body = p.body.replace(/[.!?]+$/, '');
    const cmd = isCommand ? parseExamCommand(body) : undefined;
    const pending = this.session.awaitingSubmitConfirm;
    if (isCommand && /^(?:is my (?:work|answer|paper) (?:saved|on the server|signed)|(?:what is (?:the )?)?(?:server|signing) status)$/i.test(body)) return reply(this.status().text);
    if (isCommand && /^(?:submit|hand in)(?: (?:my |the )?answers?)? (?:anyway|without (?:them|those|these|the missing)(?: words)?)$/i.test(body)) return this.requestSubmit(true);
    if (cmd?.k === 'submit') return this.requestSubmit();
    if (cmd?.k === 'confirm' && (cmd.explicit || pending)) return this.confirmSubmit();
    if (cmd?.k === 'cancel' && pending) return this.cancelSubmit();
    const r = this.session.handle(text, opts);
    if (pending && !this.session.awaitingSubmitConfirm) void this.#serial(() => this.#tellCancelled());
    this.collect();
    return r;
  }

  requestSubmit(without = false): Promise<Result> {
    return this.#serial(() => this.#requestSubmit(without));
  }
  async #requestSubmit(without: boolean): Promise<Result> {
    this.#offer = undefined;
    this.collect();
    this.#kick();
    await this.#flushed();
    const blocked = this.#cannotSubmit();
    if (blocked) return refuse(blocked);
    const missing = this.missing();
    if (missing.length && !without) {
      this.#offer = missing;
      this.#changed();
      return refuse(`Not handed in, because not everything is in the signed record. ${missingText(missing)} You can wait for it to be sent. To hand in without it, say “submit without them”: it would stay on this device and would not be in the signed answer.`, 'unsent');
    }
    const r = await this.#asCandidate(`/exam-sessions/${this.id}:submit`, { step: 'request' });
    if (r.k !== 'ok') return this.#submitRefused(r, 'Nothing has been handed in.');
    if (r.body.awaitingSubmitConfirm !== true) return refuse('The server’s answer was not understood. Nothing has been handed in.');
    this.#missingAccepted = signature(missing);
    const local = this.#applyResult(() => this.session.requestSubmit());
    this.#changed();
    return missing.length ? { ...local, say: `${local.say} ${missingText(missing)} That will not be in the signed answer.` } : local;
  }

  confirmSubmit(): Promise<Result> {
    return this.#serial(async () => {
      if (!this.session.awaitingSubmitConfirm) return refuse('Nothing was submitted. Say “submit” first, then “confirm submit”.', 'policy_forbidden');
      this.collect();
      await this.#flushed();
      const blocked = this.#cannotSubmit();
      if (blocked) return refuse(blocked);
      if (signature(this.missing()) !== this.#missingAccepted) {
        await this.#cancel();
        return refuse('Not handed in: what is missing from the signed record has changed since you were asked. Say “submit” again to hear it.', 'unsent');
      }
      this.#confirmSent = true;
      const r = await this.#asCandidate(`/exam-sessions/${this.id}:submit`, { step: 'confirm' });
      if (r.k !== 'ok') {
        if (answerless(r)) {
          this.#noAnswer(r);
          return refuse('The server did not answer, so it is not known whether your answers were handed in. The page is asking the server. Do not close it.');
        }
        this.#confirmSent = false;
        await this.#cancel();
        return this.#submitRefused(r, 'Nothing has been handed in.');
      }
      if (r.body.state !== 'submitted') return refuse('The server’s answer was not understood. The page will ask it whether your answers were handed in.');
      this.#checkHeads(r.body.heads);
      return this.#submitted();
    });
  }
  cancelSubmit(): Promise<Result> {
    return this.#serial(async () => {
      const local = this.session.cancelSubmit();
      await this.#tellCancelled();
      return local;
    });
  }

  #submitted(): Result {
    this.#confirmSent = false;
    this.#serverState = 'submitted';
    const r = this.#applyResult(() => {
      if (!this.session.awaitingSubmitConfirm) this.session.requestSubmit();
      return this.session.confirmSubmit();
    });
    this.#changed();
    this.#kick();
    return r;
  }
  #applyResult(fn: () => Result): Result {
    const r = this.#apply(fn);
    if (!r.ok) this.#halt(`The server accepted the submission and this device refused it (${r.say}).`);
    return r;
  }
  #checkHeads(x: unknown): void {
    const heads = Array.isArray(x) ? (x as QuestionHeads[]) : [];
    for (const m of this.#mirrors.values()) {
      if (m.outOfStep) continue;
      if (canonical(heads.find((h) => h.id === m.id) ?? null) !== canonical(m.heads())) m.stop('The heads the server recorded at submission are not the ones it gave this page.');
    }
  }
  #cannotSubmit(): string | undefined {
    if (this.#halted) return `${this.#halted} It cannot be handed in to the server. Nothing has been handed in. Call the examiner.`;
    if (this.#link !== 'up') return `${this.#linkText} Your answers cannot be handed in until it is back. Nothing has been handed in. ${missingText(this.missing())}`.trim();
    if (!this.#candidateToken || this.#needsToken) return `${this.#needsToken ?? 'This page has no token for the candidate.'} Nothing has been handed in.`;
    return undefined;
  }
  async #submitRefused(r: Exclude<Reply, { k: 'ok' }>, tail: string): Promise<Result> {
    if (answerless(r)) this.#noAnswer(r);
    else if (r.k === 'refused' && isTokenReason(r.reason)) this.#tokenRefused(r.detail);
    else void this.poll();
    return refuse(`${refusalText(r)} ${tail}`, r.k === 'refused' ? r.code : undefined);
  }
  async #cancel(): Promise<void> {
    if (this.session.awaitingSubmitConfirm) this.session.cancelSubmit();
    await this.#tellCancelled();
  }
  /** The server may still think a submission is half made. Other input here cancelled it, so it is told. */
  async #tellCancelled(): Promise<void> {
    if (!this.#candidateToken || this.#link !== 'up' || this.#halted) return; // the next poll tells it
    const r = await this.#asCandidate(`/exam-sessions/${this.id}:submit`, { step: 'cancel' });
    if (r.k !== 'ok' && answerless(r)) this.#noAnswer(r);
  }

  /** Browser events: kept here, and reported to the server when it can be reached. */
  recordIntegrity(kind: IntegrityKind, detail = ''): void {
    this.session.recordIntegrity(kind, detail);
    // numbered and timed by this device, so one that is sent twice is recognisable
    this.#integrity.push({ kind, detail: `${detail} (device event ${++this.#integritySeq}, device time ${new Date(this.#clock.wall()).toISOString()})`.slice(0, 300) });
    void this.#pumpIntegrity();
  }
  async #pumpIntegrity(): Promise<void> {
    if (this.#integrityBusy) return;
    this.#integrityBusy = true;
    try {
      while (this.#integrity.length && this.#ready()) {
        const r = await this.#asCandidate(`/exam-sessions/${this.id}/integrity`, { ...this.#integrity[0] });
        if (r.k === 'network' || r.k === 'odd') return this.#lost();
        if (r.k === 'busy') return this.#later(() => void this.#pumpIntegrity(), 1);
        if (r.k === 'refused' && isTokenReason(r.reason)) return this.#tokenRefused(r.detail);
        this.#integrity.shift(); // accepted, or refused for good: the local log holds it
      }
    } finally {
      this.#integrityBusy = false;
    }
  }

  // ---------------------------------------------------------------- the mirror
  /** Queues everything the engines hold that is not queued yet. */
  collect(): void {
    if (this.#halted || this.#disposed) return;
    for (const m of this.#mirrors.values()) m.collect();
  }
  /** "Try now": the network is back, or someone pressed the button. */
  retryNow(): void {
    if (this.#link !== 'up') {
      if (this.#retry !== undefined) this.#timers.clear(this.#retry);
      this.#retry = undefined;
      void this.#recover();
    } else this.#kick();
  }

  #onSession(entry: SessionEntry | undefined): void {
    if (entry && (entry.kind === 'late_attempt' || entry.kind === 'early_attempt')) {
      const d = entry.data as Record<string, string>;
      this.#mirrors.get(d.question)?.addLate(d.text, d.layer, d.source, d.channel);
    }
    this.collect();
  }
  #learnDocs(v: ServerView): void {
    for (const q of v.questions ?? []) {
      const had = this.#docs.get(q.id);
      if (had !== undefined && had !== q.document_id) return this.#halt('The server changed which document belongs to a question.');
      this.#docs.set(q.id, q.document_id);
      const known = this.#mirrors.get(q.id);
      if (known) known.number = q.number;
      else {
        const id = q.id;
        this.#mirrors.set(id, new QuestionMirror(id, q.number, q.document_id, () => this.session.engine(id).store, this.#linkFor(), `${this.#nonce}-${id}`));
      }
    }
    if (v.questions) for (const id of [...this.#mirrors.keys()]) if (!v.questions.some((q) => q.id === id)) this.#mirrors.delete(id);
  }
  #linkFor(): Link {
    return {
      ready: () => this.#ready(),
      serverClosed: () => !this.#opening && this.#serverState !== 'live' && this.#serverState !== 'signed_off',
      call: (path, body, idempotencyKey) => this.#asCandidate(path, body, idempotencyKey),
      lost: () => this.#lost(),
      tokenRefused: (detail) => this.#tokenRefused(detail),
      closedByServer: (state) => {
        if (STATES.includes(state)) this.#serverState = state as ExamState;
        void this.poll();
      },
      changed: () => this.#changed(),
      later: (fn, attempt) => this.#later(fn, attempt),
    };
  }
  /** A call with the candidate's token. If the token was replaced while the call was away, it is made again with the new one. */
  async #asCandidate(path: string, body: Json, idempotencyKey?: string): Promise<Reply> {
    for (;;) {
      const token = this.#candidateToken;
      const r = await this.server.call('POST', path, { token, body, idempotencyKey });
      if (r.k !== 'refused' || !isTokenReason(r.reason) || token === this.#candidateToken || !this.#candidateToken) return r;
    }
  }
  #ready(): boolean {
    return this.#link === 'up' && !this.#halted && !this.#disposed && !!this.#candidateToken && !this.#needsToken;
  }
  #kick(): void {
    for (const m of this.#mirrors.values()) m.kick();
    void this.#pumpIntegrity();
  }
  #later(fn: () => void, attempt: number): void {
    this.#timers.set(() => {
      if (!this.#disposed) fn();
    }, backoff(attempt));
  }
  /** Waits until nothing is left to send, or it cannot be sent, or long enough. */
  async #flushed(): Promise<void> {
    if (!this.#sending()) return;
    await new Promise<void>((done) => {
      const end = () => {
        this.#timers.clear(t);
        off();
        done();
      };
      const t = this.#timers.set(end, FLUSH_MS);
      const off = this.subscribe(() => {
        if (!this.#sending() || !this.#ready()) end();
      });
      if (!this.#ready()) end();
    });
  }
  #sending(): boolean {
    return [...this.#mirrors.values()].some((m) => m.status().sending);
  }

  // ---------------------------------------------------------------- the link
  #closedReason(): string | undefined {
    // a server that cannot be reached does not close input: the words are queued, and that is said
    return this.#serverState === 'live' ? undefined : 'The server has closed input.';
  }
  #noAnswer(r: Reply): void {
    if (r.k === 'busy') void this.poll();
    else this.#lost();
  }
  #lost(): void {
    if (this.#halted || this.#disposed || this.#link !== 'up') return;
    this.#setLink('down', `The SCRIBE server at ${this.server.base} does not answer.`);
    this.#attempts = 0;
    this.#scheduleRecover();
  }
  #setLink(link: LinkState, text: string): void {
    this.#link = link;
    this.#linkText = text;
    this.#changed();
  }
  #scheduleRecover(): void {
    if (this.#retry !== undefined || this.#halted || this.#disposed) return;
    this.#retry = this.#timers.set(() => {
      this.#retry = undefined;
      void this.#recover();
    }, backoff(++this.#attempts));
  }
  /** Asks who is there before anything is sent again. */
  async #recover(): Promise<void> {
    if (this.#halted || this.#disposed || this.#recovering) return;
    this.#recovering = true;
    const p = await this.server.probe().finally(() => (this.#recovering = false));
    if (this.#halted || this.#disposed) return;
    if (!p.ok) {
      if (p.kind === 'other_key') return this.#halt(p.message);
      this.#setLink(p.kind === 'offline' ? 'down' : 'wrong_service', p.message);
      return this.#scheduleRecover();
    }
    this.#attempts = 0;
    this.#setLink('up', '');
    await this.poll(); // what does the server say now? then the queues
    this.#kick();
  }
  #tokenRefused(detail: string): void {
    this.#needsToken = `The server no longer accepts this candidate’s token: ${detail} Your words are kept on this device and wait. Call the examiner.`;
    this.#changed();
  }
  /** The sitting stops being signed, in words. Nothing more is sent. Nothing said is lost. */
  #halt(why: string): void {
    if (this.#halted) return;
    this.#halted = why;
    this.#examinerToken = undefined;
    this.#candidateToken = undefined;
    for (const m of this.#mirrors.values()) m.stop(why);
    this.#changed();
  }

  // ---------------------------------------------------------------- following the server
  #schedulePoll(): void {
    if (this.#disposed || this.#halted) return;
    this.#pollTimer = this.#timers.set(() => {
      void this.poll().finally(() => this.#schedulePoll());
    }, POLL_MS);
  }
  /** Asks the server for the state of the sitting and follows it. Never submits. */
  poll(): Promise<void> {
    return this.#serial(() => this.#poll()).catch(() => undefined);
  }
  async #poll(): Promise<void> {
    if (this.#halted || this.#disposed || this.#link !== 'up') return;
    const token = this.#examinerToken ?? this.#candidateToken;
    const role = this.#examinerToken ? 'examiner' : 'candidate';
    if (!token || (role === 'candidate' && (this.#needsToken || this.session.state === 'submitted' || this.session.state === 'signed_off'))) return;
    if (this.session.state === 'signed_off' && !this.#unknown) return;
    const r = await this.server.call('GET', `/exam-sessions/${this.id}`, { token });
    if (r.k === 'network' || r.k === 'odd') return this.#lost();
    if (r.k === 'busy') return;
    if (r.k === 'refused') {
      if (r.code === 'session_closed') return this.#closedFor(String(r.body.state));
      if (isTokenReason(r.reason)) {
        if (role === 'examiner') {
          if (token !== this.#examinerToken) return; // replaced while the question was away
          this.#examinerToken = undefined;
          return this.#changed(`The examiner’s token stopped working: ${r.detail}`);
        }
        return token === this.#candidateToken ? this.#tokenRefused(r.detail) : undefined;
      }
      if (r.status === 404) return this.#halt('The server does not know this sitting: it was restarted with another store, or it is another server.');
      const p = await this.server.probe();
      return this.#halt(!p.ok && p.kind === 'other_key' ? p.message : `The server refuses this sitting: ${r.detail}`);
    }
    const v = readView(r.body);
    if (!v || v.id !== this.id || v.mode !== this.session.mode) return this.#halt('The server’s answer was not this sitting.');
    const u = this.#unknown;
    this.#unknown = undefined;
    this.#learnDocs(v);
    this.#serverState = v.state;
    if (u) {
      const yes = u.accepted(v);
      if (yes) this.#apply(u.apply);
      this.#changed(yes ? `${u.what}: the server had accepted it.` : `${u.what}: the server had not accepted it. Nothing was changed.`);
    }
    this.#follow(v);
    this.#changed();
    this.#kick();
  }

  /** Only a candidate token meets this: the answers are handed in. */
  #closedFor(state: string): void {
    if (state !== 'submitted' && state !== 'signed_off') return;
    if (this.#confirmSent) {
      const r = this.#submitted();
      this.#changed(r.say, 'assertive');
    } else if (this.session.state !== 'submitted' && this.session.state !== 'signed_off') this.#halt('The server says the answers were handed in, and it was not from this page.');
  }

  /** Brings the local session to the server's state. A difference that cannot be explained stops the sitting. */
  #follow(v: ServerView): void {
    const s = this.session;
    const by = 'SCRIBE server (the examiner’s name is in the server’s log)';
    const why = 'reported by the server';
    if (s.state === 'live' && v.state === 'live') {
      const off = v.timing.usedMs - s.timing().usedMs;
      if (Math.abs(off) > SYNC_MS) this.#clock.shift(off);
    }
    try {
      for (const x of v.timing.extra.slice(s.timing().extra.length)) this.#apply(() => s.addExtraTime(x.minutes, x.reason, x.by));
      if (s.state !== v.state) {
        if (this.#confirmSent && v.state === 'submitted') this.#submitted();
        else if (s.state === 'live' && v.state === 'paused') this.#apply(() => s.pause(why, by));
        else if (s.state === 'paused' && (v.state === 'live' || v.state === 'time_up')) this.#apply(() => s.resume(by));
        else if (s.state === 'questions_approved' && (v.state === 'live' || v.state === 'paused' || v.state === 'time_up')) this.#apply(() => s.start(by));
      }
      if (s.state === 'live' && v.state === 'paused') this.#apply(() => s.pause(why, by));
      if (s.state === 'live' && v.state === 'time_up') this.#apply(() => s.endTime());
      if (s.state === 'submitted' && v.state === 'signed_off') this.#apply(() => s.signOff(by));
    } catch {
      return; // halted, with the reason
    }
    if (this.#confirmSent && v.state !== 'submitted' && v.state !== 'signed_off') {
      this.#confirmSent = false;
      if (s.awaitingSubmitConfirm) s.cancelSubmit();
      this.#changed('Your answers were not handed in: the server did not receive the confirmation. Say “submit” again.', 'assertive');
    } else if (s.awaitingSubmitConfirm && !v.awaitingSubmitConfirm && v.state !== 'submitted') {
      s.cancelSubmit();
      this.#changed('The server is no longer waiting for your confirmation. Nothing was handed in. Say “submit” again.', 'assertive');
    } else if (!s.awaitingSubmitConfirm && v.awaitingSubmitConfirm) void this.#serial(() => this.#tellCancelled());
    const diff = this.#differs(v);
    if (diff) this.#halt(`The server’s sitting is not the one on this device (${diff}).`);
  }

  /** What differs between the server's view and the local session, or undefined. */
  #differs(v: ServerView): string | undefined {
    const s = this.session;
    const { questions, ...paper } = s.paper();
    if (v.state !== s.state) return `it is ${v.state.replace('_', ' ')} there and ${s.state.replace('_', ' ')} here`;
    if (canonical(v.paper) !== canonical(paper)) return 'the paper settings differ';
    if (canonical(v.timing.extra) !== canonical(s.timing().extra) || v.timing.totalMs !== s.timing().totalMs) return 'the time allowed differs';
    if (!v.questions) return undefined; // a candidate token sees none before the start
    if (canonical(v.questions.map(({ document_id: _d, approved: _a, ...q }) => q)) !== canonical(questions)) return 'the questions differ';
    if (v.questions.some((q) => q.approved !== undefined) && canonical(v.questions.map((q) => q.approved)) !== canonical(s.questions().map((q) => q.approved))) return 'the approvals differ';
    return undefined;
  }

  // ---------------------------------------------------------------- inside
  /** Session-level calls run one at a time, so a poll never overtakes an action. */
  #serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#tail.then(fn, fn);
    this.#tail = run.catch(() => undefined);
    return run;
  }
  /** Tells the page. `say` is announced; a worse status is announced by itself, once. */
  #changed(say = '', politeness: SittingEvent['politeness'] = 'polite'): void {
    const st = this.status();
    const key = `${st.link}|${st.halted ?? ''}|${st.needsToken ?? ''}|${st.questions.map((q) => q.outOfStep ?? '').join('|')}`;
    if (!say && key !== this.#lastText) {
      const first = this.#lastText === '';
      if (!(first && st.tone === 'ok')) say = st.text;
      politeness = st.tone === 'bad' || st.needsToken ? 'assertive' : 'polite';
    }
    this.#lastText = key;
    if (say && say === this.#lastSay) say = '';
    else if (say) this.#lastSay = say;
    for (const l of [...this.#listeners]) l({ say, politeness });
  }
  /** The page lets go of the sitting. The server's session goes on as it is; nothing is submitted. */
  dispose(): void {
    this.#disposed = true;
    this.#unsubscribe();
    this.#examinerToken = undefined;
    this.#candidateToken = undefined;
    if (this.#retry !== undefined) this.#timers.clear(this.#retry);
    if (this.#pollTimer !== undefined) this.#timers.clear(this.#pollTimer);
  }
}

// ---------------------------------------------------------------- words
const reply = (say: string): Result => ({ ok: true, say, politeness: 'polite', kind: 'command' });
const refuse = (say: string, code?: string): Result => ({ ok: false, say, politeness: 'assertive', kind: 'error', ...(code ? { code } : {}) });

const questionBody = (q: Partial<QuestionInput>): Json => Object.fromEntries((['number', 'text', 'marks', 'module'] as const).filter((k) => q[k] !== undefined).map((k) => [k, q[k]]));

export function refusalText(r: Exclude<Reply, { k: 'ok' }>): string {
  switch (r.k) {
    case 'network': return 'The SCRIBE server did not answer.';
    case 'odd': return 'What answered is not the SCRIBE server.';
    case 'busy': return `The SCRIBE server cannot do it now: ${r.detail}`;
    case 'refused': return `The server refused: ${r.detail}`;
  }
}

const signature = (m: Missing[]): string => canonical(m.map(({ id, words, changes }) => ({ id, words, changes })));

/** Exactly what is not in the signed answer. */
export function missingText(missing: readonly Missing[]): string {
  return missing
    .map((m) => {
      const bits = [
        m.words.length ? `these words are not in the signed answer: ${m.words.map((w) => `“${w}”`).join('; ')}` : '',
        m.changes ? `${plural(m.changes, 'change')} to the written answer ${m.changes === 1 ? 'is' : 'are'} not in it` : '',
        m.keptLate.length ? `the server keeps ${m.keptLate.length === m.words.length ? 'the words' : plural(m.keptLate.length, 'piece')} in its late record, outside the answer` : '',
      ].filter(Boolean);
      return `Question ${m.number}: ${bits.length ? bits.join('; ') : 'it is out of step with the signed record'}.`;
    })
    .join(' ');
}

const SITTINGS = new WeakMap<ExamSession, SignedSitting>();
/** The signed sitting a session belongs to. Undefined: an unsigned one. */
export const signedOf = (s: ExamSession): SignedSitting | undefined => SITTINGS.get(s);
export const rememberSigned = (x: SignedSitting): void => void SITTINGS.set(x.session, x);

/** One truthful sentence or two about signing, for every file made from a signed sitting. */
export function signingStatement(x: SignedSitting): string {
  const own = `This file was made on the candidate’s device from the local copy, and is not itself signed. What is left out of the answer was worked out on the device. ${WITHHELD_UNKNOWN}`;
  if (x.halted) return `${own} The sitting began as a signed one and stopped being signed: ${x.halted}`;
  const r = x.record;
  if (!r) {
    const missing = x.missing();
    return `${own} The SCRIBE server keeps its own record of sitting ${x.id}; it has not been compared with this copy.${missing.length ? ` Not in the server’s record: ${missingText(missing)}` : ''}`;
  }
  const c = r.check;
  const where = `The SCRIBE server’s signed record of sitting ${x.id} has the digest ${c.digest} (key ${c.kid}). ${c.keyNote}`;
  const sig = c.signature === 'valid' ? 'Its signature was checked in this browser.' : c.signature === 'unsupported' ? 'Its signature was NOT checked: this browser cannot check Ed25519.' : 'Its signature is NOT valid.';
  if (c.problems.length) return `${own} ${where} ${sig} The record has problems: ${c.problems.join(' ')}`;
  if (c.differences.length) return `${own} ${where} ${sig} This copy differs from it: ${c.differences.join(' ')}`;
  return `${own} ${where} ${sig} Every word and every change here is the same in it. ${c.notCompared}`;
}

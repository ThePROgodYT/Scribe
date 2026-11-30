// A stand-in for the SCRIBE server, for tests only. It keeps its own clock, chains and tokens and signs with a real
// Ed25519 key, so the checks the client makes are real ones. backend/ is the reference; e2e.test.ts runs against it.

import { canonical, clone } from '../../air/canonical';
import { Ledger, LedgerEntry } from '../../air/ledger';
import { sha256, sha256Bytes } from '../../air/sha256';
import { opHash } from '../../air/store';
import type { AirNode, Op, OpSpec } from '../../air/types';
import { SessionLog, SessionKind, ExamActor } from '../log';
import { ExamClock, ExamState, Question, compensatoryRule, defaultCompensatory } from '../types';
import type { Json, Timers } from './server';

export const SECRET = 'correct horse battery staple';

export class ManualTimers implements Timers {
  #jobs: { at: number; fn: () => void; id: number }[] = [];
  #t = 0;
  #n = 0;
  set = (fn: () => void, ms: number): number => {
    this.#jobs.push({ at: this.#t + ms, fn, id: ++this.#n });
    return this.#n;
  };
  clear = (id: unknown): void => {
    this.#jobs = this.#jobs.filter((j) => j.id !== id);
  };
  /** Runs what is due, letting answers arrive in between. */
  async advance(ms: number): Promise<void> {
    const end = this.#t + ms;
    for (;;) {
      await settle();
      const next = this.#jobs.filter((j) => j.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!next) break;
      this.#jobs = this.#jobs.filter((j) => j !== next);
      this.#t = next.at;
      next.fn();
    }
    this.#t = end;
    await settle();
  }
}

/** Lets promises (and WebCrypto) finish. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 40; i++) {
    await new Promise<void>((r) => {
      const c = new MessageChannel();
      c.port1.onmessage = () => {
        c.port1.close();
        r();
      };
      c.port2.postMessage(0);
    });
  }
  await new Promise((r) => setTimeout(r, 0));
}

export class ManualClock implements ExamClock {
  t = 1000;
  mono = (): number => this.t;
  wall = (): number => 1_800_000_000_000 + this.t;
  minutes(n: number): void {
    this.t += n * 60000;
  }
}

const b64url = (b: Uint8Array | string): string => {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : b;
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export interface Sent {
  method: string;
  path: string; // below /v1
  url: string;
  headers: Record<string, string>;
  body: Json;
}

/** What happens to one request: undefined is an ordinary answer. */
export type Fault = 'network' | 'lost' | 'html' | 'busy' | undefined;

class Refused extends Error {
  constructor(readonly status: number, readonly code: string, readonly detail: string, readonly extra: Json = {}) {
    super(detail);
  }
}

interface Doc {
  ledger: Ledger;
  ops: Op[];
  nodes: Map<string, AirNode>;
  qid: string;
}

export class TestServer {
  readonly clock = new ManualClock();
  readonly sent: Sent[] = [];
  fault: (s: Sent) => Fault = () => undefined;
  tamper: (s: Sent, body: Json) => Json = (_s, b) => b;
  /** set to hold every answer until it resolves */
  hold?: Promise<void>;
  health: unknown = { status: 'ok', pandoc: { version: '3.5', api_version: [1, 23] }, typst: { version: '0.13' } };
  publicKey = '';
  kid = '';
  refuseSecret = false;
  /** restarted without its store */
  forgot = false;

  state: ExamState = 'draft';
  mode = 'scribe';
  title = '';
  body = '';
  base = 0;
  override?: number;
  candidate = '';
  questions: Question[] = [];
  approved = new Set<string>();
  extra: { minutes: number; reason: string; by: string }[] = [];
  pending = false;
  used = 0;
  runningFrom?: number;
  late: { question: string; text: string; state: string }[] = [];
  integrity: Json[] = [];
  docs = new Map<string, Doc>();
  log = new SessionLog();
  tokens = new Map<string, { role: string; state: 'good' | 'replaced' | 'closed' | 'expired' }>();
  remembered = new Map<string, { req: string; res: Json }>();
  #pair?: CryptoKeyPair;
  #n = 0;

  static async start(): Promise<TestServer> {
    const s = new TestServer();
    await s.newKey();
    return s;
  }
  async newKey(): Promise<void> {
    this.#pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', this.#pair.publicKey));
    this.publicKey = b64url(raw);
    this.kid = sha256Bytes(raw).slice(0, 16);
  }
  async sign(purpose: string, message: string): Promise<string> {
    return b64url(new Uint8Array(await crypto.subtle.sign('Ed25519', this.#pair!.privateKey, new TextEncoder().encode(`${purpose}\n${message}`))));
  }
  expire(role: string, state: 'expired' | 'replaced' = 'expired'): void {
    for (const t of this.tokens.values()) if (t.role === role) t.state = state;
  }
  doc(number: number): Doc {
    return this.docs.get(`d_q${number}`)!;
  }
  words(number: number): string[] {
    return this.doc(number).ledger.all().map((e) => e.text);
  }

  readonly fetch = (async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = String(input);
    const sent: Sent = { method: init.method ?? 'GET', url, path: url.replace(/^.*\/v1/, ''), headers: { ...(init.headers as Record<string, string>) }, body: init.body ? JSON.parse(String(init.body)) : {} };
    this.sent.push(sent);
    const f = this.fault(sent);
    if (this.hold) await this.hold;
    if (f === 'network') throw new TypeError('network');
    if (f === 'html') return new Response('<html>hello</html>', { status: 200 });
    if (f === 'busy') return this.#problem(503, 'busy', 'Busy.', {});
    let res: Response;
    try {
      const out = await this.#route(sent);
      res = new Response(JSON.stringify(this.tamper(sent, clone(out))), { status: 200 });
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      res = this.#problem(e.status, e.code, e.detail, e.extra);
    }
    if (f === 'lost') throw new TypeError('lost');
    return res;
  }) as typeof fetch;

  #problem(status: number, code: string, detail: string, extra: Json): Response {
    return new Response(JSON.stringify({ type: `https://scribe.local/problems/${code}`, title: code, status, detail, code, ...extra }), { status });
  }

  // ---------------------------------------------------------------- routes
  async #route(s: Sent): Promise<Json> {
    const { path: p, body: b } = s;
    if (p === '/health') return this.health as Json;
    if (p === '/keys') return { kid: this.kid, alg: 'Ed25519', public_key: this.publicKey };
    if (this.forgot) throw new Refused(404, 'not_found', 'There is no such exam session.');
    this.#tick();
    let m: RegExpMatchArray | null;
    if (p === '/exam-sessions') {
      this.#secret(s);
      this.mode = String(b.mode);
      this.title = String(b.title);
      this.body = String(b.examiningBody ?? '');
      this.base = Number(b.baseMinutes);
      this.override = b.compensatoryMinutes as number | undefined;
      this.candidate = String(b.candidate ?? '');
      this.#write('created', 'system', this.#paperMeta());
      for (const q of b.questions as Json[]) this.#addQuestion(q, 'system');
      return { ...this.view('examiner'), examiner_token: await this.#issue('examiner'), expires: 0 };
    }
    if (p === '/exam-sessions/s_1/tokens') {
      this.#secret(s);
      const role = String(b.role);
      if (role === 'candidate' && (this.state === 'submitted' || this.state === 'signed_off')) throw new Refused(423, 'session_closed', 'The answers have been submitted.', { state: this.state });
      return { token: await this.#issue(role), role, expires: 0 };
    }
    if ((m = p.match(/^\/documents\/(d_q\d+)\/(utterances|ops)$/))) return m[2] === 'utterances' ? this.#utterance(s, m[1]) : this.#ops(s, m[1]);
    if (!p.startsWith('/exam-sessions/s_1')) throw new Refused(404, 'not_found', 'There is no such thing.');
    const rest = p.slice('/exam-sessions/s_1'.length);
    if (rest === '') return this.view(this.#auth(s, ['candidate', 'examiner']));
    if (rest === ':submit') return this.#submit(s);
    if (rest === '/integrity') {
      this.#auth(s, ['candidate']);
      this.integrity.push(b);
      this.#write(b.kind as SessionKind, 'system', { detail: b.detail, state: this.state });
      return { recorded: true };
    }
    this.#auth(s, ['examiner']);
    const by = String(b.by ?? '').trim();
    if (rest === '/bundle') return this.#signed(this.record());
    if (!by) throw new Refused(403, 'policy_forbidden', 'An examiner action needs the examiner’s name.');
    if (rest === ':sign-off') {
      this.#need(['submitted'], 'sign off');
      this.state = 'signed_off';
      const e = this.#write('sign_off', 'examiner', { heads: this.heads(), withheld: [] }, by);
      return { ok: true, problems: [], receipt: await this.#signed({ format: 'scribe-sign-off-receipt@1', sessionId: 's_1', mode: this.mode, signedOffAt: e.ts, by, sessionLog: { count: e.seq, head: e.hash }, heads: this.heads() }) };
    }
    this.#examiner(rest, b, by);
    return this.view('examiner');
  }

  #examiner(rest: string, b: Json, by: string): void {
    const m = rest.match(/^\/questions\/(q\d+)(:approve|:remove)?$/);
    if (rest === '/paper') {
      if (typeof b.title === 'string') this.title = b.title;
      if (typeof b.examiningBody === 'string') this.body = b.examiningBody;
      if (typeof b.baseMinutes === 'number') this.base = b.baseMinutes;
      if (b.compensatoryMinutes !== undefined) this.override = (b.compensatoryMinutes as number | null) ?? undefined;
      this.#write('paper_edited', 'examiner', this.#paperMeta(), by);
    } else if (rest === '/questions') {
      this.#addQuestion(b, 'examiner', by);
      this.#recompute(by);
    } else if (m && !m[2]) {
      this.questions = this.questions.map((q) => (q.id === m[1] ? ({ ...q, ...Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'by')) } as Question) : q));
      const had = this.approved.delete(m[1]);
      this.#write('question_edited', 'examiner', { question: this.questions.find((q) => q.id === m[1]), approvalRevoked: had }, by);
      this.#recompute(by);
    } else if (m && m[2] === ':remove') {
      const q = this.questions.find((x) => x.id === m[1]);
      this.questions = this.questions.filter((x) => x.id !== m[1]);
      this.approved.delete(m[1]);
      this.#write('question_removed', 'examiner', { question: q }, by);
      this.#recompute(by);
    } else if (m) {
      this.#need(['draft'], 'approve a question');
      this.approved.add(m[1]);
      const q = this.questions.find((x) => x.id === m[1])!;
      this.#write('question_approved', 'examiner', { id: q.id, number: q.number, hash: sha256(canonical(q)) }, by);
      this.#recompute(by);
    } else if (rest === ':start') {
      this.#need(['questions_approved'], 'start before every question is approved');
      this.state = 'live';
      this.runningFrom = this.clock.t;
      this.#write('start', 'examiner', { paper: this.paper(), question: this.questions[0].id }, by);
    } else if (rest === ':pause') this.pause(String(b.reason), by);
    else if (rest === ':resume') this.resume(by);
    else if (rest === ':extend') this.extend(Number(b.minutes), String(b.reason), by);
    else throw new Refused(404, 'not_found', 'There is no such thing.');
  }
  // also used by tests, as an examiner on another device
  pause(reason: string, by: string): void {
    this.#need(['live'], 'pause');
    this.#stop();
    this.state = 'paused';
    this.#drop('paused');
    this.#write('pause', 'examiner', { reason, remainingMs: this.left() }, by);
  }
  resume(by: string): void {
    this.#need(['paused'], 'resume');
    this.state = 'live';
    this.runningFrom = this.clock.t;
    this.#write('resume', 'examiner', { remainingMs: this.left() }, by);
  }
  extend(minutes: number, reason: string, by: string): void {
    this.#need(['live', 'paused', 'time_up'], 'add extra time');
    const from = this.state;
    this.extra.push({ minutes, reason: reason.trim(), by });
    if (from === 'time_up') {
      this.state = 'live';
      this.runningFrom = this.clock.t;
    }
    this.#write('extra_time', 'examiner', { minutes, reason: reason.trim(), from, remainingMs: this.left() }, by);
  }

  #utterance(s: Sent, did: string): Json {
    const closed = this.#auth(s, ['candidate'], true) === 'closed';
    const d = this.docs.get(did)!;
    const key = `u:${did}:${String(s.body.client_seq)}`;
    const hit = this.#replayed(key, s.body);
    if (hit) return hit;
    if (this.state !== 'live' || closed) {
      const kept = this.state !== 'signed_off';
      if (kept && !this.remembered.has(`late:${key}`)) {
        this.remembered.set(`late:${key}`, { req: '', res: {} });
        this.late.push({ question: d.qid, text: String(s.body.text), state: this.state });
        this.#write(this.state === 'draft' || this.state === 'questions_approved' ? 'early_attempt' : 'late_attempt', 'candidate', {
          question: d.qid, text: s.body.text, channel: s.body.kind, layer: s.body.input_layer, source: s.body.input_source, state: this.state, note: 'Refused. Not part of the answer.',
        });
      }
      throw new Refused(423, 'session_closed', 'Input is closed.', { state: this.state, words_kept: kept });
    }
    this.#drop('other input');
    const e = d.ledger.append(String(s.body.text), { ts: this.clock.wall(), layer: s.body.input_layer as LedgerEntry['layer'], source: String(s.body.input_source), kind: s.body.kind as LedgerEntry['kind'] });
    return this.#remember(key, s.body, { utterance_id: e.seq, ts: e.ts, prevHash: e.prevHash, hash: e.hash });
  }
  #ops(s: Sent, did: string): Json {
    const closed = this.#auth(s, ['candidate'], true) === 'closed';
    const d = this.docs.get(did)!;
    const key = `o:${did}:${s.headers['Idempotency-Key']}`;
    const hit = this.#replayed(key, s.body);
    if (hit) return hit;
    if (this.state !== 'live' || closed) throw new Refused(423, 'session_closed', 'Input is closed.', { state: this.state });
    if (s.body.base_seq !== d.ops.length) throw new Refused(409, 'stale_base', 'Stale.', { head_seq: d.ops.length });
    this.#drop('other input');
    const group = (d.ops[d.ops.length - 1]?.group ?? 0) + 1;
    const made: Op[] = [];
    for (const spec of s.body.ops as OpSpec[]) {
      const before = apply(d.nodes, spec);
      const body = clone({ ...spec, seq: d.ops.length + 1, group, before, inverse: inverseOf(spec, before), ts: this.clock.wall(), prevHash: d.ops[d.ops.length - 1]?.hash ?? '0'.repeat(64) }) as Omit<Op, 'hash'>;
      const op = { ...body, hash: opHash(body) } as Op;
      d.ops.push(op);
      made.push(op);
    }
    return this.#remember(key, s.body, { applied_seq: d.ops.length, ops: made, citation_check: { checked: true, full_grounding: false } });
  }
  #submit(s: Sent): Json {
    const closed = this.#auth(s, ['candidate'], true) === 'closed';
    if (closed) throw new Refused(423, 'session_closed', 'The answers have been submitted, so the exam is closed.', { state: this.state });
    if (s.body.step === 'cancel') {
      const was = this.pending;
      this.#drop('cancelled');
      return { cancelled: was, state: this.state };
    }
    this.#need(['live', 'time_up'], 'submit');
    if (s.body.step === 'request') {
      this.pending = true;
      const unanswered = this.questions.filter((q) => !this.docs.get(`d_${q.id}`)!.nodes.size).map((q) => q.number);
      this.#write('submit_requested', 'candidate', { state: this.state, unanswered });
      return { awaitingSubmitConfirm: true, unanswered, state: this.state, timing: this.timing() };
    }
    if (!this.pending) throw new Refused(403, 'policy_forbidden', 'Nothing was submitted.', { state: this.state });
    this.#stop();
    this.pending = false;
    this.state = 'submitted';
    this.#write('submit', 'candidate', { heads: this.heads(), withheld: [] });
    for (const t of this.tokens.values()) if (t.role === 'candidate' && t.state === 'good') t.state = 'closed';
    return { state: this.state, heads: this.heads() };
  }

  // ---------------------------------------------------------------- state
  paper(): Json {
    return { ...this.#paperMeta(), questions: clone(this.questions) };
  }
  view(role: string): Json {
    const started = this.state !== 'draft' && this.state !== 'questions_approved';
    return {
      id: 's_1', mode: this.mode, state: this.state, timing: this.timing(), awaitingSubmitConfirm: this.pending, paper: this.#paperMeta(),
      ...(role === 'examiner' || started ? { questions: this.questions.map((q) => ({ ...q, document_id: `d_${q.id}`, ...(role === 'examiner' ? { approved: this.approved.has(q.id) } : {}) })) } : {}),
    };
  }
  timing(): Json {
    const total = this.total();
    const used = Math.min(this.usedNow(), total);
    return { baseMinutes: this.base, compensatoryMinutes: this.#comp(), rule: '', extra: clone(this.extra), totalMs: total, usedMs: used, remainingMs: total - used, running: this.state === 'live' };
  }
  total(): number {
    return (this.base + this.#comp() + this.extra.reduce((a, x) => a + x.minutes, 0)) * 60000;
  }
  usedNow(): number {
    return this.used + (this.runningFrom === undefined ? 0 : this.clock.t - this.runningFrom);
  }
  left(): number {
    return this.total() - this.usedNow();
  }
  heads() {
    return this.questions.map((q) => {
      const d = this.docs.get(`d_${q.id}`)!;
      return { id: q.id, ledgerCount: d.ledger.all().length, ledgerHead: d.ledger.head(), opCount: d.ops.length, opHead: d.ops[d.ops.length - 1]?.hash ?? '0'.repeat(64) };
    });
  }
  record(): Json {
    const heads = this.heads();
    return {
      format: 'scribe-server-record@1', sessionId: 's_1', mode: this.mode, state: this.state, candidate: this.candidate, generatedAt: this.clock.wall(), paper: this.paper(), session: [...this.log.all()],
      questions: this.questions.map((q, i) => ({ id: q.id, number: q.number, documentId: `d_${q.id}`, transcript: [...this.docs.get(`d_${q.id}`)!.ledger.all()], ops: this.docs.get(`d_${q.id}`)!.ops, withheld: [], heads: heads[i] })),
    };
  }
  async #signed(record: Json): Promise<Json> {
    const digest = sha256(canonical(record));
    return { record, digest, kid: this.kid, signature: await this.sign('scribe-audit@1', digest) };
  }
  async #issue(role: string): Promise<string> {
    for (const t of this.tokens.values()) if (t.role === role && t.state === 'good') t.state = 'replaced';
    const payload = canonical({ v: 1, kid: this.kid, jti: `j${++this.#n}`, sid: 's_1', role, mode: this.mode, caps: [], cand: this.candidate, comp: null, iat: 0, exp: 1 });
    const token = `v1.${b64url(payload)}.${await this.sign('scribe-policy@1', payload)}`;
    this.tokens.set(token, { role, state: 'good' });
    return token;
  }
  #auth(s: Sent, roles: string[], allowClosed = false): string {
    const t = this.tokens.get(s.headers['X-Scribe-Policy'] ?? '');
    if (!t) throw new Refused(403, 'policy_forbidden', 'The session policy token is not valid.', { reason: 'token_invalid' });
    if (t.state === 'expired') throw new Refused(403, 'policy_forbidden', 'The session policy token has expired.', { reason: 'token_expired' });
    if (t.state === 'replaced') throw new Refused(403, 'policy_forbidden', 'The session policy token was replaced by a newer one.', { reason: 'token_revoked' });
    if (!roles.includes(t.role)) throw new Refused(403, 'policy_forbidden', 'Wrong role.', { reason: 'wrong_role' });
    if (t.state === 'closed' && !allowClosed) throw new Refused(423, 'session_closed', 'The answers have been submitted, so the exam is closed.', { state: this.state });
    return t.state === 'closed' ? 'closed' : t.role;
  }
  #secret(s: Sent): void {
    if (this.refuseSecret || s.headers['X-Scribe-Examiner'] !== SECRET) throw new Refused(403, 'policy_forbidden', 'This needs the examiner’s authority.', { reason: 'examiner_refused' });
  }
  #need(states: ExamState[], what: string): void {
    if (!states.includes(this.state)) throw new Refused(403, 'policy_forbidden', `You cannot ${what} now (${this.state}).`, { state: this.state });
  }
  #replayed(key: string, body: Json): Json | undefined {
    const hit = this.remembered.get(key);
    if (!hit) return undefined;
    if (hit.req !== canonical(body)) throw new Refused(422, 'validation_error', 'This key was already used for a different request.');
    return { ...hit.res, replayed: true };
  }
  #remember(key: string, body: Json, res: Json): Json {
    this.remembered.set(key, { req: canonical(body), res: clone(res) });
    return res;
  }
  #comp(): number {
    return this.override ?? defaultCompensatory(this.base);
  }
  #paperMeta(): Json {
    return { title: this.title, examiningBody: this.body, mode: this.mode, baseMinutes: this.base, compensatoryMinutes: this.#comp(), compensatoryRule: compensatoryRule(this.base, this.override) };
  }
  #addQuestion(q: Json, actor: ExamActor, by?: string): void {
    const id = `q${++this.#n}`;
    const out = { id, number: String(q.number ?? this.questions.length + 1).trim(), text: q.text, ...(q.marks === undefined || q.marks === null ? {} : { marks: q.marks }), module: q.module } as Question;
    this.questions.push(out);
    this.docs.set(`d_${id}`, { ledger: new Ledger(), ops: [], nodes: new Map(), qid: id });
    this.#write('question_added', actor, { question: out }, by);
  }
  #recompute(by: string): void {
    const was = this.state;
    const all = this.questions.length > 0 && this.questions.every((q) => this.approved.has(q.id));
    this.state = all ? 'questions_approved' : 'draft';
    if (all && was !== 'questions_approved') this.#write('all_approved', 'examiner', { count: this.questions.length }, by);
  }
  #stop(): void {
    this.used = Math.min(this.usedNow(), this.total());
    this.runningFrom = undefined;
  }
  #tick(): void {
    if (this.state !== 'live' || this.left() > 0) return;
    this.#stop();
    this.state = 'time_up';
    this.#drop('time up');
    this.#write('time_up', 'system', { submitted: false });
  }
  #drop(why: string): void {
    if (!this.pending) return;
    this.pending = false;
    this.#write('submit_cancelled', 'candidate', { why });
  }
  #write(kind: SessionKind, actor: ExamActor, data: Json, by?: string) {
    return this.log.append({ ts: this.clock.wall(), elapsed: this.clock.t, actor, ...(by === undefined ? {} : { by }), kind, data });
  }
}

function apply(nodes: Map<string, AirNode>, s: OpSpec): unknown {
  const n = nodes.get(s.target);
  if (s.kind === 'insert') {
    nodes.set(s.target, s.node!);
    return undefined;
  }
  if (!n) throw new Refused(422, 'validation_error', 'an op changes an object that does not exist');
  if (s.kind === 'delete') nodes.delete(s.target);
  else if (s.kind === 'replace_subtree') nodes.set(s.target, { ...n, payload: s.after, version: n.version + 1 });
  else if (s.kind === 'set_attr') nodes.set(s.target, { ...n, [s.attr!]: s.after, version: n.version + 1 });
  else nodes.set(s.target, { ...n, order: String(s.after) });
  return s.kind === 'delete' ? n : s.kind === 'replace_subtree' ? n.payload : s.kind === 'set_attr' ? (n as unknown as Json)[s.attr!] : n.order;
}
function inverseOf(s: OpSpec, before: unknown): OpSpec {
  const base = { target: s.target, transform: s.transform, actor: s.actor, label: `undo: ${s.label ?? s.kind}` };
  if (s.kind === 'insert') return { ...base, kind: 'delete' };
  if (s.kind === 'delete') return { ...base, kind: 'insert', node: before as AirNode };
  if (s.kind === 'replace_subtree') return { ...base, kind: 'replace_subtree', after: before, path: s.path };
  if (s.kind === 'set_attr') return { ...base, kind: 'set_attr', attr: s.attr, after: before };
  return { ...base, kind: 'move', after: before };
}

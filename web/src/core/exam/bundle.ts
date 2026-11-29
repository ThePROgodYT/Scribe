// The answer script bundle (build-spec M9): answer, original-intent transcript,
// transformation report and manifest. Pure functions.
//
// Everything in a bundle except the raw records (session log, transcripts, ops, the
// list of withheld ids, the time of export) is DERIVED from them by `buildBundle`.
// So verification is: check the chains, derive it all again, and compare.

import { canonical, clone } from '../air/canonical';
import { LedgerEntry, ledgerFault, GENESIS } from '../air/ledger';
import { sha256 } from '../air/sha256';
import { AirStore, opLogFault } from '../air/store';
import { AirNode, Mode, Op, OpSpec, Transform } from '../air/types';
import { MathNode } from '../math/ast';
import { toPlain } from '../math/print';
import { SessionEntry, sessionLogFault } from './log';
import type { PaperRecord, Question, QuestionHeads } from './types';

export const BUNDLE_FORMAT = 'scribe-answer-bundle@1';
export const AIR_FORMAT = 'scribe-air@1';

export const BUNDLE_NOTICE =
  'These hashes show whether this file was changed after it was exported, and whether its records agree with each other. ' +
  'They do not show that the records are complete or were honestly made: a program that rebuilt every record and every hash would also pass. ' +
  'To rule that out, compare the verification hash with one noted elsewhere at sign-off. This file is not signed: signing needs the SCRIBE server. ' +
  'Names of examiners are as typed and were not authenticated. Times are from the candidate’s device.';

export type AnswerNode = Omit<AirNode, 'validation'>;

/** One line of the transformation report. */
export interface ReportEntry {
  op: number;
  group: number;
  class: Transform;
  ts: number;
  time: string; // ISO, from the device clock
  actor: string;
  label: string;
  kind: OpSpec['kind'];
  object: string; // spoken name, or id
  target: string;
  before: string; // summary
  after: string;
  /** whether the effect of this op stands at the end */
  status: 'stands' | 'undone' | 'is an undo' | 'is a redo';
  undoneBy?: number; // group of the undo that took it back
  ofGroup?: number; // the group an undo or redo is about
  /** Layer A entries newly cited by this group: the words it came from */
  sources: { seq: number; kind: LedgerEntry['kind']; text: string }[];
  /** the candidate's answer to a notation question, when that is what justified the change */
  clarification?: { seq: number; text: string };
}

export interface BundleQuestion {
  id: string;
  number: string;
  text: string;
  marks?: number;
  module: string;
  answer: AnswerNode[]; // without verdicts; withheld objects are left out
  withheld: { ids: string[]; count: number; note: string };
  transcript: LedgerEntry[]; // Layer A, verbatim
  ops: Op[]; // raw, so the chain and the answer can be recomputed
  report: ReportEntry[];
}

export interface BundleAttempt {
  question: string;
  ts: number;
  text: string;
  channel: string;
  state: string;
  layer: string;
  source: string;
}

export interface AnswerBundle {
  format: typeof BUNDLE_FORMAT;
  notice: string;
  generatedAt: string;
  status: 'submitted, not signed off' | 'signed off';
  paper: PaperRecord;
  questions: BundleQuestion[];
  examiner: {
    withheld: { id: string; number: string; count: number }[];
    unanswered: string[];
    startedAt: string;
    submittedAt: string;
    signedOffAt?: string;
    signedOffBy?: string;
    extraTime: { minutes: number; reason: string; by: string }[];
    pauses: number;
    integrity: { kind: string; ts: number; data: unknown }[];
    /** refused words: kept, and NOT part of any answer */
    lateAttempts: BundleAttempt[];
    earlyAttempts: BundleAttempt[];
  };
  session: SessionEntry[];
  manifest: {
    paper: string;
    session: { count: number; head: string };
    questions: { id: string; question: string; ledger: { count: number; head: string }; ops: { count: number; head: string }; answer: string; report: string; withheld: number }[];
  };
  verificationHash: string;
}

export interface BundleParts {
  session: readonly SessionEntry[];
  generatedAt: number;
  questions: { id: string; transcript: readonly LedgerEntry[]; ops: readonly Op[]; withheld: string[] }[];
}

export interface VerifyResult {
  ok: boolean;
  problems: string[];
}

const iso = (ts: number): string => (Number.isFinite(ts) && Math.abs(ts) < 8.64e15 ? new Date(ts).toISOString() : `invalid time ${ts}`);
const H = (x: unknown) => sha256(canonical(x));

// ---------------------------------------------------------------- replay
/** The document an op log produces, with verdicts removed. Throws when the log cannot be replayed. */
export function replayOps(ops: readonly Op[]): AnswerNode[] {
  const nodes = new Map<string, AirNode>();
  for (const o of ops) {
    const n = nodes.get(o.target);
    if (o.kind === 'insert') {
      if (n || !o.node || o.node.id !== o.target) throw new Error(`op ${o.seq} cannot be replayed`);
      nodes.set(o.target, o.node);
      continue;
    }
    if (!n) throw new Error(`op ${o.seq} changes an object that does not exist`);
    if (o.kind === 'delete') nodes.delete(o.target);
    else if (o.kind === 'replace_subtree') nodes.set(o.target, { ...n, payload: o.after, version: n.version + 1 });
    else if (o.kind === 'set_attr') nodes.set(o.target, { ...n, [o.attr as string]: o.after, version: n.version + 1 });
    else if (o.kind === 'move') nodes.set(o.target, { ...n, order: String(o.after) });
    else throw new Error(`op ${o.seq} has an unknown kind`);
  }
  return [...nodes.values()]
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))
    .map(({ validation: _v, ...rest }) => clone(rest));
}

// ---------------------------------------------------------------- transformation report
const CUT = 240;
const clip = (s: string) => (s.length > CUT ? `${s.slice(0, CUT)}… (shortened; the full content is in the op record)` : s);

/** A short human-readable form of a payload. Never throws. */
export function summarise(x: unknown): string {
  if (x === undefined || x === null) return 'nothing';
  if (typeof x === 'string') return clip(`“${x}”`);
  if (typeof x !== 'object') return String(x);
  const p = x as Record<string, unknown>;
  try {
    const pending = p.pending as { readings?: { label: string }[] } | undefined;
    if (Array.isArray(pending?.readings)) return clip(`open question: ${pending.readings.map((r) => r.label).join(' / ')}`);
    const math = (m: unknown) => toPlain(m as MathNode);
    if (p.lhs && p.rhs && typeof p.lhs === 'object') return clip(`${math(p.lhs)} = ${math(p.rhs)}`);
    if (p.rhs && typeof p.rhs === 'object') return clip(`= ${math(p.rhs)}`);
    if (p.expr && typeof p.expr === 'object') return clip(math(p.expr));
    if (typeof p.text === 'string') return clip(`“${p.text}”`);
    if (Array.isArray(p.sentences) && p.sentences.every((s) => typeof s?.text === 'string')) return clip(`“${p.sentences.map((s: { text: string }) => s.text).join(' ')}”`);
  } catch {
    /* fall through to the raw form */
  }
  return clip(canonical(x));
}

const refs = (x: unknown): number[] => ((x as AirNode['source'] | undefined)?.utterances ?? []).map((u) => u.id);

const nodeSummary = (n: AirNode | undefined) => (n ? summarise(n.payload) : 'nothing');

function ends(o: Op): { before: string; after: string } {
  switch (o.kind) {
    case 'insert': return { before: 'nothing', after: nodeSummary(o.node) };
    case 'delete': return { before: nodeSummary(o.before as AirNode), after: 'nothing' };
    case 'replace_subtree': return { before: summarise(o.before), after: summarise(o.after) };
    case 'move': return { before: `position ${String(o.before)}`, after: `position ${String(o.after)}` };
    case 'set_attr': {
      if (o.attr !== 'source') return { before: `${o.attr}: ${summarise(o.before)}`, after: `${o.attr}: ${summarise(o.after)}` };
      const say = (x: unknown) => `sources: ${refs(x).map((i) => `#${i}`).join(', ') || 'none'}`;
      return { before: say(o.before), after: say(o.after) };
    }
  }
}

const effect = (s: OpSpec) => canonical({ kind: s.kind, target: s.target, path: s.path, attr: s.attr, after: s.after, node: s.node });

type Fate = { status: ReportEntry['status']; undoneBy?: number; ofGroup?: number };

/** Which groups are undos and redos: replays the store's undo stack over the log, matching content and label. */
function fates(ops: readonly Op[]): Map<number, Fate> {
  const groups = new Map<number, Op[]>();
  for (const o of ops) groups.set(o.group, [...(groups.get(o.group) ?? []), o]);
  const out = new Map<number, Fate>();
  const undoStack: number[] = [];
  let redoStack: number[] = [];
  const matches = (g: Op[], want: OpSpec[], word: string, labels: (string | undefined)[]) =>
    g.length === want.length && g.every((o, i) => effect(o) === effect(want[i]) && o.label === `${word} ${labels[i]}`);
  for (const [id, g] of groups) {
    const u = undoStack[undoStack.length - 1];
    const r = redoStack[redoStack.length - 1];
    const orig = (gid: number) => groups.get(gid)!;
    const label = (o: Op) => o.label ?? o.kind;
    if (u !== undefined && matches(g, [...orig(u)].reverse().map((o) => o.inverse), 'undo', [...orig(u)].reverse().map(label))) {
      undoStack.pop();
      redoStack.push(u);
      out.set(u, { status: 'undone', undoneBy: id });
      out.set(id, { status: 'is an undo', ofGroup: u });
    } else if (r !== undefined && matches(g, orig(r), 'redo', orig(r).map(label))) {
      redoStack.pop();
      undoStack.push(r);
      out.set(r, { status: 'stands' });
      out.set(id, { status: 'is a redo', ofGroup: r });
    } else {
      undoStack.push(id);
      redoStack = [];
      out.set(id, { status: 'stands' });
    }
  }
  return out;
}

export function transformationReport(ops: readonly Op[], transcript: readonly LedgerEntry[]): ReportEntry[] {
  const fate = fates(ops);
  const names = new Map<string, string>();
  const cited = new Map<number, Set<number>>(); // group -> newly cited entries
  for (const o of ops) {
    const set = cited.get(o.group) ?? new Set<number>();
    cited.set(o.group, set);
    if (o.kind === 'insert') for (const r of refs(o.node?.source)) set.add(r);
    if (o.kind === 'set_attr' && o.attr === 'source') {
      const had = refs(o.before);
      for (const r of refs(o.after)) if (!had.includes(r)) set.add(r);
    }
  }
  return ops.map((o) => {
    const named = o.node ?? (o.kind === 'delete' ? (o.before as AirNode) : undefined);
    if (named?.spoken_names?.[0]) names.set(o.target, named.spoken_names[0]);
    const sources = [...cited.get(o.group)!]
      .sort((a, b) => a - b)
      .map((seq) => transcript[seq - 1])
      .filter((e): e is LedgerEntry => !!e)
      .map((e) => ({ seq: e.seq, kind: e.kind, text: e.text }));
    const answers = sources.filter((s) => s.kind === 'answer');
    const answer = answers[answers.length - 1];
    return clone({
      op: o.seq, group: o.group, class: o.transform, ts: o.ts, time: iso(o.ts), actor: o.actor, label: o.label ?? o.kind, kind: o.kind,
      object: names.get(o.target) ?? o.target, target: o.target, ...ends(o), ...fate.get(o.group)!, sources,
      ...(answer ? { clarification: { seq: answer.seq, text: answer.text } } : {}),
    });
  });
}

// ---------------------------------------------------------------- the bundle
const only = (session: readonly SessionEntry[], kind: SessionEntry['kind']) => session.filter((e) => e.kind === kind);

function attempts(session: readonly SessionEntry[], kind: 'late_attempt' | 'early_attempt'): BundleAttempt[] {
  return only(session, kind).map((e) => {
    const d = e.data as Record<string, string>;
    return { question: d.question, ts: e.ts, text: d.text, channel: d.channel, state: d.state, layer: d.layer, source: d.source };
  });
}

const INTEGRITY = ['focus_lost', 'focus_regained', 'offline', 'online', 'input_source_changed', 'clock_drift', 'refused'];

const WITHHELD_NOTE = (n: number) =>
  n ? `${n} object${n === 1 ? ' was' : 's were'} left out of the answer because ${n === 1 ? 'it does' : 'they do'} not map to the candidate’s own words. The words themselves are in the transcript, and the objects are in the op record.` : 'Nothing was left out.';

/** Derive the whole bundle from the raw records. */
export function buildBundle(parts: BundleParts): AnswerBundle {
  const session = clone([...parts.session]);
  const start = only(session, 'start')[0];
  const submit = only(session, 'submit')[0];
  if (!start || !submit) throw new Error('the session log has no start and submission');
  const signOff = only(session, 'sign_off')[0];
  const paper = start.data.paper as PaperRecord;

  const questions: BundleQuestion[] = parts.questions.map((p) => {
    const q = paper.questions.find((x) => x.id === p.id) as Question | undefined;
    if (!q) throw new Error(`question ${p.id} is not on the paper`);
    const transcript = clone([...p.transcript]);
    const ops = clone([...p.ops]);
    const ids = [...p.withheld];
    return {
      id: q.id, number: q.number, text: q.text, ...(q.marks === undefined ? {} : { marks: q.marks }), module: q.module,
      answer: replayOps(ops).filter((n) => !ids.includes(n.id)),
      withheld: { ids, count: ids.length, note: WITHHELD_NOTE(ids.length) },
      transcript, ops, report: transformationReport(ops, transcript),
    };
  });

  const body: Omit<AnswerBundle, 'verificationHash'> = {
    format: BUNDLE_FORMAT,
    notice: BUNDLE_NOTICE,
    generatedAt: iso(parts.generatedAt),
    status: signOff ? 'signed off' : 'submitted, not signed off',
    paper,
    questions,
    examiner: {
      withheld: questions.filter((q) => q.withheld.count).map((q) => ({ id: q.id, number: q.number, count: q.withheld.count })),
      unanswered: questions.filter((q) => !q.answer.length).map((q) => q.number),
      startedAt: iso(start.ts),
      submittedAt: iso(submit.ts),
      ...(signOff ? { signedOffAt: iso(signOff.ts), signedOffBy: signOff.by } : {}),
      extraTime: only(session, 'extra_time').map((e) => ({ minutes: e.data.minutes as number, reason: e.data.reason as string, by: e.by ?? '' })),
      pauses: only(session, 'pause').length,
      integrity: session.filter((e) => INTEGRITY.includes(e.kind)).map((e) => ({ kind: e.kind, ts: e.ts, data: e.data })),
      lateAttempts: attempts(session, 'late_attempt'),
      earlyAttempts: attempts(session, 'early_attempt'),
    },
    session,
    manifest: {
      paper: H(paper),
      session: { count: session.length, head: session[session.length - 1].hash },
      questions: questions.map((q, i) => {
        const { transcript: t, ops: o } = q;
        return {
          id: q.id,
          question: H(paper.questions.find((x) => x.id === parts.questions[i].id)),
          ledger: { count: t.length, head: t.length ? t[t.length - 1].hash : GENESIS },
          ops: { count: o.length, head: o.length ? o[o.length - 1].hash : GENESIS },
          answer: H(q.answer), report: H(q.report), withheld: q.withheld.count,
        };
      }),
    },
  };
  return clone({ ...body, verificationHash: H(body) });
}

/** The paths at which two JSON values differ (at most `limit`). */
function differences(a: unknown, b: unknown, path = '', out: string[] = [], limit = 20): string[] {
  if (out.length >= limit || canonical(a ?? null) === canonical(b ?? null)) return out;
  const obj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
  if (obj(a) && obj(b) && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const p = Array.isArray(a) ? `${path}[${k}]` : path ? `${path}.${k}` : k;
      differences(a[k], b[k], p, out, limit);
    }
  } else out.push(path || 'the bundle');
  return out;
}

const RAW_PATH = /^(session|generatedAt|questions\[\d+\]\.(transcript|ops|withheld\.ids))\b/;

/** The order of events the session log must show. */
function sessionFaults(session: readonly SessionEntry[], paper: PaperRecord): string[] {
  const out: string[] = [];
  let state = 'draft';
  const approved = new Map<string, string>();
  const step = (e: SessionEntry, from: string[], to: string, actor = 'examiner') => {
    if (!from.includes(state)) out.push(`Session log entry ${e.seq}: "${e.kind}" cannot follow (${state}).`);
    if (e.actor !== actor) out.push(`Session log entry ${e.seq}: "${e.kind}" was recorded for the ${e.actor}, not the ${actor}.`);
    state = to;
  };
  for (const e of session) {
    const d = e.data as Record<string, unknown>;
    switch (e.kind) {
      case 'question_approved': approved.set(d.id as string, d.hash as string); break;
      case 'question_edited':
      case 'question_removed': approved.delete((d.question as Question).id); break;
      case 'start':
        step(e, ['draft'], 'live');
        for (const q of paper.questions) if (approved.get(q.id) !== H(q)) out.push(`Question ${q.number}: it is not the question that was approved.`);
        break;
      case 'pause': step(e, ['live'], 'paused'); break;
      case 'resume': step(e, ['paused'], 'live'); break;
      case 'time_up': step(e, ['live'], 'time_up', 'system'); break;
      case 'extra_time': step(e, ['live', 'paused', 'time_up'], state === 'time_up' ? 'live' : state); break;
      case 'submit': step(e, ['live', 'time_up'], 'submitted', 'candidate'); break;
      case 'sign_off': step(e, ['submitted'], 'signed_off'); break;
    }
  }
  return out;
}

/** Recompute everything in an exported bundle from the JSON alone, and name what is wrong. */
export function verifyBundle(input: unknown): VerifyResult {
  const problems: string[] = [];
  const add = (p: string) => {
    if (!problems.includes(p)) problems.push(p);
  };
  try {
    const b = (typeof input === 'string' ? JSON.parse(input) : clone(input)) as AnswerBundle;
    if (b?.format !== BUNDLE_FORMAT) return { ok: false, problems: ['This is not a SCRIBE answer bundle.'] };
    const { verificationHash, ...body } = b;
    if (H(body) !== verificationHash) add('The verification hash does not match the file.');

    const sessionFault = sessionLogFault(b.session);
    if (sessionFault) add(`The session log does not verify: ${sessionFault}.`);
    for (const q of b.questions) {
      const lf = ledgerFault(q.transcript);
      if (lf) add(`Question ${q.number}: the Layer A transcript does not verify: ${lf}.`);
      const of = opLogFault(q.ops);
      if (of) add(`Question ${q.number}: the op log does not verify: ${of}.`);
      for (const o of q.ops) {
        if (!['T0', 'T1'].includes(o.transform) || o.actor === 'ai_proposal') add(`Question ${q.number}: op ${o.seq} is classed ${o.transform} by ${o.actor}, which an exam never allows.`);
        for (const n of [o.node, o.inverse?.node]) if (n && (n.validation?.status !== 'unchecked' || n.validation.checks.length)) add(`Question ${q.number}: op ${o.seq} carries a verdict.`);
      }
      const made = new Set(replayOps(q.ops).map((n) => n.id));
      for (const id of q.withheld.ids) if (!made.has(id)) add(`Question ${q.number}: the withheld object ${id} is not in the op log.`);
      if (new Set(q.withheld.ids).size !== q.withheld.ids.length) add(`Question ${q.number}: a withheld object is listed twice.`);
    }

    const rebuilt = buildBundle({
      session: b.session,
      generatedAt: Date.parse(b.generatedAt),
      questions: b.questions.map((q) => ({ id: q.id, transcript: q.transcript, ops: q.ops, withheld: q.withheld.ids })),
    });
    const { verificationHash: _h, ...fresh } = rebuilt;
    for (const p of differences(body, fresh)) if (!RAW_PATH.test(p) || p === 'generatedAt') add(`${p} is not what the records produce.`);

    const paper = rebuilt.paper;
    if (paper.mode !== 'scribe' && paper.mode !== 'assessment') add('The paper was not run in an exam mode.');
    if (canonical(b.questions.map((q) => q.id)) !== canonical(paper.questions.map((q) => q.id))) add('The questions are not the questions on the paper.');
    if (only(b.session, 'start').length !== 1) add('The session log does not have exactly one start.');
    if (only(b.session, 'submit').length !== 1) add('The session log does not have exactly one submission.');
    for (const f of sessionFaults(b.session, paper)) add(f);

    // the heads written down at submission and sign-off are where the records must still end
    for (const e of b.session.filter((x) => x.kind === 'submit' || x.kind === 'sign_off')) {
      const heads = e.data.heads as QuestionHeads[];
      const when = e.kind === 'submit' ? 'submission' : 'sign-off';
      if (heads.length !== b.questions.length) add(`The heads recorded at ${when} are not for these questions.`);
      for (const m of rebuilt.manifest.questions) {
        const h = heads.find((x) => x.id === m.id);
        const n = paper.questions.find((x) => x.id === m.id)?.number ?? m.id;
        if (!h || h.ledgerHead !== m.ledger.head || h.ledgerCount !== m.ledger.count) add(`Question ${n}: the Layer A transcript is not the one recorded at ${when}.`);
        if (!h || h.opHead !== m.ops.head || h.opCount !== m.ops.count) add(`Question ${n}: the op log is not the one recorded at ${when}.`);
      }
      if (canonical(e.data.withheld) !== canonical(rebuilt.examiner.withheld)) add(`The withheld objects are not those reported at ${when}.`);
    }
  } catch (e) {
    add(`The bundle could not be read (${(e as Error).message}).`);
  }
  return { ok: !problems.length, problems };
}

// ---------------------------------------------------------------- AIR JSON (every mode)
export interface AirExport {
  format: typeof AIR_FORMAT;
  notice: string;
  mode: Mode;
  nodes: AnswerNode[]; // withheld objects left out (exam modes)
  withheld: string[];
  ledger: LedgerEntry[];
  ops: Op[];
  heads: { ledger: { count: number; head: string }; ops: { count: number; head: string } };
  hash: string;
}

export function exportAir(store: AirStore): AirExport {
  const withheld = store.all().filter((n) => store.withheld(n.id)).map((n) => n.id);
  const ledger = [...store.ledger.all()];
  const ops = [...store.ops()];
  const body = {
    format: AIR_FORMAT as typeof AIR_FORMAT, notice: BUNDLE_NOTICE, mode: store.mode,
    nodes: store.snapshot().filter((n) => !withheld.includes(n.id)).map(({ validation: _v, ...n }) => n),
    withheld, ledger, ops,
    heads: { ledger: { count: ledger.length, head: store.ledger.head() }, ops: { count: ops.length, head: store.head() } },
  };
  return clone({ ...body, hash: H(body) });
}

const AIR_KEYS = ['format', 'notice', 'mode', 'nodes', 'withheld', 'ledger', 'ops', 'heads', 'hash'];

export function verifyAir(input: unknown): VerifyResult {
  const problems: string[] = [];
  try {
    const x = (typeof input === 'string' ? JSON.parse(input) : clone(input)) as AirExport;
    if (x?.format !== AIR_FORMAT) return { ok: false, problems: ['This is not a SCRIBE AIR export.'] };
    const { hash, ...body } = x;
    if (H(body) !== hash) problems.push('The hash does not match the file.');
    const extra = Object.keys(x).find((k) => !AIR_KEYS.includes(k));
    if (extra) problems.push(`Unknown field "${extra}".`);
    if (x.notice !== BUNDLE_NOTICE) problems.push('The notice was changed.');
    const lf = ledgerFault(x.ledger, x.heads.ledger.head);
    if (lf) problems.push(`The Layer A ledger does not verify: ${lf}.`);
    const of = opLogFault(x.ops, x.heads.ops.head);
    if (of) problems.push(`The op log does not verify: ${of}.`);
    if (x.heads.ledger.count !== x.ledger.length || x.heads.ops.count !== x.ops.length) problems.push('The recorded counts do not match.');
    if (!['practice', 'scribe', 'assessment'].includes(x.mode)) problems.push('The mode is unknown.');
    if (x.mode === 'practice' && x.withheld.length) problems.push('Practice mode withholds nothing.');
    const all = replayOps(x.ops);
    for (const id of x.withheld) if (!all.some((n) => n.id === id)) problems.push(`The withheld object ${id} is not in the op log.`);
    if (canonical(all.filter((n) => !x.withheld.includes(n.id))) !== canonical(x.nodes)) problems.push('The document is not what the op log produces.');
  } catch (e) {
    problems.push(`The export could not be read (${(e as Error).message}).`);
  }
  return { ok: !problems.length, problems };
}

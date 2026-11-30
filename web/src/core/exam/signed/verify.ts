// What the server sends back is checked, not believed: every chain is recomputed here, and the content must be
// what was sent. Only the server's times and the hashes that cover them may differ from the local copy.

import { canonical } from '../../air/canonical';
import { LedgerEntry, entryHash } from '../../air/ledger';
import { sha256 } from '../../air/sha256';
import { opHash } from '../../air/store';
import type { Op, OpSpec } from '../../air/types';
import { BundleParts, buildBundle, verifyBundle } from '../bundle';
import type { SessionEntry } from '../log';
import type { ExamSession } from '../session';
import type { QuestionHeads } from '../types';
import { Json, ServerKey, checkSignature, isJson } from './server';

export const WITHHELD_UNKNOWN = 'Not determined by the server: it cannot run the rules that decide what is withheld, so its record says nothing about it.';
export const RECORD_FORMAT = 'scribe-server-record@1';
export const RECEIPT_FORMAT = 'scribe-sign-off-receipt@1';

const isTime = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isHash = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);

/** An op as sent: content only, exactly as it was applied here. */
export function specOf(o: Op): OpSpec {
  const { seq: _s, group: _g, before: _b, inverse: _i, ts: _t, prevHash: _p, hash: _h, ...spec } = o;
  return spec;
}

/** Content of an op or a ledger entry, without the server's time and the hashes that cover it. */
const content = (x: object): string => {
  const { ts: _t, prevHash: _p, hash: _h, ...rest } = x as Json;
  return canonical(rest);
};

/** Checks the answer to one utterance. `hash` is the new head of the server's ledger. */
export function checkWords(body: Json, e: LedgerEntry, prev: string): { hash: string } | { fault: string } {
  if (body.utterance_id !== e.seq) return { fault: `the server numbered the words ${String(body.utterance_id)}, but here they are number ${e.seq}` };
  if (body.prevHash !== prev) return { fault: 'the words do not follow the last words the server confirmed' };
  if (!isTime(body.ts) || !isHash(body.hash)) return { fault: 'the server’s receipt for the words is malformed' };
  if (entryHash(prev, { seq: e.seq, ts: body.ts, layer: e.layer, source: e.source, kind: e.kind, text: e.text }) !== body.hash) return { fault: 'the server’s hash is not the hash of these words' };
  return { hash: body.hash };
}

/** Checks the answer to one group of changes. */
export function checkOps(body: Json, ops: readonly Op[], prev: string): { hash: string } | { fault: string } {
  const got = body.ops;
  const last = ops[ops.length - 1];
  if (body.applied_seq !== last.seq || !Array.isArray(got) || got.length !== ops.length) return { fault: 'the server did not apply exactly the changes that were sent' };
  let head = prev;
  for (let i = 0; i < ops.length; i++) {
    const g = got[i] as Op;
    if (!isJson(g) || !isTime(g.ts) || !isHash(g.hash)) return { fault: `the server’s record of change ${ops[i].seq} is malformed` };
    if (g.prevHash !== head) return { fault: `change ${ops[i].seq} does not follow the last change the server confirmed` };
    if (opHash(g) !== g.hash) return { fault: `the server’s hash of change ${ops[i].seq} is not the hash of its content` };
    if (content(g) !== content(ops[i])) return { fault: `the server recorded change ${ops[i].seq} with different content` };
    head = g.hash;
  }
  return { hash: head };
}

// ---------------------------------------------------------------- the signed record
export interface Envelope {
  record: Json;
  digest: string;
  kid: string;
  signature: string;
}

export const isEnvelope = (x: unknown): x is Envelope =>
  isJson(x) && isJson(x.record) && isHash(x.digest) && typeof x.kid === 'string' && typeof x.signature === 'string';

export type SignatureState = 'valid' | 'invalid' | 'unsupported';

export interface RecordCheck {
  digest: string;
  kid: string;
  signature: SignatureState;
  /** how much the key is worth */
  keyNote: string;
  /** what is wrong with the record itself */
  problems: string[];
  /** how it differs from the copy on this device */
  differences: string[];
  notCompared: string;
  withheld: string;
  /** the record is genuine and complete, as far as this browser can tell, and says what the local copy says */
  same: boolean;
}

export const keyNote = (pinned: boolean): string =>
  pinned
    ? 'The key was given by the examiner, independently of the server.'
    : 'The key was fetched from the same server, so it proves little: it shows that one server made the key and the record, not which server. Compare the key with one obtained another way.';

async function envelopeFaults(env: Envelope, key: ServerKey, what: string): Promise<{ signature: SignatureState; problems: string[] }> {
  const problems: string[] = [];
  if (sha256(canonical(env.record)) !== env.digest) problems.push(`The digest does not match the ${what}.`);
  if (env.kid !== key.kid) problems.push(`The ${what} was signed with another key (${env.kid}).`);
  const ok = await checkSignature(key.publicKey, 'scribe-audit@1', env.digest, env.signature);
  if (ok === false) problems.push(`The signature of the ${what} is not valid.`);
  return { signature: ok === 'unsupported' ? 'unsupported' : ok ? 'valid' : 'invalid', problems };
}

const quote = (s: string) => `“${s}”`;

/** Checks a signed record (and its sign-off receipt) and compares it with the session on this device. */
export async function checkRecord(env: unknown, opts: { key: ServerKey; pinned: boolean; sessionId: string; candidate: string; session: ExamSession; receipt?: Envelope }): Promise<RecordCheck> {
  const { key, session } = opts;
  const out: RecordCheck = {
    digest: '', kid: '', signature: 'invalid', keyNote: keyNote(opts.pinned), problems: [], differences: [], same: false, withheld: WITHHELD_UNKNOWN,
    notCompared: 'Not compared: the session logs, the times and the hashes. The server keeps its own log and stamps its own times, so these differ by design.',
  };
  if (!isEnvelope(env)) return { ...out, problems: ['The server did not send a signed record.'] };
  out.digest = env.digest;
  out.kid = env.kid;
  const f = await envelopeFaults(env, key, 'record');
  out.signature = f.signature;
  out.problems.push(...f.problems);
  try {
    const rec = env.record;
    if (rec.format !== RECORD_FORMAT) throw new Error('it is not a SCRIBE server record');
    if (rec.sessionId !== opts.sessionId) out.problems.push('The record is of another sitting.');
    if (rec.candidate !== opts.candidate) out.problems.push('The record is of another candidate.');
    if (rec.mode !== session.mode) out.problems.push('The record is in another mode.');
    const log = rec.session as SessionEntry[];
    type Q = BundleParts['questions'][number] & { heads: QuestionHeads };
    const questions = rec.questions as Q[];
    // derived again from the raw records, with the same code the local bundle is checked with
    const bundle = buildBundle({ session: log, generatedAt: rec.generatedAt as number, questions: questions.map(({ id, transcript, ops, withheld }) => ({ id, transcript, ops, withheld })) });
    out.problems.push(...verifyBundle(bundle).problems);
    const heads = bundle.manifest.questions.map((q) => ({ id: q.id, ledgerCount: q.ledger.count, ledgerHead: q.ledger.head, opCount: q.ops.count, opHead: q.ops.head }));
    if (canonical(heads) !== canonical(questions.map((q) => q.heads))) out.problems.push('The heads in the record are not the heads of its chains.');
    if (canonical(rec.paper) !== canonical(bundle.paper)) out.problems.push('The paper in the record is not the one the exam was started with.');
    if (bundle.status !== 'signed off') out.problems.push('The record is not signed off.');
    if (opts.receipt) {
      const r = opts.receipt;
      const rf = await envelopeFaults(r, key, 'sign-off receipt');
      out.problems.push(...rf.problems);
      const at = r.record.sessionLog as { count: number; head: string } | undefined;
      if (r.record.format !== RECEIPT_FORMAT || r.record.sessionId !== opts.sessionId) out.problems.push('The sign-off receipt is of something else.');
      if (canonical(r.record.heads) !== canonical(heads)) out.problems.push('The answers in the record are not the ones in the sign-off receipt.');
      if (!at || at.count !== log.length || at.head !== log[log.length - 1].hash) out.problems.push('The session log in the record is not the one in the sign-off receipt.');
    }

    // ---- against the copy on this device
    const local = session.paper();
    if (canonical(local) !== canonical(bundle.paper)) out.differences.push('The paper is not the paper on this device.');
    const late = [...bundle.examiner.lateAttempts, ...bundle.examiner.earlyAttempts];
    for (const q of local.questions) {
      const name = `Question ${q.number}`;
      const theirs = bundle.questions.find((x) => x.id === q.id);
      if (!theirs) {
        out.differences.push(`${name} is not in the signed record.`);
        continue;
      }
      const store = session.engine(q.id).store;
      const words = store.ledger.all();
      for (let i = 0; i < Math.max(words.length, theirs.transcript.length); i++) {
        const a = words[i];
        const b = theirs.transcript[i];
        if (a && b && content(a) === content(b)) continue;
        if (a && !b) {
          const kept = late.some((l) => l.question === q.id && l.text === a.text);
          out.differences.push(`${name}: words #${a.seq} ${quote(a.text)} are in the local copy and ${kept ? 'in the server’s late record, outside the signed answer' : 'not in the signed record'}.`);
        } else if (b && !a) out.differences.push(`${name}: words #${b.seq} ${quote(b.text)} are in the signed record and not in the local copy.`);
        else out.differences.push(`${name}: words #${a.seq} differ: ${quote(a.text)} here, ${quote(b.text)} in the signed record.`);
      }
      const ops = store.ops();
      const n = Math.max(ops.length, theirs.ops.length);
      for (let i = 0; i < n; i++) {
        const a = ops[i];
        const b = theirs.ops[i];
        if (a && b && content(a) === content(b)) continue;
        if (a && b) out.differences.push(`${name}: change ${a.seq} differs.`);
        else {
          out.differences.push(`${name}: change${n - i === 1 ? '' : 's'} ${i + 1}${n - i === 1 ? '' : ` to ${n}`} ${n - i === 1 ? 'is' : 'are'} only in the ${a ? 'local copy' : 'signed record'}.`);
          break;
        }
      }
    }
    for (const e of session.log.all()) {
      if (e.kind !== 'late_attempt' && e.kind !== 'early_attempt') continue;
      const d = e.data as { question: string; text: string };
      if (late.some((l) => l.question === d.question && l.text === d.text)) continue;
      out.differences.push(`Question ${local.questions.find((q) => q.id === d.question)?.number ?? d.question}: the refused words ${quote(d.text)} are recorded here and not in the server’s late record.`);
    }
  } catch (e) {
    out.problems.push(`The record could not be read (${(e as Error).message}).`);
  }
  out.problems = [...new Set(out.problems)];
  out.same = !out.problems.length && !out.differences.length;
  return out;
}

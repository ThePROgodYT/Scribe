// The exam worker: one question's answer, by the unchanged engine in its exam mode, locked as web/src/core/exam/session.ts locks it.
// The words are given again from the first, and the last ones may be new. No verdict leaves here: the record of an exam has none.

import type { StoreLock } from '../../web/src/core/air/lock';
import type { Op } from '../../web/src/core/air/types';
import { BundleParts, buildBundle, verifyBundle } from '../../web/src/core/exam/bundle';
import type { QuestionHeads } from '../../web/src/core/exam/types';
import { canonical } from '../../web/src/core/air/canonical';
import { sha256 } from '../../web/src/core/air/sha256';
import { EXAM_MODULES, SUBJECT, Word, lockedEngine, shown } from './examRun';
import { checkSignature } from '../../web/src/core/exam/signed/server';
import { serve } from './examDoors';

declare const __SOURCE_HASH__: string;

interface Answer {
  module: string;
  mode: 'scribe' | 'assessment';
  words: Word[];
  next?: { text: string; command: boolean; layer: Word['layer']; source: string };
}

/** Content only: the times and the hashes are the server's. */
function content(o: Op) {
  const { ts: _t, prevHash: _p, hash: _h, ...rest } = o;
  return rest;
}

function answer(a: Answer) {
  // The same words make the same ids, so that an object keeps its id from one call to the next. Nothing waits on this clock: the process
  // is killed when it takes too long.
  Date.now = () => 0;
  const open: StoreLock = { closed: () => undefined, late: () => undefined, refused: () => undefined };
  const engine = lockedEngine(EXAM_MODULES[a.module], a.mode, open);
  const { store } = engine;
  for (const w of a.words) {
    if (!w.worked) store.ledger.append(w.text, { kind: w.kind, layer: w.layer, source: w.source });
    else engine.handle(w.text, { asCommand: w.kind === 'command', layer: w.layer, source: w.source });
    const e = store.ledger.get(w.seq);
    if (store.ledger.all().length !== w.seq || e?.kind !== w.kind || e.text !== w.text) throw new Error('the words do not read as they did');
  }
  let out = {};
  if (a.next) {
    const n = a.words.length + 1;
    const r = engine.handle(a.next.text, { asCommand: a.next.command, layer: a.next.layer, source: a.next.source });
    const e = store.ledger.get(n);
    if (store.ledger.all().length !== n || e?.text !== a.next.text) throw new Error('the words were not recorded');
    out = { kind: e.kind, ok: r.ok, say: r.say.slice(0, 4000), result: r.kind, ...(r.code ? { code: r.code } : {}) };
  }
  return {
    ...out,
    ops: store.ops().map(content),
    withheld: store.all().filter((n) => store.withheld(n.id)).map((n) => n.id),
    shown: shown(engine, SUBJECT[a.module], store.ledger.all()),
  };
}

/** The answer script of a signed record, made and verified by the code the examiner's page uses. */
async function script(env: any, publicKey: string) {
  const { record } = env;
  const questions = record.questions as (BundleParts['questions'][number] & { heads: QuestionHeads })[];
  const bundle = buildBundle({ session: record.session, generatedAt: record.generatedAt, questions: questions.map(({ id, transcript, ops, withheld }) => ({ id, transcript, ops, withheld })) });
  const problems = [...verifyBundle(bundle).problems];
  const heads = bundle.manifest.questions.map((q) => ({ id: q.id, ledgerCount: q.ledger.count, ledgerHead: q.ledger.head, opCount: q.ops.count, opHead: q.ops.head }));
  if (canonical(heads) !== canonical(questions.map((q) => q.heads))) problems.push('The heads in the record are not the heads of its chains.');
  if (canonical(record.paper) !== canonical(bundle.paper)) problems.push('The paper in the record is not the one the exam was started with.');
  const digest = sha256(canonical(record));
  if (digest !== env.digest) problems.push('The digest does not match the record.');
  return { bundle, problems, digest, signature: await checkSignature(publicKey, 'scribe-audit@1', env.digest, env.signature) };
}

serve(__SOURCE_HASH__, (req: { op: string; answer?: Answer; signed?: unknown; publicKey?: string }): unknown => {
  if (req.op === 'answer') return answer(req.answer!);
  if (req.op === 'script') return script(req.signed, String(req.publicKey));
  throw new Error('unknown request');
});

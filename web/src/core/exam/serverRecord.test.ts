// A sitting run on the Python server (fixtures/parity/server_record.json, made by
// backend/tests/test_server_record.py) is rebuilt and verified here by the TypeScript core.
import fixture from '../../../../fixtures/parity/server_record.json';
import { canonical } from '../air/canonical';
import { ledgerFault } from '../air/ledger';
import { sha256 } from '../air/sha256';
import { opLogFault } from '../air/store';
import { BundleParts, buildBundle, verifyBundle } from './bundle';
import { sessionLogFault } from './log';

const record = fixture.envelope.record as unknown as {
  session: BundleParts['session'];
  generatedAt: number;
  questions: (BundleParts['questions'][number] & { heads: { opHead: string; ledgerHead: string } })[];
};

const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

test('the chains the server wrote verify in TypeScript', () => {
  expect(sessionLogFault(record.session)).toBeUndefined();
  for (const q of record.questions) {
    expect(ledgerFault(q.transcript, q.heads.ledgerHead)).toBeUndefined();
    expect(opLogFault(q.ops, q.heads.opHead)).toBeUndefined();
  }
  expect(record.questions[0].ops.length).toBe(5);
});

test('buildBundle and verifyBundle accept the server record', () => {
  const bundle = buildBundle({ session: record.session, generatedAt: record.generatedAt, questions: record.questions.map(({ id, transcript, ops, withheld }) => ({ id, transcript, ops, withheld })) });
  expect(verifyBundle(bundle)).toEqual({ ok: true, problems: [] });
  expect(bundle.status).toBe('signed off');
  expect(bundle.questions[0].answer[0].payload).toEqual({ text: 'x வர்க்கம்', n: 0.1, big: 1e21 });
  expect(bundle.examiner.lateAttempts.map((a) => a.text)).toEqual(['too late']);
});

test('the digest and the Ed25519 signature verify without any server code', async () => {
  expect(sha256(canonical(fixture.envelope.record))).toBe(fixture.envelope.digest);
  const key = await crypto.subtle.importKey('raw', unb64(fixture.publicKey), { name: 'Ed25519' }, false, ['verify']);
  const check = (digest: string) => crypto.subtle.verify('Ed25519', key, unb64(fixture.envelope.signature), new TextEncoder().encode(`scribe-audit@1\n${digest}`));
  expect(await check(fixture.envelope.digest)).toBe(true);
  expect(await check('0'.repeat(64))).toBe(false);
});

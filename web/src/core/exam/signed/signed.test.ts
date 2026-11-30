// @vitest-environment node
// The signed sitting against a stand-in server: order, retries, lost answers, tampering, divergence, late words,
// tokens, clocks, submission with unsent items, secrets, and the signed record.
import { mathsModule } from '../../../demos/mathsModule';
import { writingModule } from '../../../demos/writingModule';
import type { SubjectModule } from '../../engine';
import { ExamSession, PaperInput } from '../index';
import { Json, ScribeServer, addressFault, keyId } from './server';
import { SignedSitting, missingText, rememberSigned, signedOf, signingStatement } from './sitting';
import { Fault, ManualClock, ManualTimers, SECRET, Sent, TestServer, settle } from './testServer';
import { WITHHELD_UNKNOWN, checkRecord } from './verify';

const modules: Record<string, SubjectModule> = { maths: mathsModule, writing: writingModule };
const BY = 'Ms Rao';
const PAPER: PaperInput = {
  title: 'Class 12', examiningBody: 'Internal', mode: 'scribe', baseMinutes: 60,
  questions: [{ number: '1', text: 'Write y as a square.', marks: 2, module: 'maths' }, { number: '2', text: 'Describe it.', module: 'writing' }],
};

async function make(over: Partial<PaperInput> = {}, o: { pinnedKey?: string; server?: TestServer } = {}) {
  const server = o.server ?? (await TestServer.start());
  const timers = new ManualTimers();
  const clock = new ManualClock();
  const wire = new ScribeServer({ base: 'http://127.0.0.1:9', fetch: server.fetch, timers, pinnedKey: o.pinnedKey });
  const x = await SignedSitting.create({ server: wire, paper: { ...PAPER, ...over }, modules, candidate: 'cand-7', secret: SECRET, timers, clock, nonce: 'n' });
  const said: string[] = [];
  x.subscribe((e) => e.say && said.push(`${e.politeness}: ${e.say}`));
  return { server, timers, clock, x, s: x.session, said };
}
async function live(over: Partial<PaperInput> = {}, o: Parameters<typeof make>[1] = {}) {
  const k = await make(over, o);
  for (const q of k.s.paper().questions) await k.x.approveQuestion(q.id, BY);
  await k.x.admitCandidate(SECRET);
  await k.x.start(BY);
  k.x.dropExaminer();
  return k;
}
type K = Awaited<ReturnType<typeof live>>;
const cmd = async (k: K, t: string) => k.x.handle(t, { asCommand: true });
const writes = (server: TestServer, kind: 'utterances' | 'ops') => server.sent.filter((s) => s.path.endsWith(`/${kind}`));
const local = (k: K, n = 1) => k.s.engine(`q${n}`).store;
/** Fails the next `n` requests that match. */
function failing(server: TestServer, f: Fault, match: (s: Sent) => boolean, n = 1) {
  server.fault = (s) => (match(s) && n-- > 0 ? f : undefined);
}
const down = (server: TestServer) => (server.fault = () => 'network');
const up = (server: TestServer) => (server.fault = () => undefined);
const inStep = (k: K) => {
  expect(k.x.status().questions.filter((q) => q.outOfStep)).toEqual([]);
  expect(k.x.missing()).toEqual([]);
  for (const n of [1, 2]) {
    expect(k.server.words(n)).toEqual(local(k, n).ledger.all().map((e) => e.text));
    expect(k.server.doc(n).ops.length).toBe(local(k, n).ops().length);
  }
};
async function handIn(k: K) {
  const asked = k.x.handle('submit', { asCommand: true });
  await k.timers.advance(10000);
  expect((await asked).ok).toBe(true);
  const r = await cmd(k, 'confirm submit');
  expect(r.ok).toBe(true);
  return r;
}

describe('mirroring', () => {
  it('words and changes arrive in order, with the numbers they have here', async () => {
    const k = await live();
    k.x.handle('y equals x squared plus 1');
    await cmd(k, 'change the exponent to 3');
    await cmd(k, 'undo');
    await cmd(k, 'redo');
    k.s.goTo('2');
    k.x.handle('Wheat and rice were the main crops.');
    await settle();
    inStep(k);
    expect(writes(k.server, 'utterances').filter((s) => s.path.includes('d_q1')).map((s) => s.body.client_seq)).toEqual([1, 2, 3, 4]);
    expect(new Set(writes(k.server, 'ops').map((s) => s.headers['Idempotency-Key'])).size).toBe(writes(k.server, 'ops').length);
    expect(k.x.status()).toMatchObject({ tone: 'ok', link: 'up' });
  });

  it('one thing at a time: nothing overtakes an answer that has not come', async () => {
    const k = await live();
    let release = () => {};
    k.server.hold = new Promise((r) => (release = r));
    for (const t of ['x equals 1', 'y equals 2', 'z equals 3']) k.x.handle(t);
    await settle();
    expect(writes(k.server, 'utterances')).toHaveLength(1);
    expect(writes(k.server, 'ops')).toHaveLength(0);
    expect(k.x.status().text).toMatch(/3 pieces of dictation and 3 changes still to be sent/);
    release();
    k.server.hold = undefined;
    await settle();
    inStep(k);
  });

  it('a lost answer: the same request with the same key is sent again, and nothing is written twice', async () => {
    const k = await live();
    failing(k.server, 'lost', (s) => s.path.endsWith('/utterances'));
    k.x.handle('x equals 1');
    await settle();
    expect(k.x.status().link).toBe('down');
    await k.timers.advance(1100);
    failing(k.server, 'lost', (s) => s.path.endsWith('/ops'));
    k.x.handle('y equals 2');
    await settle();
    await k.timers.advance(3000);
    inStep(k);
    const ops = writes(k.server, 'ops');
    expect(ops.length).toBe(3); // one was sent twice
    const keys = ops.map((s) => s.headers['Idempotency-Key']);
    expect(new Set(keys).size).toBe(2);
    const twice = ops.filter((s) => keys.filter((x) => x === s.headers['Idempotency-Key']).length === 2);
    expect(twice[0].body).toEqual(twice[1].body);
  });

  it('network loss: input stays open, it is said, everything is queued, and the server is asked who it is before anything is sent', async () => {
    const k = await live();
    down(k.server);
    expect((await k.x.handle('x equals 1')).ok).toBe(true);
    await settle();
    k.x.handle('y equals 2');
    const st = k.x.status();
    expect(st).toMatchObject({ link: 'down', tone: 'waiting' });
    expect(st.text).toMatch(/does not answer\. You can go on\. Nothing more reaches the signed record.*2 pieces of dictation and 2 changes still to be sent/);
    expect(k.said.join()).toMatch(/does not answer/);
    const from = k.server.sent.length;
    await k.timers.advance(40000); // 1 + 2 + 4 + 8 + 15 s: backing off
    const tries = k.server.sent.slice(from);
    expect(tries.length).toBeLessThan(8);
    expect(tries.every((s) => s.path === '/health')).toBe(true);
    up(k.server);
    k.x.retryNow();
    await k.timers.advance(100);
    const after = k.server.sent.slice(from + tries.length).map((s) => s.path);
    expect(after.slice(0, 3)).toEqual(['/health', '/keys', '/exam-sessions/s_1']);
    inStep(k);
    expect(k.said.at(-1)).toMatch(/everything so far|^polite: Signed sitting|still to be sent/);
  });

  it('a busy server is asked again, later each time, with the same request', async () => {
    const k = await live();
    failing(k.server, 'busy', (s) => s.path.endsWith('/utterances'), 3);
    k.x.handle('x equals 1');
    await settle();
    expect(k.x.status().text).toMatch(/cannot take it now/);
    await k.timers.advance(900);
    expect(writes(k.server, 'utterances')).toHaveLength(1);
    await k.timers.advance(8000);
    expect(writes(k.server, 'utterances')).toHaveLength(4);
    inStep(k);
  });
});

describe('answers that are not what was sent', () => {
  const cases: Record<string, (s: Sent, b: Json) => Json> = {
    'another utterance number': (s, b) => (s.path.endsWith('/utterances') ? { ...b, utterance_id: 9 } : b),
    'a hash that is not of these words': (s, b) => (s.path.endsWith('/utterances') ? { ...b, hash: 'a'.repeat(64) } : b),
    'a chain that does not continue': (s, b) => (s.path.endsWith('/utterances') ? { ...b, prevHash: 'b'.repeat(64) } : b),
    'a malformed time': (s, b) => (s.path.endsWith('/utterances') ? { ...b, ts: 'now' } : b),
    'changed op content': (s, b) => (s.path.endsWith('/ops') ? { ...b, ops: (b.ops as Json[]).map((o) => ({ ...o, label: 'forged' })) } : b),
    'ops left out': (s, b) => (s.path.endsWith('/ops') ? { ...b, ops: [] } : b),
    'another version': (s, b) => (s.path.endsWith('/ops') ? { ...b, applied_seq: 7 } : b),
    'an empty answer': (s) => (s.path.endsWith('/ops') ? {} : {}),
  };
  it.each(Object.keys(cases))('%s: the question stops, in words, and the words are kept', async (name) => {
    const k = await live();
    k.server.tamper = (s, b) => (s.path.startsWith('/documents/d_q1') ? cases[name](s, b) : b);
    k.x.handle('x equals 1');
    await settle();
    const q = k.x.status().questions[0];
    expect(q.outOfStep).toBeTruthy();
    expect(k.x.status()).toMatchObject({ tone: 'bad' });
    expect(k.x.status().text).toMatch(/Question 1 is out of step with the signed record/);
    expect(k.said.join()).toMatch(/assertive: .*Question 1 is out of step/);
    const n = k.server.sent.filter((s) => s.path.startsWith('/documents/d_q1')).length;
    k.x.handle('y equals 2');
    await k.timers.advance(20000);
    expect(k.server.sent.filter((s) => s.path.startsWith('/documents/d_q1')).length).toBe(n); // nothing more is sent
    expect(local(k).ledger.all().map((e) => e.text)).toEqual(['x equals 1', 'y equals 2']); // nothing is lost
    k.s.goTo('2'); // the other question goes on
    k.x.handle('Wheat was grown.');
    await settle();
    expect(k.server.words(2)).toEqual(['Wheat was grown.']);
    expect(k.x.halted).toBeUndefined();
  });

  it('a forged change with a consistent hash is still seen: content is compared', async () => {
    const k = await live();
    const { opHash } = await import('../../air/store');
    k.server.tamper = (s, b) => {
      if (!s.path.endsWith('/ops')) return b;
      const ops = (b.ops as Json[]).map((o) => {
        const changed = { ...o, node: { ...(o.node as Json), payload: { text: 'forged' } } } as never;
        return { ...(changed as Json), hash: opHash(changed) };
      });
      return { ...b, ops };
    };
    k.x.handle('x equals 1');
    await settle();
    expect(k.x.status().questions[0].outOfStep).toMatch(/different content/);
  });

  it('409 stale_base: out of step, not retried', async () => {
    const k = await live();
    k.server.doc(1).ops.push({ seq: 1, group: 1, hash: 'c'.repeat(64) } as never);
    k.x.handle('x equals 1');
    await k.timers.advance(10000);
    expect(k.x.status().questions[0].outOfStep).toMatch(/at version 1, not at 0/);
    expect(writes(k.server, 'ops')).toHaveLength(1);
  });

  it('an answer that is not SCRIBE’s is not believed and not a refusal: the server is checked first', async () => {
    const k = await live();
    failing(k.server, 'html', (s) => s.path.endsWith('/utterances'));
    k.x.handle('x equals 1');
    await settle();
    expect(k.x.status().link).toBe('down');
    k.server.health = { status: 'ok', some: 'other program' };
    await k.timers.advance(1100);
    expect(k.x.status()).toMatchObject({ link: 'wrong_service' });
    expect(k.x.status().text).toMatch(/not the SCRIBE server\. Nothing is sent to it/);
    const n = k.server.sent.filter((s) => s.path !== '/health').length;
    k.x.handle('y equals 2');
    await k.timers.advance(5000);
    expect(k.server.sent.filter((s) => s.path !== '/health').length).toBe(n);
  });

  it('another key behind the same address: said, stopped, and never called signed again', async () => {
    const k = await live();
    down(k.server);
    k.x.handle('x equals 1');
    await settle();
    await k.server.newKey();
    up(k.server);
    await k.timers.advance(60000);
    expect(k.x.halted).toMatch(/another signing key/);
    expect(k.x.status().text).toMatch(/This sitting is no longer signed.*kept on this device/);
    expect(writes(k.server, 'utterances')).toHaveLength(1); // the one that failed
    expect(local(k).ledger.all()).toHaveLength(1);
    expect((await k.x.handle('y equals 2')).ok).toBe(true); // words are still taken, and not called signed
    expect(signingStatement(k.x)).toMatch(/stopped being signed/);
    expect((await cmd(k, 'submit')).say).toMatch(/Nothing has been handed in/);
  });

  it('a server restarted without its store does not know the sitting: stopped', async () => {
    const k = await live();
    k.server.forgot = true;
    k.x.handle('x equals 1');
    await k.timers.advance(3100);
    expect(k.x.halted).toMatch(/does not know this sitting/);
    expect(local(k).ledger.all()).toHaveLength(1);
  });

  it('an answer about another sitting is not followed', async () => {
    const k = await live();
    (k.server as unknown as { view: () => Json }).view = () => ({ id: 's_other' });
    await k.timers.advance(3100);
    expect(k.x.halted).toMatch(/was not this sitting/);
  });
});

describe('closing: the server decides, and either side closes input', () => {
  it('words that arrive after closing go to the late record, in order, and the question is out of step', async () => {
    const k = await live();
    k.x.handle('x equals 1');
    await settle();
    down(k.server);
    k.x.handle('y equals 2');
    k.x.handle('z equals 3');
    await settle();
    k.server.clock.minutes(81); // the server's time ran out meanwhile
    up(k.server);
    await k.timers.advance(5000);
    expect(k.s.state).toBe('time_up');
    expect(k.server.late.map((l) => l.text)).toEqual(['y equals 2', 'z equals 3']);
    expect(k.server.words(1)).toEqual(['x equals 1']);
    const q = k.x.status().questions[0];
    expect(q.outOfStep).toMatch(/after it had closed input.*late record/);
    expect(q).toMatchObject({ words: ['y equals 2', 'z equals 3'], keptLate: ['y equals 2', 'z equals 3'] });
    expect(local(k).ledger.all()).toHaveLength(3); // all kept here
    expect(missingText(k.x.missing())).toMatch(/“y equals 2”; “z equals 3”.*late record, outside the answer/);
  });

  it('words refused here are offered to the late record once the server is closed too, exactly once', async () => {
    const k = await live();
    await k.x.unlockConsole(SECRET);
    await k.x.pause('fire drill', BY);
    failing(k.server, 'lost', (s) => s.path.endsWith('/utterances'));
    expect((await k.x.handle('while paused')).code).toBe('session_closed');
    await settle();
    await k.timers.advance(3000);
    expect(k.server.late).toEqual([{ question: 'q1', text: 'while paused', state: 'paused' }]);
    await k.x.resume(BY);
    k.x.handle('x equals 1');
    await settle();
    inStep(k); // the late words took no number
  });

  it('words refused here are never sent while the server is open', async () => {
    const k = await live();
    k.clock.minutes(81); // this device counts faster: closed here, open there
    expect((await k.x.handle('too late here')).code).toBe('session_closed');
    await settle();
    expect(k.server.words(1)).toEqual([]);
    expect(writes(k.server, 'utterances')).toHaveLength(0);
    expect(k.x.status().questions[0].lateWaiting).toEqual(['too late here']);
  });

  it('clock disagreement: this device cannot end the time, and the server’s count is followed', async () => {
    const k = await live();
    k.clock.minutes(81);
    k.s.tick();
    expect(k.s.state).toBe('live'); // only the server ends the writing time
    expect(k.s.engine().store.closedReason()).toMatch(/run out by this device’s count/);
    k.server.clock.minutes(1);
    await k.timers.advance(3100); // the poll: 79 minutes are left there
    expect(k.s.engine().store.closedReason()).toBe('The writing time has run out by this device’s count, so input is closed until the server confirms.');
    k.server.clock.minutes(79.5);
    await k.timers.advance(3100);
    expect(k.s.state).toBe('time_up'); // the server closed
  });

  it('a device clock that runs behind is moved on to the server’s count', async () => {
    const k = await live();
    k.server.clock.minutes(70);
    await k.timers.advance(3100);
    expect(Math.round(k.s.timing().remainingMs / 60000)).toBe(10);
  });

  it('the server closing alone closes input here', async () => {
    const k = await live();
    k.server.pause('elsewhere', 'Mr Das');
    await k.timers.advance(3100);
    expect(k.s.state).toBe('paused');
    expect((await k.x.handle('x equals 1')).code).toBe('session_closed');
    k.server.resume('Mr Das');
    k.server.extend(5, 'bell', 'Mr Das');
    await k.timers.advance(3100);
    expect(k.s.state).toBe('live');
    expect(k.s.timing().extra).toEqual([{ minutes: 5, reason: 'bell', by: 'Mr Das' }]);
    expect(k.x.halted).toBeUndefined();
  });

  it('a 423 closes input here before any poll', async () => {
    const k = await live();
    k.server.pause('elsewhere', 'Mr Das');
    k.x.handle('x equals 1');
    await settle();
    expect(k.s.engine().store.closedReason()).toBeTruthy();
    expect(k.server.late.map((l) => l.text)).toEqual(['x equals 1']);
  });

  it('nothing submits by itself: time up, network loss and polling leave the answers unsubmitted', async () => {
    const k = await live();
    k.x.handle('x equals 1');
    k.server.clock.minutes(200);
    await k.timers.advance(60000);
    expect([k.server.state, k.s.state]).toEqual(['time_up', 'time_up']);
    expect(k.server.sent.some((s) => s.path.endsWith(':submit'))).toBe(false);
  });

  it('nothing in the local session can be started, paused, extended, ended, submitted or signed off around the server', async () => {
    const k = await live();
    const all: [string, () => unknown][] = [
      ['pause', () => k.s.pause('x', BY)], ['extend', () => k.s.addExtraTime(5, 'x', BY)], ['endTime', () => k.s.endTime()], ['signOff', () => k.s.signOff(BY)],
      ['edit', () => k.s.editPaper({ title: 'x' }, BY)], ['approve', () => k.s.approveQuestion('q1', BY)], ['start', () => k.s.start(BY)],
    ];
    for (const [name, f] of all) expect(f, name).toThrow(/goes to the server first/);
    expect(k.s.requestSubmit()).toMatchObject({ ok: false, code: 'policy_forbidden' });
    expect(k.s.confirmSubmit()).toMatchObject({ ok: false });
    expect(k.s.handle('submit', { asCommand: true })).toMatchObject({ ok: false });
    expect(k.s.state).toBe('live');
  });
});

describe('the examiner: the server first', () => {
  it('a refusal changes nothing here', async () => {
    const k = await make();
    await expect(k.x.start(BY)).rejects.toThrow(/server refused: You cannot start/);
    expect(k.s.state).toBe('draft');
    await expect(k.x.approveQuestion('q1', '  ')).rejects.toThrow(/name/);
    expect(k.s.questions()[0].approved).toBe(false);
  });
  it('the paper is prepared on both sides alike', async () => {
    const k = await make();
    await k.x.editPaper({ title: 'Renamed', compensatoryMinutes: 5 }, BY);
    await k.x.addQuestion({ text: 'More?', module: 'maths' }, BY);
    await k.x.editQuestion('q1', { text: 'Changed', number: '1b' }, BY);
    const last = k.s.paper().questions[2].id;
    await k.x.removeQuestion(last, BY);
    expect(k.s.paper()).toEqual(k.server.paper());
    await expect(k.x.addQuestion({ number: 'two', text: 'again', module: 'maths' }, BY)).rejects.toThrow(/already a question/);
    await expect(k.x.editQuestion('q1', { number: '2' }, BY)).rejects.toThrow(/already a question/);
    expect(k.x.halted).toBeUndefined();
  });
  it.each([['lost', true], ['network', false]] as [Fault, boolean][])('an answer that never came (%s): not assumed either way; the server is asked', async (f, arrived) => {
    const k = await live();
    await k.x.unlockConsole(SECRET);
    failing(k.server, f, (s) => s.path.endsWith(':pause'));
    await expect(k.x.pause('fire drill', BY)).rejects.toThrow(/not known whether it was accepted\. Nothing was changed here/);
    expect(k.s.state).toBe('live');
    await expect(k.x.resume(BY)).rejects.toThrow(/still not known/);
    expect(() => k.x.dropExaminer()).toThrow(/still not known/);
    await k.timers.advance(1500);
    expect(k.s.state).toBe(arrived ? 'paused' : 'live');
    expect(k.said.join()).toMatch(arrived ? /The pause: the server had accepted it/ : /The pause: the server had not accepted it/);
    expect(k.x.halted).toBeUndefined();
  });
  it('a lost sign-off is found out too, and the record can be fetched afterwards', async () => {
    const k = await live();
    k.x.handle('x equals 1');
    await handIn(k);
    await k.x.unlockConsole(SECRET);
    failing(k.server, 'lost', (s) => s.path.endsWith(':sign-off'));
    await expect(k.x.signOff(BY)).rejects.toThrow(/not known/);
    await k.timers.advance(1500);
    expect(k.s.state).toBe('signed_off');
    expect((await k.x.fetchRecord()).same).toBe(true);
  });
  it('a server whose paper stops being this paper is not followed', async () => {
    const k = await live();
    k.server.title = 'Another paper';
    await k.timers.advance(3100);
    expect(k.x.halted).toMatch(/paper settings differ/);
  });
});

describe('authority', () => {
  it('the hand-over drops the examiner’s token; coming back needs the secret', async () => {
    const k = await live();
    expect([k.x.hasExaminer, k.x.hasCandidate]).toEqual([false, true]);
    await expect(k.x.pause('x', BY)).rejects.toThrow(/Type the examiner’s secret/);
    k.server.refuseSecret = true;
    await expect(k.x.unlockConsole('wrong')).rejects.toThrow(/examiner’s authority/);
    k.server.refuseSecret = false;
    await k.x.unlockConsole(SECRET);
    await k.x.pause('fire drill', BY);
    expect(k.s.state).toBe('paused');
  });
  it.each(['expired', 'replaced'] as const)('a candidate token that is %s: everything waits, and goes on with a new one', async (how) => {
    const k = await live();
    k.server.expire('candidate', how);
    k.x.handle('x equals 1');
    await settle();
    expect(k.x.hasCandidate).toBe(false);
    expect(k.x.status().text).toMatch(/no longer accepts this candidate’s token.*Call the examiner/);
    expect(k.said.join()).toMatch(/assertive: .*no longer accepts/);
    const n = k.server.sent.length;
    k.x.handle('y equals 2');
    await k.timers.advance(20000);
    expect(k.server.sent.length).toBe(n);
    expect((await cmd(k, 'submit')).say).toMatch(/Nothing has been handed in/);
    await k.x.admitCandidate(SECRET);
    await settle();
    inStep(k);
  });
  it('a new token while words are on their way: they are sent again with it', async () => {
    const k = await live();
    let release = () => {};
    k.server.hold = new Promise((r) => (release = r));
    k.x.handle('x equals 1');
    await settle();
    k.server.hold = undefined;
    await k.x.admitCandidate(SECRET); // the token of the request that is away stops working
    release();
    await settle();
    expect(k.x.hasCandidate).toBe(true);
    inStep(k);
  });
  it('an examiner token that was replaced locks the console', async () => {
    const k = await live();
    await k.x.unlockConsole(SECRET);
    k.server.expire('examiner', 'replaced');
    await expect(k.x.pause('x', BY)).rejects.toThrow(/replaced by a newer one\. Type the examiner’s secret again/);
    expect(k.x.hasExaminer).toBe(false);
  });
  it('a token for another sitting, or with a broken signature, is not taken', async () => {
    const k = await live();
    k.server.tamper = (s, b) => (s.path.endsWith('/tokens') ? { ...b, token: `${String(b.token).slice(0, -6)}AAAAAA` } : b);
    await expect(k.x.unlockConsole(SECRET)).rejects.toThrow(/signature of the token is not valid/);
    k.server.tamper = (s, b) => (s.path.endsWith('/tokens') ? { ...b, token: 'v1.e30.e30' } : b);
    await expect(k.x.unlockConsole(SECRET)).rejects.toThrow(/signed with another key/);
    expect(k.x.hasExaminer).toBe(false);
  });
  it('changing the time after a candidate token was issued needs a new one', async () => {
    const k = await make();
    await k.x.admitCandidate(SECRET);
    await k.x.editPaper({ compensatoryMinutes: 1 }, BY);
    expect(k.x.hasCandidate).toBe(false);
  });
});

describe('the secret and the tokens stay where they belong', () => {
  it('in one header of the calls that need it, and nowhere else', async () => {
    const k = await live();
    k.x.handle('x equals 1');
    await handIn(k);
    await k.x.unlockConsole(SECRET);
    await k.x.signOff(BY);
    const withSecret = k.server.sent.filter((s) => s.headers['X-Scribe-Examiner']);
    expect(withSecret.map((s) => s.path)).toEqual(['/exam-sessions', '/exam-sessions/s_1/tokens', '/exam-sessions/s_1/tokens']);
    for (const s of k.server.sent) {
      expect(s.url).not.toContain(encodeURIComponent(SECRET));
      expect(JSON.stringify(s.body)).not.toContain(SECRET);
      expect(s.headers['X-Scribe-Policy'] && s.headers['X-Scribe-Examiner']).toBeFalsy();
      for (const t of k.server.tokens.keys()) expect(s.url + JSON.stringify(s.body)).not.toContain(t);
    }
    const kept = JSON.stringify([k.x, k.x.status(), k.x.record, k.x.receipt, k.s, k.s.bundle(), k.s.log.all(), signingStatement(k.x), k.said, Object.entries(k.x)]);
    expect(kept).not.toContain(SECRET);
    for (const t of k.server.tokens.keys()) expect(kept).not.toContain(t);
  });
  it('a wrong secret or a failing call does not quote it', async () => {
    const server = await TestServer.start();
    server.refuseSecret = true;
    const e = await make({}, { server }).catch((x: Error) => x);
    expect(String(e)).toMatch(/needs the examiner’s authority.*No signed sitting was made/);
    expect(String(e)).not.toContain(SECRET);
    const wire = new ScribeServer({ base: 'http://127.0.0.1:9', fetch: (async () => { throw new Error(`boom ${SECRET}`); }) as never });
    expect(JSON.stringify([await wire.probe(), await wire.call('POST', '/x', { secret: SECRET })])).not.toContain(SECRET);
  });
  it.each([
    ['another program', (s: TestServer) => (s.health = { status: 'ok' })],
    ['no trust layer', (s: TestServer) => (s.kid = 'not the id of the key')],
  ])('%s at the address: the secret is not sent', async (_n, spoil) => {
    const server = await TestServer.start();
    spoil(server);
    await expect(make({}, { server })).rejects.toThrow(/Nothing is sent to it/);
    expect(server.sent.every((s) => s.path === '/health' || s.path === '/keys')).toBe(true);
    expect(JSON.stringify(server.sent)).not.toContain(SECRET);
  });
  it.each([
    ['another program', async (s: TestServer) => void (s.health = { status: 'ok' })],
    ['another key', (s: TestServer) => s.newKey()],
  ])('%s at the address later: the secret is not sent to it either', async (_n, spoil) => {
    const k = await live();
    await spoil(k.server);
    const n = k.server.sent.length;
    await expect(k.x.unlockConsole(SECRET)).rejects.toThrow(/nothing more is sent|Nothing is sent to it/);
    await expect(k.x.admitCandidate(SECRET)).rejects.toThrow();
    expect(JSON.stringify(k.server.sent.slice(n))).not.toContain(SECRET);
  });
  it('a pinned key that is not the server’s: the secret is not sent', async () => {
    const server = await TestServer.start();
    const other = await TestServer.start();
    await expect(make({}, { server, pinnedKey: other.publicKey })).rejects.toThrow(/another signing key.*than the key the examiner pinned/);
    expect(JSON.stringify(server.sent)).not.toContain(SECRET);
  });
  it('only https or this machine; a pinned key must be a key; redirects are not followed', async () => {
    expect(addressFault('http://127.0.0.1:8765')).toBeUndefined();
    expect(addressFault('https://exam.example')).toBeUndefined();
    for (const bad of ['http://10.0.0.5:8000', 'http://exam.example', 'https://a:b@exam.example', 'https://exam.example/?x=1', 'ftp://x', 'nonsense', 'http://127.0.0.1.evil.example']) expect(addressFault(bad), bad).toBeTruthy();
    expect(() => new ScribeServer({ base: 'http://localhost:1', pinnedKey: 'abc' })).toThrow(/Ed25519 public key/);
    expect(keyId('abc')).toBeUndefined();
    let init: RequestInit = {};
    await new ScribeServer({ base: 'http://localhost:1', fetch: (async (_u: string, i: RequestInit) => { init = i; throw new Error('x'); }) as never }).call('GET', '/x', { token: 't' });
    expect(init).toMatchObject({ redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
  });
});

describe('submission', () => {
  it('two steps, through the server, with the heads it confirmed', async () => {
    const k = await live();
    k.x.handle('x equals 1');
    await settle();
    const ask = await cmd(k, 'submit');
    expect(ask).toMatchObject({ ok: true, kind: 'confirm' });
    expect(k.server.state).toBe('live');
    expect((await cmd(k, 'confirm submit')).say).toMatch(/submitted/);
    expect([k.server.state, k.s.state]).toEqual(['submitted', 'submitted']);
    expect(k.x.status().questions.every((q) => !q.outOfStep)).toBe(true);
  });
  it('a bare "yes" is a submission only while one is being confirmed; other input cancels it on both sides', async () => {
    const k = await live();
    await cmd(k, 'yes');
    expect(k.server.state).toBe('live');
    await cmd(k, 'submit');
    expect(k.server.pending).toBe(true);
    k.x.handle('x equals 1');
    await settle();
    expect([k.server.pending, k.s.awaitingSubmitConfirm]).toEqual([false, false]);
    expect((await cmd(k, 'confirm submit')).ok).toBe(false);
    expect(k.server.state).toBe('live');
    await cmd(k, 'submit');
    expect((await cmd(k, 'cancel')).say).toMatch(/cancelled/);
    expect(k.server.pending).toBe(false);
  });
  it('waits for what is on its way', async () => {
    const k = await live();
    let release = () => {};
    k.server.hold = new Promise((r) => (release = r));
    k.x.handle('x equals 1');
    const asked = k.x.handle('submit', { asCommand: true });
    await settle();
    expect(k.server.sent.some((s) => s.path.endsWith(':submit'))).toBe(false);
    release();
    k.server.hold = undefined;
    await settle();
    expect((await asked).ok).toBe(true);
    inStep(k);
  });
  it('unsent items: refused, with exactly what would be missing; going on is the candidate’s own choice', async () => {
    const k = await live();
    k.x.handle('x equals 1');
    await settle();
    failing(k.server, 'busy', (s) => s.path.endsWith('/utterances'), 1000);
    k.x.handle('y equals 2');
    const asked = k.x.handle('submit', { asCommand: true });
    await k.timers.advance(7000);
    const r = await asked;
    expect(r).toMatchObject({ ok: false, code: 'unsent' });
    expect(r.say).toMatch(/Not handed in.*Question 1: these words are not in the signed answer: “y equals 2”; 1 change to the written answer is not in it.*submit without them/);
    expect(r.say).not.toMatch(/x equals 1/);
    expect(k.x.offer).toMatchObject([{ number: '1', words: ['y equals 2'], changes: 1 }]);
    expect(k.server.sent.some((s) => s.path.endsWith(':submit'))).toBe(false);
    const go = k.x.handle('submit without them', { asCommand: true });
    await k.timers.advance(7000);
    expect((await go).say).toMatch(/“y equals 2”.*will not be in the signed answer/);
    const sure = k.x.handle('confirm submit', { asCommand: true });
    await k.timers.advance(7000);
    expect((await sure).ok).toBe(true);
    expect(k.server.state).toBe('submitted');
    // afterwards the words still go to the late record
    up(k.server);
    await k.timers.advance(60000);
    expect(k.server.late.map((l) => l.text)).toEqual(['y equals 2']);
    expect(k.x.status().questions[0].keptLate).toEqual(['y equals 2']);
    expect(k.server.words(1)).toEqual(['x equals 1']);
  });
  it('what is missing changed after it was accepted: not handed in', async () => {
    const k = await live();
    failing(k.server, 'busy', (s) => s.path.endsWith('/utterances'), 1000);
    k.x.handle('y equals 2');
    await settle();
    const go = k.x.handle('submit without them', { asCommand: true });
    await k.timers.advance(7000);
    expect((await go).ok).toBe(true);
    k.s.goTo('2');
    local(k, 2).ledger.append('words from somewhere else');
    const sure = k.x.handle('confirm submit', { asCommand: true });
    await k.timers.advance(7000);
    expect(await sure).toMatchObject({ ok: false, code: 'unsent' });
    expect(k.server.state).toBe('live');
  });
  it('the server cannot be reached: said, and nothing is handed in', async () => {
    const k = await live();
    down(k.server);
    k.x.handle('x equals 1');
    await settle();
    const r = await cmd(k, 'submit');
    expect(r.say).toMatch(/does not answer\. Your answers cannot be handed in until it is back\. Nothing has been handed in\. Question 1: .*“x equals 1”/);
    expect((await cmd(k, 'submit without them')).ok).toBe(false);
  });
  it.each([['lost', 'submitted'], ['network', 'live']] as [Fault, string][])('the confirmation’s answer is %s: the page asks, and follows (%s)', async (f, state) => {
    const k = await live();
    k.x.handle('x equals 1');
    await settle();
    await cmd(k, 'submit');
    failing(k.server, f, (s) => s.path.endsWith(':submit'));
    expect((await cmd(k, 'confirm submit')).say).toMatch(/not known whether your answers were handed in/);
    expect(k.s.state).toBe('live');
    await k.timers.advance(5000);
    expect([k.server.state, k.s.state]).toEqual([state, state]);
    expect(k.said.join()).toMatch(state === 'live' ? /were not handed in/ : /Your answers are submitted/);
    expect(k.x.halted).toBeUndefined();
  });
  it('heads at submission that are not the ones given before: out of step', async () => {
    const k = await live();
    k.x.handle('x equals 1');
    await settle();
    await cmd(k, 'submit');
    k.server.tamper = (s, b) => (s.path.endsWith(':submit') ? { ...b, heads: (b.heads as Json[]).map((h) => ({ ...h, opHead: 'd'.repeat(64) })) } : b);
    await cmd(k, 'confirm submit');
    expect(k.x.status().questions[0].outOfStep).toMatch(/heads the server recorded at submission/);
  });
  it('submitted from somewhere else: stopped, said', async () => {
    const k = await live();
    k.server.pending = true;
    k.server.state = 'submitted';
    for (const t of k.server.tokens.values()) if (t.role === 'candidate') t.state = 'closed';
    await k.timers.advance(3100);
    expect(k.x.halted).toMatch(/not from this page/);
  });
});

describe('browser events', () => {
  it('are kept here and reported, numbered, through a loss', async () => {
    const k = await live();
    down(k.server);
    k.x.recordIntegrity('focus_lost', 'the window lost focus');
    k.x.recordIntegrity('offline', 'the network connection was lost');
    await settle();
    up(k.server);
    await k.timers.advance(2000);
    expect(k.server.integrity.map((i) => i.kind)).toEqual(['focus_lost', 'offline']);
    expect(String(k.server.integrity[1].detail)).toMatch(/device event 2, device time/);
    expect(k.s.log.all().filter((e) => e.kind === 'focus_lost')).toHaveLength(1);
  });
});

describe('the signed record', () => {
  async function finished(o: Parameters<typeof live>[1] = {}) {
    const k = await live({}, o);
    k.x.handle('y equals x squared plus 1');
    await cmd(k, 'change the exponent to 3');
    await cmd(k, 'undo');
    await settle();
    await handIn(k);
    await k.x.unlockConsole(SECRET);
    const off = await k.x.signOff(BY);
    expect(off).toMatchObject({ ok: true, local: { ok: true } });
    return k;
  }
  const again = (k: K, env: unknown, key = k.x.key) => checkRecord(env, { key, pinned: false, sessionId: k.x.id, candidate: k.x.candidate, session: k.s, receipt: k.x.receipt });

  it('is checked in the browser and is the same as the local copy; a fetched key is said to prove little', async () => {
    const k = await finished();
    const c = k.x.record!.check;
    expect(c).toMatchObject({ signature: 'valid', problems: [], differences: [], same: true, withheld: WITHHELD_UNKNOWN });
    expect(c.keyNote).toMatch(/fetched from the same server, so it proves little/);
    expect(signingStatement(k.x)).toMatch(/not itself signed.*digest [0-9a-f]{64}.*Every word and every change here is the same/);
    expect(WITHHELD_UNKNOWN).toMatch(/^Not determined by the server/);
    expect(WITHHELD_UNKNOWN).not.toMatch(/nothing (was|is)|none/i);
  });
  it('a pinned key is said to be the examiner’s', async () => {
    const server = await TestServer.start();
    const k = await finished({ server, pinnedKey: server.publicKey });
    expect(k.x.record!.check.keyNote).toMatch(/given by the examiner/);
  });
  it('changed words, a changed signature, another key, another sitting: each is named', async () => {
    const k = await finished();
    const env = k.x.record!.envelope as unknown as { record: Json & { questions: { transcript: { text: string }[] }[] }; signature: string };
    const copy = () => JSON.parse(JSON.stringify(env)) as typeof env;
    const changed = copy();
    changed.record.questions[0].transcript[0].text += ' forged';
    expect((await again(k, changed)).problems.join(' ')).toMatch(/digest does not match.*Layer A transcript does not verify/);
    expect((await again(k, { ...copy(), signature: 'AAAA' })).problems).toContain('The signature of the record is not valid.');
    const other = await TestServer.start();
    expect((await again(k, env, { kid: other.kid, publicKey: other.publicKey })).problems.join(' ')).toMatch(/signed with another key.*signature of the record is not valid/);
    expect((await checkRecord(env, { key: k.x.key, pinned: false, sessionId: 's_2', candidate: 'someone', session: k.s })).problems.join(' ')).toMatch(/another sitting.*another candidate/);
    expect((await again(k, { nonsense: 1 })).problems).toEqual(['The server did not send a signed record.']);
    expect((await again(k, { ...copy(), record: { format: 'x' } })).problems.join(' ')).toMatch(/could not be read/);
  });
  it('a record that is genuine but not this answer: the differences are named, both ways', async () => {
    const k = await live();
    k.x.handle('x equals 1');
    await settle();
    k.server.fault = (s) => (s.path.includes('/documents/') ? 'busy' : undefined);
    k.x.handle('y equals 2');
    k.server.doc(2).ledger.append('planted', { ts: 5 });
    const go = k.x.handle('submit without them', { asCommand: true });
    await k.timers.advance(7000);
    await go;
    const sure = k.x.handle('confirm submit', { asCommand: true });
    await k.timers.advance(7000);
    await sure;
    await k.x.unlockConsole(SECRET);
    await k.x.signOff(BY);
    const c = k.x.record!.check;
    expect(c.problems).toEqual([]);
    expect(c.same).toBe(false);
    expect(c.differences.join(' ')).toMatch(/Question 1: words #2 “y equals 2” are in the local copy and not in the signed record.*change 2 is only in the local copy.*Question 2: words #1 “planted” are in the signed record and not in the local copy/);
    expect(signingStatement(k.x)).toMatch(/This copy differs from it/);
  });
  it('the local copy stays what it was: unsigned, and verifiable on its own', async () => {
    const k = await finished();
    const b = k.s.bundle();
    expect(b.notice).toMatch(/This file is not signed/);
    expect(JSON.stringify(b)).not.toContain(k.x.record!.check.digest);
  });
});

describe('an unsigned sitting', () => {
  it('makes no request at all, and behaves as before', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const clock = new ManualClock();
      const s = new ExamSession(PAPER, { modules, clock });
      expect(signedOf(s)).toBeUndefined();
      for (const q of s.paper().questions) s.approveQuestion(q.id, BY);
      s.start(BY);
      s.handle('x equals 1');
      clock.minutes(81);
      s.tick();
      expect(s.state).toBe('time_up');
      s.handle('submit', { asCommand: true });
      s.handle('confirm submit', { asCommand: true });
      expect(s.signOff(BY).ok).toBe(true);
      expect(() => s.endTime()).not.toThrow();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('is never found among the signed ones', async () => {
    const k = await make();
    rememberSigned(k.x);
    expect(signedOf(k.s)).toBe(k.x);
  });
});

// M9 exam flow: the lock (every bypass we can think of), the session, the clock,
// the session log, and the exam's voice commands. Bundle tests: bundle.test.ts.
import { Engine, SubjectModule } from '../engine';
import { AirStore, makeNode } from '../air/store';
import { Ledger } from '../air/ledger';
import { OpSpec, PolicyError } from '../air/types';
import { mathsModule } from '../../demos/mathsModule';
import { physicsModule } from '../../demos/physicsModule';
import { musicModule } from '../../demos/musicModule';
import { codeModule } from '../../demos/codeModule';
import { writingModule } from '../../demos/writingModule';
import { ExamEvent, ExamMode, ExamSession, PaperInput, SessionEntry, SessionKind, defaultCompensatory, formatDuration, parseExamCommand } from './index';

const modules: Record<string, SubjectModule> = { maths: mathsModule, physics: physicsModule, music: musicModule, code: codeModule, writing: writingModule };
const MIN = 60000;
const EX = 'Ms Rao';

class FakeClock {
  t = 1000;
  wallOffset = 1_800_000_000_000;
  mono = () => this.t;
  wall = () => this.t + this.wallOffset;
  min(n: number) {
    this.t += n * MIN;
  }
}

const PAPER: PaperInput = {
  title: 'Class 12 Maths',
  examiningBody: 'Internal',
  mode: 'scribe',
  baseMinutes: 60,
  questions: [
    { number: '1', text: 'Write y as a square.', marks: 2, module: 'maths' },
    { number: '2a', text: 'Describe the Green Revolution.', marks: 5, module: 'writing' },
    { number: '3', text: 'Divide by x minus one.', module: 'maths' },
  ],
};

function draft(over: Partial<PaperInput> = {}) {
  const clock = new FakeClock();
  const s = new ExamSession({ ...PAPER, ...over }, { modules, clock });
  const events: ExamEvent[] = [];
  s.subscribe((e) => {
    if (e.say) events.push(e);
  });
  return { s, clock, events };
}
function live(over: Partial<PaperInput> = {}) {
  const x = draft(over);
  for (const { question } of x.s.questions()) x.s.approveQuestion(question.id, EX);
  x.s.start(EX);
  return x;
}
const cmd = (s: ExamSession, t: string) => s.handle(t, { asCommand: true });
const kinds = (s: ExamSession, k: SessionKind) => s.log.all().filter((e) => e.kind === k);
function denied(f: () => unknown, code: PolicyError['code'] = 'policy_forbidden') {
  let err: unknown;
  try {
    f();
  } catch (e) {
    err = e;
  }
  expect(err).toBeInstanceOf(PolicyError);
  expect((err as PolicyError).code).toBe(code);
}
const frozenState = (e: Engine) => JSON.stringify([e.store.snapshot(), e.store.ops(), e.store.ledger.all(), e.mode]);

/** Ways a live session gets closed, with a session that already has an answer and a pending confirmation. */
const CLOSERS: Record<string, (x: ReturnType<typeof live>) => void> = {
  paused: ({ s }) => s.pause('Fire alarm', EX),
  time_up: ({ clock }) => clock.min(81),
  submitted: ({ s }) => {
    s.requestSubmit();
    s.confirmSubmit();
  },
  signed_off: ({ s }) => {
    s.requestSubmit();
    s.confirmSubmit();
    expect(s.signOff(EX).problems).toEqual([]);
  },
};

describe('no lock: nothing changes', () => {
  it('an ordinary engine can change mode, reset and edit as before', () => {
    const e = new Engine();
    e.setSubject(mathsModule);
    e.handle('y equals x');
    expect(e.setMode('scribe').ok).toBe(true);
    expect(e.setMode('practice').ok).toBe(true);
    e.store.mode = 'assessment';
    expect(e.mode).toBe('assessment');
    e.store.reset('practice');
    expect(e.store.all()).toHaveLength(0);
    expect(e.store.locked).toBe(false);
    expect(e.store.closedReason()).toBeUndefined();
    e.store = new AirStore();
    expect(e.store.all()).toHaveLength(0);
  });
});

describe('the lock while live: exam mode cannot be left', () => {
  for (const mode of ['scribe', 'assessment'] as ExamMode[]) {
    const attacks: Record<string, (e: Engine) => void> = {
      'store.setMode': (e) => denied(() => e.store.setMode('practice')),
      'store.mode =': (e) => denied(() => ((e.store as { mode: string }).mode = 'practice')),
      'setMode of the same mode': (e) => denied(() => e.store.setMode(mode)),
      'setMode of the other exam mode': (e) => denied(() => e.store.setMode(mode === 'scribe' ? 'assessment' : 'scribe')),
      'store.reset': (e) => denied(() => e.store.reset()),
      'store.reset(mode)': (e) => denied(() => e.store.reset('practice')),
      'engine.setMode': (e) => expect(e.setMode('practice')).toMatchObject({ ok: false, code: 'policy_forbidden' }),
      'engine.setSubject': (e) => denied(() => e.setSubject({ ...mathsModule, grounding: {} })),
      'engine.store =': (e) => expect(() => (e.store = new AirStore('practice'))).toThrow(TypeError),
      'engine.subject =': (e) => expect(() => ((e as unknown as { subject: unknown }).subject = mathsModule)).toThrow(TypeError),
      'store.ledger =': (e) => expect(() => ((e.store as unknown as { ledger: unknown }).ledger = new Ledger())).toThrow(TypeError),
      'a weaker grounding rule': (e) => denied(() => e.store.registerGrounding('math.equation', (n) => ({ payload: n.payload, spoken_names: n.spoken_names }))),
      'a different validator': (e) => denied(() => e.store.registerValidator('math.', () => ({ status: 'verified', checks: [] }))),
      'a second lock': (e) => denied(() => e.lock({ closed: () => undefined, late: () => {}, refused: () => {} })),
      'a second store lock': (e) => denied(() => e.store.attachLock({ closed: () => undefined, late: () => {}, refused: () => {} })),
      'a second ledger guard': (e) => denied(() => e.store.ledger.attachGuard(() => {})),
      'redefining the store': (e) => expect(() => Object.defineProperty(e, 'store', { value: new AirStore() })).toThrow(TypeError),
      'deleting the store': (e) => expect(() => delete (e as { store?: unknown }).store).toThrow(TypeError),
    };
    for (const [name, attack] of Object.entries(attacks))
      it(`${mode}: ${name}`, () => {
        const { s } = live({ mode });
        const e = s.engine();
        s.handle('y equals x squared');
        const before = frozenState(e);
        attack(e);
        expect(frozenState(e)).toBe(before);
        expect(e.mode).toBe(mode);
        expect(s.handle('z equals 2').ok).toBe(true); // and the candidate can go on
        expect(s.verify()).toEqual([]);
      });
  }
  it('refused attempts are in the session log', () => {
    const { s } = live();
    s.engine().setMode('practice');
    expect(kinds(s, 'refused').map((e) => e.data.what)).toEqual(['Changing the mode']);
  });
  it('T2, T3 and AI ops are still refused', () => {
    const { s } = live();
    s.handle('y equals x squared');
    const e = s.engine();
    const id = e.store.all()[0].id;
    for (const transform of ['T2', 'T3', 'T4'] as const) denied(() => e.store.apply([{ kind: 'replace_subtree', target: id, after: {}, transform, actor: 'student' }], 'x'));
    denied(() => e.store.apply([{ kind: 'replace_subtree', target: id, after: {}, transform: 'T1', actor: 'ai_proposal' }], 'x'));
    denied(() => e.store.apply([{ kind: 'set_attr', target: id, attr: 'validation', after: {}, transform: 'T0', actor: 'student' }], 'x'), 'ungrounded');
  });
  it('practice-only commands stay forbidden', () => {
    const { s } = live();
    s.handle('y equals x squared');
    expect(cmd(s, 'check my answer')).toMatchObject({ ok: false, code: 'policy_forbidden' });
    expect(cmd(s, 'take x common')).toMatchObject({ ok: false, code: 'policy_forbidden' });
  });
  it('mode, reset, pause, extra time and sign-off have no candidate voice path', () => {
    const { s } = live();
    for (const t of ['practice mode', 'switch to practice mode', 'leave exam mode', 'pause', 'pause the exam', 'resume', 'extra time', 'give me more time', 'sign off', 'stop the clock']) {
      expect(cmd(s, t), t).toMatchObject({ ok: false, code: 'policy_forbidden' });
      expect(s.handle(`Scribe, ${t}`), t).toMatchObject({ ok: false, code: 'policy_forbidden' });
    }
    expect(s.state).toBe('live');
    expect(s.mode).toBe('scribe');
  });
  it('practice is not a possible exam mode', () => {
    expect(() => draft({ mode: 'practice' as ExamMode })).toThrow(PolicyError);
    const { s } = draft();
    denied(() => s.editPaper({ mode: 'practice' as ExamMode }, EX));
  });
});

for (const [name, close] of Object.entries(CLOSERS)) {
  describe(`input closed (${name}): no path changes anything`, () => {
    /** Two equations, one undone, an open notation question, and a delete waiting for "yes". */
    function setup() {
      const x = live();
      const { s } = x;
      s.handle('y equals x squared');
      s.handle('z equals 2');
      cmd(s, 'undo');
      s.handle('z equals 3');
      const q3 = s.questions()[2].question.id;
      cmd(s, 'question 3');
      s.handle('open bracket x plus two close bracket squared divided by x minus one');
      const pendingNode = s.engine().pendingQuestionNode()!;
      expect(pendingNode).toBeTruthy();
      cmd(s, 'question 1');
      expect(cmd(s, 'delete everything').kind).toBe('confirm');
      const pending = s.engine().pendingConfirm!;
      const e = s.engine();
      close(x);
      expect(s.state).toBe(name);
      return { ...x, e, q3: s.engine(q3), pendingNode, pending };
    }
    const closed = { ok: false, code: 'session_closed' };
    const attacks: Record<string, (x: ReturnType<typeof setup>) => void> = {
      dictation: ({ s }) => expect(s.handle('w equals 9')).toMatchObject(closed),
      'dictation straight to the engine': ({ e }) => expect(e.handle('w equals 9')).toMatchObject(closed),
      'engine.dictate': ({ e }) => expect(e.dictate('w equals 9')).toMatchObject(closed),
      'an edit command': ({ s }) => expect(cmd(s, 'change the exponent to 3')).toMatchObject(closed),
      'a prefixed command': ({ s }) => expect(s.handle('Scribe, delete equation 1')).toMatchObject(closed),
      'engine.command': ({ e }) => expect(e.command('delete equation 1')).toMatchObject(closed),
      'undo by voice': ({ s }) => expect(cmd(s, 'undo')).toMatchObject(closed),
      'redo by voice': ({ s }) => expect(cmd(s, 'redo')).toMatchObject(closed),
      'store.undo': ({ e }) => denied(() => e.store.undo(), 'session_closed'),
      'store.redo': ({ e }) => denied(() => e.store.redo(), 'session_closed'),
      '"yes" to the pending delete': ({ e }) => expect(e.handle('yes', { asCommand: true })).toMatchObject(closed),
      'running the pending confirmation': ({ pending }) => denied(() => pending.run(), 'session_closed'),
      'putting the pending confirmation back': ({ e, pending }) => {
        e.pendingConfirm = pending;
        expect(e.handle('yes')).toMatchObject(closed);
        e.pendingConfirm = undefined;
      },
      'an answer to the open question': ({ q3 }) => expect(q3.handle('second')).toMatchObject(closed),
      'engine.answer': ({ q3, pendingNode }) => expect(q3.answer(pendingNode, 'second', 1)).toMatchObject(closed),
      'store.apply': ({ e }) => denied(() => e.store.apply([{ kind: 'delete', target: e.store.all()[0].id, transform: 'T0', actor: 'student' }], 'x'), 'session_closed'),
      'store.apply of nothing': ({ e }) => denied(() => e.store.apply([], 'x'), 'session_closed'),
      'store.apply with skipUndo': ({ e }) => denied(() => e.store.apply([{ kind: 'delete', target: e.store.all()[0].id, transform: 'T0', actor: 'student' }], 'x', { skipUndo: true }), 'session_closed'),
      'store.admit': ({ e }) => {
        let ran = false;
        denied(() => e.store.admit(() => (ran = true)), 'session_closed');
        expect(ran).toBe(false);
      },
      'ledger.append': ({ e }) => denied(() => e.store.ledger.append('w equals 9'), 'session_closed'),
      'mode and reset': ({ e }) => {
        denied(() => e.store.reset());
        denied(() => e.store.setMode('practice'));
        expect(e.setMode('practice')).toMatchObject({ ok: false, code: 'policy_forbidden' });
      },
      'an unlocked second engine': ({ e }) => expect(() => (e.store = new AirStore())).toThrow(TypeError),
    };
    for (const [what, attack] of Object.entries(attacks))
      it(what, () => {
        const x = setup();
        const all = () => x.s.questions().map((q) => frozenState(x.s.engine(q.question.id))).join();
        const before = all();
        const logged = x.s.log.all().length;
        attack(x);
        expect(all()).toBe(before);
        if (what !== 'an unlocked second engine') expect(x.s.log.all().length).toBeGreaterThan(logged); // never silent
        expect(x.s.verify()).toEqual([]);
      });

    it('nothing half-confirmed survives the close', () => {
      const { e, s } = setup();
      expect(e.pendingConfirm).toBeUndefined();
      expect(s.awaitingSubmitConfirm).toBe(false);
    });
    it('refused words are kept, verbatim, outside the answer', () => {
      const { s, e } = setup();
      s.handle('  w equals 9 ', { layer: 'L2', source: 'in-app speech' });
      cmd(s, 'change the exponent to 3');
      expect(() => e.store.ledger.append('raw words', { kind: 'answer' })).toThrow();
      const late = kinds(s, 'late_attempt').slice(-3);
      expect(late.map((l) => [l.data.text, l.data.channel, l.data.state])).toEqual([['  w equals 9 ', 'dictation', name], ['change the exponent to 3', 'command', name], ['raw words', 'answer', name]]);
      expect(late[0].data).toMatchObject({ layer: 'L2', source: 'in-app speech', question: s.currentQuestion!.id });
      expect(late[0].actor).toBe('candidate');
      expect(JSON.stringify(e.store.ledger.all())).not.toContain('w equals 9');
      expect(s.log.verify()).toBe(true);
    });
    it('reading stays available, and changes nothing', () => {
      const { s, e } = setup();
      const before = frozenState(e);
      for (const t of ['read equation 1', 'read everything', 'read what changed', 'where am I', 'status', "what's left to review", 'read the question', 'time left', 'question 3', 'question 1', 'list questions']) expect(cmd(s, t).ok, t).toBe(true);
      expect(e.command('read equation 1').ok).toBe(true);
      expect(s.handle('Scribe, read everything').say).toMatch(/y equals x/i);
      expect(frozenState(e)).toBe(before);
      expect(kinds(s, 'late_attempt')).toHaveLength(0);
      // commands the ledger no longer records are in the session log
      expect(kinds(s, 'command').map((c) => c.data.text)).toContain('read everything');
    });
    it('a dictated sentence that starts with "read" is refused, not run', () => {
      const { s } = setup();
      expect(s.handle('read equation 1')).toMatchObject(closed);
    });
  });
}

describe('before the start', () => {
  it('input is closed, words are kept, and the questions are not read out', () => {
    const { s } = draft();
    expect(s.handle('y equals x')).toMatchObject({ ok: false, code: 'session_closed' });
    for (const t of ['read the question', 'question 2a', 'next question', 'list questions', 'where am I', 'status']) {
      const r = cmd(s, t);
      expect(r, t).toMatchObject({ ok: false, code: 'session_closed' });
      expect(r.say).not.toMatch(/square|Green/);
    }
    expect(kinds(s, 'early_attempt').map((e) => e.data.text)).toEqual(['y equals x']);
    expect(s.engine().store.ledger.all()).toHaveLength(0);
    expect(s.timeLeftText()).toMatch(/has not started/);
  });
});

describe('every subject module works inside an exam, and closes', () => {
  const says: Record<string, [string, string]> = {
    maths: ['y equals x squared plus one', 'change the exponent to 3'],
    physics: ['A block of mass m rests on a rough incline at angle theta. Gravity m g acts vertically down.', 'make the angle 30 degrees'],
    music: ['Sarali varisai one in Mayamalavagowla, Adi tala. Sa Ri Ga Ma Pa Da Ni Sa.', 'change the fourth swara to Ma2'],
    code: ['Binary search. Set low to 0.', 'undo'],
    writing: ['Heading: Effects. There were three effects. First, yields rose. Second, costs rose.', 'delete sentence 1'],
  };
  for (const id of Object.keys(modules))
    it(id, () => {
      const { s } = live({ questions: [{ text: 'Q', module: id }] });
      expect(s.handle(says[id][0]).ok).toBe(true);
      const e = s.engine();
      expect(e.store.all().length).toBeGreaterThan(0);
      s.pause('x', EX);
      const before = frozenState(e);
      for (const t of [says[id][0], 'yes', 'second']) expect(s.handle(t)).toMatchObject({ code: 'session_closed' });
      for (const t of [says[id][1], 'undo', 'redo', 'delete everything', 'polish my answer', 'make it a 150-word exam answer', 'restore the original']) expect(cmd(s, t), t).toMatchObject({ code: 'session_closed' });
      expect(cmd(s, 'read everything').ok).toBe(true);
      expect(frozenState(e)).toBe(before);
      s.resume(EX);
      expect(cmd(s, 'undo').ok).toBe(true);
      s.requestSubmit();
      expect(s.confirmSubmit().ok).toBe(true);
      expect(s.signOff(EX)).toMatchObject({ ok: true, problems: [] });
    });
});

describe('paper and approvals', () => {
  it('compensatory time: 20 minutes an hour, rounded up, and the rule is shown', () => {
    expect([60, 90, 180, 100, 45].map(defaultCompensatory)).toEqual([20, 30, 60, 34, 15]);
    const { s } = draft({ baseMinutes: 180 });
    expect(s.timing()).toMatchObject({ compensatoryMinutes: 60, totalMs: 240 * MIN });
    expect(s.timing().rule).toBe('20 minutes for every hour of the paper: 180 minutes gives 60 extra minutes (rounded up).');
    s.editPaper({ compensatoryMinutes: 45 }, EX);
    expect(s.timing().totalMs).toBe(225 * MIN);
    expect(s.timing().rule).toMatch(/Set by the examiner: 45 minutes.*would give 60/);
    s.editPaper({ compensatoryMinutes: null }, EX);
    expect(s.timing().compensatoryMinutes).toBe(60);
    s.editPaper({ compensatoryMinutes: 0 }, EX);
    expect(s.timing().totalMs).toBe(180 * MIN);
  });
  it('bad papers are refused', () => {
    for (const over of [{ baseMinutes: 0 }, { baseMinutes: NaN }, { baseMinutes: Infinity }, { compensatoryMinutes: -1 }, { compensatoryMinutes: NaN }, { title: ' ' }]) expect(() => draft(over), JSON.stringify(over)).toThrow(PolicyError);
    for (const q of [{ text: '', module: 'maths' }, { text: 'x', module: 'nope' }, { text: 'x', module: 'toString' }, { text: 'x', module: 'maths', marks: -1 }]) expect(() => draft({ questions: [q] })).toThrow(PolicyError);
    expect(() => draft({ questions: [{ number: '1', text: 'a', module: 'maths' }, { number: 'one', text: 'b', module: 'maths' }] })).toThrow(/already/);
  });
  it('cannot start until every question is approved', () => {
    const { s } = draft();
    denied(() => s.start(EX));
    const [a, b, c] = s.questions().map((q) => q.question.id);
    s.approveQuestion(a, EX);
    s.approveQuestion(b, EX);
    expect(s.state).toBe('draft');
    denied(() => s.start(EX));
    s.approveQuestion(c, EX);
    expect(s.state).toBe('questions_approved');
    s.start(EX);
    expect(s.state).toBe('live');
    denied(() => s.start(EX));
  });
  it('a paper with no questions cannot start', () => {
    const { s } = draft({ questions: [] });
    denied(() => s.start(EX));
    expect(s.handle('hello')).toMatchObject({ ok: false });
  });
  it('editing a question revokes its approval; adding or removing re-opens the paper', () => {
    const { s } = draft();
    for (const q of s.questions()) s.approveQuestion(q.question.id, EX);
    const id = s.questions()[1].question.id;
    s.editQuestion(id, { text: 'Changed.' }, EX);
    expect(s.state).toBe('draft');
    expect(s.questions().map((q) => q.approved)).toEqual([true, false, true]);
    expect(kinds(s, 'question_edited')[0].data).toMatchObject({ approvalRevoked: true });
    denied(() => s.start(EX));
    s.approveQuestion(id, EX);
    expect(s.state).toBe('questions_approved');
    const added = s.addQuestion({ text: 'New', module: 'music' }, EX);
    expect(s.state).toBe('draft');
    s.removeQuestion(added.id, EX);
    expect(s.state).toBe('questions_approved');
  });
  it('even an edit that changes nothing revokes approval', () => {
    const { s } = draft();
    for (const q of s.questions()) s.approveQuestion(q.question.id, EX);
    s.editQuestion(s.questions()[0].question.id, {}, EX);
    expect(s.state).toBe('draft');
  });
  it('question records and the paper are frozen copies', () => {
    const { s } = draft();
    expect(() => ((s.questions()[0].question as { text: string }).text = 'x')).toThrow(TypeError);
    expect(() => ((s.paper().questions[0] as { text: string }).text = 'x')).toThrow(TypeError);
  });
  it('changing the subject of a question changes its engine; changing the mode changes them all', () => {
    const { s } = draft();
    const id = s.questions()[0].question.id;
    s.editQuestion(id, { module: 'music' }, EX);
    s.editPaper({ mode: 'assessment' }, EX);
    expect(s.questions().map((q) => s.engine(q.question.id).mode)).toEqual(['assessment', 'assessment', 'assessment']);
    for (const q of s.questions()) s.approveQuestion(q.question.id, EX);
    s.start(EX);
    expect(s.handle('Sarali varisai one in Mayamalavagowla, Adi tala. Sa Ri Ga Ma Pa Da Ni Sa.').ok).toBe(true);
    expect(s.engine().store.all()[0].type).toMatch(/^music/);
  });
  it('nothing about the paper changes after the start', () => {
    const { s } = live();
    const id = s.questions()[0].question.id;
    denied(() => s.editQuestion(id, { text: 'easier' }, EX));
    denied(() => s.addQuestion({ text: 'x', module: 'maths' }, EX));
    denied(() => s.removeQuestion(id, EX));
    denied(() => s.approveQuestion(id, EX));
    denied(() => s.editPaper({ baseMinutes: 600 }, EX));
  });
  it('every examiner action needs a name', () => {
    const { s } = draft();
    const id = s.questions()[0].question.id;
    for (const by of ['', '  ', undefined as unknown as string]) {
      denied(() => s.approveQuestion(id, by));
      denied(() => s.editQuestion(id, {}, by));
      denied(() => s.editPaper({}, by));
      denied(() => s.start(by));
      denied(() => s.addExtraTime(1, 'x', by));
    }
  });
});

describe('states', () => {
  const STATES = ['draft', 'questions_approved', 'live', 'paused', 'time_up', 'submitted', 'signed_off'] as const;
  const make = (st: (typeof STATES)[number]) => {
    const x = draft();
    if (st === 'draft') return x;
    for (const q of x.s.questions()) x.s.approveQuestion(q.question.id, EX);
    if (st === 'questions_approved') return x;
    x.s.start(EX);
    if (st !== 'live') CLOSERS[st](x as ReturnType<typeof live>);
    expect(x.s.state).toBe(st);
    return x;
  };
  const LEGAL: Record<string, readonly string[]> = {
    start: ['questions_approved'],
    pause: ['live'],
    resume: ['paused'],
    extra: ['live', 'paused', 'time_up'],
    signOff: ['submitted'],
    submit: ['live', 'time_up'],
  };
  const DO: Record<string, (s: ExamSession) => unknown> = {
    start: (s) => s.start(EX),
    pause: (s) => s.pause('x', EX),
    resume: (s) => s.resume(EX),
    extra: (s) => s.addExtraTime(5, 'printer', EX),
    signOff: (s) => s.signOff(EX),
  };
  for (const st of STATES)
    for (const [what, ok] of Object.entries(LEGAL)) {
      it(`${what} from ${st}: ${ok.includes(st) ? 'allowed' : 'refused'}`, () => {
        const { s } = make(st);
        const before = s.log.all().length;
        if (what === 'submit') {
          const r = s.requestSubmit();
          expect(r.ok).toBe(ok.includes(st));
          expect(s.confirmSubmit().ok).toBe(ok.includes(st));
        } else if (ok.includes(st)) DO[what](s);
        else {
          denied(() => DO[what](s), st === 'submitted' || st === 'signed_off' ? 'session_closed' : 'policy_forbidden');
          expect(s.state).toBe(st);
          expect(s.log.all()).toHaveLength(before);
        }
      });
    }
  it('the state cannot be assigned', () => {
    const { s } = live();
    expect(() => ((s as unknown as { state: string }).state = 'submitted')).toThrow(TypeError);
    expect(s.log).not.toHaveProperty('append');
  });
});

describe('time', () => {
  it('runs only while live; pausing stops it', () => {
    const { s, clock } = live();
    clock.min(10);
    expect(s.timing().remainingMs).toBe(70 * MIN);
    s.pause('Fire alarm', EX);
    clock.min(500);
    expect(s.state).toBe('paused');
    expect(s.timing()).toMatchObject({ remainingMs: 70 * MIN, running: false });
    expect(s.timeLeftText()).toMatch(/clock is stopped. 1 hour 10 minutes/);
    s.resume(EX);
    clock.min(5);
    expect(s.timing().remainingMs).toBe(65 * MIN);
    expect(kinds(s, 'pause')[0]).toMatchObject({ actor: 'examiner', by: EX, data: { reason: 'Fire alarm', remainingMs: 70 * MIN } });
  });
  it('a wall clock change neither adds nor removes time, and is logged', () => {
    const { s, clock } = live();
    clock.min(10);
    clock.wallOffset -= 3600_000;
    expect(s.timing().remainingMs).toBe(70 * MIN);
    clock.wallOffset += 5 * 3600_000;
    expect(s.timing().remainingMs).toBe(70 * MIN);
    expect(s.state).toBe('live');
    expect(kinds(s, 'clock_drift').map((e) => e.data.byMs)).toEqual([-3600_000, 5 * 3600_000]);
  });
  it('a monotonic source that jumps back or breaks gives no extra time', () => {
    const { s, clock } = live();
    clock.min(30);
    expect(s.timing().remainingMs).toBe(50 * MIN);
    clock.t = 0;
    expect(s.timing().remainingMs).toBe(50 * MIN);
    clock.t = NaN;
    expect(s.timing().remainingMs).toBe(50 * MIN);
  });
  it('time up closes input by itself, even if nobody calls tick', () => {
    const { s, clock } = live();
    s.handle('y equals x');
    clock.min(80);
    expect(s.engine().handle('z equals 1')).toMatchObject({ ok: false, code: 'session_closed' });
    denied(() => s.engine().store.undo(), 'session_closed');
    expect(s.state).toBe('time_up');
    expect(s.timing().remainingMs).toBe(0);
  });
  it('NEVER submits on expiry, however long it is left', () => {
    const { s, clock } = live();
    s.requestSubmit(); // even with a submit half-asked
    for (let i = 0; i < 500; i++) {
      clock.min(7);
      s.tick();
    }
    expect(s.state).toBe('time_up');
    expect(kinds(s, 'submit')).toHaveLength(0);
    expect(kinds(s, 'time_up')).toHaveLength(1);
    denied(() => s.bundle());
    denied(() => s.signOff(EX));
    expect(s.confirmSubmit().ok).toBe(false); // the old request does not count
    s.requestSubmit();
    expect(s.confirmSubmit().ok).toBe(true);
  });
  it('an utterance that began in time is finished, not cut in half', () => {
    const { s, clock } = live();
    const e = s.engine();
    const store = e.store;
    const r = store.admit(() => {
      const entry = store.ledger.append('y equals x');
      clock.min(81);
      return store.apply(mathsModule.compile('y equals x', entry, store), 'dictation');
    });
    expect(r.nodes.length).toBe(1);
    expect(s.handle('z equals 1')).toMatchObject({ code: 'session_closed' });
  });
  it('an async callback cannot hold the door open', async () => {
    const { s, clock } = live();
    const store = s.engine().store;
    let err: unknown;
    const p = store.admit(async () => {
      await Promise.resolve();
      try {
        store.ledger.append('late');
      } catch (e) {
        err = e;
      }
    });
    clock.min(81);
    await p;
    expect(err).toBeInstanceOf(PolicyError);
  });
  it('extra time: needs a reason and a positive number; time up goes back to live', () => {
    const { s, clock } = live();
    for (const n of [0, -5, NaN, Infinity]) denied(() => s.addExtraTime(n, 'x', EX));
    for (const why of ['', '  ', undefined as unknown as string]) denied(() => s.addExtraTime(5, why, EX));
    clock.min(90);
    expect(s.state).toBe('time_up');
    s.addExtraTime(10, 'Power cut', EX);
    expect(s.state).toBe('live');
    expect(s.timing()).toMatchObject({ remainingMs: 10 * MIN, totalMs: 90 * MIN });
    expect(s.handle('y equals x').ok).toBe(true);
    s.pause('x', EX);
    s.addExtraTime(5, 'Still no power', EX);
    expect(s.state).toBe('paused');
    expect(s.timing().remainingMs).toBe(15 * MIN);
    expect(kinds(s, 'extra_time').map((e) => [e.by, e.data.minutes, e.data.reason, e.data.from])).toEqual([[EX, 10, 'Power cut', 'time_up'], [EX, 5, 'Still no power', 'paused']]);
  });
  it('warns politely at half, 10, 5 and 1 minute, once each, then time up', () => {
    const { s, clock, events } = live();
    events.length = 0;
    for (let i = 0; i < 80 * 6; i++) {
      clock.t += 10_000;
      s.tick();
    }
    expect(events.map((e) => [e.type, e.say.slice(0, 40)])).toEqual([
      ['time_warning', 'Half of your time has gone. 40 minutes l'],
      ['time_warning', '10 minutes left.'],
      ['time_warning', '5 minutes left.'],
      ['time_warning', '1 minute left.'],
      ['time_up', 'Time is up. Input is closed. Nothing has'],
    ]);
    expect(events.every((e) => e.politeness === 'polite')).toBe(true);
  });
  it('a late tick gives one warning with the true time; extra time arms the warnings again', () => {
    const { s, clock, events } = live();
    events.length = 0;
    clock.min(76.5);
    s.tick();
    expect(events.map((e) => e.say)).toEqual(['3 minutes left.']);
    s.addExtraTime(20, 'x', EX);
    events.length = 0;
    clock.min(14);
    s.tick();
    clock.min(5);
    s.tick();
    expect(events.map((e) => e.say)).toEqual(['9 minutes left.', '4 minutes left.']);
  });
  it('a short paper does not warn about more time than it has', () => {
    const { s, clock, events } = live({ baseMinutes: 8, compensatoryMinutes: 0 });
    events.length = 0;
    s.tick();
    expect(events).toEqual([]);
    clock.min(4);
    s.tick();
    expect(events.map((e) => e.say)).toEqual(['4 minutes left.']);
  });
  it('durations never overstate', () => {
    expect([0, 999, 45_000, 60_000, 80_000, 119_999, 659_000, 3_600_000, 4_320_000].map(formatDuration)).toEqual(['0 seconds', '0 seconds', '45 seconds', '1 minute', '1 minute 20 seconds', '1 minute 59 seconds', '10 minutes', '1 hour', '1 hour 12 minutes']);
  });
});

describe('submission: the candidate, twice', () => {
  it('by voice', () => {
    const { s } = live();
    s.handle('y equals x');
    const r = cmd(s, 'submit my answers');
    expect(r.kind).toBe('confirm');
    expect(r.say).toMatch(/No answer yet for questions 2a, 3/);
    expect(s.state).toBe('live');
    expect(s.handle('Scribe, confirm submit').ok).toBe(true);
    expect(s.state).toBe('submitted');
    const e = kinds(s, 'submit')[0];
    expect(e.actor).toBe('candidate');
    expect(e.data.heads).toEqual(s.heads());
    expect((e.data.heads as { opHead: string }[])[0].opHead).toMatch(/^[0-9a-f]{64}$/);
  });
  it('a confirm with no request does nothing', () => {
    const { s } = live();
    expect(s.confirmSubmit()).toMatchObject({ ok: false });
    expect(cmd(s, 'confirm submit')).toMatchObject({ ok: false });
    cmd(s, 'yes');
    expect(s.state).toBe('live');
  });
  it('dictating "yes" or "submit" never submits', () => {
    const { s } = live();
    s.handle('submit');
    expect(s.awaitingSubmitConfirm).toBe(false);
    cmd(s, 'submit');
    s.handle('yes');
    s.handle('confirm submit');
    expect(s.state).toBe('live');
    expect(s.awaitingSubmitConfirm).toBe(false);
  });
  it('anything else cancels the request: dictation, navigation, pause, time up, "cancel"', () => {
    for (const f of [(x: ReturnType<typeof live>) => x.s.handle('y equals x').say, (x: ReturnType<typeof live>) => cmd(x.s, 'next question').say]) {
      const x = live();
      cmd(x.s, 'submit');
      expect(f(x)).toMatch(/^Submit cancelled\. /);
      expect(x.s.confirmSubmit().ok).toBe(false);
    }
    for (const f of [(x: ReturnType<typeof live>) => x.s.pause('x', EX), (x: ReturnType<typeof live>) => x.clock.min(100), (x: ReturnType<typeof live>) => cmd(x.s, 'cancel')]) {
      const x = live();
      cmd(x.s, 'submit');
      f(x);
      expect(x.s.confirmSubmit().ok).toBe(false);
      expect(x.s.state).not.toBe('submitted');
      expect(kinds(x.s, 'submit_cancelled')).toHaveLength(1);
    }
  });
  it('a pending delete and a pending submit cannot both answer "yes"', () => {
    const { s } = live();
    s.handle('y equals x');
    s.handle('z equals 2');
    cmd(s, 'delete everything');
    cmd(s, 'submit');
    cmd(s, 'yes');
    expect(s.state).toBe('submitted');
    expect(s.engine().store.all()).toHaveLength(2);
  });
  it('"yes" goes to the engine when nothing is being submitted', () => {
    const { s } = live();
    s.handle('y equals x');
    s.handle('z equals 2');
    cmd(s, 'delete everything');
    expect(cmd(s, 'yes').ok).toBe(true);
    expect(s.engine().store.all()).toHaveLength(0);
  });
});

describe('sign-off', () => {
  const submitted = () => {
    const x = live();
    x.s.handle('y equals x squared');
    cmd(x.s, 'submit');
    cmd(x.s, 'confirm submit');
    return x;
  };
  it('works when every chain verifies, and records the heads', () => {
    const { s } = submitted();
    expect(s.signOff(EX)).toEqual({ ok: true, problems: [], withheld: [] });
    expect(s.state).toBe('signed_off');
    expect(kinds(s, 'sign_off')[0]).toMatchObject({ by: EX, actor: 'examiner', data: { heads: s.heads() } });
    expect(s.verify()).toEqual([]);
  });
  const guts = (s: ExamSession) => s.engine().store as unknown as { log: Record<string, unknown>[]; ledger: { entries: Record<string, unknown>[] }; nodes: Map<string, Record<string, unknown>> };
  const tampers: Record<string, [(s: ExamSession) => void, RegExp]> = {
    'a ledger entry': [(s) => (guts(s).ledger.entries[0] = { ...guts(s).ledger.entries[0], text: 'y equals x cubed' }), /Layer A/],
    'a dropped ledger entry': [(s) => guts(s).ledger.entries.pop(), /Layer A transcript is not the one recorded at submission/],
    'an op': [(s) => (guts(s).log[0] = { ...guts(s).log[0], label: 'forged' }), /op log/],
    'a dropped op': [(s) => guts(s).log.pop(), /op log/],
    'the document itself': [(s) => { const [id, n] = [...guts(s).nodes][0]; guts(s).nodes.set(id, { ...n, role: 'forged' }); }, /document on screen|withheld/],
    'a node slipped in': [(s) => { const n = makeNode({ type: 'math.equation', payload: { kind: 'equation' } }, s.engine().store); guts(s).nodes.set(n.id, n as never); }, /withheld/],
  };
  for (const [name, [tamper, why]] of Object.entries(tampers))
    it(`is refused, and nothing is repaired: ${name}`, () => {
      const { s } = submitted();
      tamper(s);
      const r = s.signOff(EX);
      expect(r.ok).toBe(false);
      expect(r.problems.join('\n')).toMatch(why);
      expect(s.state).toBe('submitted');
      expect(kinds(s, 'sign_off')).toHaveLength(0);
      expect(kinds(s, 'sign_off_refused')[0].data.problems).toEqual(r.problems);
      expect(s.signOff(EX).ok).toBe(false); // still wrong the second time
    });
});

describe('navigation, reading and the voice commands', () => {
  it('next, previous, question N; each question has its own document', () => {
    const { s } = live();
    s.handle('y equals x');
    expect(cmd(s, 'next question').say).toBe('Question 2a, 5 marks. Describe the Green Revolution. No answer yet.');
    s.handle('It began in the late 1960s.');
    expect(cmd(s, 'go to question 2 A').ok).toBe(true);
    expect(cmd(s, 'question three').say).toMatch(/^Question 3\. Divide/);
    expect(cmd(s, 'next').say).toBe('That is the last question. You are on question 3.');
    expect(cmd(s, 'previous question').ok).toBe(true);
    expect(s.currentQuestion!.number).toBe('2a');
    expect(cmd(s, 'question 9')).toMatchObject({ ok: false, code: 'ambiguous_reference' });
    cmd(s, 'question 1');
    expect(cmd(s, 'previous')).toMatchObject({ ok: false });
    expect(s.questions().map((q) => q.answered)).toEqual([true, true, false]);
    const [a, b, c] = s.questions().map((q) => s.engine(q.question.id).store);
    expect([a, b, c].map((x) => x.ledger.all().length)).toEqual([1, 1, 0]);
    expect(kinds(s, 'navigate').length).toBe(4 + 1);
  });
  it('reading a question gives the question and nothing else', () => {
    const { s } = live();
    for (const t of ['read the question', 'read question', 'read question again', 'repeat the question', 'read me the question aloud', 'read question 1', 'read question one']) expect(cmd(s, t).say, t).toBe('Question 1, 2 marks. Write y as a square.');
    expect(cmd(s, 'read question 2a').say).toMatch(/Green/);
    expect(s.currentQuestion!.number).toBe('1');
    for (const t of ['give me a hint', 'explain the question', 'solve the question', 'answer it for me']) expect(cmd(s, t).ok, t).toBe(false);
  });
  it('commands need the toggle or the prefix; otherwise they are dictated words', () => {
    const { s } = live();
    s.handle('next question');
    expect(s.currentQuestion!.number).toBe('1');
    expect(s.engine().store.ledger.all()[0].text).toBe('next question');
    s.handle('Scribe, next question');
    expect(s.currentQuestion!.number).toBe('2a');
  });
  it('every exam command is recorded verbatim', () => {
    const { s } = live();
    s.handle('Scribe, how much time is left?', { layer: 'L2', source: 'mic' });
    expect(kinds(s, 'command')[0].data).toMatchObject({ text: 'Scribe, how much time is left?', layer: 'L2', source: 'mic' });
    expect(s.engine().store.ledger.all()).toHaveLength(0);
  });
  it('time, where am I, status, list', () => {
    const { s, clock } = live();
    clock.min(8);
    expect(cmd(s, 'how much time is left').say).toBe('1 hour 12 minutes left.');
    s.handle('y equals x');
    expect(cmd(s, 'where am I').say).toMatch(/^Question 1, 1 of 3\. 1 hour 12 minutes left\. Scribe mode\. You are on equation 1/);
    expect(cmd(s, 'status').say).toMatch(/^1 of 3 questions have an answer/);
    expect(cmd(s, 'list questions').say).toBe('Question 1, 2 marks: answered. Question 2a, 5 marks: no answer yet. Question 3: no answer yet.');
    expect(cmd(s, 'which question am I on').say).toBe('Question 1, 1 of 3.');
  });
  it('engine commands still reach the engine', () => {
    const { s } = live();
    s.handle('y equals x squared');
    expect(cmd(s, 'change the exponent to 3').say).toMatch(/exponent is now/);
    expect(cmd(s, 'undo').ok).toBe(true);
    expect(cmd(s, 'read equation 1').say).toMatch(/squared/);
  });
  it('parser table', () => {
    const k = (t: string) => parseExamCommand(t)?.k;
    expect(['next', 'previous', 'go back', 'question 4', 'Go to question number 4.', 'read the question', 'time left', 'where am I?', 'status', 'submit', 'hand in my paper', 'finish the exam', 'confirm submit', 'yes', 'cancel', 'sign off'].map(k)).toEqual(['next', 'previous', 'previous', 'goto', 'goto', 'read', 'time', 'where', 'status', 'submit', 'submit', 'submit', 'confirm', 'confirm', 'cancel', 'examiner']);
    expect(['read step 2', 'undo', 'read the answer', 'finish', 'delete question', 'change question 2 to x', 'next step', 'read next line', 'submit the block to a force', 'time equals t'].map(k)).toEqual(Array(10).fill(undefined));
  });
});

describe('integrity events and the session log', () => {
  it('focus, network and input source changes are logged', () => {
    const { s } = live();
    s.recordIntegrity('focus_lost', 'tab hidden');
    s.recordIntegrity('focus_regained');
    s.recordIntegrity('offline');
    s.recordIntegrity('online');
    s.handle('y equals x', { source: 'keyboard text' });
    s.handle('z equals 1', { layer: 'L2', source: 'mic' });
    s.handle('w equals 1', { layer: 'L2', source: 'mic' });
    for (const k of ['focus_lost', 'focus_regained', 'offline', 'online'] as const) expect(kinds(s, k)).toHaveLength(1);
    expect(kinds(s, 'input_source_changed').map((e) => e.data.to)).toEqual(['L1: keyboard text', 'L2: mic']);
    expect(() => s.recordIntegrity('submit' as never)).toThrow(PolicyError);
  });
  it('every entry names an actor and the chain verifies', () => {
    const { s } = live();
    s.handle('y equals x');
    const all = s.log.all();
    expect(all.every((e) => ['candidate', 'examiner', 'system'].includes(e.actor))).toBe(true);
    expect(all.find((e) => e.kind === 'start')).toMatchObject({ actor: 'examiner', by: EX });
    expect(s.log.verify()).toBe(true);
    expect(() => ((all[0] as { kind: string }).kind = 'submit')).toThrow(TypeError);
    expect(() => ((all[0].data as Record<string, unknown>).x = 1)).toThrow(TypeError);
    (all as SessionEntry[]).pop(); // a copy
    expect(s.log.verify()).toBe(true);
  });
});

it('locked stores never log a verdict', () => {
  const { s } = live();
  s.handle('y equals x squared');
  const e = s.engine();
  cmd(s, 'delete equation 1');
  cmd(s, 'undo');
  cmd(s, 'redo');
  for (const o of e.store.ops()) {
    const all = JSON.stringify(o);
    expect(all.match(/"validation":/g)?.length ?? 0).toBe(all.match(/"validation":\{"status":"unchecked","checks":\[\]\}/g)?.length ?? 0);
  }
  const spec: OpSpec[] = [{ kind: 'delete', target: 'n_none', transform: 'T0', actor: 'student' }];
  expect(() => e.store.apply(spec, 'x')).toThrow(/no node/);
  expect(e.store.verifyLog()).toBe(true);
});

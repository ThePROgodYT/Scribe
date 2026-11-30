// "Ask Claude to read this" (M11 part D), in the engine: what is asked, what is refused, what a picked reading becomes.
// The engine has no network: a fetch from here is a failure.

import { Engine } from '../core/engine';
import { Mode, OpSpec } from '../core/air/types';
import { validateOp } from '../core/air/policy';
import { groundingFault } from '../core/air/grounding';
import { canonical } from '../core/air/canonical';
import { ExamSession } from '../core/exam';
import { EXAM_MODULES, samplePaper } from '../ui/exam/paper';
import { distinctReadings, parseAskClaude, readingChoice } from '../core/reading';
import { readUntrusted } from '../core/math/untrusted';
import { toLatex, toPlain } from '../core/math/print';
import { exportDoc } from '../ui/exports/subjectDoc';
import { DEMOS } from '../ui/demos';
import { MathPayload } from './maths';
import { mathsModule } from './mathsModule';
import { MATHS_GROUNDING } from './mathsGrounding';

const RAW = 'ex over why minus the zorble';
const s = (name: string) => ({ k: 'sym', name });
const n = (v: number) => ({ k: 'num', v });
const WIDE = { k: 'div', num: s('x'), den: { k: 'add', args: [s('y'), { k: 'neg', arg: n(1) }] } };
const TIGHT = { k: 'add', args: [{ k: 'div', num: s('x'), den: s('y') }, { k: 'neg', arg: n(1) }] };
const two = { ok: true as const, candidates: [{ ast: WIDE }, { ast: TIGHT }], dropped: 0, model: 'claude-opus-5-5' };

beforeEach(() => vi.stubGlobal('fetch', vi.fn(() => { throw new Error('the engine used the network'); })));
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

const start = (mode: Mode = 'practice') => {
  const e = new Engine();
  e.setSubject(mathsModule);
  if (mode !== 'practice') e.setMode(mode);
  e.handle(RAW);
  return e;
};
const cmd = (e: Engine, t: string) => e.handle(t, { asCommand: true });
/** asked and confirmed: the request the page would run */
const asked = (e: Engine) => {
  cmd(e, 'ask Claude to read this');
  return e.handle('yes').askClaude!;
};
const offered = (e = start()) => {
  e.finishReading(asked(e).id, two);
  return e;
};
const raw = (e: Engine) => e.store.all().find((x) => x.type === 'text.raw');
const state = (e: Engine) => canonical({ nodes: e.store.all(), ops: e.store.ops() });

describe('asking', () => {
  it('says where the words go and waits for a yes; only then is there a request, with exactly those words', () => {
    const e = start();
    const before = state(e);
    const q = cmd(e, 'ask Claude to read this');
    expect(q).toMatchObject({ kind: 'confirm', politeness: 'assertive' });
    expect(q.say).toContain(`“${RAW}”`);
    expect(q.say).toMatch(/SCRIBE service on this computer.*Anthropic.*Say yes to send, or no/);
    expect(q.askClaude).toBeUndefined();
    expect(e.reading).toEqual({ node: raw(e)!.id, state: 'confirm' });
    const r = e.handle('yes');
    expect(r.askClaude).toEqual({ id: 1, text: RAW });
    expect(e.reading?.state).toBe('waiting');
    expect(state(e)).toBe(before);
  });

  it.each(['no', 'cancel', 'y equals x', 'Scribe, where am I'])('“%s” instead of yes: nothing to send', (t) => {
    const e = start();
    cmd(e, 'ask Claude to read this');
    const r = e.handle(t);
    expect(r.askClaude).toBeUndefined();
    expect(r.say).toMatch(/Nothing was sent to Claude/);
    expect(e.reading).toBeUndefined();
    expect(e.handle('Scribe, yes').askClaude).toBeUndefined();
  });

  it('names the object: “it”, “the unread text”, “the second unread text”; asks when several could be meant', () => {
    const e = start();
    e.handle('another flarp of wibble');
    expect(cmd(e, 'ask Claude to read the second unread text').say).toContain('another flarp of wibble');
    expect(cmd(e, 'ask Claude to read the first unread text').say).toContain(RAW);
    expect(cmd(e, 'ask claude').say).toContain('another flarp of wibble'); // the last thing said
    const q = cmd(e, 'ask Claude to read the unread text');
    expect(q).toMatchObject({ code: 'ambiguous_reference', politeness: 'assertive' });
    expect(e.handle('first').say).toContain(`“${RAW}”`);
  });

  it('is only for words kept as typed, one at a time, with no question open', () => {
    const e = start();
    e.handle('y equals x squared');
    expect(cmd(e, 'ask Claude to read equation 1').say).toMatch(/SCRIBE read equation 1 itself/);
    e.handle('open bracket x plus two close bracket squared divided by x minus one');
    expect(cmd(e, 'ask Claude to read the unread text').say).toMatch(/Answer the open question/);
    e.handle('first');
    cmd(e, 'ask Claude to read the unread text');
    expect(e.handle('yes').askClaude).toBeDefined();
    expect(cmd(e, 'ask Claude to read the unread text').say).toMatch(/already reading something/);
    const clear = new Engine();
    clear.setSubject(mathsModule);
    clear.handle('y equals x');
    expect(cmd(clear, 'ask Claude to read this')).toMatchObject({ ok: false, say: expect.stringMatching(/no unread words/) });
  });

  it('is not offered for words longer than the service takes', () => {
    const e = new Engine();
    e.setSubject(mathsModule);
    e.handle('zorble '.repeat(200));
    expect(cmd(e, 'ask Claude to read this').say).toMatch(/longer than 1000 characters/);
    expect(e.handle('Scribe, yes').askClaude).toBeUndefined();
  });

  it('other words about Claude are not this command', () => {
    for (const t of ['ask Claude to write my answer', 'ask Claude to solve this', 'Claude', 'ask']) expect(parseAskClaude(t)).toBeUndefined();
    const e = start();
    expect(cmd(e, 'ask Claude to solve this')).toMatchObject({ ok: false, code: 'unparseable' });
  });

  it('is maths only: every other demo says so, in practice', () => {
    for (const d of DEMOS.filter((x) => x.id !== 'maths' && x.module)) {
      const e = new Engine();
      e.setSubject(d.module!);
      e.handle('wibble the flarp sideways');
      const r = cmd(e, 'ask Claude to read this');
      expect(r.say).toMatch(/only be asked to read maths/);
      expect(e.store.all().some((x) => e.canAskClaude(x))).toBe(false);
    }
  });
});

describe('exam modes', () => {
  it.each(['scribe', 'assessment'] as const)('%s: refused, not offered, and a yes after it sends nothing', (mode) => {
    const e = start(mode);
    const r = cmd(e, 'ask Claude to read this');
    expect(r).toMatchObject({ ok: false, code: 'policy_forbidden' });
    expect(r.say).toContain(`not available in ${mode} mode`);
    expect(e.handle('Scribe, yes').askClaude).toBeUndefined();
    expect(e.canAskClaude(raw(e)!)).toBe(false);
    expect(e.reading).toBeUndefined();
  });

  it('a locked sitting refuses in its own words, and nothing can be put on offer', () => {
    const x = new ExamSession(samplePaper(), { modules: EXAM_MODULES });
    for (const q of x.questions()) x.approveQuestion(q.question.id, 'Ms Rao');
    x.start('Ms Rao');
    const maths = x.questions().find((q) => q.question.module === 'maths')!.question.id;
    const e = x.engine(maths);
    e.handle(RAW);
    const r = e.handle('Scribe, ask Claude to read this');
    expect(r).toMatchObject({ ok: false, code: 'policy_forbidden' });
    expect(r.say).toMatch(/not allowed in an exam/);
    expect(e.handle('Scribe, yes').askClaude).toBeUndefined();
    expect(e.finishReading(1, two)).toBeUndefined();
    expect(e.store.all().some((n2) => e.canAskClaude(n2))).toBe(false);
  });

  it('the mode changed between the question and the yes: nothing to send', () => {
    for (const change of [(e: Engine) => e.setMode('scribe'), (e: Engine) => e.store.setMode('scribe'), (e: Engine) => { e.setMode('scribe'); e.setMode('practice'); }, (e: Engine) => { e.store.setMode('scribe'); e.store.setMode('practice'); }]) {
      const e = start();
      cmd(e, 'ask Claude to read this');
      change(e);
      expect(e.handle('Scribe, yes').askClaude).toBeUndefined();
    }
  });
});

describe('a result that came too late', () => {
  const changes: [string, (e: Engine) => void][] = [
    ['a dictation', (e) => { e.handle('y equals x'); }],
    ['an edit undone again', (e) => { e.handle('y equals x'); cmd(e, 'undo'); }],
    ['a delete', (e) => { cmd(e, 'delete the unread text'); }],
    ['a delete undone', (e) => { cmd(e, 'delete the unread text'); cmd(e, 'undo'); }],
    ['a new document', (e) => { e.store.reset(); }],
    ['a mode change behind the engine', (e) => { e.store.setMode('scribe'); }],
    ['a mode change there and back', (e) => { e.store.setMode('assessment'); e.store.setMode('practice'); }],
    ['an ungated mode assignment', (e) => { e.store.mode = 'scribe'; }],
  ];
  it.each(changes)('%s: thrown away, said aloud, nothing changed', (_, change) => {
    const e = start();
    const req = asked(e);
    change(e);
    const before = state(e);
    const r = e.finishReading(req.id, two)!;
    expect(r).toMatchObject({ ok: false, politeness: 'assertive', code: 'stale_base' });
    expect(r.say).toMatch(/changed since you asked.*thrown away/);
    expect(e.reading).toBeUndefined();
    expect(state(e)).toBe(before);
    expect(e.handle('first').say).not.toMatch(/AI reading/);
  });

  it.each(['scribe', 'assessment', 'practice'] as const)('leaving practice (and ending in %s) says at once that it will be thrown away', (end) => {
    const e = start();
    const req = asked(e);
    const r = e.setMode('scribe');
    expect(r).toMatchObject({ politeness: 'assertive' });
    expect(r.say).toMatch(/no longer wanted and will be thrown away/);
    e.setMode(end);
    expect(e.finishReading(req.id, two)).toBeUndefined();
    expect(e.reading).toBeUndefined();
  });

  it('another subject, a cancel, a second answer, an unknown id', () => {
    let e = start();
    let req = asked(e);
    e.setSubject(DEMOS.find((d) => d.id === 'writing')!.module!);
    expect(e.finishReading(req.id, two)).toBeUndefined();
    e = start();
    req = asked(e);
    expect(e.handle('cancel').say).toMatch(/thrown away if it comes. The words had already been sent/);
    expect(e.finishReading(req.id, two)).toBeUndefined();
    e = start();
    req = asked(e);
    expect(e.finishReading(req.id + 1, two)).toBeUndefined();
    expect(e.finishReading(req.id, two)?.kind).toBe('question');
    expect(e.finishReading(req.id, two)).toBeUndefined();
  });

  it('readings on offer are put away, and said to be, when the document moves on; reading along does not move it', () => {
    const e = offered();
    cmd(e, 'read the unread text');
    cmd(e, 'where am I');
    expect(e.reading?.state).toBe('choose');
    expect(e.handle('y equals x').say).toMatch(/Claude’s readings were put away/);
    expect(e.reading).toBeUndefined();
    const m = offered();
    expect(m.setMode('assessment').say).toMatch(/readings were put away/);
    m.setMode('practice');
    expect(m.reading).toBeUndefined();
  });
});

describe('readings on offer', () => {
  it('are asked about, assertively, in words; nothing changes; one is never used by itself', () => {
    const e = start();
    const before = state(e);
    const r = e.finishReading(asked(e).id, two)!;
    expect(r).toMatchObject({ kind: 'question', politeness: 'assertive' });
    expect(r.say).toMatch(/Claude, an AI, suggests 2 readings.*First: .+Second: .+Say first or second to use one, or none/);
    expect(state(e)).toBe(before);
    const one = start();
    const only = one.finishReading(asked(one).id, { ...two, candidates: [{ ast: WIDE }] })!;
    expect(only.say).toMatch(/one reading.*Say first to use it, or none/);
    expect(one.store.all()).toHaveLength(1);
    expect(raw(one)?.amber).toBe(true);
  });

  it('can be heard again, and a number past the end asks again', () => {
    const e = offered();
    expect(cmd(e, 'read the readings').say).toMatch(/suggests 2 readings/);
    expect(e.handle('third')).toMatchObject({ code: 'ambiguous_reference', politeness: 'assertive' });
    expect(e.handle('zero').say).not.toMatch(/AI reading/);
  });

  it.each(['none', 'none of these', 'no', 'neither', 'cancel'])('“%s” keeps the words as typed', (t) => {
    const e = offered();
    const before = state(e);
    expect(e.handle(t).say).toMatch(/None was used. Your words are kept as typed/);
    expect(state(e)).toBe(before);
    expect(e.reading).toBeUndefined();
  });

  it('failures keep the words and change nothing', () => {
    for (const out of [{ ok: false as const, message: 'No key.' }, { ok: true as const, candidates: [] }, { ok: true as const, candidates: 'x' }, { ok: true as const, candidates: [{ ast: { k: 'eval' } }, null, 3] }]) {
      const e = start();
      const before = state(e);
      const r = e.finishReading(asked(e).id, out)!;
      expect(r).toMatchObject({ ok: false, politeness: 'assertive' });
      expect(r.say).toMatch(/Your words are kept as typed/);
      expect(state(e)).toBe(before);
      expect(e.reading).toBeUndefined();
    }
  });

  it('identical and equivalent readings are asked about once, and what was left out is said', () => {
    const plus = (a: object, b: object) => ({ k: 'add', args: [a, b] });
    const d = distinctReadings([{ ast: plus(s('x'), n(1)) }, { ast: plus(n(1), s('x')) }, { ast: plus(s('x'), n(1)) }]);
    expect(d).toMatchObject({ invalid: 0, same: 2 });
    expect(d.readings).toHaveLength(1);
    const e = start();
    const r = e.finishReading(asked(e).id, { ok: true, candidates: [{ ast: WIDE }, { ast: WIDE }, { ast: { k: 'sym', name: '<b>' } }, { ast: TIGHT }], dropped: 1 })!;
    expect(r.say).toMatch(/one reading.*3 more did not pass.*1 more meant the same/);
  });

  it('two that sound alike are told apart', () => {
    const x1 = { k: 'add', args: [s('x'), n(1)] };
    const pairs = [[WIDE, TIGHT], [{ k: 'mul', args: [n(2), x1] }, { k: 'add', args: [{ k: 'mul', args: [n(2), s('x')] }, n(1)] }]];
    for (const p of pairs) {
      const { readings } = distinctReadings(p.map((ast) => ({ ast })));
      expect(new Set(readings.map((x) => x.label.replace(/[^a-z ]/gi, ''))).size).toBe(2); // in words, not by a comma
    }
  });

  it('only a whole answer is an answer', () => {
    for (const [t, want] of [['first', 1], ['the second one', 2], ['option three', 3], ['use the first', 1], ['second reading', 2], ['none of them', 0]] as const) expect(readingChoice(t)).toBe(want);
    for (const t of ['first we take x', 'no idea what that is', 'x squared', 'none of the terms vanish']) expect(readingChoice(t)).toBeUndefined();
  });
});

describe('a reading the student picked', () => {
  it('is a T4 op group by the AI actor, AI-touched and unchecked, with the words and the answer as its sources', () => {
    const e = offered();
    const rawId = raw(e)!.id;
    const order = raw(e)!.order;
    const head = e.store.headSeq();
    const first = e.store.ledger.all().map((x) => x.hash);
    const r = e.handle('first');
    expect(r).toMatchObject({ ok: true, kind: 'answer' });
    expect(r.say).toMatch(/An AI reading by Claude, picked by you.*Not checked.*undo/);
    const [m] = e.store.all();
    expect(e.store.all()).toHaveLength(1);
    expect(m).toMatchObject({ type: 'math.equation', order, aiTouched: true, source: { transform: 'T4' }, confidence: { parse: 0 }, validation: { status: 'unchecked' } });
    expect(m.payload).toMatchObject({ kind: 'equation', expr: WIDE, ai: { by: 'Claude', model: 'claude-opus-5-5', words: RAW, picked: 1, of: 2 } });
    expect(m.validation.checks).toEqual([expect.objectContaining({ checker: 'ai-reading@1', verdict: 'unchecked' })]);
    expect(m.source.utterances.map((u) => e.store.ledger.get(u.id)!.text)).toEqual([RAW, 'first']);
    const ops = e.store.ops().slice(head);
    expect(ops.map((o) => [o.kind, o.target, o.transform, o.actor])).toEqual([['delete', rawId, 'T4', 'ai_proposal'], ['insert', m.id, 'T4', 'ai_proposal']]);
    // Layer A: only added to
    expect(e.store.ledger.all().slice(0, first.length).map((x) => x.hash)).toEqual(first);
    expect(e.store.ledger.verify() && e.store.verifyLog()).toBe(true);
  });

  it('a model name that is not one is not kept', () => {
    const e = start();
    e.finishReading(asked(e).id, { ...two, model: '<img src=x>' });
    e.handle('first');
    expect((e.store.all()[0].payload as { ai: object }).ai).not.toHaveProperty('model');
  });

  it('undo brings back the amber words exactly; redo the reading', () => {
    const e = start();
    const before = canonical(e.store.all());
    e.finishReading(asked(e).id, two);
    e.handle('second');
    expect(cmd(e, 'undo').say).toContain(RAW);
    expect(canonical(e.store.all())).toBe(before);
    cmd(e, 'redo');
    expect(e.store.all()[0]).toMatchObject({ aiTouched: true, type: 'math.equation' });
    expect(e.store.verifyLog()).toBe(true);
  });

  it('every op of it is refused in both exam modes, by policy and by the store', () => {
    const e = offered();
    e.handle('first');
    const ops = e.store.ops().filter((o) => o.actor === 'ai_proposal');
    expect(ops).toHaveLength(2);
    for (const mode of ['scribe', 'assessment'] as const) {
      for (const o of ops) expect(() => validateOp(o, mode, () => true)).toThrow(/never allowed/);
      const x = start(mode);
      const spec: OpSpec = { kind: 'insert', target: ops[1].target, node: ops[1].node, transform: 'T4', actor: 'ai_proposal' };
      expect(() => x.store.apply([spec], 'x')).toThrow(/never allowed/);
      // relabelled as the student's own notation, it is still refused for what it is
      expect(() => x.store.apply([{ ...spec, transform: 'T1', actor: 'student' }], 'x')).toThrow(/grounding check/);
      const laundered = { ...ops[1].node!, aiTouched: undefined, source: { ...ops[1].node!.source, transform: 'T1' as const } };
      expect(() => x.store.apply([{ ...spec, node: laundered, transform: 'T1', actor: 'student' }], 'x')).toThrow(/grounding check/);
      expect(x.store.all()).toHaveLength(1);
    }
  });

  it('switching to an exam mode withholds it, from the page, the read-back and the export', () => {
    for (const mode of ['scribe', 'assessment'] as const) {
      const e = offered();
      e.handle('first');
      const m = e.store.all()[0];
      e.setMode(mode);
      expect(e.store.withheld(m.id)).toMatch(/T4|AI-touched/);
      expect(e.describe(m)).toMatch(/withheld/);
      for (const t of ['read everything', 'read what changed', 'read equation 1 in detail']) expect(cmd(e, t).say).not.toMatch(/divided|over|Claude/);
      expect(cmd(e, 'undo').say).toMatch(/Nothing to undo/);
      // even stripped of its marks, its content is not what the words compile to
      const bare = { ...m, aiTouched: undefined, source: { ...m.source, transform: 'T1' as const } };
      expect(groundingFault(bare, new Map(Object.entries(MATHS_GROUNDING)), { entry: (q) => e.store.ledger.get(q), entries: () => e.store.ledger.all(), nodes: () => e.store.all(), mode })).toBeDefined();
    }
  });

  it('stays marked after the student edits it, and never becomes Verified or Consistent', () => {
    const e = offered();
    e.handle('first');
    expect(cmd(e, 'change the denominator of equation 1 to x plus two').ok).toBe(true);
    const m = e.store.all()[0];
    expect(toPlain((m.payload as { expr: never }).expr)).toMatch(/x \+ 2/);
    expect(m).toMatchObject({ aiTouched: true, source: { transform: 'T4' }, validation: { status: 'unchecked' } });
    expect(cmd(e, 'check everything').say).toMatch(/0 objects are verified/);
    expect(e.describe(m)).toMatch(/AI reading by Claude/);
  });

  it('the export says it is an AI reading and quotes the student’s words', () => {
    const e = offered();
    e.handle('first');
    const text = JSON.stringify(exportDoc('t', e.store.all()));
    expect(text).toContain('An AI reading by Claude, picked by the student');
    expect(text).toContain(RAW);
  });

  it('takes the next free equation number', () => {
    const e = new Engine();
    e.setSubject(mathsModule);
    e.handle('y equals x');
    e.handle(RAW);
    offered(e).handle('first');
    expect(e.store.all().map((x) => x.spoken_names[0])).toEqual(['equation 1', 'equation 2']);
  });
});

describe('trees from outside', () => {
  const bad: [string, unknown][] = [
    ['null', null], ['text', 'x'], ['a list', [n(1)]], ['no kind', {}], ['unknown kind', { k: 'matrix' }], ['a kind from the prototype', { k: 'constructor' }], ['toString', { k: 'toString' }],
    ['extra field', { ...s('x'), id: 't1' }], ['missing field', { k: 'div', num: s('x') }], ['inherited field', Object.assign(Object.create({ name: 'x' }), { k: 'sym' })],
    ['NaN', n(NaN)], ['infinity', n(Infinity)], ['text number', { k: 'num', v: '1' }], ['too large', n(1e16)], ['would be drawn as 0', n(1e-9)], ['would be drawn rounded', n(0.1234567)],
    ['long name', s('foo')], ['name drawn as a product', s('x1')], ['markup', s('\\href{a}')], ['two subscripts', s('x_1_2')], ['empty name', s('')],
    ['unknown function', { k: 'fn', name: 'eval', arg: s('x') }], ['sum of one', { k: 'add', args: [s('x')] }], ['args not a list', { k: 'add', args: { 0: s('x'), length: 2 } }],
    ['over a constant', { k: 'int', body: s('x'), v: 'e' }], ['equation inside', { k: 'neg', arg: { k: 'eq', lhs: s('x'), rhs: s('y') } }],
    ['too many', { k: 'add', args: Array.from({ length: 400 }, () => s('x')) }],
    ['too deep', Array.from({ length: 41 }).reduce<object>((a) => ({ k: 'neg', arg: a }), s('x'))],
  ];
  it.each(bad)('%s is refused', (_, x) => expect(readUntrusted(x)).toBeUndefined());

  it('a cycle is refused', () => {
    const c: Record<string, unknown> = { k: 'neg' };
    c.arg = c;
    expect(readUntrusted(c)).toBeUndefined();
  });

  it('good trees arrive in the parser’s own form, drawn as what they mean', () => {
    expect(readUntrusted(WIDE)).toEqual(WIDE);
    expect(readUntrusted({ k: 'add', args: [{ k: 'add', args: [s('x'), s('y')] }, n(1)] })).toEqual({ k: 'add', args: [s('x'), s('y'), n(1)] });
    const square = readUntrusted({ k: 'pow', base: n(-3), exp: n(2) })!;
    expect(toLatex(square)).toMatch(/\\left\(-3\\right\)\^\{2\}/);
    expect(readUntrusted({ k: 'eq', lhs: s('theta'), rhs: { k: 'deriv', body: { k: 'fn', name: 'sin', arg: s('x') }, v: 'x' } })?.k).toBe('eq');
  });
});

it('nothing in the maths demo script asks Claude', () => {
  const e = new Engine();
  e.setSubject(mathsModule);
  for (const step of DEMOS.find((d) => d.id === 'maths')!.steps) {
    if (step.mode) e.setMode(step.mode);
    if (step.input) expect(e.handle(step.input, { asCommand: step.command }).askClaude).toBeUndefined();
  }
  expect((e.store.all()[0]?.payload as MathPayload | undefined)?.kind).not.toBe('raw');
});

// Golden vectors shared with the backend (fixtures/parity/*.json). This file GENERATES them from the
// TypeScript core and fails if the committed files differ; backend/tests/test_parity.py checks the Python
// port against the same files. After an intended change to the core: `npx vitest run parity -u`, and then
// the backend tests show what the Python side must follow.

import { canonical } from './canonical';
import { groundingFault } from './grounding';
import { GENESIS, Ledger, ledgerFault } from './ledger';
import { Capability, EXAM_SETTABLE, can, validateOp } from './policy';
import policySource from './policy.ts?raw';
import { sha256 } from './sha256';
import { AirStore, opLogFault } from './store';
import type { Actor, AirNode, Mode, OpKind, OpSpec, Transform } from './types';
import { PolicyError } from './types';
import { replayOps, transformationReport } from '../exam/bundle';
import { ExamSession, PaperInput, compensatoryRule, defaultCompensatory } from '../exam';
import { MathNode, add, deriv, div, eq, fn, integral, mul, neg, num, pow, sym } from '../math/ast';
import { checkDimensions } from '../physics/units';
import { mathsModule } from '../../demos/mathsModule';
import { writingModule } from '../../demos/writingModule';

const MODES: Mode[] = ['practice', 'scribe', 'assessment'];
const write = async (name: string, data: object) => {
  const text = `${JSON.stringify({ generatedBy: 'web/src/core/air/parity.test.ts', ...data }, null, 1)}\n`;
  await expect(text).toMatchFileSnapshot(`../../../../fixtures/parity/${name}.json`);
};

// ---------------------------------------------------------------- canonical JSON
/** JSON cannot hold undefined, -0, NaN or bit-exact doubles, so vectors carry tags. */
function untag(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(untag);
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    if (o.$undefined) return undefined;
    if (typeof o.$f64 === 'string') return fromBits(o.$f64);
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, untag(v)]));
  }
  return x;
}
function fromBits(hex: string): number {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setBigUint64(0, BigInt(`0x${hex}`));
  return dv.getFloat64(0);
}
function bits(n: number): string {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, n);
  return dv.getBigUint64(0).toString(16).padStart(16, '0');
}
const f = (n: number) => ({ $f64: bits(n) });
const undef = { $undefined: true };

function doubles(): number[] {
  const out = [
    0, -0, 1, -1, 0.1, 0.2, 0.1 + 0.2, 1 / 3, 100, 1e20, 123456789012345680000, 1e21, -1e21, 1e22, 1.5e300, 5e-324, 2.2250738585072014e-308,
    1.7976931348623157e308, 1e-6, 1.5e-6, 1e-7, 1.5e-7, 123e-20, 9007199254740991, 9007199254740992, 4294967296, 0.000001234, 1e16, 1.1e16,
    999999999999999900000, 1000000000000000100000, NaN, Infinity, -Infinity, 1732800000000.5, 2 ** 53 + 2, 2 ** 70, 25, 1.25, 2.5e-5, 12345.678, 9.5e-7, 9.999999999999999e22,
  ];
  const fixed = out.length;
  let s = 0x9e3779b9n;
  for (let i = 0; i < 400; i++) {
    s = (s * 6364136223846793005n + 1442695040888963407n) & 0xffffffffffffffffn; // deterministic, any bit pattern
    out.push(fromBits((s ^ (s >> 29n)).toString(16).padStart(16, '0')));
  }
  for (let i = 0; i < 100; i++) out.push(Number(`${(i * 7919) % 1000}.${(i * 104729) % 100000}e${(i % 50) - 25}`));
  return out.filter((n, i) => i < fixed || Number.isFinite(n));
}

const STRINGS = [
  '', 'plain', 'quote " and \\ and /', '\b\f\n\r\t', '\u0000\u0001\u001f', '\u007f\u0080\u009f', '  ', '﻿', 'é', 'é',
  'வணக்கம், சமன்பாடு', 'x வர்க்கம் கூட்டல் ஒன்று', 'एक्स बराबर दो', 'क्ष्म ज़ नमस्ते‍', '😀👩‍👩‍👧', '😀', '\ud83d', '\ude00', 'a\ud800b', '\udc00\ud800', '￿￾', '</script>',
];

const VALUES: unknown[] = [
  null, true, false, undef, [], {}, [undef, 1, undef], { a: undef }, { a: undef, b: 1 }, { b: 1, a: 2, A: 3, '1': 4, '10': 5, '2': 6, '': 7 },
  { '': 1, '\u{10000}': 2, '￿': 3, z: 4, 'அ': 5, 'क': 6, '\ud800': 7, 'é': 8, 'é': 9 }, // UTF-16 order differs from code point order
  { nested: [{ y: [1, [2, [3]]], x: { c: null, b: false, a: '' } }], n: f(-0), m: f(1e21) },
  { '"': 1, '\\': 2, '\n': 3, __proto__x: 4, constructor: 5 },
  [f(-0), f(NaN), f(Infinity), f(0.1), f(1e-7)],
  { text: 'x வர்க்கம்', span: [0, 9], lang: 'ta' },
];

test('canonical JSON vectors', async () => {
  const numbers = doubles().map((n) => ({ bits: bits(n), json: canonical(n) }));
  const strings = STRINGS.map((s) => ({ in: s, json: canonical(s), sha: sha256(s), shaOfJson: sha256(canonical(s)), utf16: s.length }));
  const values = VALUES.map((v) => ({ in: v, json: canonical(untag(v)), sha: sha256(canonical(untag(v))) }));
  // what JSON.parse makes of number literals a client may send
  const literals = ['1.0', '-0', '1e2', '12345678901234567890', '0.1000000000000000055', '1E+21', '100000000000000000000000', '-0.0', '9007199254740993'].map((t) => ({ text: t, json: canonical(JSON.parse(t)) }));
  await write('canonical', { numbers, strings, values, literals });
});

// ---------------------------------------------------------------- chains
const node = (id: string, over: Partial<AirNode> = {}): AirNode => ({
  id, type: 'prose.paragraph', parent: null, order: 'a000001', spoken_names: ['paragraph 1'], payload: { text: 'சமன்பாடு', n: 0.1 }, claims: [], derived_from: [],
  source: { utterances: [{ id: 1, span: [0, 3] }], transform: 'T0' }, validation: { status: 'unchecked', checks: [] }, confidence: { parse: 1 }, version: 1, ...over,
});

const OPS: OpSpec[][] = [
  [{ kind: 'insert', target: 'n_a', node: node('n_a'), transform: 'T0', actor: 'student', label: 'add வாக்கியம்' }],
  [
    { kind: 'insert', target: 'n_b', node: node('n_b', { order: 'a000002', derived_from: ['n_a'], payload: { z: 1e21, a: [0, 1e-7, null], 'क': '"\\' } }), transform: 'T1', actor: 'system' },
    { kind: 'replace_subtree', target: 'n_a', path: 't4', after: { text: 'दूसरा', big: 12345678901234567000 }, transform: 'T0', actor: 'student', label: 'change' },
  ],
  [{ kind: 'set_attr', target: 'n_a', attr: 'amber', after: true, transform: 'T0', actor: 'student' }],
  [{ kind: 'set_attr', target: 'n_b', attr: 'role', after: 'final', transform: 'T1', actor: 'student', label: 'role' }],
  [{ kind: 'move', target: 'n_b', after: 'a000000', transform: 'T0', actor: 'student', label: 'move up' }],
  [{ kind: 'delete', target: 'n_b', transform: 'T0', actor: 'student', label: 'delete it' }],
];

test('ledger and op-log hash chains', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(1_800_000_000_123);
  try {
    const l = new Ledger();
    STRINGS.filter((s) => s).forEach((s, i) =>
      l.append(s, { ts: 1_800_000_000_000 + i * 7, layer: i % 2 ? 'L2' : 'L1', kind: (['dictation', 'command', 'answer'] as const)[i % 3], source: i % 2 ? 'குரல்' : 'keyboard text' }),
    );
    expect(ledgerFault(l.all())).toBeUndefined();

    const s = new AirStore('practice');
    s.ledger.append('முதல் வாக்கியம்', { ts: 1 });
    for (const g of OPS) s.apply(g, g[0].label ?? 'x');
    s.undo(2);
    s.redo(1);
    s.undo(1);
    const ops = s.ops();
    expect(opLogFault(ops)).toBeUndefined();
    await write('chains', {
      genesis: GENESIS,
      ledger: l.all(),
      ledgerTampered: [0, 3].map((i) => {
        const e = l.all().map((x) => ({ ...x }));
        (e[i] as { text: string }).text += ' ';
        return { entries: e, fault: ledgerFault(e) };
      }),
      groups: OPS,
      opTs: 1_800_000_000_123,
      ops,
      nodes: replayOps(ops),
      fates: [...new Map(transformationReport(ops, s.ledger.all()).map((r) => [r.group, { group: r.group, status: r.status, undoneBy: r.undoneBy ?? null, ofGroup: r.ofGroup ?? null }])).values()],
    });
  } finally {
    vi.useRealTimers();
  }
});

// ---------------------------------------------------------------- policy
test('mode policy and op validator vectors', async () => {
  const decl = policySource.slice(policySource.indexOf('export type Capability'), policySource.indexOf('const MATRIX'));
  const caps = [...decl.matchAll(/\|\s*'([a-z_]+)'/g)].map((m) => m[1] as Capability);
  expect(caps.length).toBeGreaterThan(10);
  const matrix = Object.fromEntries(MODES.map((m) => [m, Object.fromEntries(caps.map((c) => [c, can(m, c)]))]));

  const cites = [[1], [1, 2], [], [9], [1, 9]];
  const attrs = [undefined, 'source', 'amber', 'spoken_names', 'lang', 'role', 'payload', 'validation', 'aiTouched', 'original', 'claims', 'constructor', ''];
  const messages: string[] = [];
  // compact rows: [mode, kind, transform, actor, attr | cited ids | null, null | code, message index]
  const cases: unknown[][] = [];
  const run = (mode: Mode, op: OpSpec, extra: unknown) => {
    let code: string | null = null;
    let msg = -1;
    try {
      validateOp(op, mode, (seq) => seq === 1 || seq === 2);
    } catch (e) {
      expect(e).toBeInstanceOf(PolicyError);
      code = (e as PolicyError).code;
      const m = (e as Error).message;
      if (!messages.includes(m)) messages.push(m);
      msg = messages.indexOf(m);
    }
    cases.push([mode, op.kind, op.transform, op.actor, extra ?? null, code, msg]);
  };
  for (const mode of MODES)
    for (const transform of ['T0', 'T1', 'T2', 'T3', 'T4'] as Transform[])
      for (const actor of ['student', 'system', 'ai_proposal', 'examiner'] as Actor[])
        for (const kind of ['insert', 'delete', 'replace_subtree', 'set_attr', 'move'] as OpKind[]) {
          const base = { kind, target: 'n_a', transform, actor };
          if (kind === 'insert') for (const ids of cites) run(mode, { ...base, node: node('n_a', { source: { utterances: ids.map((id) => ({ id, span: [0, 1] as [number, number] })), transform } }) }, ids);
          else if (kind === 'set_attr') for (const attr of attrs) run(mode, { ...base, attr }, attr);
          else run(mode, base, null);
        }
  const text = cases.map((c) => JSON.stringify(c));
  await write('policy', { capabilities: caps, examSettable: EXAM_SETTABLE, matrix, known: [1, 2], messages, cases: text });
});

// ---------------------------------------------------------------- citations (the part of grounding the server can check)
test('citation vectors: groundingFault with a content rule that always agrees', async () => {
  const l = new Ledger();
  l.append('x squared plus one', { ts: 1 });
  l.append('😀அக', { ts: 2 }); // 4 UTF-16 units
  const src = (utterances: unknown, over: object = {}) => ({ source: { utterances, transform: 'T0', ...over } }) as unknown as Partial<AirNode>;
  const r = (id: unknown, a: unknown, b: unknown) => ({ id, span: [a, b] });
  const variants: [string, object][] = [
    ['ok', {}],
    ['ok two', src([r(1, 0, 18), r(2, 0, 4)])],
    ['no words', src([])],
    ['not an array', src('1')],
    ['missing entry', src([r(3, 0, 1)])],
    ['entry 0', src([r(0, 0, 1)])],
    ['entry -1', src([r(-1, 0, 1)])],
    ['entry 1.5', src([r(1.5, 0, 1)])],
    ['past the end', src([r(1, 0, 19)])],
    ['utf-16 end', src([r(2, 0, 4)])],
    ['past utf-16 end', src([r(2, 0, 5)])],
    ['empty span', src([r(1, 2, 2)])],
    ['backwards', src([r(1, 3, 2)])],
    ['negative', src([r(1, -1, 2)])],
    ['fraction', src([r(1, 0, 1.5)])],
    ['string span', src([r(1, '0', 1)])],
    ['null span', src([{ id: 1, span: null }])],
    ['no span', src([{ id: 1 }])],
    ['short span', src([{ id: 1, span: [0] }])],
    ['bool span', src([r(1, false, true)])],
    ['second bad', src([r(1, 0, 1), r(2, 0, 9)])],
    ['source extra', src([r(1, 0, 1)], { note: 'x' })],
    ['T2', src([r(1, 0, 1)], { transform: 'T2' })],
    ['T4', src([r(1, 0, 1)], { transform: 'T4' })],
    ['t0', src([r(1, 0, 1)], { transform: 't0' })],
    ['T1', src([r(1, 0, 1)], { transform: 'T1' })],
    ['ai', { aiTouched: true }],
    ['ai false', { aiTouched: false }],
    ['ai empty array', { aiTouched: [] }],
    ['ai zero', { aiTouched: 0 }],
    ['ai empty string', { aiTouched: '' }],
    ['unknown field', { hint: 'use parts' }],
    ['bad id', { id: 'N_a' }],
    ['id newline', { id: 'n_a\n' }],
    ['id arabic digit', { id: 'n_٣' }],
    ['bad parent', { parent: 'x' }],
    ['good parent', { parent: 'n_p' }],
    ['bad order', { order: 'b1' }],
    ['order newline', { order: 'a1\n' }],
    ['order tamil digit', { order: 'a௧' }],
    ['claims', { claims: ['c1'] }],
    ['bad derived', { derived_from: ['n_b', 'bad'] }],
    ['good derived', { derived_from: ['n_b'] }],
    ['lang', { lang: { source: 'ta', render: 'en' } }],
    ['original', { original: { text: 'x' } }],
  ];
  const cases = variants.map(([name, over]) => {
    const n = { ...node('n_a', { payload: { text: 'x' }, source: { utterances: [{ id: 1, span: [0, 9] }], transform: 'T0' } }), ...over } as AirNode;
    const rule = () => ({ payload: n.payload, spoken_names: n.spoken_names, role: n.role, confidence: n.confidence, amber: n.amber, lang: n.lang });
    const want = groundingFault(n, new Map([[n.type, rule]]), { entry: (s) => l.get(s), entries: () => l.all(), nodes: () => [n], mode: 'scribe' });
    return { name, node: n, want: want ?? null };
  });
  await write('citations', { ledger: l.all(), cases });
});

// ---------------------------------------------------------------- the exam clock and session log
type Step = { wait?: number; jump?: number; do?: string; args?: unknown[] };
const EX = 'Ms Rao';

const SCENARIOS: { name: string; paper: PaperInput; steps: Step[] }[] = [
  {
    name: 'full sitting with pause, extra time, warnings and time up',
    paper: {
      title: 'வினாத்தாள்', examiningBody: 'Internal', mode: 'scribe', baseMinutes: 60,
      questions: [{ number: '1', text: 'Write y as a square.', marks: 2, module: 'maths' }, { number: '2a', text: 'பசுமைப் புரட்சி', module: 'writing' }],
    },
    steps: [
      { do: 'start', args: [EX] }, // refused: not approved
      { do: 'approveQuestion', args: ['q1', EX] },
      { do: 'approveQuestion', args: ['q2', ''] },
      { do: 'approveQuestion', args: ['q2', EX] },
      { do: 'approveQuestion', args: ['q2', EX] },
      { do: 'editQuestion', args: ['q1', { text: 'Write y as a perfect square.' }, EX] },
      { do: 'start', args: [EX] },
      { do: 'approveQuestion', args: ['q9', EX] },
      { do: 'approveQuestion', args: ['q1', EX] },
      { do: 'requestSubmit' },
      { wait: 1234 },
      { do: 'start', args: [EX] },
      { do: 'start', args: [EX] },
      { wait: 600000 },
      { do: 'pause', args: ['fire drill', EX] },
      { wait: 900000 },
      { do: 'pause', args: ['again', EX] },
      { do: 'resume', args: [EX] },
      { wait: 1800001 },
      { do: 'tick' },
      { do: 'addExtraTime', args: [5, 'noise', EX] },
      { do: 'addExtraTime', args: [0, 'noise', EX] },
      { do: 'addExtraTime', args: [5, ' ', EX] },
      { wait: 2160000 },
      { do: 'tick' },
      { do: 'requestSubmit' },
      { do: 'cancelSubmit' },
      { do: 'cancelSubmit' },
      { wait: 300000 },
      { do: 'tick' },
      { wait: 60000000 },
      { do: 'tick' },
      { do: 'signOff', args: [EX] },
      { do: 'addExtraTime', args: [2.5, 'late start', EX] },
      { wait: 60000 },
      { do: 'requestSubmit' },
      { wait: 100000 },
      { do: 'tick' },
      { do: 'confirmSubmit' },
      { do: 'requestSubmit' },
      { do: 'confirmSubmit' },
      { do: 'confirmSubmit' },
      { do: 'addExtraTime', args: [5, 'x', EX] },
      { do: 'pause', args: ['x', EX] },
      { do: 'recordIntegrity', args: ['focus_lost', 'tab'] },
      { do: 'signOff', args: [''] },
      { do: 'signOff', args: [EX] },
      { do: 'signOff', args: [EX] },
    ],
  },
  {
    name: 'override, wall clock jump, pause drops a pending submit',
    paper: { title: 'T', examiningBody: '', mode: 'assessment', baseMinutes: 45, compensatoryMinutes: 0, questions: [{ text: 'A', module: 'maths' }] },
    steps: [
      { do: 'editPaper', args: [{ baseMinutes: 50, compensatoryMinutes: null }, EX] },
      { do: 'addQuestion', args: [{ text: 'B', module: 'writing', marks: 3 }, EX] },
      { do: 'addQuestion', args: [{ text: 'B', number: ' 2 ', module: 'writing' }, EX] },
      { do: 'addQuestion', args: [{ text: 'B', module: 'law' }, EX] },
      { do: 'approveQuestion', args: ['q1', EX] },
      { do: 'removeQuestion', args: ['q2', EX] },
      { do: 'editPaper', args: [{ baseMinutes: -1 }, EX] },
      { do: 'editPaper', args: [{ compensatoryMinutes: 7 }, EX] },
      { do: 'recordIntegrity', args: ['offline', ''] },
      { do: 'recordIntegrity', args: ['hacked', ''] },
      { do: 'start', args: [EX] },
      { wait: 1000 },
      { jump: 3600000 },
      { do: 'tick' },
      { jump: -3600000 },
      { wait: 500 },
      { do: 'tick' },
      { do: 'requestSubmit' },
      { do: 'pause', args: ['ill', EX] },
      { do: 'confirmSubmit' },
      { wait: 5000 },
      { do: 'resume', args: [EX] },
      { do: 'confirmSubmit' },
      { do: 'requestSubmit' },
      { wait: 10 },
      { do: 'confirmSubmit' },
      { do: 'signOff', args: [EX] },
    ],
  },
  {
    name: 'short paper: thresholds at or above the total never fire',
    paper: { title: 'Quiz', examiningBody: 'X', mode: 'scribe', baseMinutes: 4, questions: [{ text: 'A', module: 'maths' }] },
    steps: [
      { do: 'approveQuestion', args: ['q1', EX] },
      { do: 'start', args: [EX] },
      { wait: 200000 },
      { do: 'tick' },
      { wait: 130000 },
      { do: 'tick' },
      { do: 'addExtraTime', args: [3, 'reader late', EX] },
      { do: 'tick' },
      { wait: 150000 },
      { do: 'tick' },
      { wait: 60000 },
      { do: 'tick' },
      { do: 'pause', args: ['x', EX] },
      { do: 'resume', args: [EX] },
      { do: 'addExtraTime', args: [1, 'y', EX] },
      { do: 'pause', args: ['x', EX] },
      { wait: 3600000 },
      { do: 'addExtraTime', args: [1, 'z', EX] },
      { do: 'resume', args: [EX] },
      { wait: 120000 },
      { do: 'tick' },
    ],
  },
];

test('exam session vectors', async () => {
  const scenarios = SCENARIOS.map(({ name, paper, steps }) => {
    let mono = 5000;
    let wall = 1_800_000_000_000;
    const modules = { maths: mathsModule, physics: mathsModule, music: mathsModule, code: mathsModule, writing: writingModule };
    const s = new ExamSession(paper, { modules, clock: { mono: () => mono, wall: () => wall } });
    const trace = steps.map((st) => {
      mono += st.wait ?? 0;
      wall += (st.wait ?? 0) + (st.jump ?? 0);
      let error: string | null = null;
      if (st.do) {
        try {
          const call = (s as unknown as Record<string, (...a: unknown[]) => unknown>)[st.do];
          const r = call.apply(s, st.args ?? []) as { ok?: boolean; code?: string; say?: string } | undefined;
          if (r && r.ok === false && r.code) error = `${r.code}: ${r.say}`; // candidate calls answer with a Result
        } catch (e) {
          if (!(e instanceof PolicyError)) throw e;
          error = `${e.code}: ${e.message}`;
        }
      }
      const t = s.timing();
      return { state: s.state, totalMs: t.totalMs, usedMs: t.usedMs, remainingMs: t.remainingMs, running: t.running, pending: s.awaitingSubmitConfirm, error, entries: s.log.all().length };
    });
    return { name, paper, steps, start: { mono: 5000, wall: 1_800_000_000_000 }, trace, log: s.log.all() };
  });
  const comp = [1, 10, 15, 20, 30, 45, 50, 60, 61, 90, 120, 150, 180, 37.5, 0.5].map((m) => ({ minutes: m, extra: defaultCompensatory(m), rule: compensatoryRule(m), override: compensatoryRule(m, 7) }));
  await write('exam', { comp, scenarios });
});

// ---------------------------------------------------------------- dimensions: a structural zero fits any unit
const UNITS = {
  v: { M: 0, L: 1, T: -1 }, u: { M: 0, L: 1, T: -1 }, x: { M: 0, L: 1, T: 0 }, t: { M: 0, L: 0, T: 1 }, m: { M: 1, L: 0, T: 0 }, a: { M: 0, L: 1, T: -2 },
  F: { M: 1, L: 1, T: -2 }, N: { M: 1, L: 1, T: -2 }, theta: { M: 0, L: 0, T: 0 }, mu: { M: 0, L: 0, T: 0 },
};
type Want = 'verified' | 'conflict' | 'unchecked';
const O = num(0);
const [v, u, x, t, m, F, mu, q] = ['v', 'u', 'x', 't', 'm', 'F', 'mu', 'q'].map(sym);
const sum = (...args: MathNode[]): MathNode => ({ k: 'add', args });
const prod = (...args: MathNode[]): MathNode => ({ k: 'mul', args });
// -0 cannot travel as JSON, so it is written as neg(0); test_verify.py also sends the double -0.0
const DIM_CASES: [string, MathNode, Want][] = [
  ['v = 0', eq(v, O), 'verified'],
  ['0 = v', eq(O, v), 'verified'],
  ['0 = 0', eq(O, O), 'verified'],
  ['0', O, 'verified'],
  ['v = -0', eq(v, neg(O)), 'verified'],
  ['v = --0', eq(v, neg(neg(O))), 'verified'],
  ['v = v + 0', eq(v, sum(v, O)), 'verified'],
  ['v = 0 + v', eq(v, sum(O, v)), 'verified'],
  ['v = 0 + v + 0 + u', eq(v, sum(O, v, O, u)), 'verified'],
  ['v + 0 = v + 0', eq(sum(v, O), sum(v, O)), 'verified'],
  ['F - N = 0', eq(sum(F, neg(sym('N'))), O), 'verified'],
  ['F = 0 + 0', eq(F, sum(O, O)), 'verified'],
  ['F = 0 - 0', eq(F, sum(O, neg(O))), 'verified'],
  ['v = 0 m', eq(v, prod(O, m)), 'verified'],
  ['v = m 0 t', eq(v, prod(m, O, t)), 'verified'],
  ['v = 0 x 5', eq(v, prod(O, num(5))), 'verified'],
  ['v = 0 / t', eq(v, div(O, t)), 'verified'],
  ['v = 0 m / t', eq(v, div(prod(O, m), t)), 'verified'],
  ['v = x/t + 0 m', eq(v, sum(div(x, t), prod(O, m))), 'verified'],
  ['v = 0 (x + x)', eq(v, prod(O, sum(x, x))), 'verified'],
  ['v = 0^2', eq(v, pow(O, num(2))), 'verified'],
  ['v = sqrt 0', eq(v, fn('sqrt', O)), 'verified'],
  ['v = d/dt 0', eq(v, deriv(O, 't')), 'verified'],
  ['v = d/dt (x + 0)', eq(v, deriv(sum(x, O), 't')), 'verified'],
  ['x = integral of 0 dt (a constant of any unit)', eq(x, integral(O, 't')), 'verified'],
  ['sin 0', fn('sin', O), 'verified'],
  ['mu = cos 0', eq(mu, fn('cos', O)), 'verified'],
  ['mu = sin(0 m)', eq(mu, fn('sin', prod(O, m))), 'verified'],
  ['mu = sin(theta + 0)', eq(mu, fn('sin', sum(sym('theta'), O))), 'verified'],
  ['mu = x^0', eq(mu, pow(x, O)), 'verified'],
  ['mu = 2^(0 t)', eq(mu, pow(num(2), prod(O, t))), 'verified'],
  // nothing else is loosened
  ['v = 5', eq(v, num(5)), 'conflict'],
  ['5 = v', eq(num(5), v), 'conflict'],
  ['v + 1', sum(v, num(1)), 'conflict'],
  ['v = v + 1', eq(v, sum(v, num(1))), 'conflict'],
  ['v = v + 0 + 1', eq(v, sum(v, O, num(1))), 'conflict'],
  ['0 + v + t', sum(O, v, t), 'conflict'],
  ['v = t + 0', eq(v, sum(t, O)), 'conflict'],
  ['v = 1e-9', eq(v, num(1e-9)), 'conflict'],
  ['v = 0 + 5', eq(v, sum(O, num(5))), 'conflict'],
  ['v = 1 - 1 (not a literal zero)', eq(v, sum(num(1), neg(num(1)))), 'conflict'],
  ['v = x - x (not a literal zero)', eq(v, sum(x, neg(x))), 'conflict'],
  ['v = mu (a symbol is never assumed zero)', eq(v, mu), 'conflict'],
  ['v = 5 x 2', eq(v, prod(num(5), num(2))), 'conflict'],
  ['v = sin 0 (not a literal zero)', eq(v, fn('sin', O)), 'conflict'],
  ['v = cos 0', eq(v, fn('cos', O)), 'conflict'],
  ['v = x^0', eq(v, pow(x, O)), 'conflict'],
  ['x^(0 t) keeps the symbolic-power rule', pow(x, prod(O, t)), 'conflict'],
  // the rest of the expression is still checked
  ['v = 0 (x + t)', eq(v, prod(O, sum(x, t))), 'conflict'],
  ['v = (x + t) 0', eq(v, prod(sum(x, t), O)), 'conflict'],
  ['v = 0 sin x', eq(v, prod(O, fn('sin', x))), 'conflict'],
  ['0 / (x + t)', div(O, sum(x, t)), 'conflict'],
  ['0 = x + t', eq(O, sum(x, t)), 'conflict'],
  ['(x + t) / 0', div(sum(x, t), O), 'conflict'],
  ['0 ^ t', pow(O, t), 'conflict'],
  ['v = 0 q', eq(v, prod(O, q)), 'unchecked'],
  ['v = 0 / q', eq(v, div(O, q)), 'unchecked'],
  ['q = 0', eq(q, O), 'unchecked'],
  ['0 = q', eq(O, q), 'unchecked'],
  ['0 + q', sum(O, q), 'unchecked'],
  ['q^0', pow(q, O), 'unchecked'],
  // no value: never verified
  ['x / 0', div(x, O), 'unchecked'],
  ['0 / 0', div(O, O), 'unchecked'],
  ['v = x / (0 t)', eq(v, div(x, prod(O, t))), 'unchecked'],
  ['v = 0 (x / 0)', eq(v, prod(O, div(x, O))), 'unchecked'],
  ['x / (0 + -0)', div(x, sum(O, neg(O))), 'unchecked'],
  ['x^(1/0)', pow(x, div(num(1), O)), 'unchecked'],
  ['mu^(1/0)', pow(mu, div(num(1), O)), 'unchecked'],
  ['x^(-(1/0))', pow(x, neg(div(num(1), O))), 'unchecked'],
  ['0^0', pow(O, O), 'unchecked'],
  ['0^(0 t)', pow(O, prod(O, t)), 'unchecked'],
  ['0^-1', pow(O, num(-1)), 'unchecked'],
  ['0^-(1)', pow(O, neg(num(1))), 'unchecked'],
  ['0^mu', pow(O, mu), 'unchecked'],
  ['ln 0', fn('ln', O), 'unchecked'],
  ['log(0 t)', fn('log', prod(O, t)), 'unchecked'],
  // the variable of an integral or derivative needs a known unit too
  ['dx/dq', deriv(x, 'q'), 'unchecked'],
  ['x = dx/dq (not as if q had no unit)', eq(x, deriv(x, 'q')), 'unchecked'],
  ['x = integral of x dq', eq(x, integral(x, 'q')), 'unchecked'],
  ['x = integral of 0 dq', eq(x, integral(O, 'q')), 'unchecked'],
  ['v = d/dq 0', eq(v, deriv(O, 'q')), 'unchecked'],
  ['d/dq (x + t): the variable is looked up first', deriv(sum(x, t), 'q'), 'unchecked'],
  ['v = dx/dt', eq(v, deriv(x, 't')), 'verified'],
  ['x = dx/dt', eq(x, deriv(x, 't')), 'conflict'],
  ['x = integral of v dt', eq(x, integral(v, 't')), 'verified'],
  ['v = integral of v dt', eq(v, integral(v, 't')), 'conflict'],
  ['x = dx/dmu (mu is known to have no unit)', eq(x, deriv(x, 'mu')), 'verified'],
  ['d/dt (x + t)', deriv(sum(x, t), 't'), 'conflict'],
  // literal exponents, however nested
  ['1 = (x^2)^(1/2) x^(-(1/2)) x^(-(1/2))', eq(num(1), prod(pow(pow(x, num(2)), div(num(1), num(2))), pow(x, neg(div(num(1), num(2)))), pow(x, neg(div(num(1), num(2)))))), 'verified'],
  ['x = (x^(-(1/2)))^((-2))', eq(x, pow(pow(x, neg(div(num(1), num(2)))), neg(num(2)))), 'verified'],
  ['x = x^(-(-1))', eq(x, pow(x, neg(neg(num(1))))), 'verified'],
  ['x = x^((-1)/(-1))', eq(x, pow(x, div(neg(num(1)), neg(num(1))))), 'verified'],
  ['x = (x^(1/(1/2)))^((1/2)/1)', eq(x, pow(pow(x, div(num(1), div(num(1), num(2)))), div(div(num(1), num(2)), num(1)))), 'verified'],
  ['x = x^(-(1/2))', eq(x, pow(x, neg(div(num(1), num(2))))), 'conflict'],
  ['x^(-(mu/2)) is not a literal', pow(x, neg(div(mu, num(2)))), 'conflict'],
  ['x^(1+1) is not a literal', pow(x, sum(num(1), num(1))), 'conflict'],
  ['x^(1/(0/2))', pow(x, div(num(1), div(O, num(2)))), 'unchecked'],
  ['0^(-(1/2))', pow(O, neg(div(num(1), num(2)))), 'unchecked'],
  ['v = 0^(-(-(1/2)))', eq(v, pow(O, neg(neg(div(num(1), num(2)))))), 'verified'],
  // ordinary cases, unchanged
  ['F = m a', eq(F, mul(m, sym('a'))), 'verified'],
  ['x^(1/2)', pow(x, div(num(1), num(2))), 'verified'],
  ['v = x', eq(v, x), 'conflict'],
  ['v = u + a t', eq(v, add(u, mul(sym('a'), t))), 'verified'],
];

test('dimension vectors: the expected verdicts, written by hand', async () => {
  const got = DIM_CASES.map(([name, expr]) => {
    const r = checkDimensions(expr, UNITS);
    return [name, r.ok ? 'verified' : r.unchecked ? 'unchecked' : 'conflict'];
  });
  expect(got).toEqual(DIM_CASES.map(([name, , want]) => [name, want]));
  // the double -0 itself
  for (const e of [eq(v, num(-0)), eq(v, sum(v, num(-0))), eq(v, prod(num(-0), m))]) expect(checkDimensions(e, UNITS).ok).toBe(true);
  await write('dimensions', { units: UNITS, cases: DIM_CASES.map(([name, expr, want]) => ({ name, expr, want })) });
});

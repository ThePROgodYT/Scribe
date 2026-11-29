// Regression and adversarial tests for the op-log chain and exam-mode grounding.
import { Engine, SubjectModule } from '../engine';
import { mathsModule } from '../../demos/mathsModule';
import { MATHS_SCRIPT } from '../../demos/maths';
import { physicsModule } from '../../demos/physicsModule';
import { PHYSICS_SCRIPT as S, TYPES, docOf, GraphPayload, ProsePayload, SetupPayload, TablePayload } from '../../demos/physics';
import { describeFbd, FbdScene, ForceClaim } from '../physics/fbd';
import { parseMath } from '../math/parser';
import { stripIds } from '../math/ast';
import { toPlain } from '../math/print';
import { makeNode } from './store';
import { AirNode, Op, OpSpec, PolicyError } from './types';

type Mode = 'practice' | 'scribe' | 'assessment';
const EXAM = ['scribe', 'assessment'] as const;
function fresh(mode: Mode, subject: SubjectModule = mathsModule) {
  const e = new Engine();
  e.setSubject(subject);
  e.setMode(mode);
  return e;
}
const cmd = (e: Engine, t: string) => e.handle(t, { asCommand: true });
const rawLog = (e: Engine) => (e.store as unknown as { log: Op[] }).log;
const J = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const M = (s: string) => stripIds(parseMath(s));

/** The op group must be refused, and must leave document, log and ledger exactly as they were. */
function refused(e: Engine, specs: OpSpec[], why?: RegExp) {
  const before = JSON.stringify(e.store.snapshot());
  const ops = e.store.ops().length;
  let err: unknown;
  try {
    e.store.apply(specs, 'attack');
  } catch (x) {
    err = x;
  }
  expect(err).toBeInstanceOf(PolicyError);
  if (why) expect((err as Error).message).toMatch(why);
  expect(JSON.stringify(e.store.snapshot())).toBe(before);
  expect(e.store.ops()).toHaveLength(ops);
  expect(e.store.verifyLog()).toBe(true);
}
const replaceOp = (target: string, after: unknown, extra: Partial<OpSpec> = {}): OpSpec => ({ kind: 'replace_subtree', target, after, transform: 'T0', actor: 'system', ...extra });
const setOp = (target: string, attr: string, after: unknown): OpSpec => ({ kind: 'set_attr', target, attr, after, transform: 'T0', actor: 'system' });

describe('op-log hash chain covers everything recorded', () => {
  const build = () => {
    const e = fresh('practice');
    e.handle(MATHS_SCRIPT.ambiguous);
    e.handle('first');
    cmd(e, 'change the denominator to x plus one');
    expect(e.store.verifyLog()).toBe(true);
    return e;
  };
  const tamper = (what: string, f: (o: Op) => void, pick = (o: Op) => o.kind === 'replace_subtree') =>
    it(`tampering with ${what} is detected`, () => {
      const e = build();
      const log = rawLog(e);
      const i = log.findIndex(pick);
      const forged = J(log[i]);
      f(forged);
      log[i] = forged; // a frozen op cannot be edited in place, so replace it wholesale
      expect(e.store.verifyLog()).toBe(false);
    });
  tamper('an inserted payload', (o) => ((o.node!.payload as { expr: unknown }).expr = M('x plus 99')), (o) => o.kind === 'insert');
  tamper('an inserted source', (o) => (o.node!.source.utterances[0].span = [0, 1]), (o) => o.kind === 'insert');
  tamper('after', (o) => (o.after = { kind: 'equation', expr: M('x') }));
  tamper('before', (o) => (o.before = { kind: 'equation', expr: M('x') }));
  tamper('the inverse', (o) => (o.inverse.after = { kind: 'equation', expr: M('x') }));
  tamper('the label', (o) => (o.label = 'something else'));
  tamper('the group', (o) => (o.group = 99));
  tamper('the timestamp', (o) => (o.ts += 1));
  tamper('the sub-node path', (o) => (o.path = 't9'), (o) => !!o.path);
  tamper('the attr', (o) => (o.attr = 'role'), (o) => o.kind === 'set_attr');
  tamper('the actor', (o) => (o.actor = 'examiner'));
  tamper('the transform', (o) => (o.transform = 'T4'));
  tamper('an added field', (o) => ((o as unknown as Record<string, unknown>).note = 'x'));

  it('a truncated or emptied log is detected', () => {
    const e = build();
    rawLog(e).pop();
    expect(e.store.verifyLog()).toBe(false);
    const f = build();
    rawLog(f).length = 0;
    expect(f.store.verifyLog()).toBe(false);
  });
  it('logged ops, live nodes and the caller’s own objects are not shared mutable references', () => {
    const e = fresh('practice');
    const payload = { kind: 'equation', expr: M('x') };
    const node = makeNode({ type: 'math.equation', payload, spoken_names: ['equation 1'] }, e.store);
    e.store.apply([{ kind: 'insert', target: node.id, node, transform: 'T0', actor: 'student' }], 'x');
    (payload.expr as { name: string }).name = 'y';
    node.spoken_names[0] = 'changed';
    expect(toPlain((e.store.get(node.id)!.payload as typeof payload).expr)).toBe('x');
    expect(() => ((e.store.get(node.id)!.payload as { kind: string }).kind = 'z')).toThrow(TypeError);
    expect(() => ((e.store.get(node.id) as AirNode).payload = 1)).toThrow(TypeError);
    expect(() => ((e.store.ops()[0].node!.payload as { kind: string }).kind = 'z')).toThrow(TypeError);
    (e.store.ops() as Op[]).pop(); // a copy
    (e.store.ledger.all() as unknown[]).push({});
    expect(e.store.ops()).toHaveLength(1);
    expect(e.store.ledger.verify()).toBe(true);
    expect(e.store.verifyLog()).toBe(true);
  });
  it('a failed group rolls back completely and leaves the chain sound', () => {
    const e = build();
    const before = JSON.stringify(e.store.snapshot());
    const id = e.store.all()[0].id;
    const n = e.store.ops().length;
    expect(() => e.store.apply([setOp(id, 'role', 'x'), replaceOp('n_missing', {})], 'bad')).toThrow(/no node/);
    expect(JSON.stringify(e.store.snapshot())).toBe(before);
    expect(e.store.ops()).toHaveLength(n);
    cmd(e, 'undo');
    expect(e.store.verifyLog()).toBe(true);
  });
  it('reset logs the removal instead of wiping the log, and cannot be undone', () => {
    const e = build();
    const n = e.store.ops().length;
    e.store.reset();
    expect(e.store.all()).toHaveLength(0);
    expect(e.store.ops()).toHaveLength(n + 1);
    expect(e.store.canUndo()).toBe(false);
    e.handle('y equals x');
    expect(e.store.verifyLog()).toBe(true);
    expect(e.store.ledger.verify()).toBe(true);
  });
});

for (const mode of EXAM) {
  describe(`grounding in ${mode} mode: maths`, () => {
    const start = (text = 'y equals x squared plus one') => {
      const e = fresh(mode);
      e.handle(text);
      return { e, n: e.store.all()[0], seq: e.store.ledger.all()[0].seq };
    };
    const forge = (e: Engine, over: Partial<AirNode> & { payload?: unknown }, seq: number, span: [number, number]) => {
      const node = makeNode({ type: 'math.equation', spoken_names: ['equation 2'], payload: { kind: 'equation', expr: M('x') }, source: { utterances: [{ id: seq, span }], transform: 'T1' }, ...over }, e.store);
      return [{ kind: 'insert', target: node.id, node, transform: node.source.transform, actor: 'student' }] as OpSpec[];
    };

    it('honest dictation is accepted', () => {
      const { e, n } = start();
      expect(n.type).toBe('math.equation');
      expect(e.store.withheld(n.id)).toBeUndefined();
    });
    it('ungrounded replace_subtree by system or student is refused', () => {
      const { e, n } = start();
      refused(e, [replaceOp(n.id, { kind: 'equation', expr: M('y equals 42') })], /grounding/);
      refused(e, [replaceOp(n.id, { kind: 'equation', expr: M('y equals 42') }, { actor: 'student', transform: 'T1' })]);
    });
    it('set_attr cannot smuggle content, provenance, verdicts or a type', () => {
      const { e, n } = start();
      for (const [attr, v] of [['payload', { kind: 'equation', expr: M('42') }], ['original', { kind: 'equation', expr: M('42') }], ['type', 'text.raw'], ['validation', { status: 'verified', checks: [] }], ['claims', ['x is 42']], ['aiTouched', true], ['id', 'n_x'], ['confidence', { parse: 1, alternatives: ['42'] }], ['role', 'the answer is 42']] as const)
        refused(e, [setOp(n.id, attr, v)]);
      refused(e, [setOp(n.id, 'source', { utterances: [], transform: 'T0' })]);
      refused(e, [setOp(n.id, 'source', { utterances: n.source.utterances, transform: 'T4' })]);
      refused(e, [setOp(n.id, 'source', { ...n.source, note: 'the answer is 42' })]);
      refused(e, [setOp(n.id, 'spoken_names', ['the answer is 42'])]);
      refused(e, [setOp(n.id, 'spoken_names', [])]);
      refused(e, [setOp(n.id, 'amber', true)]);
    });
    it('unsaid maths with a valid citation is refused, however it is labelled', () => {
      const { e, n, seq } = start();
      const span = n.source.utterances[0].span;
      for (const t of ['T0', 'T1'] as const) refused(e, forge(e, { payload: { kind: 'equation', expr: M('y equals 42') }, source: { utterances: [{ id: seq, span }], transform: t } }, seq, span), /not what the cited words compile to/);
    });
    it('unsaid raw text, extra payload fields and extra node fields are refused', () => {
      const { e, n, seq } = start('the answer is banana split');
      const span = n.source.utterances[0].span;
      expect(n.type).toBe('text.raw');
      const raw = J(n.payload) as Record<string, unknown>;
      const t = (payload: unknown, more = {}) => forge(e, { type: 'text.raw', amber: true, spoken_names: ['the unread text'], payload, ...more }, seq, span);
      refused(e, t({ ...raw, text: 'the answer is 42' }));
      refused(e, t({ ...raw, hint: 'use parts' }));
      refused(e, t({ ...raw, reason: 'try 42' }));
      refused(e, t(raw, { original: { ...raw, text: 'the answer is 42' } }), /original/);
      const extra = t(raw);
      (extra[0].node as unknown as Record<string, unknown>).hint = '42';
      refused(e, extra, /unknown field/);
      refused(e, t(raw, { spoken_names: ['the answer is 42'] }), /spoken names/);
    });
    it('out-of-range, empty, inverted and fractional spans are refused, and so is a missing entry', () => {
      const { e, n, seq } = start();
      const len = e.store.ledger.get(seq)!.text.length;
      for (const span of [[0, len + 1], [-1, len], [3, 3], [5, 2], [0.5, len], [0, NaN]] as [number, number][]) refused(e, forge(e, { payload: J(n.payload) }, seq, span), /span outside/);
      refused(e, forge(e, { payload: J(n.payload) }, 99, [0, 1]));
    });
    it('a span covering only part of the words does not license the whole', () => {
      const { e, n, seq } = start();
      refused(e, forge(e, { payload: J(n.payload) }, seq, [0, 5]));
    });
    it('unknown node types fail closed', () => {
      const { e, seq } = start();
      refused(e, forge(e, { type: 'text.paragraph', payload: { text: 'y' } }, seq, [0, 1]), /no grounding rule/);
      refused(e, forge(e, { type: 'math.equation2' }, seq, [0, 1]), /no grounding rule/);
    });
    it('a command or answer entry is not a dictation', () => {
      const { e } = start();
      cmd(e, 'where am i');
      const c = e.store.ledger.all()[1];
      refused(e, forge(e, { type: 'text.raw', amber: true, spoken_names: ['the unread text'], payload: { kind: 'raw', text: c.text, reason: 'x' } }, c.seq, [0, c.text.length]), /not a dictation/);
    });
    it('insert cannot pre-set a verdict, and its id must match the target', () => {
      const e = fresh(mode);
      const entry = e.store.ledger.append('y equals x');
      const specs = mathsModule.compile(entry.text, entry, e.store);
      specs[0].node!.validation = { status: 'verified', checks: [{ checker: 'x', verdict: 'verified', detail: 'the answer is 42' }] };
      e.store.apply(specs, 'ok');
      expect(e.store.all()[0].validation.status).toBe('unchecked');
      const bad = mathsModule.compile(entry.text, entry, e.store);
      bad[0].target = 'n_other';
      expect(() => e.store.apply(bad, 'x')).toThrow(/differ/);
    });
    it('clarification and voice edit stay possible, cite their words, and undo/redo work', () => {
      const { e } = start(MATHS_SCRIPT.ambiguous);
      expect(e.handle('first').ok).toBe(true);
      const r = cmd(e, 'change the denominator to x plus one');
      expect(r.ok).toBe(true);
      let n = e.store.all()[0];
      expect(toPlain((n.payload as { expr: never }).expr)).toBe('(x + 2)^2/(x + 1)');
      expect(n.source.utterances.map((u) => u.id)).toEqual([1, 2, 3]);
      expect(cmd(e, 'undo').ok).toBe(true);
      expect(toPlain((e.store.all()[0].payload as { expr: never }).expr)).toBe('(x + 2)^2/(x - 1)');
      expect(cmd(e, 'redo').ok).toBe(true);
      expect(cmd(e, 'undo the last three').ok).toBe(true);
      expect(e.store.all()).toHaveLength(0);
      expect(cmd(e, 'redo the last three').ok).toBe(true);
      n = e.store.all()[0];
      expect(e.store.withheld(n.id)).toBeUndefined();
      expect(e.store.verifyLog()).toBe(true);
      // dropping the command while keeping its effect, or the reverse, is refused
      refused(e, [setOp(n.id, 'source', { ...n.source, utterances: n.source.utterances.slice(0, 2) })]);
      refused(e, [replaceOp(n.id, { kind: 'equation', expr: M('x over 42') })]);
      refused(e, [setOp(n.id, 'source', { ...n.source, utterances: [...n.source.utterances, n.source.utterances[2]] })], /in order/);
      // restore original: content and sources go back together
      e.store.apply([replaceOp(n.id, n.original), setOp(n.id, 'source', { ...n.source, utterances: n.source.utterances.slice(0, 1) })], 'restore');
      expect(e.store.withheld(n.id)).toBeUndefined();
    });
    it('a command addressed to another object cannot license an edit here', () => {
      const { e } = start('y equals 1 over x');
      e.handle('z equals 1 over x');
      const [a, b] = e.store.all();
      e.store.ledger.append('change the denominator of equation 2 to x plus one', { kind: 'command' });
      const c = e.store.ledger.all()[2];
      const src = (n: AirNode) => ({ ...n.source, utterances: [...n.source.utterances, { id: c.seq, span: [0, c.text.length] }] });
      const after = (n: AirNode, v: string) => ({ ...(n.payload as object), expr: M(`${v} equals 1 over open bracket x plus one close bracket`) });
      refused(e, [replaceOp(a.id, after(a, 'y')), setOp(a.id, 'source', src(a))], /another object/);
      e.store.apply([replaceOp(b.id, after(b, 'z')), setOp(b.id, 'source', src(b))], 'ok');
    });
    it('steps after a separately dictated problem are grounded through it', () => {
      const e = fresh(mode);
      e.handle('Integrate x e to the x dx.');
      expect(e.handle('The integral is x e to the x minus e to the x plus C.').ok).toBe(true);
      expect(e.store.all()).toHaveLength(2);
      const step = e.store.all()[1];
      refused(e, [replaceOp(step.id, { ...(step.payload as object), lhs: M('integral of x dx') })]);
    });
    it('practice content is withheld after switching, and undo cannot bring machine algebra back', () => {
      const e = fresh('practice');
      e.handle(MATHS_SCRIPT.correct);
      cmd(e, 'in the final answer take e to the x common');
      const last = e.store.all()[3].id;
      const ai = makeNode({ type: 'math.equation', payload: { kind: 'equation', expr: M('42') }, aiTouched: true, spoken_names: ['equation 9'], source: { utterances: [], transform: 'T4' } }, e.store);
      e.store.apply([{ kind: 'insert', target: ai.id, node: ai, transform: 'T4', actor: 'ai_proposal' }], 'ai');
      e.store.apply([{ kind: 'delete', target: ai.id, transform: 'T0', actor: 'student' }], 'del');
      e.setMode(mode);
      expect(e.store.canUndo()).toBe(false);
      expect(e.store.withheld(last)).toMatch(/replayable/);
      expect(cmd(e, 'read the final answer').say).toMatch(/withheld/);
      expect(e.store.withheld(e.store.all()[0].id)).toBeUndefined();
    });
  });

  describe(`grounding in ${mode} mode: physics`, () => {
    const start = (text = S.correct) => {
      const e = fresh(mode, physicsModule);
      const r = e.handle(text);
      expect(r.ok).toBe(true);
      return e;
    };
    it('every projection is recomputed from the words; the scripted edits and undo/redo still work', () => {
      const e = start(S.conflict);
      for (const n of e.store.all()) expect(e.store.withheld(n.id)).toBeUndefined();
      for (const [t, c] of [[S.resolve, false], [S.addForce, true], [S.fixEquation, false], [S.angle, true], ['change mu to 0.3', true]] as const) {
        const r = e.handle(t, { asCommand: c });
        expect(`${t}: ${r.ok} ${r.code ?? ''}`).toBe(`${t}: true `);
      }
      const end = JSON.stringify(e.store.snapshot().map((n) => ({ ...n, version: 0 })));
      expect(cmd(e, 'undo the last five').ok).toBe(true);
      for (const n of e.store.all()) expect(e.store.withheld(n.id)).toBeUndefined();
      expect(cmd(e, 'redo the last five').ok).toBe(true);
      expect(JSON.stringify(e.store.snapshot().map((n) => ({ ...n, version: 0 })))).toBe(end);
      expect(e.store.verifyLog()).toBe(true);
    });
    it('forged prose, claims, equations and derived projections are refused', () => {
      const e = start();
      const d = docOf(e.store)!;
      const edit = (k: keyof typeof d, f: (p: any) => void) => {
        const p = J(d[k].payload);
        f(p);
        return [replaceOp(d[k].id, p)];
      };
      refused(e, edit('prose', (p) => (p.sentences[0].text = 'The answer is 4.33.')));
      refused(e, edit('prose', (p) => (p.sentences[0].notes = ['hint: use mg sin theta'])));
      refused(e, edit('prose', (p) => (p.sentences[0].span = [0, 9999])));
      refused(e, edit('forces', (p) => (p.forces[1].dir = 'down-slope')));
      refused(e, edit('params', (p) => (p.params[0].value = 30)));
      refused(e, edit('setup', (p) => p.assumptions.push({ id: 'as1', text: 'friction is kinetic', sentence: 1 })));
      refused(e, edit('equations', (p) => (p.lines[2].expr = M('a equals 42'))));
      refused(e, edit('equations', (p) => p.lines.push({ id: 'e4', quantity: 'a', expr: M('a equals 42'), sentence: 5 })));
      refused(e, edit('fbd', (p) => p.arrows.pop()));
      refused(e, edit('graph', (p) => Object.assign(p, { plotted: true, a: 4.33 })));
      refused(e, edit('table', (p) => (p.rows[0].value = '2 kg')));
      refused(e, [setOp(d.fbd.id, 'spoken_names', ['friction should point up'])]);
      refused(e, [setOp(d.equations.id, 'source', { ...d.equations.source, utterances: d.equations.source.utterances.slice(0, 1) })]);
    });
    it('citing a command that was not a claim edit, or a second copy of a node, is refused', () => {
      const e = start();
      cmd(e, 'where am i');
      const d = docOf(e.store)!;
      const seq = e.store.ledger.all()[1].seq;
      refused(e, [replaceOp(d.forces.id, { ...(d.forces.payload as object), commands: [seq] })]);
      const copy = makeNode({ ...J(d.prose), id: 'n_copy', type: TYPES.prose, payload: d.prose.payload }, e.store);
      refused(e, [{ kind: 'insert', target: copy.id, node: copy, transform: 'T0', actor: 'student' }], /duplicates/);
    });
    it('derived projections do not solve: no computed a, graph, units, defaults or assumptions', () => {
      const e = start();
      const d = docOf(e.store)!;
      expect(d.graph.payload as GraphPayload).toMatchObject({ plotted: false, points: [] });
      expect(JSON.stringify(e.store.all())).not.toMatch(/4\.33|computed/);
      const rows = (d.table.payload as TablePayload).rows;
      expect(rows.every((r) => r.unit === '—' && r.dim === '—')).toBe(true);
      expect(rows.find((r) => r.sym === 'a')!.value).toBeUndefined();
      expect((d.setup.payload as SetupPayload).assumptions).toEqual([]);
      expect(describeFbd(d.fbd.payload as FbdScene, (d.forces.payload as { forces: ForceClaim[] }).forces)).not.toMatch(/at the centre|contact|away/);
    });
    it('unstated directions, slope, mass and angle are not supplied', () => {
      const e = start('Gravity m g acts on it. The normal force N acts on it.');
      const d = docOf(e.store)!;
      const scene = d.fbd.payload as FbdScene;
      expect(scene.arrows).toEqual([]);
      expect(scene.schematicDeg).toBe(0);
      expect(scene.angleSym).toBe('');
      expect((d.table.payload as TablePayload).rows.map((r) => r.sym)).not.toContain('θ');
      expect(describeFbd(scene, [])).toBe('Free-body diagram: body, 0 forces.');
      const p = fresh('practice', physicsModule); // practice still fills in the definitional directions
      p.handle('Gravity m g acts on it. The normal force N acts on it.');
      expect((docOf(p.store)!.fbd.payload as FbdScene).arrows).toHaveLength(2);
    });
    it('a unit is shown only when it was spoken', () => {
      const g = (e: Engine) => (docOf(e.store)!.table.payload as TablePayload).rows.find((r) => r.sym === 'g')!.value;
      expect(g(start('The angle is 37 degrees and g is 9.8.'))).toBe('9.8');
      expect(g(start('The angle is 37 degrees and g is 9.8 metres per second squared.'))).toBe('9.8 m/s²');
    });
    it('Tamil: unsaid words are not supplied, and no English is shown', () => {
      const e = start(S.tamil);
      const prose = docOf(e.store)!.prose;
      expect((prose.payload as ProsePayload).glossary).toEqual([]);
      expect(JSON.stringify(prose.payload)).not.toMatch(/Gravity|Friction acts/);
      expect(e.store.withheld(prose.id)).toBeUndefined();
    });
    it('a practice document is recompiled under exam rules, and back; the oral question is withheld', () => {
      const e = fresh('practice', physicsModule);
      e.handle(S.tamil);
      cmd(e, S.addForce);
      cmd(e, S.angle);
      cmd(e, S.oral);
      expect((docOf(e.store)!.setup.payload as SetupPayload).assumptions.length).toBeGreaterThan(0);
      const practice = JSON.stringify(e.store.snapshot().map((n) => n.payload));
      e.setMode(mode);
      for (const n of e.store.all()) expect(!!e.store.withheld(n.id)).toBe(n.type === TYPES.oral);
      expect((docOf(e.store)!.graph.payload as GraphPayload).plotted).toBe(false);
      expect(e.handle('Friction acts up the slope.').ok).toBe(true);
      cmd(e, 'undo');
      e.setMode('practice');
      expect(JSON.stringify(e.store.snapshot().map((n) => n.payload))).toBe(practice);
      expect(e.store.verifyLog()).toBe(true);
    });
    it('a linked projection is not deleted alone; delete everything then undo works', () => {
      const e = start();
      const r = cmd(e, 'delete the graph');
      expect(r.ok).toBe(false);
      expect(r.say).toMatch(/linked/);
      cmd(e, 'delete everything');
      e.handle('yes');
      expect(e.store.all()).toHaveLength(0);
      cmd(e, 'undo');
      expect(e.store.all()).toHaveLength(8);
      for (const n of e.store.all()) expect(e.store.withheld(n.id)).toBeUndefined();
    });
  });
}

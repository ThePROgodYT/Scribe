import { Engine } from '../core/engine';
import { mathsModule } from './mathsModule';
import { MATHS_SCRIPT, MathPayload } from './maths';
import { AirStore, makeNode } from '../core/air/store';
import { PolicyError } from '../core/air/types';
import { toPlain } from '../core/math/print';

function fresh(mode: 'practice' | 'scribe' | 'assessment' = 'practice') {
  const e = new Engine();
  e.setSubject(mathsModule);
  e.setMode(mode);
  return e;
}

describe('Demo 1 — maths, scripted flow (practice mode)', () => {
  it('compiles the by-parts dictation into a 4-step verified derivation', () => {
    const e = fresh();
    const r = e.handle(MATHS_SCRIPT.correct);
    expect(r.ok).toBe(true);
    const steps = e.store.all();
    expect(steps.map((n) => n.type)).toEqual(['math.problem', 'math.parts', 'math.step', 'math.step']);
    expect(steps[1].validation.status).toBe('verified');
    expect(steps[2].validation.status).toBe('verified');
    expect(steps[3].validation.status).toBe('verified');
    expect(steps[3].validation.checks[0].checker).toMatch(/derivative=integrand/);
  });

  it('error variant produces the exact conflict message', () => {
    const e = fresh();
    e.handle(MATHS_SCRIPT.wrong);
    const last = e.store.all()[3];
    expect(last.validation.status).toBe('conflict');
    const c = last.validation.checks.find((x) => x.verdict === 'conflict')!;
    expect(c.detail).toBe('The derivative of this result is x e^x + 2e^x, not x e^x.');
    expect(c.where).toHaveLength(2); // names BOTH locations
    expect(c.question).toMatch(/Which do you mean/);
  });

  it('"take e to the x common" → verified equivalent → undo restores exactly', () => {
    const e = fresh();
    e.handle(MATHS_SCRIPT.correct);
    const before = JSON.stringify(e.store.snapshot());
    const r = e.handle('in the final answer take e to the x common', { asCommand: true });
    expect(r.ok).toBe(true);
    expect(r.say).toMatch(/Verified equivalent/);
    const last = e.store.all()[3];
    expect(toPlain((last.payload as Extract<MathPayload, { kind: 'step' }>).rhs)).toBe('e^x (x - 1) + C');
    expect(last.validation.status).toBe('verified'); // still differentiates to the integrand
    expect(r.change!.nodes).toEqual([last.id]); // only that node changed
    const u = e.handle('undo', { asCommand: true });
    expect(u.ok).toBe(true);
    const after = JSON.stringify(e.store.snapshot().map((n) => ({ ...n, version: 0 })));
    expect(after).toBe(JSON.stringify(JSON.parse(before).map((n: object) => ({ ...n, version: 0 }))));
  });

  it('"Scribe," prefix routes to commands; read-back levels work', () => {
    const e = fresh();
    e.handle(MATHS_SCRIPT.correct);
    expect(e.handle('Scribe, read step 1').say).toMatch(/the integral of x e to the x, d x/);
    expect(e.handle('read step 1 in detail', { asCommand: true }).say).toMatch(/integral of x times e raised to the power x/);
    expect(e.handle('read step 4 structurally', { asCommand: true }).say).toMatch(/a sum of three terms/);
    expect(e.handle('where am I', { asCommand: true }).say).toMatch(/Practice mode/);
  });

  it('ambiguity: asks only when material, and the answer resolves it', () => {
    const e = fresh();
    const r = e.handle(MATHS_SCRIPT.ambiguous);
    expect(r.kind).toBe('question');
    expect(r.say).toBe('Divided by the whole of x minus one, or divided by x and then minus one?');
    const a = e.handle('first');
    expect(a.kind).toBe('answer');
    const eq = e.store.all()[0];
    expect(toPlain((eq.payload as Extract<MathPayload, { kind: 'equation' }>).expr)).toBe('(x + 2)^2/(x - 1)');
    // then a voice edit on "it"
    const c = e.handle('change the denominator to x plus one', { asCommand: true });
    expect(c.ok).toBe(true);
    expect(toPlain((e.store.all()[0].payload as Extract<MathPayload, { kind: 'equation' }>).expr)).toBe('(x + 2)^2/(x + 1)');
  });

  it('never loses words: unreadable text is kept amber and queued for review', () => {
    const e = fresh();
    e.handle('the answer is banana split');
    const n = e.store.all()[0];
    expect(n.amber).toBe(true);
    expect((n.payload as Extract<MathPayload, { kind: 'raw' }>).text).toBe('the answer is banana split');
    expect(e.reviewQueue()).toContain(n);
  });

  it('undo the last three, and deletes of more than one object need confirmation', () => {
    const e = fresh();
    e.handle(MATHS_SCRIPT.ambiguous); // group 1
    e.handle('first'); // group 2
    e.handle('change the denominator to x plus one', { asCommand: true }); // group 3
    e.handle(MATHS_SCRIPT.correct); // group 4 (+4 nodes)
    expect(e.store.all()).toHaveLength(5);
    const del = e.handle('delete everything', { asCommand: true });
    expect(del.kind).toBe('confirm');
    expect(e.store.all()).toHaveLength(5); // nothing deleted until confirmed
    e.handle('yes'); // group 5
    expect(e.store.all()).toHaveLength(0);
    e.handle('undo the last three', { asCommand: true }); // undo 5, 4, 3
    expect(e.store.all()).toHaveLength(1);
    expect(toPlain((e.store.all()[0].payload as Extract<MathPayload, { kind: 'equation' }>).expr)).toBe('(x + 2)^2/(x - 1)');
  });
});

describe('Mode policy (scribe / assessment)', () => {
  for (const mode of ['scribe', 'assessment'] as const) {
    it(`${mode}: content feedback is off; notation only`, () => {
      const e = fresh(mode);
      e.handle(MATHS_SCRIPT.wrong);
      const last = e.store.all()[3];
      expect(last.validation.status).toBe('unchecked'); // NOT conflict: that would be a hint
      expect(last.validation.checks[0].detail).toMatch(/Content checks are off/);
    });
    it(`${mode}: machine algebra and checking are forbidden`, () => {
      const e = fresh(mode);
      e.handle(MATHS_SCRIPT.correct);
      const r = e.handle('take e to the x common', { asCommand: true });
      expect(r.ok).toBe(false);
      expect(r.code).toBe('policy_forbidden');
      expect(e.handle('check my answer', { asCommand: true }).code).toBe('policy_forbidden');
    });
    it(`${mode}: op validator rejects T3/T4 whatever produced them`, () => {
      const s = new AirStore(mode);
      const entry = s.ledger.append('x');
      for (const t of ['T3', 'T4'] as const) {
        const node = makeNode({ type: 'math.equation', payload: {}, source: { utterances: [{ id: entry.seq, span: [0, 1] }], transform: t } }, s);
        expect(() => s.apply([{ kind: 'insert', target: node.id, node, transform: t, actor: 'ai_proposal' }], 'x')).toThrow(PolicyError);
      }
    });
    it(`${mode}: ungrounded output is rejected (100% grounding)`, () => {
      const s = new AirStore(mode);
      const node = makeNode({ type: 'math.equation', payload: {}, source: { utterances: [], transform: 'T1' } }, s);
      expect(() => s.apply([{ kind: 'insert', target: node.id, node, transform: 'T1', actor: 'student' }], 'x')).toThrow(/grounding/);
    });
  }
  it('practice allows T3/T4 as proposals', () => {
    const s = new AirStore('practice');
    const node = makeNode({ type: 'math.equation', payload: {}, aiTouched: true }, s);
    expect(() => s.apply([{ kind: 'insert', target: node.id, node, transform: 'T4', actor: 'ai_proposal' }], 'x')).not.toThrow();
  });
});

describe('AIR store invariants', () => {
  it('property: op then inverse is identity (random op sequences)', () => {
    const s = new AirStore('practice');
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 50; i++) {
      const before = JSON.stringify(s.snapshot().map((n) => ({ ...n, version: 0 })));
      const nodes = s.all();
      const k = rnd();
      if (k < 0.4 || !nodes.length) {
        const node = makeNode({ type: 'math.equation', payload: { v: i } }, s);
        s.apply([{ kind: 'insert', target: node.id, node, transform: 'T0', actor: 'student' }], 'ins');
      } else if (k < 0.7) {
        const n = nodes[Math.floor(rnd() * nodes.length)];
        s.apply([{ kind: 'replace_subtree', target: n.id, after: { v: rnd() }, transform: 'T0', actor: 'student' }], 'rep');
      } else if (k < 0.85) {
        const n = nodes[Math.floor(rnd() * nodes.length)];
        s.apply([{ kind: 'set_attr', target: n.id, attr: 'role', after: `r${i}`, transform: 'T0', actor: 'student' }], 'attr');
      } else {
        const n = nodes[Math.floor(rnd() * nodes.length)];
        s.apply([{ kind: 'delete', target: n.id, transform: 'T0', actor: 'student' }], 'del');
      }
      s.undo();
      const after = JSON.stringify(s.snapshot().map((n) => ({ ...n, version: 0 })));
      expect(after).toBe(before);
      s.redo(); // keep the change for the next round
    }
  });
  it('ledger and op log are hash-chained and verifiable', () => {
    const e = fresh();
    e.handle(MATHS_SCRIPT.correct);
    e.handle('undo', { asCommand: true });
    expect(e.store.ledger.verify()).toBe(true);
    expect(e.store.verifyLog()).toBe(true);
    expect(e.store.ledger.all()[0].hash).toMatch(/^[0-9a-f]{64}$/);
  });
  it('stale base_seq is rejected', () => {
    const s = new AirStore();
    const node = makeNode({ type: 'x', payload: {} }, s);
    expect(() => s.apply([{ kind: 'insert', target: node.id, node, transform: 'T0', actor: 'student' }], 'x', { baseSeq: 5 })).toThrow(/version/);
  });
  it('dependency DAG: editing the problem re-checks only its dependants', () => {
    const e = fresh();
    e.handle(MATHS_SCRIPT.correct);
    const problem = e.store.all()[0];
    const ch = e.store.apply([{ kind: 'set_attr', target: problem.id, attr: 'role', after: 'derivation.problem', transform: 'T0', actor: 'student' }], 'touch');
    expect(ch.refreshed.sort()).toEqual(e.store.all().slice(1).map((n) => n.id).sort());
  });
});

describe('sha256', () => {
  it('matches known vectors', async () => {
    const { sha256 } = await import('../core/air/sha256');
    expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

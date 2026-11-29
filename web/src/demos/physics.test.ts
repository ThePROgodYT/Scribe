import { Engine } from '../core/engine';
import { physicsModule } from './physicsModule';
import { PHYSICS_SCRIPT as S, TYPES, docOf, stateOf, splitPhysSentences, extractClaims, EquationsPayload, GraphPayload, ProsePayload, ForcesPayload, ParamsPayload, TablePayload } from './physics';
import { FbdScene } from '../core/physics/fbd';
import { fitSlope } from '../core/physics/graph';
import { toPlain } from '../core/math/print';
import { OralPayload } from './oral';
import { REVIEW_LABEL, TA_GLOSSARY } from './tamil';
import { AirNode } from '../core/air/types';

const CONFLICT_MSG = 'Sentence 3 puts friction down the slope, but the block moves down the slope and kinetic friction opposes motion. Which do you mean?';

function fresh(mode: 'practice' | 'scribe' | 'assessment' = 'practice') {
  const e = new Engine();
  e.setSubject(physicsModule);
  e.setMode(mode);
  return e;
}
const doc = (e: Engine) => docOf(e.store)!;
const check = (n: AirNode, prefix: string) => n.validation.checks.find((c) => c.checker.startsWith(prefix));
const aOf = (e: Engine) => (doc(e).graph.payload as GraphPayload).a!;
const cmd = (e: Engine, t: string) => e.handle(t, { asCommand: true });

describe('physics: sentence splitting and rule-based claim extraction', () => {
  it('keeps decimals inside a sentence', () => {
    expect(splitPhysSentences('The angle is 37 degrees, mu is 0.2 and g is 9.8. Next.').map((x) => x.s)).toEqual(['The angle is 37 degrees, mu is 0.2 and g is 9.8', 'Next']);
  });
  it('extracts forces with directions, motion, parameters and assumptions', () => {
    const s1 = extractClaims('A block of mass m starts from rest and slides down a rough incline at angle theta.');
    expect(s1).toContainEqual({ k: 'motion', dir: 'down-slope' });
    expect(s1).toContainEqual({ k: 'body', label: 'block', mass: 'm' });
    expect(s1.some((i) => i.k === 'assumption')).toBe(true);
    const s3 = extractClaims('Friction acts up the slope and equals mu times the normal force.');
    const fr = s3.find((i) => i.k === 'force')!;
    expect(fr).toMatchObject({ kind: 'friction', dir: 'up-slope', at: 'contact' });
    expect(toPlain((fr as unknown as { magnitude: never }).magnitude)).toBe('μ N');
    expect(extractClaims('Gravity m g acts vertically downwards.')[0]).toMatchObject({ kind: 'weight', dir: 'down' });
    expect(extractClaims('The normal force N is perpendicular to the slope and equals m g cos theta.')[0]).toMatchObject({ kind: 'normal', symbol: 'N', dir: 'normal-out' });
    const s6 = extractClaims('The angle is 37 degrees, mu is 0.2 and g is 9.8 metres per second squared.');
    expect(s6.filter((i) => i.k === 'param').map((i) => (i as { value: number }).value)).toEqual([37, 0.2, 9.8]);
    const fix = extractClaims('So the acceleration is g open bracket sin theta minus mu cos theta close bracket minus F over m.');
    expect(toPlain((fix[0] as unknown as { expr: never }).expr)).toBe('a = g (sin(θ) - μ cos(θ)) - F/m');
  });
});

describe('Demo 2 — physics hero demo (practice mode)', () => {
  it('compiles the dictation into 5 linked projections plus the claim set', () => {
    const e = fresh();
    const r = e.handle(S.correct);
    expect(r.ok).toBe(true);
    const d = doc(e);
    const top = e.store.all().filter((n) => n.parent === null).map((n) => n.type);
    expect(top).toEqual([TYPES.prose, TYPES.equations, TYPES.fbd, TYPES.graph, TYPES.table]);
    expect((d.prose.payload as ProsePayload).sentences).toHaveLength(6);
    const lines = (d.equations.payload as EquationsPayload).lines;
    expect(lines.map((l) => toPlain(l.expr))).toEqual(['f = μ N', 'N = m g cos(θ)', 'a = g (sin(θ) - μ cos(θ))']);
    // derived_from edges to the claim / source nodes
    expect(d.fbd.derived_from).toEqual([d.forces.id, d.setup.id]);
    expect(d.graph.derived_from).toEqual([d.equations.id, d.params.id, d.setup.id]);
    expect(d.equations.derived_from).toContain(d.prose.id);
    for (const k of ['setup', 'forces', 'params'] as const) expect(d[k].derived_from).toEqual([d.prose.id]);
    expect(r.say).toMatch(/5 linked projections/);
  });

  it('all four checks: units Verified, ΣF = ma Verified, graph slope Verified, prose Consistent', () => {
    const e = fresh();
    const r = e.handle(S.correct);
    const d = doc(e);
    expect(check(d.equations, 'units.dimensions')!.verdict).toBe('verified');
    expect(check(d.equations, 'fbd.vector-sum')!.verdict).toBe('verified');
    expect(check(d.equations, 'fbd.vector-sum')!.detail).toMatch(/Perpendicular to the slope: N - m g cos\(θ\) = 0, matching equation 2/);
    expect(check(d.graph, 'graph.slope=a')!.verdict).toBe('verified');
    expect(check(d.prose, 'prose.lift-vs-claims')!.verdict).toBe('consistent'); // heuristic: never Verified
    expect(d.prose.validation.status).toBe('consistent');
    expect(d.equations.validation.status).toBe('verified');
    expect(d.fbd.validation.status).toBe('verified');
    expect(d.graph.validation.status).toBe('verified');
    expect(r.say).toBe(
      'Saved 6 sentences as 5 linked projections: the prose, equations, free-body diagram, v–t graph and variables table. Checks: units Verified; diagram vs ΣF = ma Verified; graph slope Verified; prose vs claims Consistent.',
    );
    // a = 9.8 (sin 37° − 0.2 cos 37°)
    const expected = 9.8 * (Math.sin((37 * Math.PI) / 180) - 0.2 * Math.cos((37 * Math.PI) / 180));
    expect(aOf(e)).toBeCloseTo(expected, 12);
    expect(fitSlope((d.graph.payload as GraphPayload).points)).toBeCloseTo(expected, 9);
    expect(e.handle('check my answer', { asCommand: true }).say).toMatch(/No conflicts found\. 3 objects are verified/);
  });

  it('FBD is derived from the force claims, with a structural description from the scene graph', () => {
    const e = fresh();
    e.handle(S.correct);
    const scene = doc(e).fbd.payload as FbdScene;
    expect(scene.arrows.map((a) => [a.kind, a.dir])).toEqual([['weight', 'down'], ['friction', 'up-slope'], ['normal', 'normal-out']]);
    const r = e.handle('read the free-body diagram', { asCommand: true });
    expect(r.say).toBe(
      'Free-body diagram: block on a slope at angle theta, 3 forces. Weight m g, vertically downward, at the centre. Friction f, equal to mu N, up the slope, at the contact surface. Normal force N, equal to m g cos of theta, perpendicular to the slope, away from it, at the contact surface. Verified.',
    );
  });

  it('variables + units table lists every symbol with its SI unit and value', () => {
    const e = fresh();
    e.handle(S.correct);
    const rows = (doc(e).table.payload as TablePayload).rows;
    const by = (s: string) => rows.find((r) => r.sym === s)!;
    expect(by('m').unit).toBe('kg');
    expect(by('θ').value).toBe('37°');
    expect(by('μ').value).toBe('0.2');
    expect(by('N').unit).toBe('N (kg·m/s²)');
    expect(by('a').value).toMatch(/^4\.33 m\/s² \(computed from equation 3\)$/);
  });

  it('conflict variant: exact message, both locations, no auto-correct, the FBD follows the student', () => {
    const e = fresh();
    const r = e.handle(S.conflict);
    expect(r.kind).toBe('question');
    expect(r.politeness).toBe('assertive');
    expect(r.say).toBe(CONFLICT_MSG);
    const d = doc(e);
    const c = check(d.fbd, 'physics.friction-opposes-motion')!;
    expect(c.verdict).toBe('conflict');
    expect(`${c.detail} ${c.question}`).toBe(CONFLICT_MSG);
    expect(c.where).toEqual([`${d.prose.id}/s3`, `${d.prose.id}/s1`]);
    // not auto-corrected: the claim and the derived diagram say what the student said
    const fr = (d.forces.payload as ForcesPayload).forces.find((f) => f.kind === 'friction')!;
    expect(fr.dir).toBe('down-slope');
    expect((d.fbd.payload as FbdScene).arrows.find((a) => a.kind === 'friction')!.dir).toBe('down-slope');
    expect(e.reviewQueue()).toContain(e.store.get(d.fbd.id));
    // the student resolves it by dictating; earlier words are kept, never deleted
    const fix = e.handle(S.resolve);
    expect(fix.say).toMatch(/Sentence 7 restates the friction direction from sentence 3/);
    const d2 = doc(e);
    expect(d2.fbd.validation.status).toBe('verified');
    expect((d2.fbd.payload as FbdScene).arrows.find((a) => a.kind === 'friction')!.dir).toBe('up-slope');
    expect((d2.prose.payload as ProsePayload).sentences[2].text).toMatch(/Friction acts down the slope/);
    expect(check(d2.equations, 'fbd.vector-sum')!.verdict).toBe('verified');
  });

  it('cascade: an applied force updates the derived FBD and flags the equations stale; the student fixes it', () => {
    const e = fresh();
    e.handle(S.correct);
    const before = doc(e);
    const r = cmd(e, S.addForce);
    expect(r.ok).toBe(true);
    const d = doc(e);
    const scene = d.fbd.payload as FbdScene;
    expect(scene.arrows).toHaveLength(4);
    expect(scene.arrows[3]).toMatchObject({ kind: 'applied', label: 'F', dir: 'up-slope', at: 'centre' });
    const stale = check(d.equations, 'fbd.vector-sum')!;
    expect(stale.verdict).toBe('conflict');
    expect(stale.detail).toContain("doesn't include the new force F");
    expect(stale.where).toHaveLength(2);
    expect(r.say).toContain("doesn't include the new force F");
    // the equations are NOT rewritten for the student
    expect(d.equations.payload).toEqual(before.equations.payload);
    expect(r.change!.refreshed).toEqual(expect.arrayContaining([d.fbd.id, d.table.id, d.equations.id, d.graph.id]));
    expect(r.change!.refreshed).not.toContain(d.prose.id);
    // the student fixes it by dictating
    const fx = e.handle(S.fixEquation);
    expect(fx.ok).toBe(true);
    const d2 = doc(e);
    expect(toPlain((d2.equations.payload as EquationsPayload).lines[2].expr)).toBe('a = g (sin(θ) - μ cos(θ)) - F/m');
    expect(check(d2.equations, 'fbd.vector-sum')!.verdict).toBe('verified');
    expect(check(d2.equations, 'units.dimensions')!.verdict).toBe('verified');
    expect(aOf(e)).toBeCloseTo(9.8 * (Math.sin((37 * Math.PI) / 180) - 0.2 * Math.cos((37 * Math.PI) / 180)) - 2, 12);
    expect(check(d2.graph, 'graph.slope=a')!.verdict).toBe('verified');
    expect(d2.prose.validation.status).toBe('consistent');
    expect(check(d2.prose, 'prose.lift-vs-claims')!.detail).toMatch(/came from a command/);
  });

  it('regression: after friction is restated in a later sentence, the stale flag still names F (the force actually missing)', () => {
    const e = fresh();
    e.handle(S.conflict);
    e.handle(S.resolve); // friction claim now comes from sentence 7, after the equation for a
    cmd(e, S.addForce);
    const c = check(doc(e).equations, 'fbd.vector-sum')!;
    expect(c.detail).toContain("doesn't include the new force F");
    expect(c.detail).not.toContain('force f,');
    e.handle(S.fixEquation);
    expect(check(doc(e).equations, 'fbd.vector-sum')!.verdict).toBe('verified');
  });

  it('a wrong equation (not a missing force) is a conflict that asks, and is never rewritten', () => {
    const e = fresh();
    e.handle(S.correct.replace('sin theta minus mu cos theta', 'sin theta plus mu cos theta'));
    const c = check(doc(e).equations, 'fbd.vector-sum')!;
    expect(c.verdict).toBe('conflict');
    expect(c.detail).toMatch(/^Resolving the 3 forces of the free-body diagram along the slope gives a = .*, but equation 3 says a = g \(sin\(θ\) \+ μ cos\(θ\)\)\.$/);
    expect(c.question).toMatch(/Which do you mean/);
    expect(c.where).toHaveLength(2);
    expect(toPlain((doc(e).equations.payload as EquationsPayload).lines[2].expr)).toBe('a = g (sin(θ) + μ cos(θ))');
  });

  it('"Make the angle 30 degrees" refreshes only the nodes downstream of θ, and says which', () => {
    const e = fresh();
    e.handle(S.correct);
    const d = doc(e);
    const versions = Object.fromEntries(e.store.all().map((n) => [n.id, n.version]));
    const r = cmd(e, S.angle);
    expect(r.ok).toBe(true);
    expect([...r.change!.refreshed].sort()).toEqual([d.graph.id, d.table.id].sort());
    expect(r.change!.nodes).toEqual([d.params.id]);
    for (const n of e.store.all()) {
      const touched = [d.params.id, d.graph.id, d.table.id].includes(n.id);
      expect(n.version > versions[n.id]).toBe(touched);
    }
    expect(r.say).toBe(
      'Angle θ is now 30 degrees. Refreshed 2 objects that depend on it: the v–t graph and the variables table. Not affected: the prose, the equations and the free-body diagram. Graph slope re-checked: Verified.',
    );
    expect(aOf(e)).toBeCloseTo(9.8 * (0.5 - 0.2 * Math.cos(Math.PI / 6)), 12);
    expect(check(doc(e).prose, 'prose.lift-vs-claims')).toBeDefined();
  });

  it('undo reverses the cascade and the angle change through inverse ops', () => {
    const e = fresh();
    e.handle(S.correct);
    const snap = JSON.stringify(e.store.snapshot().map((n) => ({ ...n, version: 0, validation: 0 })));
    const strip = () => JSON.stringify(e.store.snapshot().map((n) => ({ ...n, version: 0, validation: 0 })));
    cmd(e, S.addForce);
    expect((doc(e).fbd.payload as FbdScene).arrows).toHaveLength(4);
    const u = cmd(e, 'undo');
    expect(u.ok).toBe(true);
    expect((doc(e).fbd.payload as FbdScene).arrows).toHaveLength(3);
    expect(check(doc(e).equations, 'fbd.vector-sum')!.verdict).toBe('verified'); // no longer stale
    expect(strip()).toBe(snap);
    cmd(e, S.angle);
    expect((doc(e).params.payload as ParamsPayload).params[0].value).toBe(30);
    cmd(e, 'undo');
    expect((doc(e).params.payload as ParamsPayload).params[0].value).toBe(37);
    expect(strip()).toBe(snap);
    cmd(e, 'redo');
    expect((doc(e).params.payload as ParamsPayload).params[0].value).toBe(30);
    expect(e.store.verifyLog()).toBe(true);
    expect(e.store.ledger.verify()).toBe(true);
  });

  it('oral defence (practice): planned question, feedback quotes the student, lists present and missing points, no score', () => {
    const e = fresh();
    e.handle(S.correct);
    const q = cmd(e, S.oral);
    expect(q.ok).toBe(true);
    expect(q.kind).toBe('question');
    expect(q.say).toContain('Why does a larger μ reduce the acceleration?');
    expect(q.say).toMatch(/Experimental/);
    const oral = e.store.all().find((n) => n.type === TYPES.oral)!;
    expect(oral.aiTouched).toBe(true);
    expect(oral.source.transform).toBe('T4');
    const a = e.handle(S.oralAnswer);
    expect(a.kind).toBe('answer');
    expect(a.say).toContain('Present: friction = μN = μmg cos θ, so friction grows with μ. In your words: “friction equals mu times the normal force” and “a bigger mu means more friction”.');
    expect(a.say).toContain('Present: friction opposes the motion. In your words: “friction acts against the motion”.');
    expect(a.say).toContain('Missing: the net force down the slope, mg sin θ − μmg cos θ, shrinks');
    expect(a.say).toContain(`You said: “${S.oralAnswer}”`);
    expect(a.say).not.toMatch(/\d+\s*(\/|out of)\s*\d+|score|%/i);
    const fb = (e.store.get(oral.id)!.payload as OralPayload).feedback!;
    expect(fb.map((p) => p.present)).toEqual([true, true, false]);
    // the physics document is untouched by the answer
    expect((doc(e).prose.payload as ProsePayload).sentences).toHaveLength(6);
  });

  it('Tamil variant: Tamil in, English out (glossary needs teacher review), Tamil read-back', () => {
    const e = fresh();
    const r = e.handle(S.tamil);
    expect(r.say).toMatch(/needs teacher review/);
    const d = doc(e);
    const prose = d.prose.payload as ProsePayload;
    const english = splitPhysSentences(S.correct).map((x) => x.s.replace(' metres per second squared', '') + '.');
    expect(prose.sentences.map((s) => s.text)).toEqual(english);
    expect(prose.sentences.every((s) => s.src && /[஀-௿]/.test(s.src))).toBe(true);
    expect(prose.glossary.length).toBeGreaterThan(8);
    expect(TA_GLOSSARY.every((g) => g.review === REVIEW_LABEL)).toBe(true);
    expect(d.prose.lang).toEqual({ source: 'ta', render: 'en' });
    // the same claim set and the same checks as the English dictation
    expect(check(d.equations, 'units.dimensions')!.verdict).toBe('verified');
    expect(check(d.equations, 'fbd.vector-sum')!.verdict).toBe('verified');
    expect(check(d.graph, 'graph.slope=a')!.verdict).toBe('verified');
    expect(check(d.prose, 'prose.lift-vs-claims')!.verdict).toBe('consistent');
    const back = cmd(e, S.tamilReadBack);
    expect(back.ok).toBe(true);
    expect(back.lang).toBe('ta-IN');
    expect(back.say).toMatch(/உராய்வு விசை சாய்வில் மேல்நோக்கி/);
    expect(back.say).toMatch(/முடுக்கம் g அடைப்பு திற sin theta கழித்தல் mu cos theta அடைப்பு மூடு க்கு சமம்/);
  });
});

describe('Physics in scribe / assessment mode', () => {
  for (const mode of ['scribe', 'assessment'] as const) {
    it(`${mode}: the conflict variant shows no conflict and no content checks; the FBD still follows the student`, () => {
      const e = fresh(mode);
      const r = e.handle(S.conflict);
      expect(r.kind).toBe('dictation');
      expect(r.say).not.toMatch(/friction/i);
      expect(r.say).toMatch(new RegExp(`Notation checks only in ${mode} mode`));
      const d = doc(e);
      for (const n of e.store.all()) {
        expect(n.validation.checks.every((c) => c.verdict !== 'conflict' && c.verdict !== 'verified' && c.verdict !== 'consistent')).toBe(true);
        expect(n.source.utterances.length).toBeGreaterThan(0); // 100% grounding
      }
      expect(check(d.equations, 'notation.wellformed')!.detail).toMatch(new RegExp(`Content checks are off in ${mode} mode`));
      expect((d.fbd.payload as FbdScene).arrows.find((a) => a.kind === 'friction')!.dir).toBe('down-slope');
      expect(e.reviewQueue()).toHaveLength(0);
    });
    it(`${mode}: oral defence, checking and Tamil read-back are refused with policy_forbidden`, () => {
      const e = fresh(mode);
      e.handle(S.correct);
      const o = cmd(e, S.oral);
      expect(o.ok).toBe(false);
      expect(o.code).toBe('policy_forbidden');
      expect(o.say).toBe(`Oral defence is not available in ${mode} mode.`);
      expect(e.store.all().some((n) => n.type === TYPES.oral)).toBe(false);
      expect(cmd(e, 'check my answer').code).toBe('policy_forbidden');
      expect(cmd(e, S.tamilReadBack).code).toBe('policy_forbidden');
    });
    it(`${mode}: the cascade still works as a student edit, but the stale flag (a content hint) is hidden`, () => {
      const e = fresh(mode);
      e.handle(S.correct);
      const r = cmd(e, S.addForce);
      expect(r.ok).toBe(true);
      expect((doc(e).fbd.payload as FbdScene).arrows).toHaveLength(4);
      expect(r.say).not.toMatch(/doesn't include/);
      expect(doc(e).equations.validation.status).toBe('unchecked');
    });
    it(`${mode}: Tamil words are kept as typed (translation is off)`, () => {
      const e = fresh(mode);
      e.handle(S.tamil);
      const prose = doc(e).prose.payload as ProsePayload;
      expect(prose.sentences.every((s) => s.text === s.src)).toBe(true);
      expect(prose.sentences[0].notes?.[0]).toMatch(/translation is off/);
    });
  }
  it('an oral question left open is not answered by dictation once in scribe mode', () => {
    const e = fresh();
    e.handle(S.correct);
    cmd(e, S.oral);
    e.setMode('scribe');
    e.handle('This sentence is ordinary dictation.');
    const oral = e.store.all().find((n) => n.type === TYPES.oral)!;
    expect((oral.payload as OralPayload).answer).toBeUndefined();
    expect((doc(e).prose.payload as ProsePayload).sentences).toHaveLength(7);
  });
});

describe('physics: never lose words', () => {
  it('a sentence with no claim is kept as typed, amber, and queued', () => {
    const e = fresh();
    e.handle(S.correct);
    e.handle('I think this is right.');
    const d = doc(e);
    const s7 = (d.prose.payload as ProsePayload).sentences[6];
    expect(s7.text).toBe('I think this is right');
    expect(s7.unread).toBe(true);
    expect(d.prose.amber).toBe(true);
    expect(e.reviewQueue()).toContain(e.store.get(d.prose.id));
    expect(stateOf(d).equations.lines).toHaveLength(3);
  });
});

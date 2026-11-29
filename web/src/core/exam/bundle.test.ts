// M9 answer script bundle and AIR export: contents, and tampering with every field.
import { SubjectModule, Engine } from '../engine';
import { sha256 } from '../air/sha256';
import { canonical } from '../air/canonical';
import { makeNode } from '../air/store';
import { Mode } from '../air/types';
import { MATHS_SCRIPT } from '../../demos/maths';
import { mathsModule } from '../../demos/mathsModule';
import { physicsModule } from '../../demos/physicsModule';
import { PHYSICS_SCRIPT } from '../../demos/physics';
import { musicModule } from '../../demos/musicModule';
import { codeModule } from '../../demos/codeModule';
import { writingModule } from '../../demos/writingModule';
import { WRITING_SCRIPT } from '../../demos/writing';
import { AirExport, AnswerBundle, ExamSession, buildBundle, exportAir, replayOps, sessionLogFault, summarise, transformationReport, verifyAir, verifyBundle } from './index';

const modules: Record<string, SubjectModule> = { maths: mathsModule, physics: physicsModule, music: musicModule, code: codeModule, writing: writingModule };
const EX = 'Ms Rao';
const J = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

function sitting(signed = true) {
  let t = 0;
  const clock = { mono: () => t, wall: () => 1_800_000_000_000 + t };
  const s = new ExamSession(
    { title: 'Paper', examiningBody: 'School', mode: 'scribe', baseMinutes: 60, questions: [{ text: 'One', marks: 3, module: 'maths' }, { text: 'Two', module: 'writing' }, { text: 'Three', module: 'music' }] },
    { modules, clock },
  );
  s.handle('too early');
  for (const q of s.questions()) s.approveQuestion(q.question.id, EX);
  s.start(EX);
  const cmd = (x: string) => {
    t += 1000;
    return s.handle(x, { asCommand: true });
  };
  s.handle(MATHS_SCRIPT.ambiguous);
  expect(s.handle('the second').kind).toBe('answer');
  cmd('change the denominator to x plus one');
  cmd('undo');
  s.handle('y equals x squared');
  cmd('delete equation 2');
  cmd('undo');
  cmd('redo');
  cmd('undo');
  cmd('next question');
  s.handle('It began in the 1970s, no wait, in the late 1960s. Many farmers earned more.', { layer: 'L2', source: 'mic' });
  s.recordIntegrity('focus_lost', 'hidden');
  s.pause('alarm', EX);
  s.handle('said while paused');
  s.resume(EX);
  t += 80 * 60000;
  s.handle('said too late');
  s.addExtraTime(5, 'Power cut', EX);
  cmd('submit');
  cmd('confirm submit');
  if (signed) expect(s.signOff(EX).problems).toEqual([]);
  return s;
}
const signed = sitting();
const bundle = signed.bundle();

/** Recompute the outer hash, as a forger would. */
function rehash(b: AnswerBundle): AnswerBundle {
  const { verificationHash: _v, ...body } = b;
  return { ...b, verificationHash: sha256(canonical(body)) };
}

describe('bundle contents', () => {
  it('verifies, as an object, as JSON text, and after signing or not', () => {
    expect(verifyBundle(bundle)).toEqual({ ok: true, problems: [] });
    expect(verifyBundle(JSON.stringify(bundle))).toEqual({ ok: true, problems: [] });
    expect(verifyBundle(JSON.stringify(bundle, null, 2)).ok).toBe(true);
    const unsigned = sitting(false).bundle();
    expect(unsigned.status).toBe('submitted, not signed off');
    expect(verifyBundle(unsigned)).toEqual({ ok: true, problems: [] });
    expect(bundle.status).toBe('signed off');
  });
  it('is deterministic and frozen away from the session', () => {
    expect(canonical(signed.bundle())).toBe(canonical(bundle));
    (signed.bundle().questions[0].answer[0] as { role?: string }).role = 'x';
    expect(signed.verify()).toEqual([]);
  });
  it('verifying changes nothing in its input', () => {
    const b = J(bundle);
    verifyBundle(b);
    expect(b).toEqual(J(bundle));
  });
  it('the transcript is Layer A, verbatim', () => {
    const q = bundle.questions[0];
    expect(q.transcript.map((e) => [e.kind, e.text])).toEqual([
      ['dictation', MATHS_SCRIPT.ambiguous], ['answer', 'the second'], ['command', 'change the denominator to x plus one'], ['command', 'undo'],
      ['dictation', 'y equals x squared'], ['command', 'delete equation 2'], ['command', 'undo'], ['command', 'redo'], ['command', 'undo'],
    ]);
    expect(bundle.questions[1].transcript[0]).toMatchObject({ layer: 'L2', source: 'mic', text: 'It began in the 1970s, no wait, in the late 1960s. Many farmers earned more.' });
    for (const e of q.transcript) expect(e.hash).toMatch(/^[0-9a-f]{64}$/);
  });
  it('the report has every op, with class, time, actor, label and before/after', () => {
    for (const q of bundle.questions) expect(q.report.map((r) => r.op)).toEqual(q.ops.map((o) => o.seq));
    for (const r of bundle.questions[0].report) {
      expect(['T0', 'T1']).toContain(r.class);
      expect(r.time).toMatch(/^\d{4}-\d\d-\d\dT/);
      expect(r.actor && r.label && r.before && r.after).toBeTruthy();
    }
  });
  it('links the clarification answer that justified a change', () => {
    const r = bundle.questions[0].report;
    const clarified = r.filter((x) => x.clarification);
    expect(clarified.map((x) => x.kind)).toEqual(['replace_subtree', 'set_attr']);
    expect(clarified[0]).toMatchObject({ clarification: { seq: 2, text: 'the second' }, object: 'equation 1' });
    expect(clarified[0].label).toMatch(/^clarified: /);
    expect(clarified[0].before).toMatch(/^open question: .+ \/ .+/);
    expect(clarified[0].after).toMatch(/x/);
  });
  it('says what was undone, what is an undo, and what stands', () => {
    const byGroup = new Map(bundle.questions[0].report.map((r) => [r.group, r]));
    expect([...byGroup.values()].map((r) => [r.group, r.status, r.undoneBy ?? r.ofGroup ?? null])).toEqual([
      [1, 'stands', null], // dictation
      [2, 'stands', null], // clarified
      [3, 'undone', 4], // change the denominator
      [4, 'is an undo', 3],
      [5, 'stands', null], // y equals x squared
      [6, 'undone', 9], // delete, undone, redone, undone
      [7, 'is an undo', 6],
      [8, 'is a redo', 6],
      [9, 'is an undo', 6],
    ]);
  });
  it('a label that merely looks like an undo is not one', () => {
    const e = new Engine();
    e.setSubject(mathsModule);
    e.handle('y equals x');
    const n = e.store.all()[0];
    e.store.apply([{ kind: 'replace_subtree', target: n.id, after: { kind: 'equation' }, transform: 'T0', actor: 'student', label: 'undo insert' }], 'x');
    expect(transformationReport(e.store.ops(), e.store.ledger.all()).map((r) => r.status)).toEqual(['stands', 'stands']);
  });
  it('holds no verdicts and no feedback', () => {
    for (const q of bundle.questions) {
      for (const n of q.answer) expect(n).not.toHaveProperty('validation');
      expect(JSON.stringify(q.ops)).not.toMatch(/"checks":\[[^\]]/);
      expect(JSON.stringify(q.report)).not.toMatch(/checker|Verified|"verdict"/);
    }
  });
  it('late and early words are listed apart from every answer', () => {
    expect(bundle.examiner.lateAttempts.map((a) => [a.text, a.state])).toEqual([['said while paused', 'paused'], ['said too late', 'time_up']]);
    expect(bundle.examiner.earlyAttempts.map((a) => a.text)).toEqual(['too early']);
    expect(JSON.stringify(bundle.questions)).not.toMatch(/said while|said too|too early/);
  });
  it('the examiner summary: times, extra time, integrity, unanswered', () => {
    expect(bundle.examiner).toMatchObject({ unanswered: ['3'], extraTime: [{ minutes: 5, reason: 'Power cut', by: EX }], pauses: 1, signedOffBy: EX, withheld: [] });
    expect(bundle.examiner.integrity.map((i) => i.kind)).toContain('focus_lost');
    expect(bundle.paper.compensatoryRule).toMatch(/20 minutes for every hour/);
  });
  it('is honest about what the hashes prove', () => {
    expect(bundle.notice).toMatch(/do not show that the records are complete/);
    expect(bundle.notice).toMatch(/rebuilt every record and every hash would also pass/);
    expect(bundle.notice).toMatch(/not signed/);
    expect(bundle.notice).not.toMatch(/tamper-?proof|guarantee/i);
  });
  it('is not available before submission', () => {
    const s = new ExamSession({ title: 'P', examiningBody: '', mode: 'scribe', baseMinutes: 1, questions: [{ text: 'x', module: 'maths' }] }, { modules });
    expect(() => s.bundle()).toThrow(/cannot export/);
  });
  it('withheld objects are left out, counted, and their words stay in the transcript', () => {
    const b = buildBundle({
      session: sitting(false).log.all(), generatedAt: 0,
      questions: bundle.questions.map((q, i) => ({ id: q.id, transcript: q.transcript, ops: q.ops, withheld: i === 0 ? [q.answer[0].id] : [] })),
    });
    expect(b.questions[0].answer).toHaveLength(bundle.questions[0].answer.length - 1);
    expect(b.questions[0].withheld).toMatchObject({ count: 1 });
    expect(b.questions[0].withheld.note).toMatch(/1 object was left out.*words themselves are in the transcript/);
    expect(b.examiner.withheld).toEqual([{ id: b.questions[0].id, number: '1', count: 1 }]);
    expect(b.questions[0].transcript).toEqual(bundle.questions[0].transcript);
  });
  it('a really withheld object: counted at sign-off and not in the answer', () => {
    const s = sitting(false);
    const { store } = s.engine(s.questions()[0].question.id);
    const n = makeNode({ type: 'math.equation', payload: { kind: 'equation' }, spoken_names: ['equation 9'] }, store);
    (store as unknown as { nodes: Map<string, unknown> }).nodes.set(n.id, n);
    expect(s.withheld()).toEqual([{ id: 'q1', number: '1', count: 1 }]);
    const r = s.signOff(EX);
    expect(r.withheld).toEqual([{ id: 'q1', number: '1', count: 1 }]);
    expect(r.ok).toBe(false); // no op made it
    expect(JSON.stringify(s.bundle().questions[0].answer)).not.toContain(n.id);
  });
});

describe('bundle tampering', () => {
  // one scalar for every kind of field anywhere in the file (array positions and repeats are the same kind)
  const leaves: (string | number)[][] = [];
  const seen = new Set<string>();
  const walk = (x: unknown, path: (string | number)[]) => {
    if (x !== null && typeof x === 'object') for (const [k, v] of Object.entries(x)) walk(v, [...path, Array.isArray(x) ? Number(k) : k]);
    else {
      const kind = path.map((k) => (typeof k === 'number' ? '#' : k)).join('.').replace(/^(.*\.(?:payload|after|before)\b).*(?=\.)/, '$1');
      if (!seen.has(kind)) {
        seen.add(kind);
        leaves.push(path);
      }
    }
  };
  walk(bundle, []);
  const at = (x: unknown, path: (string | number)[]) => path.reduce((o, k) => (o as Record<string | number, unknown>)[k], x);
  const change = (path: (string | number)[]) => {
    const b = J(bundle);
    const parent = at(b, path.slice(0, -1)) as Record<string | number, unknown>;
    const k = path[path.length - 1];
    const v = parent[k];
    parent[k] = typeof v === 'number' ? v + 1 : typeof v === 'boolean' ? !v : typeof v === 'string' ? (/^[0-9a-f]{64}$/.test(v) ? sha256(v) : `${v}x`) : 'x';
    return b;
  };
  it('changing any single value is detected', () => {
    expect(leaves.length).toBeGreaterThan(150);
    const missed = leaves.filter((p) => verifyBundle(change(p)).ok);
    expect(missed.map((p) => p.join('.'))).toEqual([]);
  }, 120_000);
  it('changing any single value AND the verification hash is still detected, except the export time', () => {
    const missed = leaves.filter((p) => p[0] !== 'verificationHash' && verifyBundle(rehash(change(p))).ok);
    expect(missed.map((p) => p.join('.'))).toEqual([]); // the export time fails here only because "…Zx" is not a time
  }, 120_000);
  it('removing any record is detected, even with the hash recomputed', () => {
    for (const get of [(b: AnswerBundle) => b.questions, (b: AnswerBundle) => b.questions[0].transcript, (b: AnswerBundle) => b.questions[0].ops, (b: AnswerBundle) => b.questions[0].report, (b: AnswerBundle) => b.questions[0].answer, (b: AnswerBundle) => b.session, (b: AnswerBundle) => b.examiner.lateAttempts, (b: AnswerBundle) => b.manifest.questions] as ((b: AnswerBundle) => unknown[])[]) {
      const n = get(bundle).length;
      for (let i = 0; i < n; i++) {
        const b = J(bundle);
        get(b).splice(i, 1);
        expect(verifyBundle(rehash(b)).ok, `${get} ${i}`).toBe(false);
      }
    }
  }, 120_000);
  it('adding a field anywhere is detected, even with the hash recomputed', () => {
    for (const path of [[], ['paper'], ['examiner'], ['manifest'], ['session', 0], ['session', 0, 'data'], ['questions', 0], ['questions', 0, 'transcript', 0], ['questions', 0, 'ops', 0], ['questions', 0, 'report', 0], ['questions', 0, 'answer', 0], ['questions', 0, 'withheld']]) {
      const b = J(bundle);
      (at(b, path) as Record<string, unknown>).note = 'added';
      expect(verifyBundle(rehash(b)).ok, path.join('.')).toBe(false);
    }
  });
  it('names what is wrong', () => {
    const problems = (f: (b: AnswerBundle) => void) => {
      const b = J(bundle);
      f(b);
      return verifyBundle(rehash(b)).problems.join('\n');
    };
    expect(problems((b) => ((b.questions[0].transcript[4] as { text: string }).text = 'y equals x cubed'))).toMatch(/Question 1: the Layer A transcript does not verify: entry 5 was altered/);
    expect(problems((b) => ((b.questions[1].ops[0] as { label?: string }).label = 'forged'))).toMatch(/Question 2: the op log does not verify: op 1 was altered/);
    expect(problems((b) => (b.questions[0].report[2].status = 'undone'))).toMatch(/questions\[0\]\.report\[2\]\.status is not what the records produce/);
    expect(problems((b) => ((b.questions[0].answer[0] as { role?: string }).role = 'x'))).toMatch(/questions\[0\]\.answer\[0\]\.role/);
    expect(problems((b) => (b.paper.title = 'Other'))).toMatch(/paper\.title/);
    expect(problems((b) => b.questions[0].transcript.pop())).toMatch(/Layer A transcript is not the one recorded at submission/);
    expect(problems((b) => (b.examiner.lateAttempts = []))).toMatch(/lateAttempts/);
    expect(problems((b) => ((b.session[3] as { ts: number }).ts = 1))).toMatch(/session log does not verify: entry 4 was altered/);
    expect(problems((b) => (b.notice = 'This file is guaranteed.'))).toMatch(/notice/);
    expect(problems((b) => b.questions[0].withheld.ids.push('n_ghost'))).toMatch(/withheld object n_ghost is not in the op log/);
    expect(problems((b) => b.questions[0].withheld.ids.push(b.questions[0].answer[0].id))).toMatch(/withheld/);
    const b = J(bundle);
    b.questions[0].number = '9';
    expect(verifyBundle(b).problems).toContain('The verification hash does not match the file.');
  });
  it('a whole question’s records swapped for another sitting’s is detected', () => {
    const other = sitting().bundle();
    const b = J(bundle);
    b.questions[0].transcript = other.questions[0].transcript;
    b.questions[0].ops = other.questions[0].ops;
    expect(verifyBundle(rehash(b)).ok).toBe(false);
  });
  it('a rebuilt session log must still tell a legal story', () => {
    /** Re-chain the log after editing it: the strongest forgery the hashes cannot see. */
    const forge = (edit: (es: { kind: string; actor: string; data: Record<string, unknown> }[]) => unknown[]) => {
      let prev = '0'.repeat(64);
      const session = (edit(J(bundle.session) as never) as never as Record<string, unknown>[]).map((e, i) => {
        const { hash: _h, ...rest } = { ...e, seq: i + 1, prevHash: prev } as Record<string, unknown>;
        prev = sha256(canonical(rest));
        return { ...rest, hash: prev };
      });
      expect(sessionLogFault(session as never)).toBeUndefined();
      const parts = { session: session as never, generatedAt: Date.parse(bundle.generatedAt), questions: bundle.questions.map((q) => ({ id: q.id, transcript: q.transcript, ops: q.ops, withheld: q.withheld.ids })) };
      return verifyBundle(buildBundle(parts)).problems.join('\n');
    };
    expect(forge((es) => es)).toBe('');
    expect(forge((es) => es.map((e) => (e.kind === 'submit' ? { ...e, actor: 'system' } : e)))).toMatch(/"submit" was recorded for the system, not the candidate/);
    expect(forge((es) => es.filter((e) => e.kind !== 'question_approved'))).toMatch(/not the question that was approved/);
    expect(forge((es) => es.filter((e) => e.kind !== 'resume'))).toMatch(/cannot follow \(paused\)/);
    expect(forge((es) => es.map((e) => (e.kind === 'start' ? { ...e, data: { ...e.data, paper: { ...(e.data.paper as object), questions: (e.data.paper as { questions: object[] }).questions.map((q) => ({ ...q, text: 'easier' })) } } } : e)))).toMatch(/not the question that was approved/);
    expect(forge((es) => [...es, es.find((e) => e.kind === 'submit')!])).toMatch(/exactly one submission/);
    // this one passes, and the notice says so: a client that rebuilds everything is not caught by hashes
    expect(forge((es) => es.filter((e) => e.kind !== 'late_attempt'))).toBe('');
  });
  it('garbage is refused, not thrown on', () => {
    for (const x of [undefined, null, 0, '', '{', '{}', '[]', 'null', {}, { format: 'scribe-answer-bundle@1' }, { format: 'scribe-answer-bundle@1', questions: 1, session: [] }, { ...J(bundle), questions: [null] }, { ...J(bundle), session: [null] }, { ...J(bundle), session: [] }]) {
      const r = verifyBundle(x);
      expect(r.ok).toBe(false);
      expect(r.problems.length).toBeGreaterThan(0);
    }
  });
});

describe('AIR JSON export', () => {
  const inputs: Record<string, string[]> = {
    maths: [MATHS_SCRIPT.correct],
    physics: [PHYSICS_SCRIPT.correct],
    music: ['Sarali varisai one in Mayamalavagowla, Adi tala. Sa Ri Ga Ma Pa Da Ni Sa.'],
    code: ['Binary search. Set low to 0.'],
    writing: [WRITING_SCRIPT.dictation],
  };
  const build = (mode: Mode, id: string) => {
    const e = new Engine();
    e.setSubject(modules[id]);
    e.setMode(mode);
    for (const t of inputs[id]) e.handle(t);
    e.handle('undo', { asCommand: true });
    e.handle('redo', { asCommand: true });
    return e;
  };
  for (const mode of ['practice', 'scribe', 'assessment'] as Mode[])
    for (const id of Object.keys(inputs))
      it(`${mode}, ${id}: round trip verifies`, () => {
        const x = exportAir(build(mode, id).store);
        expect(x.nodes.length).toBeGreaterThan(0);
        expect(x.mode).toBe(mode);
        expect(verifyAir(x)).toEqual({ ok: true, problems: [] });
        expect(verifyAir(JSON.stringify(x, null, 1))).toEqual({ ok: true, problems: [] });
      });
  it('practice polish, mode switch, reset and an empty store all verify', () => {
    const e = build('practice', 'writing');
    e.handle('polish my answer', { asCommand: true });
    expect(verifyAir(exportAir(e.store)).problems).toEqual([]);
    e.setMode('scribe');
    const x = exportAir(e.store);
    expect(verifyAir(x).problems).toEqual([]);
    e.store.reset();
    expect(verifyAir(exportAir(e.store)).problems).toEqual([]);
    expect(verifyAir(exportAir(new Engine().store)).problems).toEqual([]);
  });
  it('objects withheld by a mode switch are left out and named', () => {
    const e = build('practice', 'maths');
    const n = makeNode({ type: 'math.equation', payload: { kind: 'equation', expr: { k: 'sym', name: 'q' } }, spoken_names: ['equation 9'] }, e.store);
    e.store.apply([{ kind: 'insert', target: n.id, node: n, transform: 'T3', actor: 'student' }], 'x');
    e.setMode('scribe');
    const x = exportAir(e.store);
    expect(x.withheld).toContain(n.id);
    expect(x.nodes.map((y) => y.id)).not.toContain(n.id);
    expect(verifyAir(x).problems).toEqual([]);
  });
  it('carries no verdicts on its nodes, and no checks in exam mode', () => {
    for (const mode of ['practice', 'scribe'] as Mode[]) for (const n of exportAir(build(mode, 'physics').store).nodes) expect(n).not.toHaveProperty('validation');
  });
  it('tampering with any value is detected, even with the hash recomputed', () => {
    const x = exportAir(build('scribe', 'maths').store);
    const fix = (y: AirExport) => {
      const { hash: _h, ...body } = y;
      return { ...y, hash: sha256(canonical(body)) };
    };
    const tries: ((y: AirExport) => void)[] = [
      (y) => ((y.ledger[0] as { text: string }).text += '!'),
      (y) => ((y.ledger[0] as { layer: string }).layer = 'L3'),
      (y) => y.ledger.pop(),
      (y) => ((y.ops[0] as { actor: string }).actor = 'system!'),
      (y) => y.ops.pop(),
      (y) => ((y.nodes[0] as { role?: string }).role = 'forged'),
      (y) => y.nodes.pop(),
      (y) => y.withheld.push('n_ghost'),
      (y) => (y.heads.ops.head = '0'.repeat(64)),
      (y) => (y.heads.ledger.count += 1),
      (y) => ((y as { mode: string }).mode = 'free'),
      (y) => ((y as unknown as Record<string, unknown>).extra = 1),
    ];
    for (const f of tries) {
      const y = J(x);
      f(y);
      expect(verifyAir(y).ok, String(f)).toBe(false);
      expect(verifyAir(fix(y)).ok, String(f)).toBe(false);
    }
    const y = J(x);
    y.notice = 'Guaranteed.';
    expect(verifyAir(y).ok).toBe(false);
    expect(verifyAir(fix(y)).ok).toBe(false);
  });
  it('garbage is refused', () => {
    for (const x of [null, '', '{', {}, { format: 'scribe-air@1' }, { format: 'scribe-air@1', ops: [null], ledger: [], heads: {} }]) expect(verifyAir(x).ok).toBe(false);
  });
});

it('replay refuses a log that makes no sense, and summaries never throw', () => {
  expect(() => replayOps([{ kind: 'delete', target: 'x', seq: 1 } as never])).toThrow();
  for (const x of [undefined, null, 1, 'a', [], {}, { expr: { k: 'nope' } }, { expr: 1 }, { sentences: [null] }, { pending: { readings: 3 } }, { pending: { readings: [null] } }, { lhs: {}, rhs: {} }]) expect(typeof summarise(x)).toBe('string');
  expect(summarise('x'.repeat(1000))).toMatch(/shortened; the full content is in the op record/);
});

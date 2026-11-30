// @vitest-environment node
// Against a REAL running server. Opt-in: skipped unless both are set.
//   SCRIBE_E2E_URL=http://127.0.0.1:8765 SCRIBE_E2E_SECRET=<its SCRIBE_EXAMINER_SECRET> npx vitest run src/core/exam/signed/e2e
// Use a throwaway server: temporary SCRIBE_DB_PATH and SCRIBE_SIGNING_KEY_FILE, and a secret used for nothing else.
import { CODE_SCRIPT } from '../../../demos/code';
import { MATHS_SCRIPT } from '../../../demos/maths';
import { MUSIC_SCRIPT } from '../../../demos/music';
import { PHYSICS_SCRIPT } from '../../../demos/physics';
import { WRITING_SCRIPT } from '../../../demos/writing';
import { EXAM_MODULES, samplePaper } from '../../../ui/exam/paper';
import { ExamMode } from '../types';
import { ScribeServer } from './server';
import { SignedSitting } from './sitting';
import { WITHHELD_UNKNOWN } from './verify';

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const BASE = env.SCRIBE_E2E_URL;
const SECRET = env.SCRIBE_E2E_SECRET;
const BY = 'Ms Rao';

/** [text, as a command?]: dictation, an edit, undo, redo, a deletion and its undo. Some are refused by the exam mode, as they should be. */
const SCRIPTS: Record<string, [string, boolean?][]> = {
  maths: [
    [MATHS_SCRIPT.correct], ['read step 2', true], ['  SCRIBE,undo '], ['\tScribe: redo. \n'],
    [MATHS_SCRIPT.ambiguous], [' Scribe, first '], ['  Scribe, change the denominator to x plus one '], ['delete it', true], ['undo', true], ['undo', true],
    ['x வர்க்கம் கூட்டல் ஒன்று 😀'], ['delete everything', true], ['yes'], ['undo', true],
  ],
  physics: [
    [PHYSICS_SCRIPT.conflict], [PHYSICS_SCRIPT.resolve], [PHYSICS_SCRIPT.addForce, true], [PHYSICS_SCRIPT.fixEquation], [PHYSICS_SCRIPT.angle, true], ['undo', true],
    ['redo', true], ['undo the last two', true], [PHYSICS_SCRIPT.tamil], ['delete everything', true], ['yes'], ['undo', true],
  ],
  code: [
    [CODE_SCRIPT.natural], [CODE_SCRIPT.studentTest], [CODE_SCRIPT.fixLoop, true], ['undo', true], ['redo', true], ['change line 9 to set low to mid plus two', true],
    ['delete line 5', true], ['undo the last two', true], [CODE_SCRIPT.unreadable], ['delete everything', true], ['yes'], ['undo', true],
  ],
  writing: [
    [WRITING_SCRIPT.dictation], [WRITING_SCRIPT.ambiguous], ['  SCRIBE,change many farmers to சில 😀 farmers '], ['undo', true], ['change many farmers to some farmers', true], ['undo', true], ['redo', true], ['delete sentence 2', true], ['undo', true],
    ['make it a 150-word exam answer', true], ['delete everything', true], ['yes'], ['undo', true],
  ],
  music: [
    [MUSIC_SCRIPT.correct], [MUSIC_SCRIPT.anya, true], ['undo', true], [MUSIC_SCRIPT.fSharp, true], [MUSIC_SCRIPT.keep, true], ['undo the last two', true], ['redo', true],
    [MUSIC_SCRIPT.short], ['delete everything', true], ['yes'], ['undo', true],
  ],
};

async function until(ok: () => boolean, ms = 30000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
}

describe.skipIf(!BASE || !SECRET)('a real server (opt-in)', () => {
  it.each(['scribe', 'assessment'] as ExamMode[])('%s mode: five subjects, edits, undo, submission, sign-off, and the signed record equals the local copy', async (mode) => {
    const p = await new ScribeServer({ base: BASE! }).probe();
    if (!p.ok) throw new Error(p.message);
    const x = await SignedSitting.create({ server: new ScribeServer({ base: BASE!, pinnedKey: p.key.publicKey }), paper: { ...samplePaper(), mode }, modules: EXAM_MODULES, candidate: 'cand-e2e', secret: SECRET! });
    const s = x.session;
    await x.editPaper({ title: 'End to end', baseMinutes: 30, compensatoryMinutes: null }, BY);
    await x.addQuestion({ text: 'An extra question.', module: 'maths', marks: 1 }, BY);
    await x.editQuestion('q6', { text: 'An edited question.' }, BY);
    await x.removeQuestion('q6', BY);
    await expect(x.start(BY)).rejects.toThrow(/approved/);
    for (const q of s.paper().questions) await x.approveQuestion(q.id, BY);
    await x.admitCandidate(SECRET!);
    s.handle('  Scribe, too early ');
    await until(() => !x.status().questions.some((m) => m.lateWaiting.length));
    await x.start(BY);
    x.dropExaminer();
    await expect(x.pause('no', BY)).rejects.toThrow(/secret/);
    x.recordIntegrity('focus_lost', 'the window lost focus');

    const log: string[] = [];
    for (const q of s.paper().questions) {
      s.goTo(q.number);
      for (const [text, asCommand] of SCRIPTS[q.module]) {
        const r = await x.handle(text, { asCommand });
        log.push(`${q.module} | ${text.slice(0, 40)} | ${r.ok ? 'ok' : `REFUSED HERE (${r.code ?? ''})`} | ${r.say.slice(0, 70)}`);
      }
      await until(() => !x.status().questions.some((m) => m.sending));
      const st = x.status().questions.find((m) => m.id === q.id)!;
      const ops = s.engine().store.ops();
      const groups = new Map<number, number>();
      for (const o of ops) groups.set(o.group, (groups.get(o.group) ?? 0) + 1);
      log.push(`    -> ${q.module}: ${s.engine().store.ledger.all().length} words, ${ops.length} ops, largest group ${Math.max(...groups.values())}; ${st.outOfStep ?? 'in step'}`);
    }
    // Layer A is what was sent, to the character: the record check below compares the server's copy with it
    for (const q of s.paper().questions) expect(s.engine(q.id).store.ledger.all().map((e) => e.text)).toEqual(SCRIPTS[q.module].map(([t]) => t));
    const cited = s.engine(s.paper().questions.find((q) => q.module === 'maths')!.id).store;
    expect(cited.ops().some((o) => o.attr === 'source' && JSON.stringify(o.after).includes(`"span":[0,${'  Scribe, change the denominator to x plus one '.length}]`))).toBe(true);
    if (env.SCRIBE_E2E_LOG) console.log(log.join('\n'));
    expect(x.status().questions.filter((q) => q.outOfStep).map((q) => `${q.number}: ${q.outOfStep}`)).toEqual([]);
    for (const q of s.paper().questions) expect(s.engine(q.id).store.ops().some((o) => o.label?.startsWith('undo ')), q.module).toBe(true);

    // pause and resume by the examiner, who must show the secret again; words meanwhile go to the late record
    await x.unlockConsole(SECRET!);
    await x.pause('fire drill', BY);
    await x.handle('  SCRIBE,undo ');
    await until(() => !x.status().questions.some((m) => m.lateWaiting.length));
    await x.resume(BY);
    await x.addExtraTime(5, 'fire drill', BY);
    x.dropExaminer();

    expect((await x.handle('submit', { asCommand: true })).say).toMatch(/You are about to hand in 5 questions/);
    expect((await x.handle('cancel', { asCommand: true })).say).toMatch(/cancelled/i);
    await x.handle('submit', { asCommand: true });
    expect((await x.handle('confirm submit', { asCommand: true })).say).toMatch(/submitted/);
    await x.unlockConsole(SECRET!);
    const off = await x.signOff(BY);
    expect(off.problems).toEqual([]);
    expect(off.local).toMatchObject({ ok: true, problems: [] });
    const c = x.record!.check;
    expect(c.problems).toEqual([]);
    expect(c.differences).toEqual([]);
    expect(c).toMatchObject({ signature: 'valid', same: true, withheld: WITHHELD_UNKNOWN });
    expect(x.halted).toBeUndefined();
    // the secret is in nothing that can be saved
    expect(JSON.stringify([x, x.record, x.receipt, s.bundle(), x.status()])).not.toContain(SECRET!);
    x.dispose();
  }, 180_000);
});

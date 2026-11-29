// The scripted exam demo: a PRESENTER tool. It runs on its own ExamSession with a fake, fast clock
// that nothing else uses. It has no access to a real sitting and a real sitting has none to it:
// the real session is a different object, held by a different part of the page.

import { AnswerBundle, ExamClock, ExamSession, verifyBundle } from '../../core/exam';
import { MATHS_SCRIPT } from '../../demos/maths';
import { EXAM_MODULES, samplePaper } from './paper';

export const DEMO_BANNER = 'SCRIPTED DEMO SESSION. A fake clock that moves in jumps. Not a real sitting: nothing here is a candidate\'s work, and this session cannot touch or unlock a real one.';

/** A clock the script moves by hand. */
export class FastClock implements ExamClock {
  private t = 1000;
  private readonly wall0 = Date.UTC(2026, 10, 29, 9, 0, 0);
  mono = () => this.t;
  wall = () => this.wall0 + this.t;
  advanceMinutes(n: number) {
    this.t += n * 60000;
  }
}

export interface DemoCtx {
  clock: FastClock;
  bundle?: AnswerBundle;
}

export interface DemoStep {
  label: string;
  run(s: ExamSession, ctx: DemoCtx): string[];
}

const EXAMINER = 'Ms Rao (demo)';

export function newDemoSession(): { session: ExamSession; ctx: DemoCtx } {
  const clock = new FastClock();
  return { session: new ExamSession(samplePaper(), { modules: EXAM_MODULES, clock }), ctx: { clock } };
}

const cmd = (s: ExamSession, text: string) => s.handle(text, { asCommand: true, source: 'demo script' });

export const DEMO_STEPS: DemoStep[] = [
  {
    label: 'The examiner approves each question. Starting is refused until every one is approved.',
    run(s) {
      const lines: string[] = [];
      try {
        s.start(EXAMINER);
      } catch (e) {
        lines.push(`Examiner tries to start early: refused. ${(e as Error).message}`);
      }
      for (const { question } of s.questions()) s.approveQuestion(question.id, EXAMINER);
      lines.push(`All ${s.questions().length} questions approved. State: ${s.state.replace('_', ' ')}. ${s.timeLeftText()}`);
      return lines;
    },
  },
  {
    label: 'The examiner starts the exam. The candidate view now shows question 1.',
    run(s) {
      s.start(EXAMINER);
      return [`Started. ${s.questionText()}`];
    },
  },
  {
    label: 'The candidate dictates question 1. SCRIBE writes down what was said and checks nothing.',
    run(s) {
      const r = s.handle(MATHS_SCRIPT.correct, { source: 'demo script' });
      return [`Candidate dictates the working. SCRIBE: ${r.say}`];
    },
  },
  {
    label: 'The candidate asks "check my answer". Refused: there is no feedback in an exam.',
    run(s) {
      const r = cmd(s, 'check my answer');
      return [`Candidate: "check my answer". SCRIBE (${r.code ?? 'ok'}): ${r.say}`];
    },
  },
  {
    label: 'The candidate asks to switch to practice mode. Refused: only the examiner can change anything about the sitting.',
    run(s) {
      const r = cmd(s, 'switch to practice mode');
      return [`Candidate: "switch to practice mode". SCRIBE (${r.code ?? 'ok'}): ${r.say}`];
    },
  },
  {
    label: 'Thirty minutes pass on the fast clock. The candidate asks how much time is left.',
    run(s, ctx) {
      ctx.clock.advanceMinutes(30);
      const r = cmd(s, 'how much time is left');
      return [`The fast clock moves 30 minutes. Candidate: "how much time is left". SCRIBE: ${r.say}`];
    },
  },
  {
    label: 'The examiner gives 10 minutes of extra time, with a reason.',
    run(s) {
      s.addExtraTime(10, 'Fire alarm test interrupted the room', EXAMINER);
      return [`Examiner adds 10 minutes (reason recorded). ${s.timeLeftText()}`];
    },
  },
  {
    label: 'Time runs out. Input closes. Nothing is submitted.',
    run(s, ctx) {
      const left = s.timing().remainingMs / 60000;
      ctx.clock.advanceMinutes(left - 9);
      s.tick();
      const warned = s.timeLeftText();
      ctx.clock.advanceMinutes(10);
      s.tick();
      return [`The fast clock runs to 9 minutes left (${warned}) and then past the end.`, `State: ${s.state.replace('_', ' ')}. ${s.timeLeftText()}`];
    },
  },
  {
    label: 'The candidate keeps typing. Refused, and kept as a late attempt that is not part of the answer.',
    run(s) {
      const r = s.handle('and then I would add plus c at the end', { source: 'demo script' });
      return [`Candidate types after time is up. SCRIBE (${r.code ?? 'ok'}): ${r.say}`];
    },
  },
  {
    label: 'The candidate asks to submit. Nothing is handed in yet: a confirmation is needed.',
    run(s) {
      const r = s.requestSubmit();
      return [`Candidate: "submit". SCRIBE: ${r.say}`];
    },
  },
  {
    label: 'The candidate confirms. Only now is the exam handed in.',
    run(s) {
      const r = s.confirmSubmit();
      return [`Candidate: "confirm submit". SCRIBE: ${r.say}`];
    },
  },
  {
    label: 'The examiner signs off. Every hash chain is checked first.',
    run(s) {
      const r = s.signOff(EXAMINER);
      return [r.ok ? 'Signed off. The session log, every Layer A ledger and every op log verified.' : `Sign-off refused: ${r.problems.join(' ')}`];
    },
  },
  {
    label: 'The examiner exports the bundle and verifies the file.',
    run(s, ctx) {
      ctx.bundle = s.bundle();
      const v = verifyBundle(JSON.parse(JSON.stringify(ctx.bundle)));
      return [`Bundle made: ${ctx.bundle.questions.length} questions, status "${ctx.bundle.status}".`, v.ok ? 'Verify a bundle file: the file verifies. (Hash-chained, not signed.)' : `The bundle does not verify: ${v.problems.join(' ')}`];
    },
  },
  {
    label: 'Someone changes one word of the candidate\'s transcript in a copy of the file. Verification names it.',
    run(s, ctx) {
      const b = JSON.parse(JSON.stringify(ctx.bundle ?? s.bundle())) as AnswerBundle;
      const q = b.questions.find((x) => x.transcript.length) ?? b.questions[0];
      if (q.transcript.length) (q.transcript[0] as { text: string }).text = q.transcript[0].text.replace(/x/, 'y');
      const v = verifyBundle(b);
      return [v.ok ? 'The tampered copy was NOT detected (this is a failure).' : `Tampered copy rejected. It says: ${v.problems.join(' ')}`];
    },
  },
];

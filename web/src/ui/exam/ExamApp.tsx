// The exam area: two roles in one browser (examiner console, candidate view), explicit hand-over between them,
// the integrity wiring, and the scripted demo. A REAL sitting lives in `holder` (kept by the page, so leaving and
// coming back finds it); the demo has its own session and its own fake clock and shares nothing with it.

import { useEffect, useReducer, useRef, useState } from 'react';
import { ExamSession, exportAir } from '../../core/exam';
import { jsonFile, saveFile } from '../exports/formats';
import { Announce, CandidateView, StateBadge } from './CandidateView';
import { DEMO_BANNER, DEMO_STEPS, DemoCtx, newDemoSession } from './examDemo';
import { ExaminerConsole } from './ExaminerConsole';
import { VerifyBundleFile } from './ExamDownloads';
import { watchBrowser } from './integrity';
import { EXAM_MODULES, samplePaper } from './paper';

export const SITTING = ['live', 'paused', 'time_up'];
export const isSitting = (state: string | undefined): boolean => !!state && SITTING.includes(state);

type Role = 'examiner' | 'candidate' | 'to-candidate' | 'to-examiner';

export function newRealSession(): ExamSession {
  return new ExamSession(samplePaper(), { modules: EXAM_MODULES });
}

function HandOver({ to, onDone, live }: { to: 'candidate' | 'examiner'; onDone: () => void; live: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <section className="handover" aria-labelledby="ho-h">
      <h2 id="ho-h" ref={ref} tabIndex={-1}>Hand-over: {to === 'candidate' ? 'examiner to candidate' : 'candidate to examiner'}</h2>
      <p>{to === 'candidate' ? 'The examiner console is closed. Give the device to the candidate. The candidate then opens their own view.' : 'The candidate view is closed. Give the device to the examiner. The examiner then opens the console.'}</p>
      {live && <p className="fine">The clock keeps running during a hand-over. The examiner can pause it first.</p>}
      <p className="fine">There is no login in this prototype: whoever holds the device can press the button below, so the hand-over is a step people take, not one the software can check.</p>
      <button type="button" className="primary" onClick={onDone}>{to === 'candidate' ? 'I am the candidate: open my view' : 'I am the examiner: open the console'}</button>
    </section>
  );
}

function Stage(props: { s: ExamSession; real: boolean; announce: Announce; lang: string; by: string; setBy: (n: string) => void; onNew: () => void; onBundleSaved: () => void; demoBar?: React.ReactNode }) {
  const { s, real, announce } = props;
  const [role, setRole] = useState<Role>('examiner');
  const [, force] = useReducer((x: number) => x + 1, 0);
  const state = s.state;
  const prevState = useRef(state);

  // announcements from the clock and the session: politely, once, never per second
  useEffect(() => s.subscribe((e) => {
    force();
    if (e.say) announce({ say: e.say, politeness: 'polite' });
  }), [s, announce]);
  // the clock: tick every second. It can end the writing time; it can never submit.
  useEffect(() => {
    const id = setInterval(() => {
      s.tick();
      force();
    }, 1000);
    return () => clearInterval(id);
  }, [s]);
  // integrity events, for a real sitting only, from the start until it is handed in
  const sitting = isSitting(state);
  useEffect(() => {
    if (!real || !sitting) return;
    return watchBrowser((kind, detail) => s.recordIntegrity(kind, detail));
  }, [s, real, sitting]);
  useEffect(() => {
    prevState.current = state;
  }, [state]);

  const live = sitting;
  const to = (r: Role) => setRole(r);
  return (
    <div className="stage">
      {props.demoBar}
      {role === 'to-candidate' && <HandOver to="candidate" live={live} onDone={() => to('candidate')} />}
      {role === 'to-examiner' && <HandOver to="examiner" live={live} onDone={() => to('examiner')} />}
      {role === 'examiner' && <ExaminerConsole s={s} by={props.by} setBy={props.setBy} announce={announce} real={real} onNew={props.onNew} onBundleSaved={props.onBundleSaved} onHandOver={() => to('to-candidate')} />}
      {role === 'candidate' && <CandidateView s={s} announce={announce} lang={props.lang} onCallExaminer={() => to('to-examiner')} />}
    </div>
  );
}

/** All that exists of a sitting that is being abandoned: each question's words (verbatim ledger), document and edits, and the session log. */
export const unfinishedRecord = (s: ExamSession) => ({
  format: 'scribe-unfinished-sitting',
  notice: 'An unfinished sitting. It was not submitted and is not an answer script.',
  state: s.state,
  paper: s.paper(),
  sessionLog: { entries: s.log.all(), head: s.log.head() },
  questions: s.questions().map((q) => ({ id: q.question.id, number: q.question.number, air: exportAir(s.engine(q.question.id).store) })),
});

function LeaveDialog({ s, onCancel, onLeave }: { s: ExamSession; onCancel: () => void; onLeave: (name: string) => void }) {
  const [name, setName] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const state = s.state;
  return (
    <div className="dialog-back">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="lv-h">
        <h2 id="lv-h" ref={ref} tabIndex={-1}>Leave the exam? Examiner only</h2>
        <p>The sitting is not finished (<StateBadge state={state} />). Leaving <strong>ends it</strong>: nothing is submitted, and this browser forgets the session, because there is no saved copy. The candidate's words are lost unless you save them first. The saved file is a record of the words; it cannot be handed in or reopened as a sitting.</p>
        <p className="fine">The name is not checked: there is no login. It makes leaving a deliberate step, and it is shown on screen.</p>
        <label className="field">Examiner's name<input type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></label>
        <p role="status">{savedMsg}</p>
        <div className="exam-btns">
          <button type="button" onClick={() => {
            const ok = saveFile(jsonFile('scribe-unfinished-sitting.json', unfinishedRecord(s)));
            setSavedMsg(ok ? 'Saved: every word, every document and the session log.' : 'This browser could not save the file. Nothing has been ended.');
          }}>Save the words and the session log first</button>
          <button type="button" className="primary" disabled={!name.trim()} onClick={() => onLeave(name.trim())}>End the sitting and leave</button>
          <button type="button" onClick={onCancel}>Stay in the exam</button>
        </div>
      </div>
    </div>
  );
}

export function ExamApp(props: { holder: { current?: ExamSession }; announce: Announce; lang: string; onState: (state: string | undefined) => void; onClose: () => void }) {
  const { holder, announce } = props;
  const [, force] = useReducer((x: number) => x + 1, 0);
  const [tab, setTab] = useState<'real' | 'demo'>('real');
  const [by, setBy] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [gen, setGen] = useState(0);
  const [left, setLeft] = useState<string | undefined>();
  if (!holder.current) holder.current = newRealSession();
  const s = holder.current;
  const state = s.state;
  const sitting = isSitting(state);

  // the demo: its own session, made when the demo tab is first opened
  const demo = useRef<{ session: ExamSession; ctx: DemoCtx } | undefined>();
  const [demoStep, setDemoStep] = useState(0);
  const [demoLines, setDemoLines] = useState<string[]>([]);
  const demoRun = (n: number) => {
    if (!demo.current) demo.current = newDemoSession();
    const step = DEMO_STEPS[n];
    if (!step) return;
    try {
      const lines = step.run(demo.current.session, demo.current.ctx);
      setDemoLines((l) => [...l, `Step ${n + 1}. ${step.label}`, ...lines.map((x) => `    ${x}`)]);
      for (const x of lines) announce({ say: x, politeness: 'polite' });
    } catch (e) {
      setDemoLines((l) => [...l, `Step ${n + 1} failed: ${(e as Error).message}`]);
    }
    setDemoStep(n + 1);
  };

  useEffect(() => s.subscribe(() => force()), [s]);
  useEffect(() => {
    props.onState(state);
  });
  useEffect(() => () => props.onState(undefined), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Navigating away loses the session: there is no persistence
  const needsWarning = !!state && state !== 'draft' && !(state === 'signed_off' && saved);
  useEffect(() => {
    if (!needsWarning) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [needsWarning]);

  // Alt+Enter plays the demo's next step, in the demo tab only. It cannot reach a real sitting.
  useEffect(() => {
    if (tab !== 'demo' || sitting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'Enter') {
        e.preventDefault();
        demoRun(demoStep);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // the demo's clock is fast and its state changes in jumps: redraw after every step (the stage subscribes itself)
  useEffect(() => {
    const id = setInterval(force, 1000);
    return () => clearInterval(id);
  }, []);

  const newSitting = () => {
    holder.current = newRealSession();
    setGen((g) => g + 1);
    setSaved(false);
    setLeaving(false);
    announce({ say: 'A new sample sitting was made.', politeness: 'polite' });
    force();
  };

  if (left) {
    return (
      <main className="centre" id="main">
        <h2 tabIndex={-1} ref={(el) => el?.focus()}>The sitting was ended</h2>
        <p role="status">{left}</p>
        <button type="button" className="primary" onClick={() => { setLeft(undefined); props.onClose(); }}>Back to the practice demos</button>
      </main>
    );
  }

  return (
    <main className="centre exam" id="main">
      <header className="exam-top">
        <h1 className="exam-title">Exam <StateBadge state={state} /></h1>
        {!sitting ? (
          <div className="exam-btns">
            <div className="toggle" role="radiogroup" aria-label="Which session">
              <button type="button" role="radio" aria-checked={tab === 'real'} className={tab === 'real' ? 'on' : ''} onClick={() => setTab('real')}>Real sitting</button>
              <button type="button" role="radio" aria-checked={tab === 'demo'} className={tab === 'demo' ? 'on' : ''} onClick={() => setTab('demo')}>Scripted demo</button>
            </div>
            <button type="button" onClick={props.onClose}>Back to the practice demos</button>
          </div>
        ) : (
          <div className="exam-btns">
            <p className="fine">The sitting is in progress. The practice demos, the mode switch and any checking are not available until it is handed in.</p>
            <button type="button" onClick={() => setLeaving(true)}>Leave the exam (examiner only)</button>
          </div>
        )}
      </header>

      {(tab === 'real' || sitting) && (
        <Stage key={`real-${gen}`} s={s} real announce={announce} lang={props.lang} by={by} setBy={setBy} onNew={newSitting} onBundleSaved={() => setSaved(true)} />
      )}

      {tab === 'demo' && !sitting && (
        <>
          <section className="runner demo-runner" aria-label="Scripted exam demo">
            <p className="exam-banner exam-banner-strong" role="note">{DEMO_BANNER}</p>
            <div className="runner-text">
              <span className="runner-step">Step {Math.min(demoStep + 1, DEMO_STEPS.length)} of {DEMO_STEPS.length}</span>
              <span className="runner-label">{DEMO_STEPS[demoStep] ? DEMO_STEPS[demoStep].label : 'Script finished. Restart to run it again.'}</span>
            </div>
            <div className="runner-btns">
              <button type="button" className="primary" disabled={!DEMO_STEPS[demoStep]} onClick={() => demoRun(demoStep)} aria-keyshortcuts="Alt+Enter">Play next step</button>
              <button type="button" onClick={() => { demo.current = undefined; setDemoStep(0); setDemoLines([]); force(); }}>Restart the demo</button>
            </div>
            <ol className="demo-log" aria-label="What the demo did" tabIndex={0}>
              {demoLines.map((l, i) => <li key={i}>{l}</li>)}
            </ol>
            {demo.current && <DemoStage session={demo.current.session} announce={announce} lang={props.lang} />}
            {demo.current && demoStep >= DEMO_STEPS.length && <VerifyBundleFile announce={announce} />}
          </section>
        </>
      )}

      {leaving && (
        <LeaveDialog s={s} onCancel={() => setLeaving(false)} onLeave={(name) => {
          holder.current = undefined;
          setLeaving(false);
          setLeft(`The sitting was ended by ${name} (name as typed, not checked). Nothing was submitted and this browser has forgotten the session.`);
          announce({ say: 'The sitting was ended. Nothing was submitted.', politeness: 'assertive' });
        }} />
      )}
    </main>
  );
}

/** The demo session drawn with the same components, so what the presenter shows is what a sitting looks like. */
function DemoStage({ session, announce, lang }: { session: ExamSession; announce: Announce; lang: string }) {
  const [by, setBy] = useState('Ms Rao (demo)');
  return <Stage s={session} real={false} announce={announce} lang={lang} by={by} setBy={setBy} onNew={() => {}} onBundleSaved={() => {}} />;
}

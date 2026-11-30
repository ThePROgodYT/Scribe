// The candidate's view of one sitting. Every action has a button (keyboard) and a voice command.
// Nothing here gives feedback: no verdicts, no hints, no checking, no practice demos. Nothing submits by itself.

import { stripPrefix } from '../../core/edit';
import { useEffect, useReducer, useRef, useState } from 'react';
import type { ExamSession } from '../../core/exam';
import { formatDuration } from '../../core/exam';
import type { Result } from '../../core/engine';
import { parseExportCommand } from '../exports/formats';
import { answerBlocks } from '../exports/subjectDoc';
import { signedOf } from '../../core/exam/signed';
import { DocView } from './DocView';
import { MissingList, SignedBanner } from './SignedViews';
import { micAvailable, startMic } from './examMic';

export type Announce = (r: { say: string; politeness: 'polite' | 'assertive'; lang?: string }) => void;

export const STATE_WORD: Record<string, { icon: string; word: string }> = {
  draft: { icon: '✎', word: 'Being prepared' },
  questions_approved: { icon: '✔', word: 'Ready to start' },
  live: { icon: '●', word: 'In progress' },
  paused: { icon: '❚❚', word: 'Paused' },
  time_up: { icon: '⏹', word: 'Time is up' },
  submitted: { icon: '✔', word: 'Handed in' },
  signed_off: { icon: '✔', word: 'Signed off' },
};

export function StateBadge({ state }: { state: string }) {
  const d = STATE_WORD[state] ?? { icon: '?', word: state };
  return <span className={`exam-state exam-state-${state}`}><span aria-hidden="true">{d.icon}</span> {d.word}</span>;
}

type Line = { id: number; who: 'you' | 'scribe'; text: string; error?: boolean };

export function CandidateView({ s, announce, lang, onCallExaminer }: { s: ExamSession; announce: Announce; lang: string; onCallExaminer: () => void }) {
  const [, force] = useReducer((x: number) => x + 1, 0);
  const signed = signedOf(s);
  const [busy, setBusy] = useState(false);
  const state = s.state;
  const q = s.currentQuestion;
  const started = state !== 'draft' && state !== 'questions_approved';
  const open = state === 'live';
  const writing = state === 'live' || state === 'paused' || state === 'time_up';
  const [text, setText] = useState('');
  const [asCommand, setAsCommand] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [showTimer, setShowTimer] = useState(true);
  const [mic, setMic] = useState<null | (() => void)>(null);
  const counter = useRef(0);
  const headRef = useRef<HTMLHeadingElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const qid = q?.id;

  // redraw when the answer of the current question changes
  useEffect(() => {
    if (!qid) return;
    return s.engine().store.subscribe(force);
  }, [s, qid]);
  useEffect(() => s.subscribe(() => force()), [s]);
  // what the server's side says is announced by the stage; here it stays readable
  useEffect(() => signed?.subscribe((e) => {
    if (e.say) push('scribe', e.say, e.politeness === 'assertive');
    force();
  }), [signed]); // eslint-disable-line react-hooks/exhaustive-deps

  // focus follows the view: the heading when the state changes, the confirmation when it opens
  useEffect(() => {
    headRef.current?.focus();
  }, [state]);
  const confirming = s.awaitingSubmitConfirm;
  const offer = signed?.offer;
  const offerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
  }, [confirming]);
  useEffect(() => {
    if (offer) offerRef.current?.focus();
  }, [offer]);
  useEffect(() => () => mic?.(), [mic]);

  const push = (who: Line['who'], t: string, error = false) => setLines((l) => [...l.slice(-30), { id: ++counter.current, who, text: t, error }]);
  const show = (r: Result | Pick<Result, 'say' | 'politeness'>) => {
    push('scribe', r.say, 'ok' in r && !r.ok);
    announce({ say: r.say, politeness: r.politeness, lang: 'lang' in r ? r.lang : undefined });
    force();
  };

  /** One chunk of input: the exam's own commands first, then the question's engine. */
  const send = (input: string, o: { command?: boolean; layer?: 'L1' | 'L2'; source?: string; quiet?: boolean } = {}) => {
    if (!input.trim()) return;
    if (!o.quiet) push('you', input);
    const { prefixed, body: bare } = stripPrefix(input);
    if (((o.command ?? asCommand) || prefixed) && parseExportCommand(bare)) {
      show({ say: 'Files are made by the examiner after you have handed in. Nothing can be exported during the exam.', politeness: 'polite' });
      return;
    }
    const opts = { asCommand: o.command ?? asCommand, layer: o.layer ?? ('L1' as const), source: o.source ?? 'keyboard text' };
    const r = signed ? signed.handle(input, opts) : s.handle(input, opts);
    if (!(r instanceof Promise)) return show(r);
    // only submission waits for the server; nothing else does
    setBusy(true);
    announce({ say: 'Asking the server.', politeness: 'polite' });
    r.then(show, (e: Error) => show({ say: e.message, politeness: 'assertive' })).finally(() => setBusy(false));
  };

  const submitText = (e?: React.FormEvent) => {
    e?.preventDefault();
    send(text);
    setText('');
    inputRef.current?.focus();
  };

  const toggleMic = () => {
    if (mic) {
      mic();
      setMic(null);
      return;
    }
    const stop = startMic(lang, (t) => send(t, { layer: 'L2', source: 'in-app speech (Web Speech API)' }), () => setMic(null), (m) => announce({ say: m, politeness: 'assertive' }));
    setMic(() => stop);
  };

  const timing = s.timing();
  const timerText = state === 'draft' || state === 'questions_approved' ? s.timeLeftText() : state === 'time_up' ? 'Time is up.' : state === 'submitted' || state === 'signed_off' ? 'Handed in.' : `${formatDuration(timing.remainingMs)} left${state === 'paused' ? ' (clock stopped)' : ''}.`;

  const list = s.questions();
  const nodes = started && q ? s.engine().store.all() : [];
  const held = started && q ? nodes.filter((n) => s.engine().store.withheld(n.id)).length : 0;
  const shown = nodes.filter((n) => !s.engine().store.withheld(n.id));
  const blocks = answerBlocks(shown.filter((n) => n.parent === null), shown);
  const closedHere = signed && q ? s.engine().store.closedReason() : undefined;
  const pending = shown.find((n) => (n.payload as { pending?: unknown })?.pending);

  return (
    <section className="candidate" aria-labelledby="cand-h">
      <h2 id="cand-h" ref={headRef} tabIndex={-1}>Candidate view: {s.paper().title}</h2>
      <p className="exam-status"><StateBadge state={state} /> <span className="fine">Mode: {s.mode}. No feedback, no hints, nothing is submitted automatically.</span></p>

      {signed && <SignedBanner x={signed} />}

      <div className="exam-timer" role="group" aria-label="Time">
        <p className="timer-text" id="timer-text">{showTimer ? <>Time left: <strong>{timerText}</strong></> : 'The timer is hidden. Press “Time left” to hear it. Warnings are still announced.'}</p>
        <button type="button" onClick={() => send('how much time is left', { command: true, quiet: true })}>Time left</button>
        <label className="row"><input type="checkbox" checked={showTimer} onChange={(e) => setShowTimer(e.target.checked)} /> Show the timer</label>
      </div>

      {!started && <p className="exam-banner">The exam has not started. The questions are shown when the examiner starts it.{' '}{s.timeLeftText()}</p>}
      {state === 'paused' && <p className="exam-banner" role="status"><span aria-hidden="true">❚❚</span> Paused by the examiner. Input is closed. Anything you add is refused and recorded as a late attempt. It is not part of your answer.</p>}
      {state === 'time_up' && <p className="exam-banner exam-banner-strong" role="status"><span aria-hidden="true">⏹</span> Time is up. Input is closed. Anything you add now is refused and kept as a late attempt, outside your answer. You can still read your answer back and hand it in.</p>}
      {(state === 'submitted' || state === 'signed_off') && <p className="exam-banner" role="status"><span aria-hidden="true">✔</span> Your answers are handed in. Nothing can be changed. Give the device to the examiner.</p>}

      {started && q && (
        <>
          <nav aria-label="Questions">
            <ol className="qnav">
              {list.map((x) => (
                <li key={x.question.id}>
                  <button type="button" aria-current={x.current ? 'true' : undefined} className={x.current ? 'on' : ''} disabled={state === 'submitted' || state === 'signed_off'} onClick={() => show(s.goTo(x.question.number))}>
                    Question {x.question.number}{x.question.marks === undefined ? '' : `, ${x.question.marks} mark${x.question.marks === 1 ? '' : 's'}`}: {x.answered ? 'has an answer' : 'no answer yet'}
                  </button>
                </li>
              ))}
            </ol>
            <div className="exam-btns">
              <button type="button" onClick={() => show(s.previous())} disabled={state === 'submitted' || state === 'signed_off'}>Previous question</button>
              <button type="button" onClick={() => show(s.next())} disabled={state === 'submitted' || state === 'signed_off'}>Next question</button>
            </div>
          </nav>

          <article className="question-box" aria-label={`Question ${q.number}`}>
            <h3>Question {q.number}{q.marks === undefined ? '' : ` (${q.marks} mark${q.marks === 1 ? '' : 's'})`}</h3>
            <p className="question-text">{q.text}</p>
            <button type="button" onClick={() => send('read the question', { command: true, quiet: true })}>Read the question aloud</button>
          </article>
        </>
      )}

      {writing && (
        <form className="dictation" onSubmit={submitText}>
          <div className="toggle" role="radiogroup" aria-label="Input is">
            <button type="button" role="radio" aria-checked={!asCommand} className={!asCommand ? 'on' : ''} onClick={() => setAsCommand(false)}>Dictate</button>
            <button type="button" role="radio" aria-checked={asCommand} className={asCommand ? 'on' : ''} onClick={() => setAsCommand(true)}>Command</button>
          </div>
          <label htmlFor="exam-input" className="sr-only">{asCommand ? 'Command' : 'Your answer, dictated'}: type, or use the microphone</label>
          <textarea
            id="exam-input"
            ref={inputRef}
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.altKey) submitText(e);
              if (e.ctrlKey && (e.key === 'm' || e.key === 'M')) {
                e.preventDefault();
                setAsCommand((c) => !c);
              }
            }}
            placeholder={asCommand ? 'e.g. next question · read my answer · how much time is left · submit' : 'Say or type your answer. Start with “Scribe,” for a command.'}
          />
          {open && signed && closedHere && <p className="fine" role="status">Input is closed. {closedHere} Words you add are refused and kept as late attempts outside your answer.</p>}
          {!open && <p className="fine">Input is closed. {state === 'paused' ? 'The exam is paused.' : 'Time is up.'} Words you add are refused and kept as late attempts outside your answer.</p>}
          <div className="dict-btns">
            <button type="submit" className="primary">{asCommand ? 'Run command' : 'Add to my answer'}</button>
            <button type="button" onClick={toggleMic} aria-pressed={!!mic} disabled={!micAvailable()} title="In-app speech (the Web Speech API stand-in)">{mic ? 'Stop microphone' : 'Microphone'}</button>
            <button type="button" onClick={() => send('where am I', { command: true, quiet: true })}>Where am I?</button>
            <button type="button" onClick={() => send('read my answer', { command: true, quiet: true })}>Read my answer back</button>
            <button type="button" onClick={() => send('undo', { command: true, quiet: true })} disabled={!open}>Undo</button>
          </div>
          {pending && (
            <div className="clarify" role="group" aria-label="A question about your notation">
              <p className="clarify-q">SCRIBE needs to know which reading you meant. Answer it by saying “first” or “second”, or press a button.</p>
              <div className="clarify-options">
                <button type="button" onClick={() => send('first', { quiet: true })}>First reading</button>
                <button type="button" onClick={() => send('second', { quiet: true })}>Second reading</button>
              </div>
            </div>
          )}
        </form>
      )}

      {started && (
        <section className="document" aria-label="Your answer to this question">
          <h3>Your answer to question {q?.number}</h3>
          <DocView blocks={blocks} empty="No answer yet." />
          {held > 0 && <p className="fine">{held} object{held === 1 ? ' is' : 's are'} not shown because {held === 1 ? 'it does' : 'they do'} not map to your own words. Your words are all kept.</p>}
        </section>
      )}

      {offer && !confirming && (open || state === 'time_up') && (
        <div className="confirm-box" role="alertdialog" aria-labelledby="offer-h" aria-describedby="offer-d" ref={offerRef} tabIndex={-1}>
          <h3 id="offer-h">Not everything has reached the signed record</h3>
          <div id="offer-d">
            <p>Nothing has been handed in. If you hand in now, this would stay on this device and would not be in the signed answer:</p>
            <MissingList missing={[...offer]} />
          </div>
          <div className="exam-btns">
            <button type="button" className="primary" disabled={busy} onClick={() => signed!.clearOffer()}>Go back and wait</button>
            <button type="button" disabled={busy} onClick={() => send('submit without them', { command: true, quiet: true })}>Hand in without these</button>
          </div>
        </div>
      )}
      {(open || state === 'time_up') && !confirming && (
        <div className="exam-btns">
          <button type="button" className="primary" disabled={busy} onClick={() => send('submit', { command: true, quiet: true })}>Submit my answers</button>
          {busy && <span role="status">Asking the server…</span>}
        </div>
      )}
      {confirming && (
        <div className="confirm-box" role="alertdialog" aria-labelledby="confirm-h" aria-describedby="confirm-d" ref={confirmRef} tabIndex={-1}>
          <h3 id="confirm-h">Hand in your answers?</h3>
          <p id="confirm-d">Nothing has been handed in yet. After you confirm, nothing can be changed. You can also say “confirm submit” or “cancel”.</p>
          {signed && signed.missing().length > 0 && <><p>This will not be in the signed answer:</p><MissingList missing={signed.missing()} /></>}
          <div className="exam-btns">
            <button type="button" className="primary" disabled={busy} onClick={() => send('confirm submit', { command: true, quiet: true })}>Confirm: hand in</button>
            <button type="button" disabled={busy} onClick={() => send('cancel', { command: true, quiet: true })}>Cancel: keep writing</button>
          </div>
        </div>
      )}

      <div className="exam-btns">
        <button type="button" onClick={onCallExaminer}>Call the examiner (hand the device over)</button>
      </div>

      <section aria-label="Conversation" className="conversation">
        <h3>Conversation</h3>
        <ol tabIndex={0} aria-label="Conversation lines">
          {lines.map((l) => (
            <li key={l.id} className={`msg ${l.who}${l.error ? ' kind-error' : ''}`}><span className="who">{l.who === 'you' ? 'You' : 'SCRIBE'}</span> {l.text}</li>
          ))}
        </ol>
      </section>
    </section>
  );
}

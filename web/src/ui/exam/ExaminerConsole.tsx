// The examiner console (a STUB: no login; names are not authenticated). Everything here is an examiner
// action of the session, which refuses it without a name and refuses it in the wrong state.

import { useReducer, useRef, useState } from 'react';
import { PolicyError } from '../../core/air/types';
import { ExamSession, SessionEntry, formatDuration } from '../../core/exam';
import type { Announce } from './CandidateView';
import { StateBadge } from './CandidateView';
import { ExamDownloads } from './ExamDownloads';
import { EXAM_MODULES, SUBJECT_LABEL } from './paper';

export const CONSOLE_NOTE = 'Examiner console (stub: no login, names are not authenticated)';

const INTEGRITY_KINDS = ['focus_lost', 'focus_regained', 'offline', 'online', 'input_source_changed', 'clock_drift', 'refused', 'late_attempt', 'early_attempt'];
const KIND_WORD: Record<string, string> = {
  focus_lost: 'Window lost focus', focus_regained: 'Window has focus again', offline: 'Network lost', online: 'Network back', input_source_changed: 'Input source changed',
  clock_drift: 'Device clock and timer disagree', refused: 'Refused action', late_attempt: 'Late attempt (refused, kept)', early_attempt: 'Attempt before the start (refused, kept)',
};

function entryText(e: SessionEntry): string {
  const d = e.data as Record<string, unknown>;
  switch (e.kind) {
    case 'focus_lost': case 'focus_regained': case 'offline': case 'online': return String(d.detail ?? '');
    case 'input_source_changed': return `from ${String(d.from ?? 'nothing')} to ${String(d.to)}`;
    case 'clock_drift': return String(d.note ?? '');
    case 'refused': return `${String(d.what)} (state: ${String(d.state ?? '')})`;
    case 'late_attempt': case 'early_attempt': return `“${String(d.text)}” via ${String(d.layer)}: ${String(d.source)}. ${String(d.note ?? '')}`;
    default: return '';
  }
}

export function ExaminerConsole(props: { s: ExamSession; by: string; setBy: (n: string) => void; announce: Announce; onHandOver: () => void; real: boolean; onNew: () => void; onBundleSaved: () => void }) {
  const { s, by, announce } = props;
  const [, force] = useReducer((x: number) => x + 1, 0);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | undefined>();
  const [reason, setReason] = useState('');
  const [extraMin, setExtraMin] = useState('10');
  const [extraWhy, setExtraWhy] = useState('');
  const [signOff, setSignOff] = useState<string | undefined>();
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const state = s.state;
  const paper = s.paper();
  const timing = s.timing();
  const editable = state === 'draft' || state === 'questions_approved';
  const log = s.log.all();

  /** Runs one examiner action. A refusal is shown as it is. */
  const act = (what: string, run: () => void) => {
    try {
      run();
      setNotice({ ok: true, text: what });
      announce({ say: what, politeness: 'polite' });
    } catch (e) {
      const msg = e instanceof PolicyError ? e.message : (e as Error).message;
      setNotice({ ok: false, text: msg });
      announce({ say: msg, politeness: 'assertive' });
    }
    force();
  };

  const integrity = log.filter((e) => INTEGRITY_KINDS.includes(e.kind));
  const lateAttempts = log.filter((e) => e.kind === 'late_attempt' || e.kind === 'early_attempt');
  const qs = s.questions();
  const unanswered = qs.filter((q) => !q.answered).map((q) => q.question.number);
  const afterSubmit = state === 'submitted' || state === 'signed_off';

  return (
    <section className="examiner" aria-labelledby="ex-h">
      <h2 id="ex-h" tabIndex={-1}>{CONSOLE_NOTE}</h2>
      <p className="exam-status"><StateBadge state={state} /></p>
      <label className="field">Examiner's name (typed, not checked)
        <input type="text" value={by} onChange={(e) => props.setBy(e.target.value)} autoComplete="off" />
      </label>
      {!by.trim() && <p className="fine">Every examiner action needs a name. It is written to the session log as typed.</p>}
      <p ref={noticeRef} role={notice && !notice.ok ? 'alert' : 'status'} className={`exam-notice${notice ? (notice.ok ? ' ok' : ' bad') : ''}`}>
        {notice ? <><span aria-hidden="true">{notice.ok ? '✔' : '⚠'}</span> {notice.ok ? 'Done: ' : 'Refused: '}{notice.text}</> : ''}
      </p>

      {/* ---------------------------------------------------- the paper */}
      <section aria-labelledby="ex-paper">
        <h3 id="ex-paper">The paper</h3>
        {editable ? <PaperForm s={s} by={by} act={act} /> : <p>{paper.title}, {paper.examiningBody}. Mode: {paper.mode}.</p>}
        <p className="rule" id="ex-time">
          <strong>Time:</strong> {timing.baseMinutes} minutes base + {timing.compensatoryMinutes} compensatory{timing.extra.length ? ` + ${timing.extra.reduce((a, x) => a + x.minutes, 0)} extra` : ''} = {formatDuration(timing.totalMs)}. <strong>Rule:</strong> {timing.rule}
        </p>
        {state !== 'draft' && state !== 'questions_approved' && <p>Time left: <strong>{formatDuration(timing.remainingMs)}</strong>{timing.running ? '' : ' (clock stopped)'}.</p>}
      </section>

      <section aria-labelledby="ex-q">
        <h3 id="ex-q">Questions ({qs.length})</h3>
        <ol className="exq-list">
          {qs.map(({ question: q, approved }) => (
            <QuestionRow key={q.id} s={s} id={q.id} approved={approved} editable={editable} by={by} act={act} />
          ))}
        </ol>
        {editable && <AddQuestion s={s} by={by} act={act} />}
      </section>

      {/* ---------------------------------------------------- the sitting */}
      <section aria-labelledby="ex-sit">
        <h3 id="ex-sit">The sitting</h3>
        {state === 'questions_approved' && (
          <button type="button" className="primary" onClick={() => act('The exam has started.', () => s.start(by))}>Start the exam</button>
        )}
        {state === 'draft' && <p>Approve every question to be able to start.</p>}
        {(state === 'live' || state === 'paused' || state === 'time_up') && (
          <div className="exam-forms">
            <div className="field-row">
              <label className="field">Reason for pausing or leaving it paused
                <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
              {state === 'live' && <button type="button" onClick={() => act('The exam is paused.', () => s.pause(reason.trim() || '(no reason given)', by))} disabled={!reason.trim()}>Pause the exam</button>}
              {state === 'paused' && <button type="button" className="primary" onClick={() => act('The exam has resumed.', () => s.resume(by))}>Resume the exam</button>}
            </div>
            <div className="field-row">
              <label className="field">Extra minutes
                <input type="number" min={1} value={extraMin} onChange={(e) => setExtraMin(e.target.value)} />
              </label>
              <label className="field">Reason (required)
                <input type="text" value={extraWhy} onChange={(e) => setExtraWhy(e.target.value)} />
              </label>
              <button type="button" onClick={() => act(`${extraMin} minutes of extra time added.`, () => s.addExtraTime(Number(extraMin), extraWhy, by))}>Give extra time</button>
            </div>
            <p className="fine">Extra time is added to the clock and written to the log with its reason. After time is up it reopens input.</p>
          </div>
        )}
        {state === 'submitted' && (
          <div>
            <button type="button" className="primary" onClick={() => {
              try {
                const r = s.signOff(by);
                setSignOff(r.ok ? 'Signed off. Every chain verified.' : `Sign-off refused: ${r.problems.join(' ')}`);
                setNotice({ ok: r.ok, text: r.ok ? 'Signed off.' : 'Sign-off refused. See the verification below.' });
                announce({ say: r.ok ? 'The exam has been signed off.' : 'Sign-off was refused.', politeness: r.ok ? 'polite' : 'assertive' });
              } catch (e) {
                setNotice({ ok: false, text: (e as Error).message });
              }
              force();
            }}>Sign off</button>
            <p className="fine">Sign-off first checks the session log, every Layer A ledger and every op log, and the answer script itself.</p>
          </div>
        )}
        {signOff && <p role="status"><span aria-hidden="true">{state === 'signed_off' ? '✔' : '⚠'}</span> {signOff}</p>}
        {state === 'signed_off' && <p><span aria-hidden="true">✔</span> Signed off by {log.find((e) => e.kind === 'sign_off')?.by} (name as typed).</p>}
        {afterSubmit && <Verification s={s} />}
        {(state === 'signed_off' || state === 'draft' || state === 'questions_approved') && props.real && (
          <button type="button" onClick={props.onNew}>Discard this session and start again with the sample paper</button>
        )}
      </section>

      {/* ---------------------------------------------------- what to look at */}
      <section aria-labelledby="ex-flag">
        <h3 id="ex-flag">Withheld, unanswered, late</h3>
        <ul>
          <li>Withheld answer objects (they do not map to the candidate's words): {s.withheld().length ? s.withheld().map((w) => `question ${w.number}: ${w.count}`).join('; ') : 'none'}.</li>
          <li>Unanswered: {unanswered.length ? `question ${unanswered.join(', ')}` : 'none'}.</li>
          <li>Late or early attempts (refused; NOT part of any answer): {lateAttempts.length}.</li>
        </ul>
        {lateAttempts.length > 0 && (
          <ol className="late-list">
            {lateAttempts.map((e) => <li key={e.seq}>#{e.seq}, {KIND_WORD[e.kind]}: {entryText(e)}</li>)}
          </ol>
        )}
      </section>

      <section aria-labelledby="ex-int">
        <h3 id="ex-int">Integrity log ({integrity.length})</h3>
        {integrity.length === 0 ? <p>No integrity events.</p> : (
          <ol className="int-list">
            {integrity.map((e) => (
              <li key={e.seq}><span aria-hidden="true">⚑</span> #{e.seq} · {formatDuration(e.elapsed)} in · <strong>{KIND_WORD[e.kind]}</strong>{entryText(e) ? `: ${entryText(e)}` : ''}</li>
            ))}
          </ol>
        )}
        <details>
          <summary>The whole session log ({log.length} entries; chain {s.log.verify() ? 'intact' : 'BROKEN'})</summary>
          <ol className="int-list">
            {log.map((e) => <li key={e.seq}>#{e.seq} · {e.actor}{e.by ? ` (${e.by})` : ''} · {e.kind.replace(/_/g, ' ')} <code className="hash">{e.hash.slice(0, 10)}…</code></li>)}
          </ol>
        </details>
      </section>

      {afterSubmit && <ExamDownloads s={s} announce={announce} onBundleSaved={props.onBundleSaved} />}

      <div className="exam-btns">
        <button type="button" className="primary" onClick={props.onHandOver} disabled={state === 'draft'}>Hand over to the candidate</button>
        {state === 'draft' && <span className="fine">Approve the questions first.</span>}
      </div>
    </section>
  );
}

function Verification({ s }: { s: ExamSession }) {
  const problems = s.verify();
  return (
    <div role="status">
      <h4>Verification now</h4>
      {problems.length === 0 ? <p><span aria-hidden="true">✔</span> Every chain verifies and the answer script matches the records. (Hash-chained, not signed.)</p> : (
        <ul>{problems.map((p) => <li key={p}><span aria-hidden="true">⚠</span> {p}</li>)}</ul>
      )}
    </div>
  );
}

function PaperForm({ s, by, act }: { s: ExamSession; by: string; act: (w: string, f: () => void) => void }) {
  const p = s.paper();
  const [title, setTitle] = useState(p.title);
  const [body, setBody] = useState(p.examiningBody);
  const [mode, setMode] = useState(p.mode);
  const [base, setBase] = useState(String(p.baseMinutes));
  const [comp, setComp] = useState('');
  return (
    <form className="paper-form" onSubmit={(e) => {
      e.preventDefault();
      act('The paper settings were saved. Approvals stand.', () => s.editPaper({ title, examiningBody: body, mode, baseMinutes: Number(base), compensatoryMinutes: comp.trim() === '' ? null : Number(comp) }, by));
    }}>
      <label className="field">Title<input type="text" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="field">Examining body<input type="text" value={body} onChange={(e) => setBody(e.target.value)} /></label>
      <label className="field">Mode
        <select value={mode} onChange={(e) => setMode(e.target.value as 'scribe' | 'assessment')}>
          <option value="scribe">Scribe (accommodation)</option>
          <option value="assessment">Assessment (institution test)</option>
        </select>
      </label>
      <label className="field">Base minutes<input type="number" min={1} value={base} onChange={(e) => setBase(e.target.value)} /></label>
      <label className="field">Compensatory minutes (empty: use the rule)<input type="number" min={0} value={comp} onChange={(e) => setComp(e.target.value)} placeholder={String(p.compensatoryMinutes)} /></label>
      <button type="submit">Save paper settings</button>
    </form>
  );
}

function QuestionRow({ s, id, approved, editable, by, act }: { s: ExamSession; id: string; approved: boolean; editable: boolean; by: string; act: (w: string, f: () => void) => void }) {
  const q = s.paper().questions.find((x) => x.id === id)!;
  const [number, setNumber] = useState(q.number);
  const [text, setText] = useState(q.text);
  const [marks, setMarks] = useState(q.marks === undefined ? '' : String(q.marks));
  const [module, setModule] = useState(q.module);
  return (
    <li className="exq">
      <h4>Question {q.number} <span className={`aprv ${approved ? 'yes' : 'no'}`}><span aria-hidden="true">{approved ? '✔' : '○'}</span> {approved ? 'Approved' : 'Not approved'}</span></h4>
      {editable ? (
        <div className="exq-edit">
          <label className="field">Number<input type="text" value={number} onChange={(e) => setNumber(e.target.value)} /></label>
          <label className="field">Subject
            <select value={module} onChange={(e) => setModule(e.target.value)}>{Object.keys(EXAM_MODULES).map((m) => <option key={m} value={m}>{SUBJECT_LABEL[m] ?? m}</option>)}</select>
          </label>
          <label className="field">Marks<input type="number" min={0} value={marks} onChange={(e) => setMarks(e.target.value)} /></label>
          <label className="field wide">Question text<textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} /></label>
          <div className="exam-btns">
            <button type="button" onClick={() => act(`Question ${number} saved. Its approval was revoked.`, () => s.editQuestion(id, { number, text, module, marks: marks === '' ? undefined : Number(marks) }, by))}>Save changes (revokes approval)</button>
            <button type="button" className="primary" disabled={approved} onClick={() => act(`Question ${q.number} approved.`, () => s.approveQuestion(id, by))}>Approve question {q.number}</button>
            <button type="button" onClick={() => act(`Question ${q.number} removed.`, () => s.removeQuestion(id, by))}>Remove question {q.number}</button>
          </div>
        </div>
      ) : (
        <p>{SUBJECT_LABEL[q.module] ?? q.module}{q.marks === undefined ? '' : `, ${q.marks} marks`}. {q.text}</p>
      )}
    </li>
  );
}

function AddQuestion({ s, by, act }: { s: ExamSession; by: string; act: (w: string, f: () => void) => void }) {
  const [text, setText] = useState('');
  const [module, setModule] = useState('maths');
  const [marks, setMarks] = useState('');
  return (
    <form className="exq-add" onSubmit={(e) => {
      e.preventDefault();
      act('Question added. It needs approval.', () => {
        s.addQuestion({ text, module, marks: marks === '' ? undefined : Number(marks) }, by);
        setText('');
      });
    }}>
      <h4>Add a question</h4>
      <label className="field">Subject
        <select value={module} onChange={(e) => setModule(e.target.value)}>{Object.keys(EXAM_MODULES).map((m) => <option key={m} value={m}>{SUBJECT_LABEL[m] ?? m}</option>)}</select>
      </label>
      <label className="field">Marks<input type="number" min={0} value={marks} onChange={(e) => setMarks(e.target.value)} /></label>
      <label className="field wide">Question text<textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <button type="submit">Add question</button>
    </form>
  );
}

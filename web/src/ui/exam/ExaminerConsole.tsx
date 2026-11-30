// The examiner console (a STUB: no login; names are not authenticated). Everything here is an examiner
// action of the session, which refuses it without a name and refuses it in the wrong state.

import { useEffect, useReducer, useRef, useState } from 'react';
import { PolicyError } from '../../core/air/types';
import { ExamSession, SessionEntry, formatDuration } from '../../core/exam';
import { SignedSitting, signedOf } from '../../core/exam/signed';
import type { Announce } from './CandidateView';
import { StateBadge } from './CandidateView';
import { ExamDownloads } from './ExamDownloads';
import { EXAM_MODULES, SUBJECT_LABEL } from './paper';
import { RecordChoice, SignedBanner, SignedRecord } from './SignedViews';

export const CONSOLE_NOTE = 'Examiner console (stub: no login, names are not authenticated)';
export const SIGNED_CONSOLE_NOTE = 'Examiner console (signed sitting: the server checks the secret; names are as typed)';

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

export function ExaminerConsole(props: { s: ExamSession; by: string; setBy: (n: string) => void; announce: Announce; onHandOver: () => void; real: boolean; onNew: () => void; onSigned?: (x: SignedSitting) => void; onBundleSaved: () => void }) {
  const { s, by, announce } = props;
  const signed = signedOf(s);
  /** who carries an action out: the server first, or this session */
  const on = signed ?? s;
  const [busy, setBusy] = useState(false);
  const [, force] = useReducer((x: number) => x + 1, 0);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | undefined>();
  const [reason, setReason] = useState('');
  const [extraMin, setExtraMin] = useState('10');
  const [extraWhy, setExtraWhy] = useState('');
  const [signOff, setSignOff] = useState<string | undefined>();
  // what the server's side says is announced by the stage; here it stays readable
  useEffect(() => signed?.subscribe((e) => {
    if (e.say) setNotice({ ok: e.politeness === 'polite', text: e.say });
    force();
  }), [signed]);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const state = s.state;
  const paper = s.paper();
  const timing = s.timing();
  const editable = state === 'draft' || state === 'questions_approved';
  const log = s.log.all();

  /** Runs one examiner action (in a signed sitting, on the server first). A refusal is shown as it is. */
  const act = (what: string, run: () => unknown) => {
    const done = () => {
      setNotice({ ok: true, text: what });
      announce({ say: what, politeness: 'polite' });
    };
    const failed = (e: unknown) => {
      const msg = e instanceof PolicyError ? e.message : (e as Error).message;
      setNotice({ ok: false, text: msg });
      announce({ say: msg, politeness: 'assertive' });
    };
    try {
      const out = run();
      if (out instanceof Promise) {
        setBusy(true);
        setNotice(undefined);
        announce({ say: 'Asking the server.', politeness: 'polite' });
        out.then(done, failed).finally(() => {
          setBusy(false);
          force();
        });
      } else done();
    } catch (e) {
      failed(e);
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
      <h2 id="ex-h" tabIndex={-1}>{signed ? SIGNED_CONSOLE_NOTE : CONSOLE_NOTE}</h2>
      <p className="exam-status"><StateBadge state={state} /></p>
      {signed && <SignedBanner x={signed} />}
      {signed && <p className="fine">Sitting {signed.id} on {signed.server.base}. Candidate: {signed.candidate || '(not given)'}. Signing key {signed.key.kid}: {signed.server.pinned ? 'pinned by the examiner' : 'fetched from the same server, which proves little'}. Every action below goes to the server first.</p>}
      {busy && <p role="status">Asking the server…</p>}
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
        {editable ? <PaperForm s={s} signed={signed} by={by} act={act} /> : <p>{paper.title}, {paper.examiningBody}. Mode: {paper.mode}.</p>}
        <p className="rule" id="ex-time">
          <strong>Time:</strong> {timing.baseMinutes} minutes base + {timing.compensatoryMinutes} compensatory{timing.extra.length ? ` + ${timing.extra.reduce((a, x) => a + x.minutes, 0)} extra` : ''} = {formatDuration(timing.totalMs)}. <strong>Rule:</strong> {timing.rule}
        </p>
        {state !== 'draft' && state !== 'questions_approved' && <p>Time left: <strong>{formatDuration(timing.remainingMs)}</strong>{timing.running ? '' : ' (clock stopped)'}.</p>}
      </section>

      <section aria-labelledby="ex-q">
        <h3 id="ex-q">Questions ({qs.length})</h3>
        <ol className="exq-list">
          {qs.map(({ question: q, approved }) => (
            <QuestionRow key={q.id} s={s} on={on} id={q.id} approved={approved} editable={editable} by={by} act={act} />
          ))}
        </ol>
        {editable && <AddQuestion on={on} by={by} act={act} />}
      </section>

      {editable && !signed && props.real && props.onSigned && <RecordChoice s={s} announce={announce} onSigned={props.onSigned} />}

      {/* ---------------------------------------------------- the sitting */}
      <section aria-labelledby="ex-sit">
        <h3 id="ex-sit">The sitting</h3>
        {state === 'questions_approved' && (
          <button type="button" className="primary" onClick={() => act('The exam has started.', () => on.start(by))}>Start the exam</button>
        )}
        {state === 'draft' && <p>Approve every question to be able to start.</p>}
        {(state === 'live' || state === 'paused' || state === 'time_up') && (
          <div className="exam-forms">
            <div className="field-row">
              <label className="field">Reason for pausing or leaving it paused
                <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
              {state === 'live' && <button type="button" onClick={() => act('The exam is paused.', () => on.pause(reason.trim() || '(no reason given)', by))} disabled={!reason.trim()}>Pause the exam</button>}
              {state === 'paused' && <button type="button" className="primary" onClick={() => act('The exam has resumed.', () => on.resume(by))}>Resume the exam</button>}
            </div>
            <div className="field-row">
              <label className="field">Extra minutes
                <input type="number" min={1} value={extraMin} onChange={(e) => setExtraMin(e.target.value)} />
              </label>
              <label className="field">Reason (required)
                <input type="text" value={extraWhy} onChange={(e) => setExtraWhy(e.target.value)} />
              </label>
              <button type="button" onClick={() => act(`${extraMin} minutes of extra time added.`, () => on.addExtraTime(Number(extraMin), extraWhy, by))}>Give extra time</button>
            </div>
            <p className="fine">Extra time is added to the clock and written to the log with its reason. After time is up it reopens input.</p>
          </div>
        )}
        {state === 'submitted' && (
          <div>
            <button type="button" className="primary" disabled={busy} onClick={() => {
              if (signed) {
                setBusy(true);
                announce({ say: 'Asking the server.', politeness: 'polite' });
                signed.signOff(by).then((r) => {
                  const ok = r.ok && !!r.local?.ok;
                  const say = !r.ok ? `The server refused to sign off: ${r.problems.join(' ')}` : ok ? 'Signed off by the server. Its signed record was downloaded: see the comparison below.' : `The server signed off, but the copy on this device does not verify: ${r.local?.problems.join(' ')}`;
                  setSignOff(say);
                  setNotice({ ok, text: say });
                  announce({ say, politeness: ok ? 'polite' : 'assertive' });
                }, (e: Error) => {
                  setNotice({ ok: false, text: e.message });
                  announce({ say: e.message, politeness: 'assertive' });
                }).finally(() => setBusy(false));
                return;
              }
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
        {afterSubmit && <Verification s={s} signed={!!signed} />}
        {(state === 'signed_off' || state === 'draft' || state === 'questions_approved') && props.real && (
          <button type="button" onClick={props.onNew}>Discard this session and start again with the sample paper</button>
        )}
      </section>

      {/* ---------------------------------------------------- what to look at */}
      <section aria-labelledby="ex-flag">
        <h3 id="ex-flag">Withheld, unanswered, late</h3>
        <ul>
          <li>Withheld answer objects{signed ? ', worked out on this device' : ''} (they do not map to the candidate's words): {s.withheld().length ? s.withheld().map((w) => `question ${w.number}: ${w.count}`).join('; ') : 'none'}.</li>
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
        {signed && <p className="fine">This is the log on this device. The server keeps its own, with its own times, and that is the one it signs.</p>}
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

      {afterSubmit && signed && <SignedRecord x={signed} s={s} announce={announce} />}
      {afterSubmit && <ExamDownloads s={s} announce={announce} onBundleSaved={props.onBundleSaved} />}

      <div className="exam-btns">
        <button type="button" className="primary" onClick={props.onHandOver} disabled={state === 'draft'}>Hand over to the candidate</button>
        {state === 'draft' && <span className="fine">Approve the questions first.</span>}
      </div>
    </section>
  );
}

function Verification({ s, signed }: { s: ExamSession; signed: boolean }) {
  const problems = s.verify();
  return (
    <div role="status">
      <h4>Verification now</h4>
      {problems.length === 0 ? <p><span aria-hidden="true">✔</span> Every chain verifies and the answer script matches the records. {signed ? '(This is the copy on this device: hash-chained, not signed.)' : '(Hash-chained, not signed.)'}</p> : (
        <ul>{problems.map((p) => <li key={p}><span aria-hidden="true">⚠</span> {p}</li>)}</ul>
      )}
    </div>
  );
}

type Act = (w: string, f: () => unknown) => void;

function PaperForm({ s, signed, by, act }: { s: ExamSession; signed?: SignedSitting; by: string; act: Act }) {
  const p = s.paper();
  const [title, setTitle] = useState(p.title);
  const [body, setBody] = useState(p.examiningBody);
  const [mode, setMode] = useState(p.mode);
  const [base, setBase] = useState(String(p.baseMinutes));
  const [comp, setComp] = useState('');
  return (
    <form className="paper-form" onSubmit={(e) => {
      e.preventDefault();
      act('The paper settings were saved. Approvals stand.', () => {
        const patch = { title, examiningBody: body, baseMinutes: Number(base), compensatoryMinutes: comp.trim() === '' ? null : Number(comp) };
        return signed ? signed.editPaper(patch, by) : s.editPaper({ ...patch, mode }, by);
      });
    }}>
      <label className="field">Title<input type="text" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="field">Examining body<input type="text" value={body} onChange={(e) => setBody(e.target.value)} /></label>
      <label className="field">Mode
        <select value={mode} disabled={!!signed} onChange={(e) => setMode(e.target.value as 'scribe' | 'assessment')}>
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

function QuestionRow({ s, on, id, approved, editable, by, act }: { s: ExamSession; on: ExamSession | SignedSitting; id: string; approved: boolean; editable: boolean; by: string; act: Act }) {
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
            <button type="button" onClick={() => act(`Question ${number} saved. Its approval was revoked.`, () => on.editQuestion(id, { number, text, module, marks: marks === '' ? undefined : Number(marks) }, by))}>Save changes (revokes approval)</button>
            <button type="button" className="primary" disabled={approved} onClick={() => act(`Question ${q.number} approved.`, () => on.approveQuestion(id, by))}>Approve question {q.number}</button>
            <button type="button" onClick={() => act(`Question ${q.number} removed.`, () => on.removeQuestion(id, by))}>Remove question {q.number}</button>
          </div>
        </div>
      ) : (
        <p>{SUBJECT_LABEL[q.module] ?? q.module}{q.marks === undefined ? '' : `, ${q.marks} marks`}. {q.text}</p>
      )}
    </li>
  );
}

function AddQuestion({ on, by, act }: { on: ExamSession | SignedSitting; by: string; act: Act }) {
  const [text, setText] = useState('');
  const [module, setModule] = useState('maths');
  const [marks, setMarks] = useState('');
  return (
    <form className="exq-add" onSubmit={(e) => {
      e.preventDefault();
      act('Question added. It needs approval.', () => {
        const out = on.addQuestion({ text, module, marks: marks === '' ? undefined : Number(marks) }, by);
        if (out instanceof Promise) return out.then(() => setText(''));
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

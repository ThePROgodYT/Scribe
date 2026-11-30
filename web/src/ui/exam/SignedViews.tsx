// What a signed sitting adds to the exam area (core/exam/signed does the work; this only shows it).
// The examiner's secret is read from an uncontrolled field at the moment it is used, and the field is emptied: it is
// never in React state, in the page's data, in storage or in a file.

import { useEffect, useRef, useState } from 'react';
import { ExamSession, defaultCompensatory } from '../../core/exam';
import { ScribeServer, SignedSitting, WITHHELD_UNKNOWN, rememberSigned } from '../../core/exam/signed';
import { apiBase } from '../exports/backend';
import { jsonFile, saveFile } from '../exports/formats';
import type { Announce } from './CandidateView';
import { EXAM_MODULES } from './paper';

export const REISSUE_NOTE = 'The server issues a new token for this. The one it issued before for this role stops working everywhere, so a device still using it is shut out.';

/** One use of the examiner's secret. `run` gets it as an argument and nothing here keeps it. */
export function SecretForm(props: { label?: string; button: string; note?: string; run: (secret: string) => Promise<void>; onDone: () => void; announce: Announce; children?: React.ReactNode }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form className="secret-form" onSubmit={async (e) => {
      e.preventDefault();
      const el = ref.current!;
      const secret = el.value;
      el.value = '';
      setError('');
      if (!secret) {
        setError('Type the examiner’s secret first.');
        el.focus();
        return;
      }
      setBusy(true);
      props.announce({ say: 'Asking the server.', politeness: 'polite' });
      try {
        await props.run(secret);
        setBusy(false);
        props.onDone();
      } catch (x) {
        const msg = (x as Error).message;
        setBusy(false);
        setError(msg);
        props.announce({ say: msg, politeness: 'assertive' });
        ref.current?.focus();
      }
    }}>
      {props.children}
      <label className="field">{props.label ?? 'Examiner’s secret'}
        <input ref={ref} type="password" autoComplete="off" spellCheck={false} disabled={busy} />
      </label>
      <p className="fine">The secret is sent once, to the SCRIBE server at {apiBase()}, and is not kept on this page. {props.note}</p>
      <div className="exam-btns">
        <button type="submit" className="primary" disabled={busy}>{props.button}</button>
      </div>
      <p role="status">{busy ? 'Asking the server…' : ''}</p>
      {error && <p className="exam-notice bad"><span aria-hidden="true">⚠</span> {error}</p>}
    </form>
  );
}

const TONE = { ok: { icon: '✔', word: 'Signed, up to date' }, waiting: { icon: '…', word: 'Signed, waiting' }, bad: { icon: '⚠', word: 'Not all of it is signed' } };

/** The state of the signed record, in words. Not a live region: changes are announced once, by the stage. */
export function SignedBanner({ x }: { x: SignedSitting }) {
  const st = x.status();
  const tone = TONE[st.tone];
  return (
    <section className={`exam-banner signed-banner${st.tone === 'bad' ? ' exam-banner-strong' : ''}`} aria-label="Signed record">
      <p><strong><span aria-hidden="true">{tone.icon}</span> {st.halted ? 'No longer signed' : tone.word}.</strong> {st.text}</p>
      {st.link !== 'up' && !st.halted && <button type="button" onClick={() => x.retryNow()}>Try the server now</button>}
    </section>
  );
}

/** How the sitting is recorded, chosen before it starts. Unsigned is the default and needs no server. */
export function RecordChoice({ s, announce, onSigned }: { s: ExamSession; announce: Announce; onSigned: (x: SignedSitting) => void }) {
  const [signed, setSigned] = useState(false);
  const [candidate, setCandidate] = useState('');
  const [pin, setPin] = useState('');
  const [checked, setChecked] = useState('');
  const made = useRef<SignedSitting>();
  const server = () => new ScribeServer({ base: apiBase(), pinnedKey: pin.trim() || undefined });
  const check = async () => {
    let text: string;
    try {
      const p = await server().probe();
      text = p.ok
        ? `This is a SCRIBE server that can sign. Key ${p.key.kid}, public key ${p.key.publicKey}. ${pin.trim() ? 'It is the key you pinned.' : 'A key fetched from the server it vouches for proves little: compare it with one obtained another way, and paste that one above.'}`
        : p.message;
    } catch (e) {
      text = (e as Error).message;
    }
    setChecked(text);
    announce({ say: text, politeness: 'polite' });
  };
  return (
    <section aria-labelledby="ex-rec">
      <h3 id="ex-rec">How this sitting is recorded</h3>
      <div className="toggle" role="radiogroup" aria-labelledby="ex-rec">
        <button type="button" role="radio" aria-checked={!signed} className={!signed ? 'on' : ''} onClick={() => setSigned(false)}>Unsigned (offline)</button>
        <button type="button" role="radio" aria-checked={signed} className={signed ? 'on' : ''} onClick={() => setSigned(true)}>Signed (server)</button>
      </div>
      {!signed ? (
        <p className="fine">Everything stays on this device and no server is used. The answer script is hash-chained, not signed.</p>
      ) : (
        <SecretForm
          button="Make this a signed sitting"
          announce={announce}
          run={async (secret) => {
            const p = s.paper();
            made.current = await SignedSitting.create({
              server: server(), modules: EXAM_MODULES, candidate: candidate.trim(), secret,
              paper: { ...p, compensatoryMinutes: p.compensatoryMinutes === defaultCompensatory(p.baseMinutes) ? undefined : p.compensatoryMinutes, questions: p.questions.map(({ id: _id, ...q }) => q) },
            });
          }}
          onDone={() => {
            rememberSigned(made.current!);
            announce({ say: 'A signed sitting was made on the server. The mode is now fixed. Approve the questions.', politeness: 'polite' });
            onSigned(made.current!);
          }}
        >
          <p className="fine">The server keeps its own copy with its own clock and signs it at sign-off. The exam then needs the server: words said while it cannot be reached are kept here and sent later, and words that arrive after it has closed are not part of the signed answer. The mode ({s.mode}) is fixed when the sitting is made. Approvals are given again.</p>
          <label className="field">Candidate’s name or number (as the server will record it)
            <input type="text" value={candidate} onChange={(e) => setCandidate(e.target.value)} maxLength={200} autoComplete="off" />
          </label>
          <label className="field">The server’s public key, if you have it from somewhere else (optional)
            <input type="text" value={pin} onChange={(e) => setPin(e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
          <div className="exam-btns"><button type="button" onClick={() => void check()}>Check the server</button></div>
          <p role="status" className="signed-check">{checked}</p>
        </SecretForm>
      )}
    </section>
  );
}

/** The console of a signed sitting, before the examiner has shown the secret. */
export function UnlockConsole({ x, announce, onBack }: { x: SignedSitting; announce: Announce; onBack?: () => void }) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), []);
  return (
    <section className="examiner" aria-labelledby="ul-h">
      <h2 id="ul-h" ref={head} tabIndex={-1}>The examiner console is locked</h2>
      <SignedBanner x={x} />
      <SecretForm button="Open the console" note={REISSUE_NOTE} announce={announce} run={(secret) => x.unlockConsole(secret)} onDone={() => announce({ say: 'The console is open.', politeness: 'polite' })} />
      {onBack && <div className="exam-btns"><button type="button" onClick={onBack}>Give the device back to the candidate</button></div>}
    </section>
  );
}

/** The sitting stopped being signed: what can still be done. */
export function HaltedConsole({ x, children }: { x: SignedSitting; children?: React.ReactNode }) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), []);
  return (
    <section className="examiner" aria-labelledby="hl-h">
      <h2 id="hl-h" ref={head} tabIndex={-1}>This sitting is no longer signed</h2>
      <SignedBanner x={x} />
      <p>Nothing more is sent to the server, and examiner actions cannot be carried out here. The candidate’s words are all on this device. Save them with “Leave the exam” before closing this page. The server keeps what it had received.</p>
      {children}
    </section>
  );
}

/** After submission: the server's signed record, checked here and compared with the local copy. */
export function SignedRecord({ x, s, announce }: { x: SignedSitting; s: ExamSession; announce: Announce }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const tell = (text: string, bad = false) => {
    setMsg(text);
    announce({ say: text, politeness: bad ? 'assertive' : 'polite' });
  };
  const rec = x.record;
  const c = rec?.check;
  const word = c && { valid: 'The signature is valid.', invalid: 'The signature is NOT valid.', unsupported: 'The signature was NOT checked: this browser cannot check Ed25519.' }[c.signature];
  const own = s.withheld();
  const missing = x.missing();
  return (
    <section aria-labelledby="sr-h" className="downloads">
      <h3 id="sr-h">The server’s signed record</h3>
      {!c && <p>The record is downloaded and checked at sign-off.</p>}
      {c && (
        <>
          <p><span aria-hidden="true">{c.same ? '✔' : '⚠'}</span> {c.same ? (c.signature === 'valid' ? 'The signed record is genuine and holds the same words and changes as the copy on this device.' : 'The record holds the same words and changes as the copy on this device, but its signature was not checked.') : 'The signed record and the copy on this device do not agree, or the record has problems.'}</p>
          <p className="fine">{word} Key {c.kid}. {c.keyNote} Digest: <code className="hash-full">{c.digest}</code></p>
          {c.problems.length > 0 && <><h4>Problems with the record</h4><ul>{c.problems.map((p) => <li key={p}><span aria-hidden="true">⚠</span> {p}</li>)}</ul></>}
          {c.differences.length > 0 && <><h4>How the copy on this device differs</h4><ul>{c.differences.map((p) => <li key={p}><span aria-hidden="true">⚠</span> {p}</li>)}</ul></>}
          <p className="fine">{c.notCompared}</p>
        </>
      )}
      {missing.length > 0 && <><h4>Not confirmed in the signed answer</h4><MissingList missing={missing} /></>}
      <p><strong>Withheld, in the server’s record:</strong> {WITHHELD_UNKNOWN}</p>
      <p><strong>Withheld, worked out on this device:</strong> {own.length ? own.map((w) => `question ${w.number}: ${w.count}`).join('; ') : 'no objects'}.</p>
      <div className="exam-btns">
        {s.state === 'signed_off' && (
          <button type="button" disabled={busy} onClick={async () => {
            setBusy(true);
            try {
              const r = await x.fetchRecord();
              tell(r.same ? 'The signed record was downloaded and checked. It agrees with the copy on this device.' : 'The signed record was downloaded. It does not agree, or has problems: see the list.', !r.same);
            } catch (e) {
              tell((e as Error).message, true);
            }
            setBusy(false);
          }}>Download and check the signed record again</button>
        )}
        {rec && <button type="button" onClick={() => tell(saveFile(jsonFile('scribe-signed-record.json', rec.envelope)) ? 'The signed record was saved.' : 'This browser cannot save files from here.')}>Save the signed record (JSON)</button>}
        {x.receipt && <button type="button" onClick={() => tell(saveFile(jsonFile('scribe-sign-off-receipt.json', x.receipt)) ? 'The sign-off receipt was saved. Keep it somewhere else than the record.' : 'This browser cannot save files from here.')}>Save the sign-off receipt (JSON)</button>}
      </div>
      <p role="status">{msg}</p>
    </section>
  );
}

export function MissingList({ missing }: { missing: ReturnType<SignedSitting['missing']> }) {
  return (
    <ul className="missing-list">
      {missing.map((m) => (
        <li key={m.id}>
          Question {m.number}: {m.why ?? 'not sent yet.'}
          {m.words.length > 0 && <ul>{m.words.map((w, i) => <li key={i}>Words: “{w}”{m.keptLate.includes(w) ? ' (the server keeps them in its late record, outside the answer)' : ''}</li>)}</ul>}
          {m.changes > 0 && <p className="fine">{m.changes} change{m.changes === 1 ? '' : 's'} to the written answer.</p>}
        </li>
      ))}
    </ul>
  );
}

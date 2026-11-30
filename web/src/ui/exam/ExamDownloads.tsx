// After submission: the examiner's downloads, and "Verify a bundle file".

import { useRef, useState } from 'react';
import { ExamSession, verifyBundle } from '../../core/exam';
import type { ExportDoc } from '../../core/doc';
import { signedOf, signingStatement } from '../../core/exam/signed';
import { checkHealth } from '../exports/backend';
import { runExport } from '../exports/exportRun';
import { FORMAT_LABEL, jsonFile, saveFile } from '../exports/formats';
import type { Announce } from './CandidateView';
import { answerScriptDoc, reportDoc, transcriptDoc } from './answerScript';

const DOC_FORMATS = ['html', 'markdown', 'latex', 'docx', 'pdf'] as const;

export function VerifyBundleFile({ announce }: { announce?: Announce }) {
  const [result, setResult] = useState<{ ok: boolean; name: string; problems: string[] } | undefined>();
  const input = useRef<HTMLInputElement>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    let text = '';
    try {
      text = await file.text();
    } catch {
      setResult({ ok: false, name: file.name, problems: ['The file could not be read.'] });
      return;
    }
    const v = verifyBundle(text);
    setResult({ ok: v.ok, name: file.name, problems: v.problems });
    announce?.({ say: v.ok ? 'The bundle file verifies.' : `The bundle file does not verify: ${v.problems.length} problem${v.problems.length === 1 ? '' : 's'}.`, politeness: v.ok ? 'polite' : 'assertive' });
  };
  return (
    <section aria-labelledby="vb-h" className="verify-file">
      <h4 id="vb-h">Verify a bundle file</h4>
      <p className="fine">Pick an answer bundle (.json). Its chains and every derived part are recomputed from the records in the file. Hash-chained, not signed.</p>
      <label className="field">Bundle file<input ref={input} type="file" accept=".json,application/json" onChange={(e) => void pick(e.target.files?.[0])} /></label>
      {result && (
        <div role="status" className={`exam-notice ${result.ok ? 'ok' : 'bad'}`}>
          {result.ok ? <p><span aria-hidden="true">✔</span> {result.name} verifies. Nothing in it disagrees with its own records.</p> : (
            <>
              <p><span aria-hidden="true">⚠</span> {result.name} does NOT verify:</p>
              <ul>{result.problems.map((p) => <li key={p}>{p}</li>)}</ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}

export function ExamDownloads({ s, announce, onBundleSaved }: { s: ExamSession; announce: Announce; onBundleSaved: () => void }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | undefined>();
  const [busy, setBusy] = useState(false);
  const [service, setService] = useState<string>('');
  const bundle = s.bundle();
  const signed = signedOf(s);
  const signing = signed && signingStatement(signed);
  const docs: { id: string; label: string; doc: ExportDoc }[] = [
    { id: 'script', label: 'Answer script', doc: answerScriptDoc(bundle, signing) },
    { id: 'transcript', label: 'Original-intent transcript', doc: transcriptDoc(bundle, signing) },
    { id: 'report', label: 'Transformation report', doc: reportDoc(bundle, signing) },
  ];
  const tell = (ok: boolean, text: string) => {
    setMsg({ ok, text });
    announce({ say: text, politeness: ok ? 'polite' : 'assertive' });
  };
  return (
    <section aria-labelledby="dl-h" className="downloads">
      <h3 id="dl-h">Downloads for the examiner</h3>
      <p className="fine"><strong>Status: {bundle.status}.</strong> Verification hash (SHA-256): <code className="hash-full">{bundle.verificationHash}</code>. There is no QR code (no QR encoder here could be checked against an independent one). {bundle.notice}</p>
      {signing && <p className="fine"><strong>Signing:</strong> {signing} It is printed in each document below. The signed file is the server’s record, above; these files and the bundle are not signed.</p>}
      <table className="var-table">
        <caption className="sr-only">Documents and formats</caption>
        <thead><tr><th scope="col">Document</th>{DOC_FORMATS.map((f) => <th key={f} scope="col">{FORMAT_LABEL[f]}</th>)}</tr></thead>
        <tbody>
          {docs.map((d) => (
            <tr key={d.id}>
              <th scope="row">{d.label}</th>
              {DOC_FORMATS.map((f) => (
                <td key={f}>
                  <button type="button" disabled={busy} aria-label={`${d.label} as ${FORMAT_LABEL[f]}`} onClick={async () => {
                    setBusy(true);
                    const r = await runExport(d.doc, f);
                    setBusy(false);
                    tell(r.ok, r.message);
                  }}>{FORMAT_LABEL[f].replace(' (.docx)', '')}</button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="exam-btns">
        <button type="button" onClick={() => {
          const ok = saveFile(jsonFile('scribe-answer-bundle.json', bundle));
          if (ok) onBundleSaved();
          tell(ok, ok ? 'The bundle JSON was saved.' : 'This browser cannot save files from here.');
        }}>Download the bundle (JSON)</button>
        <button type="button" onClick={async () => {
          const h = await checkHealth();
          setService(h.ok ? `The export service is running (pandoc ${h.pandoc}, typst ${h.typst}).` : h.message);
        }}>Check the export service</button>
      </div>
      <p className="fine">LaTeX, HTML and Markdown are made in this browser. Word and PDF come from the export service and need it running; without it the other formats still work.</p>
      {service && <p role="status">{service}</p>}
      <p role="status" className={msg ? `exam-notice ${msg.ok ? 'ok' : 'bad'}` : undefined}>{msg ? <><span aria-hidden="true">{msg.ok ? '✔' : '⚠'}</span> {msg.text}</> : ''}</p>
      <VerifyBundleFile announce={announce} />
    </section>
  );
}

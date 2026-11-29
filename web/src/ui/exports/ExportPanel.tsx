// The export buttons of a practice demo. Four formats are made in the browser; Word and PDF need the
// export service, and say so when it is not there.

import { useState } from 'react';
import type { AirStore } from '../../core/air/store';
import { apiBase, checkHealth } from './backend';
import { demoDoc, exportDemo } from './demoExport';
import { FORMATS, FORMAT_LABEL, ExportFormat, isRemote } from './formats';

export function ExportPanel({ store, title, onResult }: { store: AirStore; title: string; onResult: (ok: boolean, message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [service, setService] = useState('');
  const { doc } = demoDoc(store, title);
  const none = !doc.blocks.length && !store.ledger.all().length;
  const go = async (f: ExportFormat) => {
    setBusy(true);
    const r = await exportDemo(store, title, f);
    setBusy(false);
    onResult(r.ok, r.message);
  };
  return (
    <section className="export-panel" aria-label="Export">
      <h3>Export</h3>
      <div className="exam-btns" role="group" aria-label="Export formats">
        {FORMATS.map((f) => (
          <button key={f} type="button" disabled={busy || none} onClick={() => void go(f)} title={isRemote(f) ? 'Made by the export service' : 'Made in this browser'}>
            {FORMAT_LABEL[f]}
          </button>
        ))}
        <button type="button" onClick={async () => {
          const h = await checkHealth();
          setService(h.ok ? `The export service is running at ${h.base} (pandoc ${h.pandoc}, typst ${h.typst}).` : h.message);
        }}>Check the export service</button>
      </div>
      <p className="fine">
        The answer only: no checks, held changes or tests. Words SCRIBE could not read are included as typed. LaTeX, HTML, Markdown and AIR JSON are made here, offline. Word and PDF come from the export service at {apiBase()} and need it running. Voice: “export as Word”, “PDF”, “LaTeX”, “HTML”, “Markdown”, “JSON”.
      </p>
      {service && <p role="status">{service}</p>}
    </section>
  );
}

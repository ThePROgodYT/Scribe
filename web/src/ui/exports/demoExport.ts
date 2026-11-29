// Exporting the document of a practice demo, in any mode. The answer only; withheld objects are left out and counted.

import type { AirStore } from '../../core/air/store';
import { RunDeps, RunResult, runExport } from './exportRun';
import { ExportFormat, FORMAT_LABEL, airFile, saveFile } from './formats';
import { exportDoc } from './subjectDoc';

export interface DemoExportResult extends RunResult {
  withheld: number;
}

export function demoDoc(store: AirStore, title: string) {
  const all = store.all();
  const held = all.filter((n) => store.withheld(n.id));
  const shown = all.filter((n) => !store.withheld(n.id));
  return { doc: exportDoc(title, shown), withheld: held.filter((n) => n.parent === null).length };
}

export async function exportDemo(store: AirStore, title: string, format: ExportFormat, deps: RunDeps = {}): Promise<DemoExportResult> {
  const { doc, withheld } = demoDoc(store, title);
  const note = withheld ? ` ${withheld} object${withheld === 1 ? ' was' : 's were'} left out because ${withheld === 1 ? 'it does' : 'they do'} not map to your own words.` : '';
  if (format === 'json') {
    if (!store.all().length && !store.ledger.all().length) return { ok: false, message: 'There is nothing to export yet.', withheld };
    const ok = (deps.save ?? saveFile)(airFile(store, title));
    return { ok, message: ok ? `${FORMAT_LABEL.json} file saved: the whole record (your words, every change, hashes).${note}` : 'This browser cannot save files from here.', withheld };
  }
  if (!doc.blocks.length) return { ok: false, message: `There is nothing to export yet.${note}`, withheld };
  const r = await runExport(doc, format, deps);
  return { ...r, message: r.message + note, withheld };
}

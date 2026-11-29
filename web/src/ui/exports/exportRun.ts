// One export, start to finish: figures to PNG, the format, the file saved. The messages are what the page
// announces, so they say exactly what happened.

import type { ExportDoc } from '../../core/doc';
import { exportViaBackend } from './backend';
import { Rasteriser, rasteriseDoc, canvasRasteriser } from './figures';
import { ExportFormat, FORMAT_LABEL, FileOut, isRemote, localFile, saveBlob, saveFile } from './formats';

export interface RunDeps {
  fetch?: typeof fetch;
  raster?: Rasteriser;
  save?: (f: FileOut) => boolean;
  saveBlob?: (b: Blob, name: string) => boolean;
  /** the base URL of the export service (tests) */
  base?: string;
}

export interface RunResult {
  ok: boolean;
  message: string;
  /** a refusal because the service is not there: everything else still works */
  offline?: boolean;
}

function figureNote(r: { figures: number; drawn: number; textOnly: number }): string {
  if (!r.figures) return '';
  return r.textOnly ? ` ${r.drawn} of ${r.figures} figure${r.figures === 1 ? '' : 's'} drawn; ${r.textOnly} could not be drawn here and ${r.textOnly === 1 ? 'is' : 'are'} in the file as a text description.` : ` ${r.figures} figure${r.figures === 1 ? '' : 's'} included.`;
}

/** Builds and saves one file of an ExportDoc. `json` is not a document format: callers save it themselves. */
export async function runExport(doc: ExportDoc, format: Exclude<ExportFormat, 'json'>, deps: RunDeps = {}): Promise<RunResult> {
  const save = deps.save ?? saveFile;
  const { doc: ready, report } = await rasteriseDoc(doc, deps.raster ?? canvasRasteriser);
  if (isRemote(format)) {
    const r = await exportViaBackend(ready, format, deps.fetch ?? fetch, deps.base);
    if (!r.ok) return { ok: false, message: r.message, offline: r.kind === 'offline' || r.kind === 'wrong_service' };
    const left = r.figuresLeftOut ? ` ${r.figuresLeftOut} figure${r.figuresLeftOut === 1 ? '' : 's'} could not be drawn here, so ${r.figuresLeftOut === 1 ? 'its' : 'their'} text description stands in.` : '';
    const ok = (deps.saveBlob ?? saveBlob)(r.blob, r.filename);
    return ok
      ? { ok: true, message: `${FORMAT_LABEL[format]} file saved: ${r.filename}.${figureNote({ ...report, textOnly: 0 })}${left}${r.checkedHash ? ' Its hash matched the one the service reported.' : ''}` }
      : { ok: false, message: 'This browser cannot save files from here.' };
  }
  const file = localFile(ready, format);
  return save(file) ? { ok: true, message: `${FORMAT_LABEL[format]} file saved: ${file.name}.${figureNote(report)}` } : { ok: false, message: 'This browser cannot save files from here.' };
}

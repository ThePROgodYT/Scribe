// File download for the code demo, and the browser half of the export voice commands.
// The file contents come from the stored views: the .py is exactly the rendered Python, and
// the HTML page holds the answer only (no test results, no checks, no AI tests).

import { stripPrefix } from '../core/edit';
import { AirStore } from '../core/air/store';
import { docOf } from '../demos/code';
import { exportHtml, pythonSource } from '../demos/codeRender';

export type CodeExportFormat = 'python' | 'html';

export function exportFile(store: AirStore, format: CodeExportFormat): { name: string; mime: string; data: string } | undefined {
  const d = docOf(store);
  if (!d) return undefined;
  const base = d.alg.payload.name;
  return format === 'python'
    ? { name: `${base}.py`, mime: 'text/x-python', data: pythonSource(d.py.payload.lines) }
    : { name: `${base}.html`, mime: 'text/html', data: exportHtml(d.alg.payload, d.pseudo.payload.lines, d.py.payload.lines, d.flow.payload.scene) };
}

/** Offers the file to the browser. Returns false where there is no download support (tests, old browsers). */
export function downloadCode(store: AirStore, format: CodeExportFormat): boolean {
  const f = exportFile(store, format);
  if (!f || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
  const url = URL.createObjectURL(new Blob([f.data], { type: f.mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = f.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/** The voice path for the actions only the browser can do. The engine has already said what it is doing. */
export function performCodeVoiceAction(store: AirStore, input: string): string | undefined {
  const t = stripPrefix(input).body.replace(/[.?!]+$/, '');
  const m = t.match(/^export(?: (?:it|this|the))?(?: as)?(?: the)? (python(?: file)?|py|code|html|printable|print(?: view)?|all three views|page)$/i);
  if (!m) return undefined;
  const html = /html|print|three|page/i.test(m[1]);
  return downloadCode(store, html ? 'html' : 'python') ? undefined : 'This browser cannot save files from here.';
}

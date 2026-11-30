// File download for the writing demo, and the browser half of the export voice commands.
// The files hold the answer only: no held changes, no diffs, no cut plan, no checks.

import { stripPrefix } from '../core/edit';
import { AirStore } from '../core/air/store';
import { Block } from '../demos/writingTypes';
import { blockNodes } from '../demos/writing';
import { exportHtml, exportMarkdown } from '../demos/writingExport';

export type WritingExportFormat = 'markdown' | 'html';

/** Only blocks that map to the student's words are exported: in exam modes a withheld block is left out. */
export function exportFile(store: AirStore, format: WritingExportFormat): { name: string; mime: string; data: string } | undefined {
  const blocks = blockNodes(store).filter((n) => !store.withheld(n.id)).map((n) => n.payload as Block);
  if (!blocks.length) return undefined;
  return format === 'markdown'
    ? { name: 'answer.md', mime: 'text/markdown', data: exportMarkdown(blocks) }
    : { name: 'answer.html', mime: 'text/html', data: exportHtml(blocks) };
}

export function downloadWriting(store: AirStore, format: WritingExportFormat): boolean {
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
export function performWritingVoiceAction(store: AirStore, input: string): string | undefined {
  const t = stripPrefix(input).body.replace(/[.?!]+$/, '');
  const m = t.match(/^export(?: (?:it|this|the|my answer))?(?: as)?(?: an?)?(?: the)? (markdown|md|html|web ?page|page)$/i);
  if (!m) return undefined;
  const md = /markdown|md/i.test(m[1]);
  return downloadWriting(store, md ? 'markdown' : 'html') ? undefined : 'This browser cannot save files from here.';
}

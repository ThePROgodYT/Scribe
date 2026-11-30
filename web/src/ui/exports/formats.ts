// Making and saving export files. LaTeX, HTML, Markdown and AIR JSON are made here, offline.
// Word and PDF come from the export service (backend.ts).

import { stripPrefix } from '../../core/edit';
import { ExportDoc, latexAssets, toHtml, toLatex, toMarkdown } from '../../core/doc';
import { exportAir } from '../../core/exam';
import type { AirStore } from '../../core/air/store';

export type LocalFormat = 'latex' | 'html' | 'markdown' | 'json';
export type RemoteFormat = 'docx' | 'pdf';
export type ExportFormat = LocalFormat | RemoteFormat;

export const FORMAT_LABEL: Record<ExportFormat, string> = { latex: 'LaTeX', html: 'HTML', markdown: 'Markdown', json: 'AIR JSON', docx: 'Word (.docx)', pdf: 'PDF' };
export const FORMATS: ExportFormat[] = ['latex', 'html', 'markdown', 'json', 'docx', 'pdf'];
export const isRemote = (f: ExportFormat): f is RemoteFormat => f === 'docx' || f === 'pdf';

/** "export as Word / PDF / LaTeX / HTML / Markdown / JSON" */
export function parseExportCommand(text: string): ExportFormat | undefined {
  const t = stripPrefix(text).body.replace(/[.?!]+$/, '').toLowerCase();
  const m = t.match(/^export(?: (?:it|this|the answer|my answer|the document|everything))?(?: as)?(?: an?)?(?: the)? (word(?: document| file)?|docx|pdf|latex|tex|html|markdown|md|json|air(?: json)?)$/);
  if (!m) return undefined;
  const w = m[1];
  if (/^(word|docx)/.test(w)) return 'docx';
  if (w === 'pdf') return 'pdf';
  if (w === 'latex' || w === 'tex') return 'latex';
  if (w === 'html') return 'html';
  if (w === 'markdown' || w === 'md') return 'markdown';
  return 'json';
}

export interface FileOut {
  name: string;
  mime: string;
  data: BlobPart;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'scribe';

// ------------------------------------------------------------------ a small zip (stored, no compression)
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const u16 = (n: number) => [n & 255, (n >>> 8) & 255];
const u32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];

export function zip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const out: number[] = [];
  const central: number[] = [];
  const enc = new TextEncoder();
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const offset = out.length;
    out.push(...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(f.data.length), ...u32(f.data.length), ...u16(name.length), ...u16(0), ...name);
    for (const b of f.data) out.push(b);
    central.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(f.data.length), ...u32(f.data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...name);
  }
  const start = out.length;
  out.push(...central);
  out.push(...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(central.length), ...u32(start), ...u16(0));
  return Uint8Array.from(out);
}

const fromBase64 = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** LaTeX with its figures: a .tex alone, or a .zip of the .tex and the PNG files it refers to. */
export function latexFile(doc: ExportDoc): FileOut {
  const base = slug(doc.title);
  const tex = toLatex(doc);
  const assets = latexAssets(doc);
  if (!assets.length) return { name: `${base}.tex`, mime: 'application/x-tex', data: tex };
  const enc = new TextEncoder();
  const data = zip([{ name: `${base}.tex`, data: enc.encode(tex) }, ...assets.map((a) => ({ name: a.name, data: fromBase64(a.base64) }))]);
  return { name: `${base}-latex.zip`, mime: 'application/zip', data: data as BlobPart };
}

/** The three offline document formats. */
export function localFile(doc: ExportDoc, format: Exclude<LocalFormat, 'json'>): FileOut {
  const base = slug(doc.title);
  if (format === 'latex') return latexFile(doc);
  if (format === 'html') return { name: `${base}.html`, mime: 'text/html', data: toHtml(doc) };
  return { name: `${base}.md`, mime: 'text/markdown', data: toMarkdown(doc) };
}

export function airFile(store: AirStore, title: string): FileOut {
  return { name: `${slug(title)}.air.json`, mime: 'application/json', data: `${JSON.stringify(exportAir(store), null, 2)}\n` };
}

export const jsonFile = (name: string, value: unknown): FileOut => ({ name, mime: 'application/json', data: `${JSON.stringify(value, null, 2)}\n` });

/** Offers the file to the browser. false: this browser cannot save files from here. */
export function saveFile(f: FileOut): boolean {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof document === 'undefined') return false;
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

export function saveBlob(blob: Blob, name: string): boolean {
  return saveFile({ name, mime: blob.type, data: blob });
}

// Client for the SCRIBE export service (backend/README.md). Word and PDF only: every other format is made
// in the browser, and exam modes never need the service.
//
// Port 8000 may belong to some other program. Before any student content leaves the page, /v1/health must
// answer with SCRIBE's own shape. Anything else: nothing is sent.

import { cleanText } from '../../core/doc/safe';
import type { DocBlock, ExportDoc, Inline } from '../../core/doc';

export const DEFAULT_API = 'http://127.0.0.1:8000';

export function apiBase(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_SCRIBE_API;
  return (env && env.trim() ? env.trim() : DEFAULT_API).replace(/\/+$/, '');
}

export type BackendFailure =
  | { ok: false; kind: 'offline'; message: string }
  | { ok: false; kind: 'wrong_service'; message: string }
  | { ok: false; kind: 'problem'; message: string; status: number; code?: string; title?: string; detail?: string }
  | { ok: false; kind: 'bad_response'; message: string };

export interface Health {
  ok: true;
  base: string;
  pandoc: string;
  typst: string;
}

const OFFLINE_NOTE = 'Everything else works offline: LaTeX, HTML, Markdown and AIR JSON are made in this browser, and exam modes never need the export service.';

export const offlineMessage = (base: string): string =>
  `The export service is not reachable at ${base}. Word and PDF files need it (make backend). ${OFFLINE_NOTE}`;

export const wrongServiceMessage = (base: string): string =>
  `Something answers at ${base}, but it is not the SCRIBE export service, so nothing was sent. Start SCRIBE's service on a free port and set VITE_SCRIBE_API. ${OFFLINE_NOTE}`;

type Fetch = typeof fetch;

/** SCRIBE's /v1/health shape: {status:"ok", pandoc:{version,...}, typst:{...}}. */
export function isScribeHealth(x: unknown): x is { status: 'ok'; pandoc: { version?: unknown }; typst: unknown } {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || o.status !== 'ok') return false;
  const p = o.pandoc as Record<string, unknown> | null;
  if (!p || typeof p !== 'object' || typeof p.version !== 'string' || typeof p.api_version === 'undefined') return false;
  return typeof o.typst === 'object' && o.typst !== null;
}

async function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await run(ctl.signal);
  } finally {
    clearTimeout(timer);
  }
}

export async function checkHealth(f: Fetch = fetch, base = apiBase()): Promise<Health | BackendFailure> {
  let res: Response;
  try {
    res = await withTimeout(4000, (signal) => f(`${base}/v1/health`, { method: 'GET', signal, cache: 'no-store', credentials: 'omit' }));
  } catch {
    return { ok: false, kind: 'offline', message: offlineMessage(base) };
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, kind: 'wrong_service', message: wrongServiceMessage(base) };
  }
  if (!res.ok || !isScribeHealth(body)) return { ok: false, kind: 'wrong_service', message: wrongServiceMessage(base) };
  const typst = body.typst as Record<string, unknown>;
  return { ok: true, base, pandoc: String(body.pandoc.version), typst: String(typst.version ?? 'unknown') };
}

// ------------------------------------------------------------------ the document that is sent
const clean = (s: string) => cleanText(s);
const cleanInline = (x: Inline): Inline => (x.t === 'math' ? { t: 'math', tex: clean(x.tex) } : ({ ...x, s: clean(x.s) } as Inline));
const cleanInlines = (xs: Inline[]) => xs.map(cleanInline);

/**
 * What the service accepts: control characters that cannot live in a document become U+FFFD (visible),
 * and a figure with no PNG is left out (its text description is a paragraph of its own).
 */
export function forBackend(doc: ExportDoc): { doc: ExportDoc; figuresLeftOut: number } {
  let left = 0;
  const blocks: DocBlock[] = [];
  for (const b of doc.blocks) {
    switch (b.k) {
      case 'heading':
      case 'para': blocks.push({ ...b, inlines: cleanInlines(b.inlines) }); break;
      case 'list': blocks.push({ ...b, items: b.items.map(cleanInlines) }); break;
      case 'math': blocks.push({ k: 'math', tex: clean(b.tex), ...(b.alt ? { alt: clean(b.alt).slice(0, 2000) } : {}) }); break;
      case 'code': blocks.push({ k: 'code', ...(b.lang ? { lang: b.lang } : {}), text: clean(b.text) }); break;
      case 'table': blocks.push({ k: 'table', header: b.header.map(cleanInlines), rows: b.rows.map((r) => r.map(cleanInlines)), ...(b.caption ? { caption: clean(b.caption).slice(0, 2000) } : {}) }); break;
      case 'image':
        if (b.png_base64) blocks.push({ k: 'image', png_base64: b.png_base64, alt: clean(b.alt).slice(0, 2000) || 'Figure' });
        else left++;
        break;
    }
  }
  return { doc: { title: clean(doc.title).slice(0, 300) || 'Document', lang: /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/.test(doc.lang) ? doc.lang : 'en', blocks }, figuresLeftOut: left };
}

// ------------------------------------------------------------------ the export call
export interface Exported {
  ok: true;
  blob: Blob;
  filename: string;
  sha256?: string;
  checkedHash: boolean;
  figuresLeftOut: number;
}

async function hex(buf: ArrayBuffer): Promise<string | undefined> {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
  if (!subtle) return undefined;
  const d = new Uint8Array(await subtle.digest('SHA-256', buf));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'document';

/** Problem+json detail, shown as it is. */
export function problemMessage(status: number, body: unknown): { message: string; code?: string; title?: string; detail?: string } {
  const o = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const detail = typeof o.detail === 'string' ? o.detail : undefined;
  const title = typeof o.title === 'string' ? o.title : undefined;
  const code = typeof o.code === 'string' ? o.code : undefined;
  const message = `The export service refused this (${status}${code ? ` ${code}` : ''}): ${[title, detail].filter(Boolean).join('. ') || 'no detail given'}`;
  return { message, code, title, detail };
}

export async function exportViaBackend(doc: ExportDoc, format: 'docx' | 'pdf', f: Fetch = fetch, base = apiBase()): Promise<Exported | BackendFailure> {
  const health = await checkHealth(f, base);
  if (!health.ok) return health; // nothing has been sent
  const { doc: body, figuresLeftOut } = forBackend(doc);
  let res: Response;
  try {
    res = await withTimeout(60000, (signal) =>
      f(`${base}/v1/exports`, { method: 'POST', signal, credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ format, doc: body }) }),
    );
  } catch {
    return { ok: false, kind: 'offline', message: `The export service stopped answering at ${base}. ${OFFLINE_NOTE}` };
  }
  if (!res.ok) {
    let problem: unknown;
    try {
      problem = await res.json();
    } catch {
      /* not JSON */
    }
    const p = problemMessage(res.status, problem);
    return { ok: false, kind: 'problem', status: res.status, ...p };
  }
  const buf = await res.arrayBuffer();
  const want = res.headers.get('X-Content-SHA256')?.toLowerCase() ?? undefined;
  const got = await hex(buf);
  if (want && got && want !== got) return { ok: false, kind: 'bad_response', message: 'The file that arrived does not match the hash the service reported, so it was not saved. Try again.' };
  const type = format === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf';
  return { ok: true, blob: new Blob([buf], { type }), filename: `${slug(doc.title)}.${format}`, sha256: got, checkedHash: !!(want && got), figuresLeftOut };
}

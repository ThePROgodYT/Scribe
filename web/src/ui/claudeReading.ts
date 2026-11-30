// The one place that sends a student's words towards Claude: POST /v1/parse of SCRIBE's own service, practice mode only.
// Two questions come first, and neither carries any words: is this SCRIBE's service, and could it ask Claude at all?
// Anything unexpected: nothing is sent.

import { isScribeHealth } from '../core/scribeHealth';
import type { ReadingOutcome } from '../core/reading';
import { apiBase } from './exports/backend';

type Fetch = typeof fetch;

const LOCAL = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i;
const no = (message: string): ReadingOutcome => ({ ok: false, message });

/** Where the words go first, in words. */
export const serviceName = (base = apiBase()): string => (LOCAL.test(base) ? `the SCRIBE service on this computer (${base})` : `the SCRIBE service at ${base}`);

const WAIT_STATUS = 4000;
const WAIT_READING = 70_000; // the service gives up first

async function json(f: Fetch, url: string, init: RequestInit, ms: number, signal?: AbortSignal): Promise<{ status: number; ok: boolean; body: unknown }> {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop);
  const timer = setTimeout(stop, ms);
  try {
    const res = await f(url, { ...init, signal: ctl.signal, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      body = undefined;
    }
    return { status: res.status, ok: res.ok, body };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

const field = (x: unknown, k: string): unknown => (x && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined);
const words = (x: unknown, k: string): string | undefined => {
  const v = field(x, k);
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : undefined;
};

export async function askClaude(text: string, opts: { lang?: string; signal?: AbortSignal; f?: Fetch; base?: string } = {}): Promise<ReadingOutcome> {
  const { lang, signal, f = fetch, base = apiBase() } = opts;
  const notHere = `SCRIBE’s service is not reachable at ${base}, so Claude was not asked and nothing was sent. Everything else works without it.`;
  try {
    const h = await json(f, `${base}/v1/health`, { method: 'GET' }, WAIT_STATUS, signal);
    if (!h.ok || !isScribeHealth(h.body)) return no(`Something answers at ${base}, but it is not SCRIBE’s service, so nothing was sent.`);
    const s = await json(f, `${base}/v1/parse`, { method: 'GET' }, WAIT_STATUS, signal);
    if (!s.ok || field(s.body, 'service') !== 'scribe-parse') return no('This SCRIBE service cannot ask Claude, so nothing was sent.');
    if (field(s.body, 'available') !== true) return no(`${words(s.body, 'detail') ?? 'This SCRIBE service cannot ask Claude.'} Nothing was sent.`);
  } catch {
    return no(notHere);
  }
  if (signal?.aborted) return no('Nothing was sent.');
  let r: Awaited<ReturnType<typeof json>>;
  try {
    const body = JSON.stringify({ mode: 'practice', text, ...(lang ? { lang } : {}) });
    r = await json(f, `${base}/v1/parse`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }, WAIT_READING, signal);
  } catch {
    return no('SCRIBE’s service did not answer. The words may have been sent.');
  }
  if (!r.ok) return no(words(r.body, 'detail') ?? `SCRIBE’s service refused this (${r.status}).`);
  const candidates = field(r.body, 'candidates');
  // an answer that does not call itself an AI proposal is not one this page knows how to label
  if (!Array.isArray(candidates) || field(r.body, 'actor') !== 'ai_proposal' || field(r.body, 'transform') !== 'T4') return no('SCRIBE’s service answered in a way this page does not understand.');
  const dropped = field(r.body, 'dropped');
  const count = dropped && typeof dropped === 'object' ? Object.values(dropped).reduce<number>((n, v) => n + (typeof v === 'number' && v > 0 ? Math.floor(v) : 0), 0) : 0;
  return { ok: true, candidates, dropped: count, model: words(r.body, 'model') };
}

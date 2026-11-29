// The export service client, with a mocked fetch only. Nothing here touches a network.
import type { ExportDoc } from '../../core/doc';
import { checkHealth, exportViaBackend, isScribeHealth, problemMessage } from './backend';
import { runExport } from './exportRun';

const BASE = 'http://127.0.0.1:9999';
const DOC: ExportDoc = { title: 'A secret title', lang: 'en', blocks: [{ k: 'para', inlines: [{ t: 'text', s: 'student words' }] }] };
const HEALTH = { status: 'ok', pandoc: { version: '3.1', api_version: [1, 23] }, typst: { version: '0.11' } };

const json = (body: unknown, init: ResponseInit = {}, type = 'application/json') =>
  new Response(JSON.stringify(body), { status: 200, ...init, headers: { 'Content-Type': type, ...(init.headers as object) } });

interface Call { url: string; method: string; body?: string }
function mock(handler: (c: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    const c = { url, method: init?.method ?? 'GET', body: init?.body as string | undefined };
    calls.push(c);
    return handler(c);
  }) as unknown as typeof fetch;
  return { f, calls };
}
const sha = async (b: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');

describe('the health check recognises SCRIBE, and only SCRIBE', () => {
  it('accepts the real shape', () => expect(isScribeHealth(HEALTH)).toBe(true));
  it.each([
    ['another app that answers ok', { status: 'ok' }],
    ['an app with a different shape', { healthy: true, version: '1' }],
    ['pandoc without a version', { status: 'ok', pandoc: {}, typst: {} }],
    ['an array', []],
    ['null', null],
  ])('rejects %s', (_n, body) => expect(isScribeHealth(body)).toBe(false));

  it('reports a healthy service', async () => {
    const { f } = mock(() => json(HEALTH));
    expect(await checkHealth(f, BASE)).toEqual({ ok: true, base: BASE, pandoc: '3.1', typst: '0.11' });
  });
  it('offline: a clear message, and that everything else works offline', async () => {
    const f = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    const r = await checkHealth(f, BASE);
    expect(r).toMatchObject({ ok: false, kind: 'offline' });
    expect((r as { message: string }).message).toMatch(/not reachable at http:\/\/127\.0\.0\.1:9999/);
    expect((r as { message: string }).message).toMatch(/Everything else works offline/);
  });
  it('a different service on the port: wrong_service, in every way it can answer', async () => {
    for (const make of [() => json({ hello: 'world' }), () => new Response('<html>nope</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }), () => new Response('', { status: 404 }), () => json(HEALTH, { status: 500 })]) {
      const r = await checkHealth(mock(make).f, BASE);
      expect(r).toMatchObject({ ok: false, kind: 'wrong_service' });
      expect((r as { message: string }).message).toMatch(/not the SCRIBE export service, so nothing was sent/);
    }
  });
});

describe('student content never goes to a service that is not SCRIBE', () => {
  it('wrong service: only the GET /v1/health is made, nothing is POSTed', async () => {
    const { f, calls } = mock(() => json({ status: 'ok' }));
    const r = await exportViaBackend(DOC, 'docx', f, BASE);
    expect(r).toMatchObject({ ok: false, kind: 'wrong_service' });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([`GET ${BASE}/v1/health`]);
    expect(JSON.stringify(calls)).not.toMatch(/student words|secret title/);
  });
  it('offline: nothing is POSTed either', async () => {
    const { f, calls } = mock(() => { throw new TypeError('down'); });
    expect(await exportViaBackend(DOC, 'pdf', f, BASE)).toMatchObject({ ok: false, kind: 'offline' });
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('GET');
  });
});

describe('the export call', () => {
  it('sends {format, doc} to /v1/exports after a good health check, and returns the file with its hash checked', async () => {
    const bytes = new TextEncoder().encode('PK-fake-docx').buffer as ArrayBuffer;
    const { f, calls } = mock((c) => (c.url.endsWith('/v1/health') ? json(HEALTH) : new Response(bytes, { status: 200, headers: { 'X-Content-SHA256': 'PLACEHOLDER' } })));
    // the hash header must be the real one: patch the handler once we know it
    const want = await sha(bytes);
    const f2 = (async (url: string, init?: RequestInit) => {
      const res = await f(url, init);
      return url.endsWith('/v1/exports') ? new Response(bytes, { status: 200, headers: { 'X-Content-SHA256': want } }) : res;
    }) as unknown as typeof fetch;
    const r = await exportViaBackend(DOC, 'docx', f2, BASE);
    expect(r).toMatchObject({ ok: true, filename: 'a-secret-title.docx', checkedHash: true });
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe(`${BASE}/v1/exports`);
    expect(JSON.parse(post.body!)).toEqual({ format: 'docx', doc: DOC });
  });
  it('a file whose hash differs from the one reported is not saved', async () => {
    const { f } = mock((c) => (c.url.endsWith('/v1/health') ? json(HEALTH) : new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'X-Content-SHA256': 'ab'.repeat(32) } })));
    expect(await exportViaBackend(DOC, 'pdf', f, BASE)).toMatchObject({ ok: false, kind: 'bad_response' });
  });
  it('shows the problem+json detail as the service gave it', async () => {
    const problem = { type: 'about:blank', title: 'Math could not be converted', status: 422, detail: 'Block 3: this is not an equation', code: 'unparseable' };
    const { f } = mock((c) => (c.url.endsWith('/v1/health') ? json(HEALTH) : json(problem, { status: 422 }, 'application/problem+json')));
    const r = await exportViaBackend(DOC, 'docx', f, BASE);
    expect(r).toMatchObject({ ok: false, kind: 'problem', status: 422, code: 'unparseable', detail: 'Block 3: this is not an equation' });
    expect((r as { message: string }).message).toBe('The export service refused this (422 unparseable): Math could not be converted. Block 3: this is not an equation');
  });
  it('a problem with no usable body still says something', () => {
    expect(problemMessage(500, undefined).message).toMatch(/500.*no detail given/);
  });
  it('runExport turns every outcome into one sentence for the page, and saves nothing on failure', async () => {
    const saved: string[] = [];
    const deps = { save: () => true, saveBlob: (_b: Blob, n: string) => (saved.push(n), true), raster: async () => undefined };
    const down = (async () => { throw new TypeError('x'); }) as unknown as typeof fetch;
    const r = await runExport(DOC, 'pdf', { ...deps, fetch: down, base: BASE });
    expect(r).toMatchObject({ ok: false, offline: true });
    expect(r.message).toMatch(/Everything else works offline/);
    expect(saved).toEqual([]);
    // the offline formats need no service at all
    const local = await runExport(DOC, 'markdown', { ...deps, fetch: down });
    expect(local).toMatchObject({ ok: true });
  });
});

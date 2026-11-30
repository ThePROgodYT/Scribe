import { describe, expect, it } from 'vitest';
import {
  CACHE_PREFIX,
  classifyRequest,
  deleteOldCaches,
  isPrecacheComplete,
  precacheAll,
  type CacheLike,
  type CacheStorageLike,
} from './sw-core';

const origin = 'https://scribe.test';
const paths = new Set(['/', '/index.html', '/assets/app-1.js', '/assets/KaTeX_Main-Regular.woff2', '/manifest.webmanifest']);
const base = { method: 'GET', mode: 'no-cors', headerNames: [] as string[], origin, precachePaths: paths };

describe('classifyRequest', () => {
  const table: Array<[string, Parameters<typeof classifyRequest>[0], string]> = [
    ['precached js', { ...base, url: origin + '/assets/app-1.js' }, 'precached'],
    ['precached font', { ...base, url: origin + '/assets/KaTeX_Main-Regular.woff2' }, 'precached'],
    ['manifest', { ...base, url: origin + '/manifest.webmanifest' }, 'precached'],
    ['navigation', { ...base, mode: 'navigate', url: origin + '/' }, 'navigate'],
    ['navigation deep link', { ...base, mode: 'navigate', url: origin + '/some/route' }, 'navigate'],
    ['navigation with query', { ...base, mode: 'navigate', url: origin + '/?x=1' }, 'navigate'],
    ['navigation to /v1', { ...base, mode: 'navigate', url: origin + '/v1/export' }, 'ignore'],
    ['unlisted asset', { ...base, url: origin + '/assets/other.js' }, 'ignore'],
    ['asset with query', { ...base, url: origin + '/assets/app-1.js?v=2' }, 'ignore'],
    ['asset with hash', { ...base, url: origin + '/assets/app-1.js#x' }, 'ignore'],
    ['/v1 api', { ...base, url: origin + '/v1/sessions' }, 'ignore'],
    ['/v1 exact', { ...base, url: origin + '/v1' }, 'ignore'],
    ['/v10 is not /v1 but unlisted', { ...base, url: origin + '/v10/x' }, 'ignore'],
    ['cross-origin', { ...base, url: 'https://evil.test/assets/app-1.js' }, 'ignore'],
    ['cross-origin navigation', { ...base, mode: 'navigate', url: 'https://evil.test/' }, 'ignore'],
    ['other port', { ...base, url: 'https://scribe.test:8443/assets/app-1.js' }, 'ignore'],
    ['POST', { ...base, method: 'POST', url: origin + '/assets/app-1.js' }, 'ignore'],
    ['POST navigation', { ...base, method: 'POST', mode: 'navigate', url: origin + '/' }, 'ignore'],
    ['PUT', { ...base, method: 'PUT', url: origin + '/' }, 'ignore'],
    ['X-Scribe header', { ...base, headerNames: ['X-Scribe-Session'], url: origin + '/assets/app-1.js' }, 'ignore'],
    ['x-scribe lower', { ...base, headerNames: ['x-scribe-token'], mode: 'navigate', url: origin + '/' }, 'ignore'],
    ['Authorization', { ...base, headerNames: ['Authorization'], url: origin + '/assets/app-1.js' }, 'ignore'],
    ['Range', { ...base, headerNames: ['range'], url: origin + '/assets/app-1.js' }, 'ignore'],
    ['harmless header', { ...base, headerNames: ['accept'], url: origin + '/assets/app-1.js' }, 'precached'],
    ['credentials in url', { ...base, url: 'https://u:p@scribe.test/assets/app-1.js' }, 'ignore'],
    ['garbage url', { ...base, url: 'not a url' }, 'ignore'],
    ['data url', { ...base, url: 'data:text/plain,hi' }, 'ignore'],
  ];
  it.each(table)('%s', (_n, input, expected) => {
    expect(classifyRequest(input)).toBe(expected);
  });
});

function fakeStore(initial: Record<string, string[]> = {}) {
  const data = new Map<string, Map<string, string>>();
  for (const [k, v] of Object.entries(initial)) data.set(k, new Map(v.map((u) => [u, 'old'])));
  const store: CacheStorageLike = {
    async open(name) {
      if (!data.has(name)) data.set(name, new Map());
      const m = data.get(name)!;
      const c: CacheLike = {
        async put(url, res) {
          m.set(url, await res.text());
        },
        async match(url) {
          return m.has(url) ? new Response(m.get(url)) : undefined;
        },
      };
      return c;
    },
    async keys() {
      return [...data.keys()];
    },
    async delete(name) {
      return data.delete(name);
    },
  };
  return { store, data };
}

describe('precacheAll', () => {
  const urls = [origin + '/index.html', origin + '/assets/app-1.js'];
  it('stores every file and sends cache:reload', async () => {
    const { store, data } = fakeStore();
    const inits: unknown[] = [];
    const fetchFn = async (u: string, i: unknown) => {
      inits.push(i);
      return new Response('body of ' + u);
    };
    await precacheAll(store, fetchFn as never, CACHE_PREFIX + 'v2', urls);
    expect([...data.get(CACHE_PREFIX + 'v2')!.keys()]).toEqual(urls);
    expect(inits[0]).toEqual({ cache: 'reload', credentials: 'same-origin' });
  });
  it('reads each body before fetching the next file (unread bodies would use up the connections)', async () => {
    const { store } = fakeStore();
    const seen: Response[] = [];
    const fetchFn = async () => {
      expect(seen.every((r) => r.bodyUsed)).toBe(true);
      seen.push(new Response('x'));
      return seen[seen.length - 1];
    };
    await precacheAll(store, fetchFn, CACHE_PREFIX + 'v2', urls);
    expect(seen.length).toBe(2);
  });
  it('is atomic: one failure rejects, keeps the old cache and creates no new one', async () => {
    const { store, data } = fakeStore({ [CACHE_PREFIX + 'v1']: urls });
    const fetchFn = async (u: string) => (u.endsWith('app-1.js') ? new Response('', { status: 404 }) : new Response('ok'));
    await expect(precacheAll(store, fetchFn, CACHE_PREFIX + 'v2', urls)).rejects.toThrow();
    expect([...data.keys()]).toEqual([CACHE_PREFIX + 'v1']);
    expect(data.get(CACHE_PREFIX + 'v1')!.size).toBe(2);
  });
  it('a network error is also a failure', async () => {
    const { store, data } = fakeStore({ [CACHE_PREFIX + 'v1']: urls });
    const fetchFn = async (): Promise<Response> => {
      throw new TypeError('offline');
    };
    await expect(precacheAll(store, fetchFn, CACHE_PREFIX + 'v2', urls)).rejects.toThrow('offline');
    expect([...data.keys()]).toEqual([CACHE_PREFIX + 'v1']);
  });
  it('never deletes a cache that was already there under the same name', async () => {
    const { store, data } = fakeStore({ [CACHE_PREFIX + 'v1']: urls });
    const fetchFn = async (): Promise<Response> => {
      throw new TypeError('offline');
    };
    await expect(precacheAll(store, fetchFn, CACHE_PREFIX + 'v1', urls)).rejects.toThrow('offline');
    expect(data.get(CACHE_PREFIX + 'v1')!.size).toBe(2);
  });
});

describe('deleteOldCaches', () => {
  it('deletes only older caches of this app', async () => {
    const { store, data } = fakeStore({
      [CACHE_PREFIX + 'v1']: [],
      [CACHE_PREFIX + 'v2']: [],
      [CACHE_PREFIX + 'v3']: [],
      'other-app-cache': [],
      'workbox-precache': [],
    });
    const gone = await deleteOldCaches(store, CACHE_PREFIX + 'v3');
    expect(gone.sort()).toEqual([CACHE_PREFIX + 'v1', CACHE_PREFIX + 'v2']);
    expect([...data.keys()].sort()).toEqual(['other-app-cache', CACHE_PREFIX + 'v3', 'workbox-precache']);
  });
});

describe('isPrecacheComplete', () => {
  const urls = ['https://scribe.test/a', 'https://scribe.test/b'];
  it('true only when every url is present', async () => {
    expect(await isPrecacheComplete(fakeStore({ [CACHE_PREFIX + 'v']: urls }).store, CACHE_PREFIX + 'v', urls)).toBe(true);
    expect(await isPrecacheComplete(fakeStore({ [CACHE_PREFIX + 'v']: [urls[0]] }).store, CACHE_PREFIX + 'v', urls)).toBe(false);
    expect(await isPrecacheComplete(fakeStore().store, CACHE_PREFIX + 'v', urls)).toBe(false);
  });
});

/**
 * Pure logic for the offline service worker. No globals: every dependency
 * (caches, fetch) is passed in so it can be unit tested without a browser.
 *
 * Privacy rule: only same-origin GETs for files in the build-time precache list
 * ever touch a cache. Nothing the student types, and no API traffic, is stored.
 */

export const CACHE_PREFIX = 'scribe-shell-';

export type RequestKind = 'navigate' | 'precached' | 'ignore';

export interface ClassifyInput {
  url: string;
  method: string;
  mode?: string;
  /** Header names present on the request (any case). */
  headerNames: string[];
  /** The worker's own origin. */
  origin: string;
  /** Pathnames (absolute, e.g. "/assets/x.js") in the precache list. */
  precachePaths: ReadonlySet<string>;
}

export function classifyRequest(r: ClassifyInput): RequestKind {
  if (r.method !== 'GET') return 'ignore';
  let u: URL;
  try {
    u = new URL(r.url);
  } catch {
    return 'ignore';
  }
  if (u.origin !== r.origin) return 'ignore';
  if (u.username || u.password) return 'ignore';
  if (u.pathname === '/v1' || u.pathname.startsWith('/v1/')) return 'ignore';
  for (const h of r.headerNames) {
    const n = h.toLowerCase();
    if (n === 'authorization' || n === 'range' || n.startsWith('x-scribe-')) return 'ignore';
  }
  if (r.mode === 'navigate') return 'navigate';
  if (u.search || u.hash) return 'ignore';
  return r.precachePaths.has(u.pathname) ? 'precached' : 'ignore';
}

export interface CacheLike {
  put(url: string, res: Response): Promise<void>;
  match(url: string): Promise<Response | undefined>;
}
export interface CacheStorageLike {
  open(name: string): Promise<CacheLike>;
  keys(): Promise<string[]>;
  delete(name: string): Promise<boolean>;
}
export type FetchLike = (url: string, init: { cache: 'reload'; credentials: 'same-origin' }) => Promise<Response>;

/** Fetch everything into the cache. If anything fails we throw, and a cache we made is removed (never one that existed). */
export async function precacheAll(
  caches: CacheStorageLike,
  fetchFn: FetchLike,
  cacheName: string,
  urls: readonly string[],
): Promise<void> {
  // Never touch a cache that was there before: it may be the one serving open tabs.
  const existed = (await caches.keys()).includes(cacheName);
  try {
    // Fetch every file before storing any, so a failure never leaves a partial new cache.
    const responses: Array<[string, Response]> = [];
    for (const url of urls) {
      const res = await fetchFn(url, { cache: 'reload', credentials: 'same-origin' });
      if (!res.ok || res.redirected || res.type === 'opaque' || res.type === 'opaqueredirect') {
        throw new Error(`precache failed for ${url}: ${res.status}`);
      }
      // Read the body now: unread bodies hold their connections, and browsers allow only six per host on HTTP/1.1.
      responses.push([url, new Response(await res.arrayBuffer(), { status: res.status, headers: res.headers })]);
    }
    const cache = await caches.open(cacheName);
    for (const [url, res] of responses) await cache.put(url, res);
  } catch (e) {
    if (!existed) await caches.delete(cacheName);
    throw e;
  }
}

/** Delete only this app's older caches. Returns the names deleted. */
export async function deleteOldCaches(caches: CacheStorageLike, current: string): Promise<string[]> {
  const gone: string[] = [];
  for (const k of await caches.keys()) {
    if (k.startsWith(CACHE_PREFIX) && k !== current) {
      await caches.delete(k);
      gone.push(k);
    }
  }
  return gone;
}

/** True only if every precache URL is present in the current cache. */
export async function isPrecacheComplete(
  caches: CacheStorageLike,
  cacheName: string,
  urls: readonly string[],
): Promise<boolean> {
  if (!(await caches.keys()).includes(cacheName)) return false;
  const cache = await caches.open(cacheName);
  for (const url of urls) if (!(await cache.match(url))) return false;
  return true;
}

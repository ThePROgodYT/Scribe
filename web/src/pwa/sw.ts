/**
 * SCRIBE offline service worker (hand written, no dependencies).
 * Built by pwa-plugin.ts in production only; __VERSION__ and __PRECACHE__ are injected at build time.
 *
 * Deliberately absent: skipWaiting() and clients.claim(). A new version waits until every tab
 * is closed, so an update can never swap code under a sitting in progress.
 */
import {
  CACHE_PREFIX,
  classifyRequest,
  deleteOldCaches,
  isPrecacheComplete,
  precacheAll,
  type CacheStorageLike,
  type FetchLike,
} from './sw-core';

declare const __VERSION__: string;
declare const __PRECACHE__: string[]; // paths relative to the worker scope, e.g. "index.html"

// The worker global; typed loosely because tsconfig has the DOM lib, not WebWorker.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sw = self as any;
const CACHE = CACHE_PREFIX + __VERSION__;
const scope: string = sw.registration.scope;
const urls: string[] = __PRECACHE__.map((p) => new URL(p, scope).href);
const paths = new Set(urls.map((u) => new URL(u).pathname));
const indexUrl = new URL('index.html', scope).href;
const store = sw.caches as CacheStorageLike;

sw.addEventListener('install', (e: { waitUntil(p: Promise<unknown>): void }) => {
  e.waitUntil(precacheAll(store, sw.fetch.bind(sw) as FetchLike, CACHE, urls));
});

sw.addEventListener('activate', (e: { waitUntil(p: Promise<unknown>): void }) => {
  e.waitUntil(deleteOldCaches(store, CACHE));
});

sw.addEventListener('message', (e: { data: unknown; ports: MessagePort[]; waitUntil(p: Promise<unknown>): void }) => {
  const d = e.data as { type?: string } | null;
  if (d?.type !== 'SCRIBE_STATUS' || !e.ports[0]) return;
  const port = e.ports[0];
  e.waitUntil(
    isPrecacheComplete(store, CACHE, urls)
      .catch(() => false)
      .then((complete) => port.postMessage({ version: __VERSION__, complete })),
  );
});

sw.addEventListener('fetch', (e: { request: Request; respondWith(p: Promise<Response>): void }) => {
  const req = e.request;
  const names: string[] = [];
  req.headers.forEach((_v, k) => names.push(k));
  const kind = classifyRequest({
    url: req.url,
    method: req.method,
    mode: req.mode,
    headerNames: names,
    origin: new URL(scope).origin,
    precachePaths: paths,
  });
  if (kind === 'ignore') return; // the browser handles it; we never see, store or replay it
  const key = kind === 'navigate' ? indexUrl : req.url;
  e.respondWith(
    (async () => {
      const cache = await sw.caches.open(CACHE);
      const hit = await cache.match(key);
      // A network fallback is returned as is and never stored.
      return hit ?? fetch(req);
    })(),
  );
});

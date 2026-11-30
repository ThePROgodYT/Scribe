import type { OfflineProbe, OfflineState } from './OfflineStatus';

const TIMEOUT_MS = 30_000;

function askStatus(worker: ServiceWorker): Promise<boolean> {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const t = setTimeout(() => resolve(false), 5000);
    ch.port1.onmessage = (e) => {
      clearTimeout(t);
      resolve(Boolean((e.data as { complete?: boolean } | null)?.complete));
    };
    worker.postMessage({ type: 'SCRIBE_STATUS' }, [ch.port2]);
  });
}

function waitActive(reg: ServiceWorkerRegistration): Promise<ServiceWorker> {
  return new Promise((resolve, reject) => {
    if (reg.active) return resolve(reg.active);
    const w = reg.installing ?? reg.waiting;
    if (!w) return reject(new Error('no worker'));
    const t = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
    w.addEventListener('statechange', () => {
      if (w.state === 'activated') {
        clearTimeout(t);
        resolve(w);
      } else if (w.state === 'redundant') {
        clearTimeout(t);
        reject(new Error('install failed'));
      }
    });
  });
}

/** Registers the worker and reports "ready" only once an active worker confirms its full precache. */
export const probeServiceWorker: OfflineProbe = async (onChange) => {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return 'unsupported';
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  const active = await waitActive(reg);
  if (!(await askStatus(active))) return 'failed';
  // A waiting worker is a downloaded update; it is never activated automatically.
  reg.addEventListener('updatefound', () => {
    const n = reg.installing;
    n?.addEventListener('statechange', () => {
      if (n.state === 'installed' && reg.active) onChange('update-waiting' satisfies OfflineState);
    });
  });
  return reg.waiting ? 'update-waiting' : 'ready';
};

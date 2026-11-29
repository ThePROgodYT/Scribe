// Browser events that matter to an exam: the window losing focus or being hidden, the network going away,
// and (through the session's own handle()) a change of input source. This turns raw events into session-log events.
//
// One switch away from the page is ONE event. A tab change fires blur and visibilitychange(hidden) together,
// and coming back fires focus and visibilitychange(visible): a small state machine records "lost" on the first
// signal and "regained" only when the page is both focused and visible again.

import type { IntegrityKind } from '../../core/exam';

export interface IntegrityEnv {
  hasFocus(): boolean;
  visible(): boolean;
  online(): boolean;
}

export function createTracker(record: (kind: IntegrityKind, detail: string) => void, env: IntegrityEnv) {
  let away = false;
  let offline = false;
  const lost = (why: string) => {
    if (away) return;
    away = true;
    record('focus_lost', why);
  };
  const back = (why: string) => {
    if (!away || !env.hasFocus() || !env.visible()) return;
    away = false;
    record('focus_regained', why);
  };
  return {
    blur: () => lost('the window lost focus'),
    hidden: () => lost('the page was hidden (another tab or window)'),
    focus: () => back('the window has focus again'),
    visibility: () => (env.visible() ? back('the page is visible again') : lost('the page was hidden (another tab or window)')),
    offline: () => {
      if (offline) return;
      offline = true;
      record('offline', 'the network connection was lost');
    },
    online: () => {
      if (!offline) return;
      offline = false;
      record('online', 'the network connection is back');
    },
  };
}

/** Listens on the real window and document. Returns the function that stops listening. */
export function watchBrowser(record: (kind: IntegrityKind, detail: string) => void): () => void {
  const tracker = createTracker(record, {
    hasFocus: () => (typeof document.hasFocus === 'function' ? document.hasFocus() : true),
    visible: () => document.visibilityState !== 'hidden',
    online: () => navigator.onLine,
  });
  const on = () => tracker.visibility();
  window.addEventListener('blur', tracker.blur);
  window.addEventListener('focus', tracker.focus);
  document.addEventListener('visibilitychange', on);
  window.addEventListener('offline', tracker.offline);
  window.addEventListener('online', tracker.online);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) tracker.offline();
  return () => {
    window.removeEventListener('blur', tracker.blur);
    window.removeEventListener('focus', tracker.focus);
    document.removeEventListener('visibilitychange', on);
    window.removeEventListener('offline', tracker.offline);
    window.removeEventListener('online', tracker.online);
  };
}

import { useEffect, useState } from 'react';
import './offline-status.css';

export type OfflineState = 'checking' | 'ready' | 'update-waiting' | 'failed' | 'unsupported';

/** Resolves with the state, then calls onChange for later changes (e.g. an update arriving). */
export type OfflineProbe = (onChange: (s: OfflineState) => void) => Promise<OfflineState>;

export const OFFLINE_TEXT: Record<OfflineState, string> = {
  checking: 'Setting up offline use…',
  ready: 'Ready to work offline. This covers the app only: closing the page still loses an open sitting.',
  'update-waiting':
    'Ready to work offline. A newer version is downloaded and will start once all SCRIBE tabs are closed.',
  failed: 'Offline use could not be set up. SCRIBE needs a connection each time you open it.',
  unsupported: 'Offline use is not available in this browser or context.',
};

export function OfflineStatus({ probe }: { probe: OfflineProbe }) {
  const [state, setState] = useState<OfflineState>('checking');
  useEffect(() => {
    let live = true;
    const set = (s: OfflineState) => live && setState(s);
    probe(set).then(set, () => set('failed'));
    return () => {
      live = false;
    };
  }, [probe]);
  return (
    <p className="offline-status" role="status" aria-live="polite" data-state={state}>
      {OFFLINE_TEXT[state]}
    </p>
  );
}

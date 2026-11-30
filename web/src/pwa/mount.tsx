import { createRoot } from 'react-dom/client';
import { OfflineStatus } from './OfflineStatus';
import { probeServiceWorker } from './register';

export function mountOfflineStatus(): void {
  const host = document.createElement('div');
  host.id = 'offline-status-root';
  document.body.appendChild(host);
  const start = () => createRoot(host).render(<OfflineStatus probe={probeServiceWorker} />);
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}

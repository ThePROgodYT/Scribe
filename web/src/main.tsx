import React from 'react';
import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './ui/styles.css';
import { App } from './ui/App';
import { mountOfflineStatus } from './pwa/mount';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Production builds only: never registered in dev or tests.
if (import.meta.env.PROD) mountOfflineStatus();

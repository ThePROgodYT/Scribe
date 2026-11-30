import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { scribeServiceWorker } from './pwa-plugin.ts';

export default defineConfig({
  plugins: [react(), scribeServiceWorker()],
  server: { port: 5173 },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
} as never);

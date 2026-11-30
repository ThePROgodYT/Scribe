import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { scribeServiceWorker } from './pwa-plugin.ts';

export default defineConfig({
  plugins: [react(), scribeServiceWorker()],
  server: { port: 5173 },
  test: {
    globals: true,
    testTimeout: 20000, // the click-through stories take 1-2 s alone, but pass 5 s when every core is busy
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
} as never);

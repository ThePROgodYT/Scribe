import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { build, type Plugin } from 'vite';

/** ttf/woff are skipped: every browser with service workers loads the woff2 that KaTeX lists first. */
const SKIP = /\.(ttf|woff)$|\.map$|(^|\/)sw\.js$/;

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/** Production only. After the app is written, list dist, hash it, and emit dist/sw.js. */
export function scribeServiceWorker(): Plugin {
  let outDir = '';
  let root = '';
  return {
    name: 'scribe-service-worker',
    apply: 'build',
    enforce: 'post',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
      root = c.root;
    },
    async closeBundle() {
      if (!outDir) return;
      const files = walk(outDir)
        .map((f) => relative(outDir, f).split('\\').join('/'))
        .filter((f) => !SKIP.test(f))
        .sort();
      if (!files.includes('index.html')) throw new Error('pwa: index.html missing from build');
      const h = createHash('sha256');
      for (const f of files) h.update(f).update('\0').update(readFileSync(join(outDir, f))).update('\0');
      // The worker's own code counts too, or a new worker would reuse the cache name of the one still running.
      for (const f of ['src/pwa/sw.ts', 'src/pwa/sw-core.ts']) h.update(f).update('\0').update(readFileSync(resolve(root, f))).update('\0');
      const version = h.digest('hex').slice(0, 12);
      await build({
        configFile: false,
        root,
        logLevel: 'warn',
        publicDir: false,
        define: { __VERSION__: JSON.stringify(version), __PRECACHE__: JSON.stringify(files) },
        build: {
          outDir,
          emptyOutDir: false,
          minify: true,
          sourcemap: false,
          lib: { entry: resolve(root, 'src/pwa/sw.ts'), formats: ['iife'], name: 'ScribeSW', fileName: () => 'sw.js' },
        },
      });
    },
  };
}

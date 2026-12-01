// What the TypeScript engine says of every seeded demo script when it is driven directly, as the page drives it. Nothing of the
// worker is used but the naming of nodes. build.mjs writes the result to golden.json; the Python tests compare.

import { Engine } from '../../web/src/core/engine';
import { DEMOS } from '../../web/src/ui/demos';
import { outNodes } from './nodes';

const SUBJECT: Record<string, string> = { maths: 'mathematics', physics: 'physics', music: 'music', code: 'computer-science', writing: 'humanities' };

declare const process: { stdout: { write(s: string): void } };

interface Step {
  text: string;
  kind: 'dictation' | 'command';
  say: string;
  ok: boolean;
  ledger: string;
  nodes: unknown;
}
const documents: { id: string; subject: string; steps: Step[] }[] = [];
let left = 0; // steps in the exam modes, which /api/v1 does not have

for (const demo of DEMOS) {
  const examples = demo.examples.map((input) => [{ label: '', input, reset: true, mode: 'practice' as const, command: false }]);
  for (const steps of [demo.steps, ...examples]) {
    let engine: Engine | undefined;
    let doc: (typeof documents)[number] | undefined;
    for (const s of steps) {
      if (s.reset || s.mode) {
        engine = s.mode && s.mode !== 'practice' ? undefined : new Engine();
        engine?.setSubject(demo.module!);
        doc = undefined;
      }
      if (!s.input) continue;
      if (!engine) {
        left++;
        continue;
      }
      if (!doc) documents.push((doc = { id: `${demo.id}-${documents.length}`, subject: SUBJECT[demo.id], steps: [] }));
      const r = engine.handle(s.input, { asCommand: s.command });
      const all = engine.store.ledger.all();
      doc.steps.push({ text: s.input, kind: s.command ? 'command' : 'dictation', say: r.say, ok: r.ok, ledger: all[all.length - 1].kind, nodes: outNodes(engine.store) });
    }
  }
}
process.stdout.write(JSON.stringify({ left, documents }));

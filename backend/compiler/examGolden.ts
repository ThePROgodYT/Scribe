// What the TypeScript engine says of the steps of the seeded demo scripts that are in an exam mode (golden.ts leaves them out), driven directly
// as the page drives it. Nothing of the worker is used. build.mjs writes the result to exam-golden.json.

import { Engine } from '../../web/src/core/engine';
import { DEMOS } from '../../web/src/ui/demos';

declare const process: { stdout: { write(s: string): void } };

interface Step {
  text: string;
  command: boolean;
  say: string;
  ok: boolean;
  ledger: string;
  code: string | null;
  /** the document, without ids, orders, verdicts and times */
  nodes: unknown[];
  ops: unknown[];
}
const documents: { id: string; module: string; mode: string; steps: Step[] }[] = [];
let practice = 0;

for (const demo of DEMOS) {
  let engine: Engine | undefined;
  let doc: (typeof documents)[number] | undefined;
  for (const s of demo.steps) {
    if (s.reset || s.mode) {
      engine = undefined;
      doc = undefined;
      if (s.mode && s.mode !== 'practice') {
        engine = new Engine();
        engine.setSubject(demo.module!);
        engine.setMode(s.mode);
        doc = { id: `${demo.id}-${documents.length}`, module: demo.id, mode: s.mode, steps: [] };
      }
    }
    if (!s.input) continue;
    if (!engine || !doc) {
      practice++;
      continue;
    }
    if (!doc.steps.length) documents.push(doc);
    const r = engine.handle(s.input, { asCommand: s.command });
    const { store } = engine;
    const all = store.ledger.all();
    const at = new Map(store.all().map((n, i) => [n.id, i]));
    doc.steps.push({
      text: s.input, command: !!s.command, say: r.say, ok: r.ok, ledger: all[all.length - 1].kind, code: r.code ?? null,
      nodes: store.all().map((n) => JSON.parse(JSON.stringify({ type: n.type, parent: n.parent && at.get(n.parent), role: n.role, spoken_names: n.spoken_names, payload: n.payload, source: n.source, derived_from: n.derived_from.map((d) => at.get(d)), confidence: n.confidence, lang: n.lang }))),
      ops: store.ops().map((o) => [o.kind, o.transform, o.actor, o.group]),
    });
  }
}
process.stdout.write(JSON.stringify({ practice, documents }));

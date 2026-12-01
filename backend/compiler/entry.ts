// The compiler worker: one request on standard input, one answer on standard output, and then the process ends.
// The doors to anything else are closed before a word is read. backend/README.md says what that really holds.

import { Aside, FAILED, Input, replay } from './replay';
import { Fault, result } from './objects';
import { distinctReadings } from '../../web/src/core/reading';
import { toLatex, toPlain } from '../../web/src/core/math/print';

declare const __SOURCE_HASH__: string;
declare const process: any;

const { stdin, stdout } = process;
const exit = process.exit.bind(process);
const close = (o: object, names: string[]) => {
  for (const k of names) {
    try {
      Object.defineProperty(o, k, { value: undefined, writable: false, configurable: false });
    } catch {
      /* it has none */
    }
  }
};
close(globalThis, ['fetch', 'WebSocket', 'EventSource', 'Worker', 'WebAssembly', 'navigator', 'localStorage', 'sessionStorage', 'BroadcastChannel', 'MessageChannel']);
close(process, ['getBuiltinModule', 'binding', '_linkedBinding', 'dlopen', 'env', 'kill', 'chdir', 'report', 'mainModule']);

function compile(input: Input): ReturnType<typeof result> {
  const aside = new Map<number, Aside>();
  for (;;) {
    const run = replay(input, aside);
    try {
      return result(input, run);
    } catch (e) {
      const seq = e instanceof Fault ? e.from.find((s) => !aside.has(s)) : undefined;
      if (seq === undefined) throw e;
      aside.set(seq, { state: input.words.find((w) => w.seq === seq)!.kind === 'dictation' ? 'unread' : 'refused', say: FAILED, code: 'failed' });
    }
  }
}

function answer(req: { op: string; input: Input; candidates?: unknown }): unknown {
  if (req.op === 'compile') {
    const { input } = req;
    const base = input.tail ? { ...input, words: input.words.slice(0, -input.tail) } : undefined;
    // what there was before the words that are being tried, so that only their doing is taken over
    const before = base && compile(base).objects.map((o) => o.key);
    return { ...compile(input), before: before ?? null };
  }
  if (req.op === 'readings') {
    const { readings, invalid, same } = distinctReadings(req.candidates);
    return { readings: readings.map((r) => ({ label: r.label, latex: toLatex(r.ast), plain: toPlain(r.ast) })), invalid, same };
  }
  throw new Error('unknown request');
}

let text = '';
stdin.setEncoding('utf8');
stdin.on('data', (d: string) => {
  text += d;
});
stdin.on('end', () => {
  let out: string;
  try {
    out = JSON.stringify({ engine: __SOURCE_HASH__, result: answer(JSON.parse(text)) });
  } catch {
    return exit(3); // what went wrong could quote the words, so it is not said
  }
  stdout.write(out, () => exit(0));
});

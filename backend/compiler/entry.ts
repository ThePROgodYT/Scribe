// The compiler worker: one request, one answer (doors.ts).

import { Aside, FAILED, Input, replay } from './replay';
import { Fault, result } from './objects';
import { assess, questionsOf } from './defence';
import { serve } from './doors';
import { distinctReadings } from '../../web/src/core/reading';
import { toLatex, toPlain } from '../../web/src/core/math/print';

declare const __SOURCE_HASH__: string;

function compile(input: Input) {
  const aside = new Map<number, Aside>();
  for (;;) {
    const run = replay(input, aside);
    try {
      return { run, out: result(input, run) };
    } catch (e) {
      const seq = e instanceof Fault ? e.from.find((s) => !aside.has(s)) : undefined;
      if (seq === undefined) throw e;
      aside.set(seq, { state: input.words.find((w) => w.seq === seq)!.kind === 'dictation' ? 'unread' : 'refused', say: FAILED, code: 'failed' });
    }
  }
}

serve(__SOURCE_HASH__, (req: { op: string; input: Input; candidates?: unknown; question?: string; answer?: string; language?: string }): unknown => {
  if (req.op === 'compile') {
    const { input } = req;
    const base = input.tail ? { ...input, words: input.words.slice(0, -input.tail) } : undefined;
    // what there was before the words that are being tried, so that only their doing is taken over
    const before = base && compile(base).out.objects.map((o) => o.key);
    return { ...compile(input).out, before: before ?? null };
  }
  if (req.op === 'readings') {
    const { readings, invalid, same } = distinctReadings(req.candidates);
    return { readings: readings.map((r) => ({ label: r.label, latex: toLatex(r.ast), plain: toPlain(r.ast) })), invalid, same };
  }
  if (req.op === 'defence') return questionsOf(compile(req.input).run);
  if (req.op === 'assess') return assess(String(req.question), String(req.answer), String(req.language));
  throw new Error('unknown request');
});

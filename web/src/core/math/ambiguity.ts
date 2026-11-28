// Ambiguity Interruption (blueprint §4.4). Ask ONLY when the candidate readings
// mean different things. Equivalent candidates never interrupt.

import { MathNode } from './ast';
import { Candidate, ChoiceRecord, parseCandidates } from './parser';
import { numericallyEqual } from './cas';
import { speak } from './print';

export interface Reading {
  ast: MathNode;
  score: number;
  label: string; // spoken description of this reading, used as the option text
}

export interface AmbiguityResult {
  readings: Reading[]; // distinct (non-equivalent) readings, best first
  material: boolean; // true → ask the student
  question?: string;
}

function restWords(terms: MathNode[]): string {
  return terms.map((t) => (t.k === 'neg' ? `minus ${speak(t.arg)}` : `plus ${speak(t)}`)).join(' ');
}

function describe(kind: 'div' | 'pow', rec: ChoiceRecord, greedy: boolean): string {
  const rhs = rec.rhs;
  if (greedy && rhs.k === 'add') {
    return kind === 'div' ? `divided by the whole of ${speak(rhs)}` : `to the power of the whole of ${speak(rhs)}`;
  }
  return '';
}

/** Find the first choice point where two candidates differ. */
function firstDifference(a: Candidate, b: Candidate): number {
  const n = Math.max(a.choices.length, b.choices.length);
  for (let i = 0; i < n; i++) if (a.choices[i]?.mode !== b.choices[i]?.mode) return i;
  return -1;
}

export function analyse(text: string): AmbiguityResult {
  const cands = parseCandidates(text);
  // cluster numerically-equivalent readings: they never interrupt
  const distinct: Candidate[] = [];
  for (const c of cands) if (!distinct.some((d) => numericallyEqual(d.ast, c.ast))) distinct.push(c);

  const readings: Reading[] = distinct.slice(0, 3).map((c) => ({ ast: c.ast, score: c.score, label: speak(c.ast) }));
  if (distinct.length < 2) return { readings, material: false };

  // phrase the question from the first choice point where the top two differ
  const [a, b] = distinct;
  const i = firstDifference(a, b);
  const greedyCand = a.choices[i]?.mode === 'greedy' ? a : b;
  const tightCand = greedyCand === a ? b : a;
  const rec = greedyCand.choices[i];
  if (!rec || rec.rhs.k !== 'add') return { readings, material: true, question: `Did you mean ${readings[0].label}, or ${readings[1].label}?` };

  const first = rec.rhs.args[0];
  const rest = rec.rhs.args.slice(1);
  const optGreedy = describe(rec.kind, rec, true);
  const optTight =
    rec.kind === 'div'
      ? `divided by ${speak(first)} and then ${restWords(rest)}`
      : `to the power ${speak(first)} and then ${restWords(rest)}`;
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const question = `${cap(optGreedy)}, or ${optTight}?`;
  // option order matches the question: first = greedy reading, second = tight reading
  const ordered: Reading[] = [
    { ast: greedyCand.ast, score: greedyCand.score, label: optGreedy },
    { ast: tightCand.ast, score: tightCand.score, label: optTight },
  ];
  return { readings: ordered, material: true, question };
}

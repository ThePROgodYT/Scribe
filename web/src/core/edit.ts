// Voice-edit and clarification semantics as pure functions, so the engine (which
// performs an edit) and the grounding rules (which replay it from the ledger)
// cannot drift apart.

import { MathNode, assignIds, findFirst, replaceById, stripIds } from './math/ast';
import { parseMath } from './math/parser';

const NUM_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
export const toInt = (s?: string) => (s ? NUM_WORDS[s] ?? parseInt(s, 10) : NaN);

export const normaliseCommand = (t: string) => t.trim().replace(/[.?!]+$/, '');

/** Spoken names a reference can match; undefined for "it" / "that" / nothing. */
export function refNames(ref: string | undefined): string[] | undefined {
  const r = (ref ?? '').toLowerCase().trim().replace(/^my\s+/, 'the ');
  if (!r || /^(it|that|this|this one)$/.test(r)) return undefined;
  const m = r.match(/^(step|equation|line|answer|question)\s+(\w+)$/);
  if (m) return [`${m[1] === 'line' ? 'step' : m[1]} ${toInt(m[2])}`];
  return [r, r.startsWith('the ') ? r : `the ${r}`];
}

export interface PartEdit {
  ref?: string;
  role: string;
  text: string;
}

/** "change the denominator (of X) to Y" */
export function parsePartEdit(t: string): PartEdit | undefined {
  const m = t.match(/^(?:in (.+?),?\s+)?change the (denominator|numerator|exponent|power)(?: of (.+?))? to (.+)$/i);
  return m ? { ref: m[3] ?? m[1], role: m[2].toLowerCase(), text: m[4] } : undefined;
}

/** Apply the edit, or undefined when the expression has no such part. Throws ParseError on unreadable maths. */
export function applyPartEdit(expr: MathNode, e: PartEdit): { next: MathNode; replacement: MathNode; subId: string } | undefined {
  const ided = assignIds(expr);
  const fraction = e.role === 'denominator' || e.role === 'numerator';
  const target = findFirst(ided, (x) => (fraction ? x.k === 'div' : x.k === 'pow'));
  if (!target) return undefined;
  const sub = target.k === 'div' ? (e.role === 'numerator' ? target.num : target.den) : target.k === 'pow' ? target.exp : target;
  const replacement = stripIds(parseMath(e.text));
  return { next: stripIds(replaceById(ided, sub.id!, replacement)), replacement, subId: sub.id! };
}

/** Which reading a clarification answer picks. */
export const answerIndex = (text: string): 0 | 1 => (/(second|two|2)/i.test(text) ? 1 : 0);

// "Ask Claude to read this" (M11 part D): the words, the readings that came back, and the answer to "which one?".
// Nothing here calls a network service. The page does, with a request the engine made after the student said yes.

import { MathNode, equalAst } from './math/ast';
import { numericallyEqual } from './math/cas';
import { speak } from './math/print';
import { readUntrusted } from './math/untrusted';
import { bareWords, choiceNumber, isNo } from './edit';

export const MAX_WORDS = 1000; // the service's own limit
export const MAX_READINGS = 3;

/** Asked for by the student, and confirmed. The page sends exactly this text. */
export interface ReadingRequest {
  id: number;
  text: string;
}

/** What came back for a request: unchecked trees, or why there are none. */
export type ReadingOutcome = { ok: true; candidates: unknown; dropped?: number; model?: string } | { ok: false; message: string };

export interface Reading {
  ast: MathNode;
  label: string; // spoken form
}

/** The distinct readings among what came back. Trees that fail a check, repeats, and ones that mean the same are left out, and counted. */
export function distinctReadings(candidates: unknown): { readings: Reading[]; invalid: number; same: number } {
  const list = Array.isArray(candidates) ? candidates : [];
  const kept: MathNode[] = [];
  let invalid = Math.max(0, list.length - MAX_READINGS);
  let same = 0;
  for (const c of list.slice(0, MAX_READINGS)) {
    const ast = readUntrusted((c as { ast?: unknown } | null)?.ast);
    if (!ast) invalid++;
    else if (kept.some((k) => equalAst(k, ast) || sameMeaning(k, ast))) same++;
    else kept.push(ast);
  }
  // "x, over y minus one" and "x over y, minus one" differ by a pause: readings with the same words are read out in
  // detail, and by their structure too when even that is the same ("two times x plus one")
  const levels = [(a: MathNode) => speak(a), (a: MathNode) => speak(a, 'detailed'), (a: MathNode) => `${speak(a, 'structural')} ${speak(a, 'detailed')}`];
  let labels: string[] = [];
  for (const level of levels) {
    labels = kept.map(level);
    if (new Set(labels.map(bareWords)).size === labels.length) break;
  }
  return { readings: kept.map((ast, i) => ({ ast, label: labels[i] })), invalid, same };
}

function sameMeaning(a: MathNode, b: MathNode): boolean {
  try {
    return numericallyEqual(a, b);
  } catch {
    return false; // not known to be the same: ask
  }
}

/** Which reading the whole input picks (from 1), 0 for none of them, undefined when it is not an answer. */
export function readingChoice(body: string): number | undefined {
  const t = bareWords(body).replace(/^(?:use|choose|pick|take) /, '').replace(/ reading$/, '');
  if (isNo(t) || /^(?:none|neither)(?: of (?:these|them|those))?$/.test(t)) return 0;
  return choiceNumber(t);
}

/** "ask Claude to read this / the second unread text": the reference, or undefined when it is another command. */
export function parseAskClaude(t: string): { ref: string } | undefined {
  const m = t.match(/^ask claude(?: to read(?: (.+?))?)?(?: again)?$/i);
  return m ? { ref: (m[1] ?? 'this').replace(/^(?:this|that) (?:sentence|line|text|one)$/i, 'this') } : undefined;
}

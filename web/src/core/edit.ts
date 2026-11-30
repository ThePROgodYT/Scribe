// Voice-edit and clarification semantics as pure functions, so the engine (which
// performs an edit) and the grounding rules (which replay it from the ledger)
// cannot drift apart.

import { MathNode, assignIds, children, replaceById, stripIds } from './math/ast';
import { parseMath } from './math/parser';
import type { LedgerEntry } from './air/ledger';

const NUM_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
};
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const ORDINAL_RE = `${ORDINALS.join('|')}|\\d+(?:st|nd|rd|th)`;
export const toInt = (s?: string) => (s ? NUM_WORDS[s.toLowerCase()] ?? parseInt(s, 10) : NaN);
const ordinalOf = (s: string): number => {
  const i = ORDINALS.indexOf(s.toLowerCase());
  return i < 0 ? parseInt(s, 10) : i + 1;
};
export const ordinalWord = (n: number): string => ORDINALS[n - 1] ?? `${n}th`;

export const normaliseCommand = (t: string) => t.trim().replace(/[.?!]+$/, '');

// ------------------------------------------------------------------ the "Scribe," prefix
const PREFIX = /^scribe(?:\s*[,:.;!]\s*|\s+|$)/i;
/** The prefix and the Dictate/Command toggle are the same thing: this is the only place that reads the prefix. */
export function stripPrefix(text: string): { prefixed: boolean; body: string } {
  const t = text.trim();
  return { prefixed: PREFIX.test(t), body: t.replace(PREFIX, '') };
}
/**
 * What a ledger entry says. Layer A holds the input exactly as received, so a command or an answer is read here, and
 * only here, without the prefix and the space around it. A dictation is its text: its first word is never a prefix.
 * Entries recorded before the prefix was kept hold the body alone, and read the same.
 */
export const entryBody = (e: Pick<LedgerEntry, 'kind' | 'text'>): string => (e.kind === 'dictation' ? e.text : stripPrefix(e.text).body);

// ------------------------------------------------------------------ short answers
/** Punctuation a keyboard may add does not change a one-word answer. */
export const bareWords = (t: string) => t.toLowerCase().replace(/’/g, "'").replace(/[.,!?;:]+/g, ' ').replace(/\s+/g, ' ').trim();
/** The WHOLE input must be the word: "okay so the next line is" is dictation. */
export const isYes = (t: string) => /^(?:yes|yeah|yep|yes please|yes confirm|yes delete(?: it| them| everything)?|confirm|okay|ok)$/.test(bareWords(t));
export const isNo = (t: string) => /^(?:no|nope|no thanks|no thank you|no cancel|cancel|cancel (?:it|that)|don't|do not|no don't|don't delete(?: it| them)?|stop)$/.test(bareWords(t));
/** "first", "the second one", "option two": an answer to a clarification question, and nothing else. */
export const isChoiceAnswer = (t: string) => /^(?:the )?(?:first|second|one|two|1|2|option (?:one|two|1|2))(?: (?:one|option|reading|meaning))?(?: please)?$/.test(bareWords(t));
/** Which reading a clarification answer picks. */
export const answerIndex = (text: string): 0 | 1 => (/(second|two|2)/i.test(text) ? 1 : 0);

/** "the second one", "option two", "3": a 1-based position, or undefined. */
export function choiceNumber(t: string): number | undefined {
  const m = bareWords(t).match(new RegExp(`^(?:the )?(?:option |number )?(${ORDINAL_RE}|\\w+)(?: (?:one|option))?(?: please)?$`));
  if (!m) return undefined;
  const n = ORDINALS.includes(m[1]) || /^\d+(?:st|nd|rd|th)?$/.test(m[1]) ? ordinalOf(m[1]) : NUM_WORDS[m[1]] ?? NaN; // "2x" is not a choice
  return Number.isFinite(n) ? n : undefined;
}

// ------------------------------------------------------------------ undo and redo
/** "undo", "undo that", "undo the last three (changes)". The count is NaN when a number was meant but not understood. */
export function parseUndo(t: string): { redo: boolean; count: number } | undefined {
  const m = normaliseCommand(t).match(/^(undo|redo)(?:\s+(.+))?$/i);
  if (!m) return undefined;
  const rest = bareWords(m[2] ?? '').replace(/^(?:the )?last\b ?/, '').replace(/ ?\b(?:changes?|edits?|actions?|things?|ones?|times|steps?)$/, '');
  const count = !rest ? 1 : /^(?:that|it|this)$/.test(rest) ? 1 : rest === 'twice' ? 2 : /^\d+$/.test(rest) ? parseInt(rest, 10) : NUM_WORDS[rest] ?? NaN;
  return { redo: /^redo$/i.test(m[1]), count: count >= 1 ? count : NaN };
}

// ------------------------------------------------------------------ references
const COUNTED = 'step|equation|line|answer|question|paragraph|heading';
export interface Ref {
  names: string[];
  /** "the second unread text": which of the objects of that name */
  nth?: number;
}
/** A spoken reference; undefined for "it" / "that" / nothing. */
export function parseRef(ref: string | undefined): Ref | undefined {
  const r = (ref ?? '').toLowerCase().trim().replace(/^my\s+/, 'the ');
  if (!r || /^(it|that|this|this one|that one)$/.test(r)) return undefined;
  const m = r.match(new RegExp(`^(${COUNTED})\\s+(?:number\\s+)?(\\w+)$`));
  if (m) return { names: [`${m[1] === 'line' ? 'step' : m[1]} ${toInt(m[2])}`] };
  const o = r.match(new RegExp(`^(?:the\\s+)?(${ORDINAL_RE})\\s+(.+)$`));
  if (o) {
    const n = ordinalOf(o[1]);
    if (new RegExp(`^(?:${COUNTED})$`).test(o[2])) return { names: [`${o[2] === 'line' ? 'step' : o[2]} ${n}`] };
    return { names: [o[2], `the ${o[2]}`], nth: n };
  }
  return { names: [r, r.startsWith('the ') ? r : `the ${r}`] };
}
/** Spoken names a reference can match; undefined for "it" / "that" / nothing. */
export const refNames = (ref: string | undefined): string[] | undefined => parseRef(ref)?.names;

// ------------------------------------------------------------------ parts of an expression
const PART = `(?:(${ORDINAL_RE})\\s+)?(denominator|numerator|exponent|power)`;

export interface PartRef {
  ref?: string;
  role: string;
  /** "the second denominator" */
  nth?: number;
}
export interface PartEdit extends PartRef {
  text: string;
}

/** "change the denominator (of X) to Y" */
export function parsePartEdit(t: string): PartEdit | undefined {
  const m = t.match(new RegExp(`^(?:in (.+?),?\\s+)?change the ${PART}(?: of (.+?))? to (.+)$`, 'i'));
  return m ? { ref: m[4] ?? m[1], role: m[3].toLowerCase(), nth: m[2] ? ordinalOf(m[2]) : undefined, text: m[5] } : undefined;
}
/** "the denominator (of X)", for reading one part */
export function parsePartRef(t: string): PartRef | undefined {
  const m = t.match(new RegExp(`^the ${PART}(?: of (.+))?$`, 'i'));
  return m ? { ref: m[3], role: m[2].toLowerCase(), nth: m[1] ? ordinalOf(m[1]) : undefined } : undefined;
}

/** An answer to "which denominator do you mean?": "the second", "the second denominator (of equation 1)". */
export function partChoice(t: string, role: string): number | undefined {
  const p = parsePartRef(normaliseCommand(t).replace(/^(?!the )/i, 'the '));
  return p ? (p.role === role ? p.nth : undefined) : choiceNumber(t);
}

/** Every part of that kind, outermost first (pre-order), with its sub-node id. */
export function partsOf(expr: MathNode, role: string): MathNode[] {
  const out: MathNode[] = [];
  const walk = (n: MathNode) => {
    if (n.k === 'div' && role === 'denominator') out.push(n.den);
    if (n.k === 'div' && role === 'numerator') out.push(n.num);
    if (n.k === 'pow' && (role === 'exponent' || role === 'power')) out.push(n.exp);
    children(n).forEach(walk);
  };
  walk(assignIds(expr));
  return out;
}
/** The one part meant; all of them when the words do not say which; undefined when there is none. */
export function pickPart(expr: MathNode, p: PartRef): MathNode | MathNode[] | undefined {
  const all = partsOf(expr, p.role);
  if (p.nth !== undefined) return all[p.nth - 1] ?? (all.length ? all : undefined);
  return all.length > 1 ? all : all[0];
}

/**
 * Apply the edit. Undefined when the expression has no such part; `parts` when it has several and the words do
 * not say which (nothing is guessed). Throws ParseError on unreadable maths.
 */
export function applyPartEdit(expr: MathNode, e: PartEdit): { next: MathNode; replacement: MathNode; subId: string } | { parts: MathNode[] } | undefined {
  const sub = pickPart(expr, e);
  if (!sub) return undefined;
  if (Array.isArray(sub)) return { parts: sub };
  const replacement = stripIds(parseMath(e.text));
  return { next: stripIds(replaceById(assignIds(expr), sub.id!, replacement)), replacement, subId: sub.id! };
}

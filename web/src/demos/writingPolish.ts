// Demo 5, Writing: the SIMULATED polisher. There is no API key and no model: these are fixed rules, labelled as such
// everywhere they show up. It is deliberately imperfect: one rule rewrites "many farmers" to "most farmers", an unsafe change
// that exists so the meaning lock can be shown catching it.
//
// The polisher proposes; claimDiff() disposes. claimDiff never sees which rule made a change.

import { claimDiff, ClaimDiff } from './writingClaims';
import { Sentence, WDoc, clone, unitsOf } from './writingTypes';

const FILLER = new Set(['um', 'umm', 'uh', 'uhh', 'er', 'err', 'erm', 'hmm']);
const DOUBLE = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'and', 'for', 'with', 'by', 'from', 'as']);
const FIX: Record<string, string> = { recieved: 'received', recieve: 'receive', seperate: 'separate', occured: 'occurred', goverment: 'government', teh: 'the', adn: 'and', definately: 'definitely', wich: 'which', untill: 'until', begining: 'beginning', wheet: 'wheat', yeild: 'yield', yeilds: 'yields' };
const PLURAL_Q = new Set(['many', 'several', 'few', 'numerous', 'these', 'those']);
const core = (w: string) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const withCase = (from: string, to: string) => (/^\p{Lu}/u.test(from) ? to.charAt(0).toUpperCase() + to.slice(1) : to);
const startsVowelSound = (w: string) => {
  const c = core(w);
  if (!c) return false;
  if (/^(hour|honest|honou?r|heir)/.test(c)) return true;
  if (/^(uni|use|usu|uti|eu|one|once|ubiq|ura)/.test(c)) return false;
  return /^[aeiou]/.test(c);
};
/** swap the letters of a word but keep the punctuation around it */
const reword = (x: string, to: string) => x.replace(/[\p{L}]+/u, (m) => withCase(m, to));

/** Fixed rules that are meant to preserve meaning. (Whether they really do is claimDiff's job, not theirs.) */
export function safePolish(text: string): string {
  const kept: string[] = [];
  for (const x of text.split(/\s+/).filter(Boolean)) {
    if (FILLER.has(core(x))) {
      const end = x.match(/[.!?]+$/)?.[0]; // a final full stop on a filler moves back
      if (end && kept.length && !/[.!?]$/.test(kept[kept.length - 1])) kept[kept.length - 1] += end;
      continue;
    }
    kept.push(x);
  }
  let w = kept;
  // an immediate doubled function word
  w = w.filter((x, i) => !(i > 0 && DOUBLE.has(core(x)) && core(w[i - 1]) === core(x) && !/[,;:.!?]$/.test(w[i - 1])));
  // a / an
  w = w.map((x, i) => {
    const c = core(x);
    const nx = w[i + 1];
    if (!nx) return x;
    if (c === 'a' && startsVowelSound(nx)) return reword(x, 'an');
    if (c === 'an' && core(nx) && !startsVowelSound(nx)) return reword(x, 'a');
    return x;
  });
  // "there is many" -> "there are many"
  w = w.map((x, i) => {
    const c = core(x);
    if ((c === 'is' || c === 'was') && i > 0 && core(w[i - 1]) === 'there' && PLURAL_Q.has(core(w[i + 1] ?? ''))) return reword(x, c === 'is' ? 'are' : 'were');
    return x;
  });
  // listed spellings
  w = w.map((x) => (FIX[core(x)] ? reword(x, FIX[core(x)]) : x));
  let out = w.join(' ');
  out = out.replace(/^\p{Ll}/u, (m) => m.toUpperCase());
  if (out && /[\p{L}\p{N}]$/u.test(out)) out += '.';
  return out;
}

/** THE deliberately unsafe rule: it strengthens a quantity. It exists to show the lock. */
export function unsafeRewrite(text: string): string {
  return text.replace(/\bmany farmers\b/gi, (m) => withCase(m, 'most farmers'));
}

/** A polisher returns successive stages of one sentence: each is the text after one more step. */
export type Polisher = (text: string) => string[];
export const simulatedPolisher: Polisher = (text) => {
  const a = safePolish(text);
  return [a, unsafeRewrite(a)];
};

export interface PolishItem {
  sid: string;
  /** the text after every safe (T2) step; undefined when nothing safe changed */
  applied?: { before: string; text: string; diff: ClaimDiff };
  /** a stage the claim diff reclassified as T3: held, not applied */
  held?: { before: string; after: string; diff: ClaimDiff };
}

/**
 * Run a polisher over the answer. Each step is judged by claimDiff on its (before, after) pair only: T2 steps are applied in
 * order; the first T3 step is held (with everything after it) and the document keeps the student's words there.
 */
export function planPolish(doc: WDoc, polisher: Polisher = simulatedPolisher): { items: PolishItem[]; doc: WDoc } {
  const next: WDoc = clone(doc);
  const items: PolishItem[] = [];
  const byId = new Map<string, Sentence>();
  for (const b of next.blocks) {
    if (b.kind === 'paragraph') b.sentences.forEach((s) => byId.set(s.id, s));
    if (b.kind === 'list') [b.lead, ...b.items].forEach((s) => byId.set(s.id, s));
  }
  for (const u of unitsOf(doc)) {
    if (u.kind === 'heading' || u.s.amber) continue;
    const s = byId.get(u.s.id)!;
    let cur = s.text;
    const item: PolishItem = { sid: s.id };
    for (const stage of polisher(cur)) {
      if (stage === cur) continue;
      const d = claimDiff(cur, stage);
      if (d.cls === 'T2') {
        cur = stage;
        continue;
      }
      if (d.cls === 'T3') item.held = { before: cur, after: stage, diff: d };
      break;
    }
    if (cur !== s.text) {
      item.applied = { before: s.text, text: cur, diff: claimDiff(s.text, cur) };
      s.aiBase = s.text;
      s.text = cur;
      s.cls = 'T2';
      s.ai = 'polish';
    }
    if (item.applied || item.held) items.push(item);
  }
  return { items, doc: next };
}

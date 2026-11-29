// The claim diff (blueprint §4.3 "Meaning check"). An INDEPENDENT module: it takes (before, after) and nothing else. It
// never knows which rule, model or person produced the change.
//
// It fails closed. A change is T2 (meaning-preserving polish) only if EVERY changed token belongs to a closed list of
// edits: filler words, an immediate doubled function word, a/an and is/are-type agreement, a listed spelling fix, case,
// a final full stop, and a comma after a sentence-opening linking word. Anything else is T3, with a reason that names both
// wordings. It is a heuristic over words: the result is "Consistent" at most, never "Verified".

export type ChangeKind = 'quantifier' | 'hedge' | 'negation' | 'number' | 'comparative' | 'causal' | 'name' | 'tense' | 'agreement' | 'order' | 'scope' | 'word';
export interface ClaimChange {
  kind: ChangeKind;
  before: string;
  after: string;
  why: string;
}
export interface DiffTok {
  op: 'eq' | 'del' | 'ins';
  text: string;
}
export interface ClaimDiff {
  cls: 'same' | 'T2' | 'T3';
  /** why it is T3: one entry per changed place, naming both wordings */
  changes: ClaimChange[];
  reasons: string[];
  /** what the safe edits were (T2) */
  safe: string[];
  diff: DiffTok[];
}

// ------------------------------------------------------------------ the closed lists
const FILLERS = new Set(['um', 'umm', 'uh', 'uhh', 'er', 'err', 'erm', 'hmm', 'hm', 'ah']);
/** function words that may be collapsed when doubled. NOT "had had", "that that", "is is": those can be grammatical. */
const DOUBLE_OK = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'and', 'for', 'with', 'by', 'from', 'as', 'their', 'its', 'this']);
const ARTICLES: [string, string][] = [['a', 'an']];
/** agreement swaps: safe only when the subject's number is clear and unchanged and the result agrees (see agreementOk) */
const AGREE: [string, string][] = [['is', 'are'], ['was', 'were'], ['has', 'have'], ['does', 'do']];
const PLURAL_V = new Set(['are', 'were', 'have', 'do']);
const PLURAL_Q = new Set(['many', 'several', 'few', 'numerous', 'these', 'those']);
const NOT_PLAIN = new Set(['of', 'each', 'every', 'none', 'either', 'neither', 'one', 'and', 'or', 'nor', 'if', 'wish', 'wished', 'suppose', 'though', 'unless', 'whether']);
const INVARIANT = new Set(['series', 'species', 'news', 'means', 'mathematics', 'physics', 'economics', 'politics', 'athletics', 'lens', 'bus', 'gas', 'class', 'glass', 'crisis', 'analysis', 'basis', 'thesis', 'status', 'census', 'bonus', 'focus', 'virus', 'chaos', 'axis', 'diabetes', 'headquarters', 'barracks', 'works', 'ethics', 'measles']);
const isRegularPlural = (w: string) => /^[a-z]{3,}s$/.test(w) && !/(ss|us|is|ous)$/.test(w) && !INVARIANT.has(w);
const TENSE: [string, string][] = [['is', 'was'], ['are', 'were'], ['has', 'had'], ['will', 'would'], ['does', 'did'], ['can', 'could'], ['shall', 'should'], ['am', 'was']];
const SPELLING: [string, string][] = [
  ['recieved', 'received'], ['recieve', 'receive'], ['seperate', 'separate'], ['occured', 'occurred'], ['goverment', 'government'], ['teh', 'the'], ['adn', 'and'],
  ['definately', 'definitely'], ['wich', 'which'], ['untill', 'until'], ['begining', 'beginning'], ['revolutoin', 'revolution'], ['reveloution', 'revolution'], ['wheet', 'wheat'],
  ['farmres', 'farmers'], ['fertiliser', 'fertilizer'], ['fertilisers', 'fertilizers'], ['irrigaton', 'irrigation'], ['intresting', 'interesting'], ['yeild', 'yield'], ['yeilds', 'yields'],
];
const INTRO = new Set(['however', 'therefore', 'moreover', 'furthermore', 'thus', 'hence', 'finally', 'firstly', 'secondly', 'thirdly', 'first', 'second', 'third', 'also', 'then', 'meanwhile', 'additionally', 'overall', 'consequently', 'similarly']);
/** words whose capital letter changes what they mean */

const QUANT: Record<string, number> = { no: 0, none: 0, few: 1, little: 1, some: 2, several: 2, many: 3, numerous: 3, much: 3, most: 4, majority: 4, all: 5, every: 5, each: 5, everyone: 5, minority: 1, half: 3, both: 5 };
const MODAL: Record<string, number> = {
  might: 1, may: 1, could: 1, possibly: 1, perhaps: 1, sometimes: 1, rarely: 1, seems: 1, apparently: 1, allegedly: 1, reportedly: 1,
  probably: 2, likely: 2, should: 2, would: 2, often: 2, usually: 2, generally: 2, mostly: 2, mainly: 2, largely: 2, almost: 2, nearly: 2, about: 2, roughly: 2, approximately: 2, around: 2, can: 2,
  will: 3, must: 3, definitely: 3, certainly: 3, always: 3, clearly: 3, undoubtedly: 3, inevitably: 3,
};
const NEG = new Set(['not', 'no', 'never', 'none', 'nor', 'neither', 'cannot', 'without', "n't", 'nobody', 'nothing', 'nowhere', 'hardly', 'barely', 'fail', 'failed', 'fails']);
const COMPAR = new Set(['more', 'less', 'fewer', 'higher', 'lower', 'greater', 'greatest', 'better', 'worse', 'larger', 'smaller', 'bigger', 'faster', 'slower', 'than', 'highest', 'lowest', 'best', 'worst', 'largest', 'smallest', 'least', 'rather', 'only', 'twice', 'double', 'half']);
const CAUSAL = new Set(['caused', 'causes', 'cause', 'led', 'leads', 'lead', 'resulted', 'results', 'result', 'because', 'due', 'therefore', 'so', 'since', 'increased', 'increases', 'decreased', 'decreases', 'raised', 'raises', 'reduced', 'reduces', 'contributed', 'contributes', 'enabled', 'enables', 'produced', 'produces', 'made', 'makes', 'forced', 'allowed', 'prevented', 'improved', 'worsened', 'boosted', 'despite', 'although', 'though', 'while', 'whereas', 'but', 'if', 'unless', 'until', 'when', 'after', 'before']);
const NUMW = new Set(['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety', 'hundred', 'thousand', 'lakh', 'crore', 'million', 'billion', 'first', 'second', 'third', 'fourth', 'fifth', 'sixties', 'seventies', 'eighties', 'nineties', 'late', 'early', 'mid', 'half', 'percent', 'twice']);

// ------------------------------------------------------------------ tokens and alignment
interface T {
  t: string; // as written
  l: string; // lower case
}
const TOKEN = /[\p{L}\p{N}]+(?:['’.,\-][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu;
const isWord = (t: string) => /[\p{L}\p{N}]/u.test(t);
export function tokens(s: string): T[] {
  return (s.match(TOKEN) ?? []).map((t) => ({ t, l: t.toLowerCase() }));
}
const stem = (w: string) => w.replace(/(?:ing|ed|es|s|d)$/, '');
const isNumber = (w: string) => /\d/.test(w) || NUMW.has(w);

type Op = { op: 'eq' | 'del' | 'ins'; a?: T; b?: T };
function align(a: T[], b: T[]): Op[] {
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i].l === b[j].l ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i].l === b[j].l) out.push({ op: 'eq', a: a[i++], b: b[j++] });
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ op: 'del', a: a[i++] });
    else out.push({ op: 'ins', b: b[j++] });
  }
  while (i < n) out.push({ op: 'del', a: a[i++] });
  while (j < m) out.push({ op: 'ins', b: b[j++] });
  return out;
}

interface Hunk {
  del: T[];
  ins: T[];
  prev?: T; // the token before the hunk, in the unchanged text
  next?: T;
  at: number; // index of the first changed token in the "after" sequence
  ctx: T[]; // up to three unchanged tokens before the hunk, in the "after" sequence
}

const pairHas = (pairs: [string, string][], x: string, y: string) => pairs.some(([p, q]) => (p === x && q === y) || (p === y && q === x));

/** Is this whole hunk one of the closed, meaning-preserving edits? Returns a description, or undefined. */
function safeHunk(h: Hunk): string | undefined {
  const dw = h.del.filter((t) => isWord(t.t));
  const iw = h.ins.filter((t) => isWord(t.t));
  const dp = h.del.filter((t) => !isWord(t.t));
  const ip = h.ins.filter((t) => !isWord(t.t));
  const quote = (ts: T[]) => `“${ts.map((t) => t.t).join(' ')}”`;
  // fillers: removed or added, with commas that hug them; or one filler for another
  if ((dw.length || iw.length) && dw.every((t) => FILLERS.has(t.l)) && iw.every((t) => FILLERS.has(t.l)) && [...dp, ...ip].every((t) => t.t === ',')) {
    return `${iw.length && !dw.length ? 'added' : 'removed'} filler ${quote(dw.length ? dw : iw)}`;
  }
  // an immediate doubled function word
  if (dw.length === 1 && !iw.length && !dp.length && !ip.length && DOUBLE_OK.has(dw[0].l) && (h.prev?.l === dw[0].l || h.next?.l === dw[0].l)) return `removed doubled “${dw[0].t}”`;
  if (iw.length === 1 && !dw.length && !dp.length && !ip.length && DOUBLE_OK.has(iw[0].l) && (h.prev?.l === iw[0].l || h.next?.l === iw[0].l)) return `doubled “${iw[0].t}” added`;
  // agreement, articles and listed spelling fixes: one word for one word
  if (dw.length === 1 && iw.length === 1 && !dp.length && !ip.length) {
    if (pairHas(ARTICLES, dw[0].l, iw[0].l)) return `“${dw[0].t}” → “${iw[0].t}” (article)`;
    if (pairHas(AGREE, dw[0].l, iw[0].l) && agreementOk(h, iw[0].l)) return `“${dw[0].t}” → “${iw[0].t}” (agreement with a clear subject)`;
    if (pairHas(SPELLING, dw[0].l, iw[0].l)) return `spelling “${dw[0].t}” → “${iw[0].t}”`;
  }
  // a full stop at the very end
  if (!dw.length && !iw.length && ((dp.length === 1 && dp[0].t === '.' && !ip.length) || (ip.length === 1 && ip[0].t === '.' && !dp.length)) && !h.next) return 'full stop at the end';
  // a comma straight after a sentence-opening linking word
  if (!dw.length && !iw.length && ((dp.length === 1 && dp[0].t === ',' && !ip.length) || (ip.length === 1 && ip[0].t === ',' && !dp.length)) && h.prev && INTRO.has(h.prev.l) && h.at === 1) return `comma after “${h.prev.t}”`;
  return undefined;
}

/** The subject's number must be clear (a pronoun, a regular plural noun, "there" + a plural quantifier), plain (no "of", "each", "and", "if"...), and the new verb must agree with it. */
function agreementOk(h: Hunk, verb: string): boolean {
  if (h.ctx.some((t) => NOT_PLAIN.has(t.l))) return false;
  const p = h.prev?.l;
  if (!p) return false;
  let plural: boolean | undefined;
  if (p === 'they' || p === 'we' || p === 'you') plural = true;
  else if (p === 'he' || p === 'she' || p === 'it') plural = false;
  else if (p === 'there') plural = h.next && PLURAL_Q.has(h.next.l) ? true : undefined;
  else if (isRegularPlural(p)) plural = true;
  return plural !== undefined && PLURAL_V.has(verb) === plural;
}

const cmpWord = (r: number, o: number, more: string, less: string, other: string) => (r > o ? more : r < o ? less : other);

/** Name both wordings and say what kind of claim moved. */
function explain(h: Hunk, afterSentenceStart: boolean): ClaimChange {
  const dw = h.del.filter((t) => isWord(t.t));
  const iw = h.ins.filter((t) => isWord(t.t));
  const before = h.del.map((t) => t.t).join(' ');
  const after = h.ins.map((t) => t.t).join(' ');
  const all = [...dw, ...iw];
  const named = (kind: ChangeKind, why: string): ClaimChange => ({ kind, before, after, why });
  const sentence = (kind: ChangeKind, why: string): ClaimChange => {
    const b = before ? `'${before}'` : '';
    const a = after ? `'${after}'` : '';
    return { kind, before, after, why: before && after ? `${b} became ${a}: ${why}.` : after ? `${a} was added: ${why}.` : `${b} was removed: ${why}.` };
  };
  if (all.some((t) => NEG.has(t.l) || /n't$/.test(t.l))) return sentence('negation', 'a negation changes or reverses the claim');
  if (all.length && all.every((t) => t.l === 'a' || t.l === 'an') && h.next && (h.next.l === 'few' || h.next.l === 'little')) return sentence('quantifier', `'a ${h.next.l}' and '${h.next.l}' mean different things: a small amount versus hardly any`);
  const qd = dw.find((t) => t.l in QUANT);
  const qi = iw.find((t) => t.l in QUANT);
  if (qd || qi) {
    const w = qd && qi ? cmpWord(QUANT[qi.l], QUANT[qd.l], 'a stronger quantity claim', 'a weaker quantity claim', 'a different quantity claim') : 'a different quantity claim';
    return sentence('quantifier', w);
  }
  const md = dw.find((t) => t.l in MODAL);
  const mi = iw.find((t) => t.l in MODAL);
  if (md || mi) {
    const w = md && mi ? cmpWord(MODAL[mi.l], MODAL[md.l], 'a stronger certainty', 'a weaker certainty', 'a different degree of certainty') : mi ? 'it adds a degree of certainty' : 'it removes a hedge or a modal';
    return sentence('hedge', w);
  }
  if (all.some((t) => isNumber(t.l))) return sentence('number', 'a different number, date or amount');
  if (all.some((t) => COMPAR.has(t.l))) return sentence('comparative', 'a different comparison');
  if (all.some((t) => CAUSAL.has(t.l))) return sentence('causal', 'a different causal or logical link');
  const nameLike = (t: T) => /^\p{Lu}/u.test(t.t) && !afterSentenceStart;
  if (all.some(nameLike)) return sentence('name', 'a different name');
  if (dw.length === 1 && iw.length === 1 && pairHas(AGREE, dw[0].l, iw[0].l)) return sentence('agreement', 'a change of number: an agreement edit is safe only when the subject is clearly singular or plural and the new verb agrees with it');
  if (dw.length === 1 && iw.length === 1 && pairHas(TENSE, dw[0].l, iw[0].l)) return sentence('tense', 'a different tense');
  if (dw.length === 1 && iw.length === 1 && stem(dw[0].l) === stem(iw[0].l)) return sentence('tense', 'a different tense or number of the same word');
  if (!dw.length && !iw.length) return sentence('scope', 'punctuation can change which words a clause applies to, so only a few kinds are allowed');
  return sentence('word', 'an unlisted wording change: only listed edits are treated as meaning-preserving');
}

/** The claim diff. (before, after) only. */
export function claimDiff(before: string, after: string): ClaimDiff {
  if (before === after) return { cls: 'same', changes: [], reasons: [], safe: [], diff: tokens(before).map((t) => ({ op: 'eq', text: t.t })) };
  const a = tokens(before);
  const b = tokens(after);
  const ops = align(a, b);
  const diff: DiffTok[] = [];
  const hunks: Hunk[] = [];
  const safe: string[] = [];
  const changes: ClaimChange[] = [];
  let i = 0;
  let pos = 0; // index in the "after" sequence
  let apos = 0; // index in the "before" sequence
  const firstWord = (ts: T[]) => ts.findIndex((t) => isWord(t.t) && !FILLERS.has(t.l));
  const fa = firstWord(a);
  const fb = firstWord(b);
  let prev: T | undefined;
  while (i < ops.length) {
    const o = ops[i];
    if (o.op === 'eq') {
      diff.push({ op: 'eq', text: o.b!.t });
      if (o.a!.t !== o.b!.t) {
        // a capital letter is safe only on the first word of the sentence (only its first letter), or a bare "i" -> "I"
        const firstLetterOnly = o.a!.t.slice(1) === o.b!.t.slice(1);
        if ((firstLetterOnly && (pos === fb || apos === fa)) || o.a!.l === 'i') safe.push(`capital letter “${o.a!.t}” → “${o.b!.t}”`);
        else changes.push({ kind: 'name', before: o.a!.t, after: o.b!.t, why: `'${o.a!.t}' became '${o.b!.t}': a capital letter inside a sentence can mark a name, so it is not treated as a safe edit.` });
      }
      prev = o.b;
      pos++;
      apos++;
      i++;
      continue;
    }
    const h: Hunk = { del: [], ins: [], prev, at: pos, ctx: b.slice(Math.max(0, pos - 3), pos) };
    while (i < ops.length && ops[i].op !== 'eq') {
      const x = ops[i++];
      if (x.op === 'del') {
        h.del.push(x.a!);
        apos++;
      } else {
        h.ins.push(x.b!);
        pos++;
      }
    }
    h.next = ops[i]?.b;
    h.del.forEach((t) => diff.push({ op: 'del', text: t.t }));
    h.ins.forEach((t) => diff.push({ op: 'ins', text: t.t }));
    hunks.push(h);
  }
  // the same words in a different order
  const words = (ts: T[]) => ts.filter((t) => isWord(t.t)).map((t) => t.l).sort().join('|');
  const ordered = (ts: T[]) => ts.filter((t) => isWord(t.t)).map((t) => t.l).join('|');
  if (hunks.length && words(a) === words(b) && ordered(a) !== ordered(b)) {
    const c: ClaimChange = { kind: 'order', before, after, why: `the same words in a different order: “${before}” became “${after}”, and order can change who did what` };
    return { cls: 'T3', changes: [c], reasons: [c.why], safe: [], diff };
  }
  for (const h of hunks) {
    const s = safeHunk(h);
    if (s) safe.push(s);
    else changes.push(explain(h, h.at === 0));
  }
  if (changes.length) return { cls: 'T3', changes, reasons: changes.map((c) => c.why), safe, diff };
  return { cls: 'T2', changes: [], reasons: [], safe, diff };
}

/** Claim counts over a whole document, from (before, after) pairs and nothing else. Heuristic: a claim is a sentence. */
export interface ClaimDelta {
  added: number;
  dropped: number;
  changed: number;
  held: string[]; // the reasons of the pairs that are T3
}
export function claimDelta(before: Record<string, string>, after: Record<string, string>): ClaimDelta {
  const d: ClaimDelta = { added: 0, dropped: 0, changed: 0, held: [] };
  for (const id of Object.keys(after)) {
    if (!(id in before)) d.added += 1;
    else {
      const c = claimDiff(before[id], after[id]);
      if (c.cls === 'T3') {
        d.changed += c.changes.length;
        d.held.push(...c.reasons);
      }
    }
  }
  for (const id of Object.keys(before)) if (!(id in after)) d.dropped += 1;
  return d;
}

/** Plain-text rendering of a diff with words for the changes, for read-back and for tests. */
export function diffSpeech(d: ClaimDiff): string {
  const parts: string[] = [];
  let del: string[] = [];
  let ins: string[] = [];
  const flush = () => {
    if (del.length && ins.length) parts.push(`“${del.join(' ')}” changed to “${ins.join(' ')}”`);
    else if (del.length) parts.push(`removed “${del.join(' ')}”`);
    else if (ins.length) parts.push(`added “${ins.join(' ')}”`);
    del = [];
    ins = [];
  };
  for (const t of d.diff) {
    if (t.op === 'eq') flush();
    else if (t.op === 'del') del.push(t.text);
    else ins.push(t.text);
  }
  flush();
  if (!parts.length) parts.push(...d.safe);
  return parts.join('; ');
}

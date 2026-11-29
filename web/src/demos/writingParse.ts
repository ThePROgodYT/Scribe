// Demo 5, Writing: from dictated words to a structured document, by fixed rules.
//
// Principles (they decide every judgement call below):
//  - The student's words are never silently dropped. A self-correction is applied only when the words it replaces can be found
//    deterministically; otherwise ALL the words are kept as typed, amber, in the review queue.
//  - Headings come only from words the student said ("heading: causes", "new heading causes"). Nothing is invented.
//  - Apart from registered structure words (heading words, "new paragraph", the list enumerators that become "1." "2.")
//    and struck self-corrections, the output words are the dictated words, in order.

import { canonical } from '../core/air/canonical';
import { Block, HeadingBlock, ListBlock, ListItem, ParaBlock, Sentence, Struck, WDoc, Unit, clone, unitsOf } from './writingTypes';

// ------------------------------------------------------------------ tokens
export interface Tok {
  raw: string;
  low: string; // lower-cased, without outer punctuation
  s: number;
  e: number;
}
const lowOf = (w: string) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
export function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push({ raw: m[0], low: lowOf(m[0]), s: m.index, e: m.index + m[0].length });
  return out;
}

const ORD: Record<string, number> = { first: 1, firstly: 1, second: 2, secondly: 2, third: 3, thirdly: 3, fourth: 4, fourthly: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
const ABBR = new Set(['e.g', 'i.e', 'etc', 'dr', 'mr', 'mrs', 'ms', 'st', 'no', 'vs', 'approx', 'prof', 'ca', 'fig', 'eg', 'ie', 'inc', 'jr', 'sr']);

function endsSentence(t: Tok, next?: Tok): boolean {
  const m = t.raw.match(/^(.*?)([.!?]+)["')\]”’]*$/);
  if (!m) return /:$/.test(t.raw) && !!next && /,$/.test(next.raw) && ORD[next.low] === 1; // "…three effects: First, …"
  if (m[2] !== '.') return true;
  const core = m[1].toLowerCase();
  if (/^(?:[a-z]\.)+[a-z]?$/i.test(m[1]) || (/^[a-z]$/i.test(m[1]) && m[1] === m[1].toUpperCase())) return false; // M.S. / an initial
  if (core === 'etc') return !!next && /^[A-Z]/.test(next.raw);
  if (ABBR.has(core)) return false;
  return true;
}

export function splitSentences(toks: Tok[]): Tok[][] {
  const out: Tok[][] = [];
  let cur: Tok[] = [];
  toks.forEach((t, i) => {
    cur.push(t);
    if (endsSentence(t, toks[i + 1])) {
      out.push(cur);
      cur = [];
    }
  });
  if (cur.length) out.push(cur);
  return out;
}

const join = (toks: Tok[]) => toks.map((t) => t.raw).join(' ');

// ------------------------------------------------------------------ self-correction
// Explicit repair markers only. "no wait", "no sorry", "scratch that" always; "correction" and "I mean" only with
// punctuation evidence (they are ordinary prose far too often). Whether the marker REPAIRS anything is decided below.

const PREPS = new Set(['in', 'on', 'at', 'by', 'from', 'since', 'during', 'after', 'before', 'until', 'till', 'through', 'to', 'with', 'of', 'for', 'under', 'over', 'around', 'about', 'across', 'between', 'within', 'near', 'among', 'into', 'towards']);
const LEAD = new Set(['starting', 'beginning', 'around', 'roughly', 'approximately', 'about', 'nearly', 'almost', 'only', 'mostly']);
const ANCH = new Set([...PREPS, ...LEAD]);
/** a word that cannot end the phrase being replaced: the marker is more likely ordinary prose ("with no wait", "was no wait") */
const PROSE_BEFORE = new Set(['with', 'had', 'has', 'have', 'was', 'were', 'is', 'are', 'be', 'been', 'there', 'any', 'of', 'for', 'the', 'a', 'an', 'to', 'in', 'on', 'at', 'by', 'from', 'saw', 'faced', 'little', 'almost', 'virtually', 'without', 'no', 'long', 'short', 'their', 'its', 'our', 'his', 'her', 'my', 'your', 'and', 'or', 'but', 'that', 'which', 'this', 'these', 'those', 'not', 'there’s', "there's", 'it', 'they', 'we', 'i', 'you']);
const CLAUSE = new Set(['and', 'but', 'or', 'which', 'that', 'who', 'because', 'so', 'then', 'was', 'were', 'is', 'are', 'had', 'has', 'have', 'will', 'would', 'can', 'could', 'should', 'may', 'might', 'not', 'no', 'when', 'while', 'if']);
const NUMW = new Set(['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety', 'hundred', 'thousand', 'lakh', 'crore', 'million', 'billion', 'half']);
const QUAL = new Set(['about', 'around', 'roughly', 'approximately', 'nearly', 'almost', 'over', 'under', 'only', 'just']);
const UNITS = new Set(['percent', 'per', 'cent', 'tonnes', 'tonne', 'tons', 'ton', 'million', 'billion', 'crore', 'lakh', 'hectares', 'acres', 'kg', 'kilograms', 'farmers', 'people', 'years', 'districts', 'states', 'villages', 'times']);
const DEC_WORD = new Set(['twenties', 'thirties', 'forties', 'fifties', 'sixties', 'seventies', 'eighties', 'nineties']);
const DATE_FILL = new Set(['the', 'late', 'early', 'mid', 'middle', 'century', 'hundred', ...[...NUMW].filter((w) => w !== 'half' && w !== 'million' && w !== 'billion' && w !== 'lakh' && w !== 'crore' && w !== 'thousand')]);

const isYearish = (w: string) => /^(1[0-9]{3}|20[0-9]{2})s?$/.test(w) || /^'?[0-9]0s$/.test(w) || DEC_WORD.has(w) || /^(mid|late|early)-?\d{4}s?$/.test(w);
const isDateish = (w: string) => isYearish(w) || DATE_FILL.has(w);
const hasYear = (ts: Tok[]) => ts.some((t) => isYearish(t.low) || t.low === 'nineteen' || t.low === 'eighteen');
const isNum = (w: string) => /^\d[\d,.]*%?$/.test(w) || NUMW.has(w);

interface Marker {
  start: number;
  len: number;
  text: string;
}
function findMarker(toks: Tok[], from = 0): Marker | undefined {
  for (let i = from; i < toks.length; i++) {
    const a = toks[i].low;
    const b = toks[i + 1]?.low;
    if (a === 'no' && (b === 'wait' || b === 'sorry')) return { start: i, len: 2, text: `no ${b}` };
    if (a === 'scratch' && b === 'that') return { start: i, len: 2, text: 'scratch that' };
    if (a === 'correction' && /[,:;]$/.test(toks[i].raw)) return { start: i, len: 1, text: 'correction' };
    if (a === 'i' && b === 'mean' && ((i > 0 && /[,;:—–-]$/.test(toks[i - 1].raw)) || /,$/.test(toks[i + 1].raw))) return { start: i, len: 2, text: 'I mean' };
  }
  return undefined;
}

/** index in `pre` where the replaced words start, or undefined when it cannot be decided safely */
function resolveStart(pre: Tok[], r: Tok[]): number | undefined {
  if (!pre.length || !r.length) return undefined;
  if (PROSE_BEFORE.has(pre[pre.length - 1].low)) return undefined;

  // --- a date for a date
  let li = 0;
  while (li < r.length && ANCH.has(r[li].low) && li < 3) li++;
  let ce = li;
  while (ce < r.length && isDateish(r[ce].low)) ce++;
  if (ce > li && hasYear(r.slice(li, ce))) {
    let ts = pre.length;
    while (ts > 0 && isDateish(pre[ts - 1].low)) ts--;
    if (ts === pre.length || !hasYear(pre.slice(ts))) return undefined; // the replaced words are not a date: do not guess
    const lead = r.slice(0, li).map((t) => t.low);
    let lp = ts;
    while (lp > 0 && ANCH.has(pre[lp - 1].low) && ts - lp < 3) lp--;
    const pl = pre.slice(lp, ts).map((t) => t.low);
    if (!lead.length || !pl.length) return ts;
    let m = 0;
    while (m < pl.length && m < lead.length && pl[pl.length - 1 - m] === lead[lead.length - 1 - m]) m++;
    return m > 0 ? ts - m : undefined; // different prepositions: not guessed
  }

  // --- a quantity for a quantity ("by 20 percent" for "by 30 percent": a leading preposition is matched like a date's)
  let lq = 0;
  while (lq < r.length && PREPS.has(r[lq].low) && !QUAL.has(r[lq].low) && lq < 2) lq++;
  const qlead = r.slice(0, lq).map((t) => t.low);
  const rq = r.slice(lq);
  let qi = 0;
  while (qi < rq.length && QUAL.has(rq[qi].low)) qi++;
  let ni = qi;
  while (ni < rq.length && isNum(rq[ni].low)) ni++;
  if (ni > qi) {
    let ui = ni;
    while (ui < rq.length && UNITS.has(rq[ui].low)) ui++;
    if (ui === ni && ni === rq.length - 1 && /^\p{L}+$/u.test(rq[ni].low) && !PROSE_BEFORE.has(rq[ni].low)) ui = ni + 1; // "six farmers" as a whole
    const quals = rq.slice(0, qi).map((t) => t.low);
    const unit = rq.slice(ni, ui).map((t) => t.low);
    let end = pre.length;
    for (let k = unit.length - 1; k >= 0; k--) {
      if (end === 0 || pre[end - 1].low !== unit[k]) return undefined;
      end--;
    }
    let ns = end;
    while (ns > 0 && isNum(pre[ns - 1].low)) ns--;
    if (ns === end) return undefined;
    let qs = ns;
    while (qs > 0 && QUAL.has(pre[qs - 1].low)) qs--;
    const pq = pre.slice(qs, ns).map((t) => t.low);
    if (canonical(pq) !== canonical(quals)) return undefined;
    if (!qlead.length) return qs;
    const before = qs > 0 ? pre[qs - 1].low : '';
    if (!PREPS.has(before) || QUAL.has(before)) return qs;
    return before === qlead[qlead.length - 1] ? qs - 1 : undefined;
  }

  // --- the same preposition, in a short phrase with a single occurrence of it
  const a = r[0].low;
  const numeric = (ts: Tok[]) => ts.some((t) => /\d/.test(t.low) || isNum(t.low) || isYearish(t.low));
  if (PREPS.has(a) && r.length <= 5 && !r.some((t) => CLAUSE.has(t.low)) && !numeric(r)) {
    const at = pre.map((t, i) => (t.low === a ? i : -1)).filter((i) => i >= 0);
    if (at.length === 1) {
      const phrase = pre.slice(at[0]);
      if (phrase.length <= r.length + 1 && phrase.length <= 5 && !phrase.some((t) => CLAUSE.has(t.low)) && !numeric(phrase)) return at[0]; // never a place for a date
    }
  }
  return undefined;
}

/** a quotation mark or bracket of any style on this token (an apostrophe inside a word, as in Borlaug's, is not one) */
const QB = /[“”"«»„‟‹›()\[\]{}「」『』]/;
export const hasQuoteOrBracket = (t: Tok) => QB.test(t.raw) || /^['‘’‚]/.test(t.raw) || /['‘’‚][.,;:!?]*$/.test(t.raw);
/** are we inside an open quotation or bracket after these tokens? */
function insideQuote(ts: Tok[]): boolean {
  const n = (re: RegExp) => ts.reduce((k, t) => k + (t.raw.match(re)?.length ?? 0), 0);
  if (n(/"/g) % 2 === 1) return true;
  if (n(/[“«„]/g) > n(/[”»‟]/g)) return true;
  if (n(/[(\[{「『]/g) > n(/[)\]}」』]/g)) return true;
  const open = ts.filter((t) => /^['‘‚]/.test(t.raw)).length;
  const close = ts.filter((t) => /['’][.,;:!?]*$/.test(t.raw)).length;
  return open > close;
}

export interface Repaired {
  toks: Tok[];
  struck: Struck[];
  amber?: string;
}
/** Apply explicit self-corrections inside one sentence, or keep every word and say why not. */
export function repair(sent: Tok[]): Repaired {
  let toks = sent;
  const struck: Struck[] = [];
  let from = 0;
  let guard = 0;
  for (;;) {
    const mk = findMarker(toks, from);
    if (!mk || guard++ > 8) break;
    const pre = toks.slice(0, mk.start);
    const after = toks.slice(mk.start + mk.len);
    const nxt = findMarker(after, 0);
    const r = nxt ? after.slice(0, nxt.start) : after;
    const rest = nxt ? after.slice(nxt.start) : [];
    const markerToks = toks.slice(mk.start, mk.start + mk.len);
    let j = insideQuote(pre) || markerToks.some(hasQuoteOrBracket) ? undefined : resolveStart(pre, r);
    if (j !== undefined && pre.slice(j).some(hasQuoteOrBracket)) j = undefined; // never reach into, or across, a quotation or a bracket
    if (j === undefined) {
      return { toks: sent, struck: [], amber: `A possible self-correction (“${mk.text}”) was not applied: SCRIBE could not tell with certainty which words it replaces, so every word is kept as typed. Decide by editing the sentence.` };
    }
    const gone = pre.slice(j);
    const mt = toks.slice(mk.start, mk.start + mk.len);
    struck.push({ text: join(gone).replace(/[,;:]+$/, ''), marker: mk.text, span: [gone[0].s, gone[gone.length - 1].e], markerSpan: [mt[0].s, mt[mt.length - 1].e] });
    const head = pre.slice(0, j);
    let next = [...head, ...r, ...rest];
    if (j === 0 && sent[0] && /^\p{Lu}/u.test(sent[0].raw) && next[0]) next = [{ ...next[0], raw: next[0].raw.replace(/^\p{L}/u, (c) => c.toUpperCase()) }, ...next.slice(1)];
    toks = next;
    from = head.length + r.length;
  }
  return { toks, struck };
}

// ------------------------------------------------------------------ structure
const maxN = (re: RegExp, xs: string[]) => xs.reduce((m, x) => Math.max(m, parseInt(x.match(re)?.[1] ?? '0', 10)), 0);
function counters(doc: WDoc): { s: number; b: number } {
  const sids: string[] = [];
  for (const b of doc.blocks) {
    if (b.kind === 'heading') sids.push(b.s.id);
    else if (b.kind === 'paragraph') b.sentences.forEach((s) => sids.push(s.id));
    else sids.push(b.lead.id, ...b.items.map((i) => i.id));
  }
  return { s: maxN(/^s(\d+)$/, sids) + 1, b: maxN(/^b(\d+)$/, doc.blocks.map((b) => b.key)) + 1 };
}

const LEADIN = /\b(?:two|three|four|five|six|seven|eight|nine|ten|[2-9]|10)\b|\b(?:following|as follows|includ(?:e|es|ed|ing)|effects?|reasons?|causes?|consequences|results?|impacts?|benefits?|problems?|features?|points?|factors?|changes)\b/i;
export const isLeadIn = (text: string) => LEADIN.test(text);

function enumOf(sent: Tok[]): { n: number; word: string; rest: Tok[] } | undefined {
  const t = sent[0];
  const n = t ? ORD[t.low] : undefined;
  if (!t || !n || !/[,:]$/.test(t.raw)) return undefined; // "First introduced in Punjab, …" is prose
  return { n, word: t.raw, rest: sent.slice(1) };
}
function headingOf(sent: Tok[]): { lead: string; rest: Tok[] } | undefined {
  const a = sent[0];
  if (!a) return undefined;
  if (/^heading:$/i.test(a.raw)) return { lead: 'heading:', rest: sent.slice(1) };
  if (a.low === 'new' && sent[1] && /^heading:?$/i.test(sent[1].raw)) return { lead: 'new heading', rest: sent.slice(2) };
  return undefined;
}
const isNewPara = (sent: Tok[]) => sent[0]?.low === 'new' && sent[1]?.low === 'paragraph';

export interface DictationReport {
  corrections: { sid: string; said: string; then: string; marker: string }[];
  amber: string[]; // sentence ids kept verbatim
  added: string[]; // new sentence ids
  headings: number;
  lists: number;
}

function sentenceFrom(id: string, entryText: string, seq: number, r: Repaired, all: Tok[], cls: 'T0' | 'T1'): Sentence {
  const text = join(r.toks);
  void entryText;
  const s: Sentence = { id, text, original: text, cls, seq, span: [all[0].s, all[all.length - 1].e] };
  if (r.struck.length) s.struck = r.struck;
  if (r.amber) s.amber = r.amber;
  return s;
}

/** The pure compile step for one dictation: the document so far plus these words. */
export function addDictation(base: WDoc, text: string, seq: number): { doc: WDoc; report: DictationReport } {
  const doc: WDoc = clone(base);
  const c = counters(doc);
  const rep: DictationReport = { corrections: [], amber: [], added: [], headings: 0, lists: 0 };
  const sid = () => `s${c.s++}`;
  const bkey = () => `b${c.b++}`;
  const sents = splitSentences(tokenize(text));
  let forceNew = false;

  const note = (s: Sentence) => {
    rep.added.push(s.id);
    if (s.amber) rep.amber.push(s.id);
    for (const k of s.struck ?? []) rep.corrections.push({ sid: s.id, said: k.text, then: s.text, marker: k.marker });
  };
  const openPara = (): ParaBlock => {
    const last = doc.blocks[doc.blocks.length - 1];
    if (!forceNew && last && last.kind === 'paragraph') return last;
    forceNew = false;
    const p: ParaBlock = { kind: 'paragraph', key: bkey(), sentences: [] };
    doc.blocks.push(p);
    return p;
  };
  const mkItem = (e: NonNullable<ReturnType<typeof enumOf>>): ListItem => {
    const r = repair(e.rest);
    // a list item starts with a capital letter: registered notation, like the number
    if (r.toks[0]) r.toks = [{ ...r.toks[0], raw: r.toks[0].raw.replace(/^\p{L}/u, (c) => c.toUpperCase()) }, ...r.toks.slice(1)];
    const base2 = sentenceFrom(sid(), text, seq, r, e.rest.length ? e.rest : [{ raw: '', low: '', s: 0, e: 0 }], 'T1');
    const it: ListItem = { ...base2, n: e.n, enumerator: e.word };
    return it;
  };

  for (let i = 0; i < sents.length; i++) {
    let sent = sents[i];
    if (isNewPara(sent)) {
      forceNew = true;
      sent = sent.slice(2);
      if (!sent.length) continue;
    }
    const h = headingOf(sent);
    if (h) {
      const words = h.rest.map((t, k) => (k === h.rest.length - 1 ? { ...t, raw: t.raw.replace(/[.!?]+$/, '') } : t));
      const empty = !words.some((t) => /[\p{L}\p{N}]/u.test(t.raw));
      const r: Repaired = empty ? { toks: [], struck: [], amber: 'A heading was announced but no words followed it.' } : { toks: words, struck: [] };
      const s = sentenceFrom(sid(), text, seq, r, empty ? sent : words, 'T1');
      const hb: HeadingBlock = { kind: 'heading', key: bkey(), s, lead: h.lead };
      doc.blocks.push(hb);
      note(s);
      rep.headings += 1;
      forceNew = true;
      continue;
    }
    // a list continues when the next enumerator in order arrives
    const last = doc.blocks[doc.blocks.length - 1];
    const en = enumOf(sent);
    if (en && last?.kind === 'list' && !forceNew && en.n === last.items.length + 1 && en.rest.length) {
      const it = mkItem(en);
      last.items.push(it);
      note(it);
      continue;
    }
    // "…three effects. First, …. Second, …." after a lead-in
    if (en && en.n === 1 && en.rest.length) {
      const run: NonNullable<ReturnType<typeof enumOf>>[] = [];
      for (let j = i; j < sents.length; j++) {
        const e2 = enumOf(sents[j]);
        if (!e2 || e2.n !== run.length + 1 || !e2.rest.length) break;
        run.push(e2);
      }
      const lastBlock = doc.blocks[doc.blocks.length - 1];
      const cand = lastBlock && lastBlock.kind === 'paragraph' && !forceNew ? lastBlock.sentences[lastBlock.sentences.length - 1] : undefined;
      if (run.length >= 2 && cand && !cand.amber && isLeadIn(cand.text)) {
        const para = lastBlock as ParaBlock;
        para.sentences.pop();
        if (!para.sentences.length) doc.blocks.pop();
        const lb: ListBlock = { kind: 'list', key: bkey(), lead: cand, items: [] };
        doc.blocks.push(lb);
        for (const e of run) {
          const it = mkItem(e);
          lb.items.push(it);
          note(it);
        }
        rep.lists += 1;
        forceNew = true;
        i += run.length - 1;
        continue;
      }
    }
    const r = repair(sent);
    const s = sentenceFrom(sid(), text, seq, r, sent, 'T0');
    openPara().sentences.push(s);
    note(s);
  }
  return { doc, report: rep };
}

// ------------------------------------------------------------------ voice edits (replayable, all modes)
export type Scope = { unit: 'sentence' | 'paragraph' | 'heading' | 'item' | 'list'; from: number; to?: number };
export type WCmd =
  | { k: 'change'; x: string; y: string; scope?: Scope }
  | { k: 'delete'; scope: Scope }
  | { k: 'restore'; scope: Scope };

const WORDNUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 };
const num = (w?: string) => (w ? (/^\d+$/.test(w) ? parseInt(w, 10) : WORDNUM[w.toLowerCase()] ?? NaN) : NaN);
const unq = (s: string) => s.trim().replace(/^[“"'‘]+|[”"'’]+$/g, '').trim();

export function parseScope(s: string): Scope | undefined {
  const m = s.trim().match(/^(?:the )?(sentences?|paragraphs?|headings?|list items?|items?|the list|list)(?: (\w+)(?: (?:to|through|and) (\w+))?)?$/i);
  if (!m) return undefined;
  const w = m[1].toLowerCase().replace(/s$/, '');
  if (w === 'list' || w === 'the list') return m[2] ? undefined : { unit: 'list', from: 1 };
  const unit = w === 'list item' || w === 'item' ? 'item' : (w as Scope['unit']);
  const from = num(m[2]);
  if (!Number.isFinite(from) || from < 1) return undefined;
  const to = m[3] ? num(m[3]) : undefined;
  if (m[3] && (!Number.isFinite(to) || (to as number) < from)) return undefined;
  return { unit, from, to };
}

export const normaliseCmd = (t: string) => t.trim().replace(/[.?!]+$/, '').trim();

export function parseDocCommand(t0: string): WCmd | undefined {
  const t = normaliseCmd(t0);
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^(?:in (sentence|paragraph|heading|item|list item) (\w+),?\s+)?change (.+?) to (.+?)(?: in (sentence|paragraph|heading|item|list item) (\w+))?$/i))) {
    const sc = m[1] ? parseScope(`${m[1]} ${m[2]}`) : m[5] ? parseScope(`${m[5]} ${m[6]}`) : undefined;
    if ((m[1] || m[5]) && !sc) return undefined;
    const x = unq(m[3]);
    const y = unq(m[4]);
    if (!x || !y || /^the (denominator|numerator|exponent|power)\b/i.test(x)) return undefined;
    return { k: 'change', x, y, scope: sc };
  }
  if ((m = t.match(/^delete (.+)$/i))) {
    const sc = parseScope(m[1]);
    return sc ? { k: 'delete', scope: sc } : undefined;
  }
  if ((m = t.match(/^restore(?: the)?(?: original)?(?: of)? (.+)$/i))) {
    const sc = parseScope(m[1]);
    return sc ? { k: 'restore', scope: sc } : undefined;
  }
  return undefined;
}

export type EditResult = { doc: WDoc; label: string; touched: string[]; removed: number; note: string } | { refuse: string; code: 'ambiguous_reference' | 'unparseable' };

const refuse = (refuse_: string, code: 'ambiguous_reference' | 'unparseable' = 'ambiguous_reference'): EditResult => ({ refuse: refuse_, code });
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sentWord = (u: Unit) => (u.kind === 'heading' ? `heading ${u.n}` : u.kind === 'item' ? `list item ${u.n}` : `sentence ${u.n}`);

function unitSentence(doc: WDoc, u: Unit): Sentence {
  const b = doc.blocks[u.block];
  if (b.kind === 'heading') return b.s;
  if (b.kind === 'paragraph') return b.sentences.find((s) => s.id === u.s.id)!;
  return u.lead ? b.lead : b.items.find((s) => s.id === u.s.id)!;
}

/** The text units a scope names; or a reason it names nothing. */
function scoped(doc: WDoc, sc: Scope | undefined): Unit[] | string {
  const us = unitsOf(doc);
  if (!sc) return us;
  const to = sc.to ?? sc.from;
  if (sc.unit === 'sentence') {
    const r = us.filter((u) => u.kind === 'sentence' && u.n >= sc.from && u.n <= to);
    const total = us.filter((u) => u.kind === 'sentence').length;
    return r.length === to - sc.from + 1 ? r : `There is no sentence ${r.length ? to : sc.from}: the answer has ${total} sentence${total === 1 ? '' : 's'}.`;
  }
  if (sc.unit === 'heading') {
    const r = us.filter((u) => u.kind === 'heading' && u.n >= sc.from && u.n <= to);
    const total = us.filter((u) => u.kind === 'heading').length;
    return r.length === to - sc.from + 1 ? r : `There is no heading ${sc.from}: the answer has ${total} heading${total === 1 ? '' : 's'}.`;
  }
  if (sc.unit === 'paragraph') {
    const r = us.filter((u) => u.kind === 'sentence' && !u.lead && u.para !== undefined && u.para >= sc.from && u.para <= to);
    const paras = new Set(us.filter((u) => u.para !== undefined).map((u) => u.para));
    return r.length && [...paras].includes(sc.from) ? r : `There is no paragraph ${sc.from}: the answer has ${paras.size} paragraph${paras.size === 1 ? '' : 's'}.`;
  }
  if (sc.unit === 'item') {
    if (doc.blocks.filter((b) => b.kind === 'list').length > 1) return 'There is more than one list, so “item” is ambiguous. Say which list by reading it first.';
    const r = us.filter((u) => u.kind === 'item' && u.n >= sc.from && u.n <= to);
    const total = us.filter((u) => u.kind === 'item').length;
    return r.length === to - sc.from + 1 ? r : `There is no list item ${sc.from}: the list has ${total} item${total === 1 ? '' : 's'}.`;
  }
  const lists = doc.blocks.map((b, i) => ({ b, i })).filter((x) => x.b.kind === 'list');
  if (lists.length !== 1) return lists.length ? 'There is more than one list, so “the list” is ambiguous.' : 'There is no list in the answer.';
  return us.filter((u) => u.block === lists[0].i);
}

export function applyEdit(base: WDoc, cmd: WCmd, seq: number): EditResult {
  const doc: WDoc = clone(base);
  if (cmd.k === 'change') {
    const target = scoped(doc, cmd.scope);
    if (typeof target === 'string') return refuse(target);
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${esc(cmd.x)}(?![\\p{L}\\p{N}])`, 'giu');
    const hits = target.flatMap((u) => [...u.s.text.matchAll(re)].map((m) => ({ u, at: m.index as number, len: m[0].length })));
    const where = cmd.scope ? (cmd.scope.unit === 'paragraph' ? `paragraph ${cmd.scope.from}` : `${cmd.scope.unit === 'item' ? 'list item' : cmd.scope.unit} ${cmd.scope.from}`) : 'the answer';
    if (!hits.length) return refuse(`I can't find “${cmd.x}” in ${where}. Nothing was changed.`);
    if (hits.length > 1) {
      const spots = [...new Set(hits.map((h) => sentWord(h.u)))];
      return refuse(
        spots.length > 1
          ? `“${cmd.x}” appears ${hits.length} times in ${where}: in ${spots.join(' and in ')}. Which one do you mean? Say, for example, “change ${cmd.x} to ${cmd.y} in ${spots[0]}”. Nothing was changed.`
          : `“${cmd.x}” appears ${hits.length} times in ${spots[0]}. Say a longer phrase around the one you mean. Nothing was changed.`,
      );
    }
    const h = hits[0];
    const s = unitSentence(doc, h.u);
    const was = s.text;
    let y = cmd.y;
    if (h.at === 0 && /^\p{Lu}/u.test(was)) y = y.replace(/^\p{L}/u, (c) => c.toUpperCase());
    s.text = `${was.slice(0, h.at)}${y}${was.slice(h.at + h.len)}`;
    s.edits = [...(s.edits ?? []), { seq, from: cmd.x, to: cmd.y }];
    return { doc, label: `change “${cmd.x}” to “${cmd.y}” in ${sentWord(h.u)}`, touched: [s.id], removed: 0, note: `${sentWord(h.u)}` };
  }
  if (cmd.k === 'restore') {
    const target = scoped(doc, cmd.scope);
    if (typeof target === 'string') return refuse(target);
    const touched: string[] = [];
    for (const u of target) {
      const s = unitSentence(doc, u);
      if (s.text === s.original && !s.ai) continue;
      s.text = s.original;
      s.cls = u.kind === 'sentence' ? 'T0' : 'T1';
      delete s.ai;
      delete s.aiBase;
      s.edits = [];
      touched.push(s.id);
    }
    if (!touched.length) return refuse('That is already the original wording. Nothing was changed.');
    return { doc, label: `restore the original of ${target.map(sentWord).join(', ')}`, touched, removed: 0, note: '' };
  }
  // delete
  const target = scoped(doc, cmd.scope);
  if (typeof target === 'string') return refuse(target);
  return removeUnits(doc, target.map((u) => u.s.id), cmd.scope.unit === 'list' || cmd.scope.unit === 'paragraph' || cmd.scope.unit === 'heading', `delete ${cmd.scope.unit}${cmd.scope.unit === 'list' ? '' : ` ${cmd.scope.from}${cmd.scope.to ? ` to ${cmd.scope.to}` : ''}`}`);
}

/** Remove whole units. A paragraph or heading that becomes empty goes with its last unit; a list keeps its lead-in. */
export function removeUnits(doc: WDoc, sids: string[], wholeBlocks: boolean, label: string): EditResult {
  const gone = new Set(sids);
  const lists = doc.blocks.filter((b): b is ListBlock => b.kind === 'list');
  if (!wholeBlocks) for (const l of lists) if (gone.has(l.lead.id)) return refuse('That sentence is the lead-in of the list. Delete the list, or change its words.');
  let removed = 0;
  const blocks: Block[] = [];
  for (const b of doc.blocks) {
    if (b.kind === 'heading') {
      if (gone.has(b.s.id)) removed += 1;
      else blocks.push(b);
    } else if (b.kind === 'paragraph') {
      const keep = b.sentences.filter((s) => !gone.has(s.id));
      removed += b.sentences.length - keep.length;
      if (keep.length) blocks.push({ ...b, sentences: keep });
    } else if (gone.has(b.lead.id)) {
      removed += 1 + b.items.length;
    } else {
      const keep = b.items.filter((s) => !gone.has(s.id));
      removed += b.items.length - keep.length;
      blocks.push({ ...b, items: keep.map((it, k) => ({ ...it, n: k + 1 })) });
    }
  }
  if (!removed) return refuse('There is nothing to delete there.');
  return { doc: { blocks }, label, touched: [], removed, note: '' };
}

/** The text of the answer, one unit per entry, for the property tests and the word-order guarantee. */
export function answerWords(doc: WDoc): string[] {
  return unitsOf(doc).flatMap((u) => u.s.text.split(/\s+/).filter(Boolean));
}

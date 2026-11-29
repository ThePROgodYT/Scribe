// Demo 5, Writing: the document model (build-spec M8).
//
// The answer is a list of blocks (heading, paragraph, list). Every piece of text is a Sentence with a stable
// id, its own source span in Layer A and its own transform class. One block = one AIR node; the node payload IS
// the block. Practice-only state (held changes, the cut plan) lives in its own node types, which exam modes
// have no grounding rule for, so they can never appear there.

export const TYPES = {
  heading: 'writing.heading',
  paragraph: 'writing.paragraph',
  list: 'writing.list',
  proposal: 'writing.proposal',
  cutplan: 'writing.cutplan',
} as const;

export const SIMULATED_LABEL = 'Simulated polish (fixed rules, no AI model)';
export const NO_FACTS = 'SCRIBE does not check historical facts.';
export const UNSAFE_NOTE = 'This simulator deliberately includes one unsafe rewrite, “many farmers” → “most farmers”, so you can see the meaning lock catch it.';

/** T0 words as said, T1 registered notation (heading, list number), T2 simulated polish, T3 an approved content change. */
export type Cls = 'T0' | 'T1' | 'T2' | 'T3';

export interface Struck {
  text: string; // the words that were replaced, as said
  marker: string; // "no wait"
  span: [number, number]; // Layer A characters of the struck words
  markerSpan: [number, number];
}

export interface Sentence {
  id: string; // s1, s2 ... stable
  text: string;
  original: string; // the words as first compiled (after a self-correction), for "restore the original"
  cls: Cls;
  seq: number; // Layer A entry
  span: [number, number]; // characters of that entry this sentence came from
  struck?: Struck[];
  amber?: string; // why the words are kept exactly as typed
  edits?: { seq: number; from: string; to: string }[]; // voice edits (change X to Y)
  ai?: 'polish' | 'approved';
  aiBase?: string; // the text just before the AI change (for the diff and the claim delta)
}

export interface ListItem extends Sentence {
  n: number;
  enumerator: string; // what was said: "First,"
}

export interface HeadingBlock {
  kind: 'heading';
  key: string;
  s: Sentence;
  lead: string; // the spoken structure words: "heading:" or "new heading"
}
export interface ParaBlock {
  kind: 'paragraph';
  key: string;
  sentences: Sentence[];
}
export interface ListBlock {
  kind: 'list';
  key: string;
  lead: Sentence;
  items: ListItem[];
}
export type Block = HeadingBlock | ParaBlock | ListBlock;
export interface WDoc {
  blocks: Block[];
}

export interface ProposalPayload {
  kind: 'proposal';
  n: number;
  sid: string;
  before: string;
  after: string;
  reason: string[];
  status: 'held' | 'approved' | 'rejected';
  by: string; // SIMULATED_LABEL
}

export interface Cut {
  n: number;
  sid: string;
  block: string; // key of the block it is in
  text: string;
  words: number;
  status: 'proposed' | 'approved' | 'kept';
}
export interface CutPlanPayload {
  kind: 'cutplan';
  limit: number;
  rule: string;
  cuts: Cut[];
  protectedSids: string[];
  reachable: boolean;
}

export const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

export const isBlock = (p: unknown): p is Block => !!p && typeof p === 'object' && ['heading', 'paragraph', 'list'].includes((p as { kind?: string }).kind ?? '');

/** Every text unit in reading order, numbered the way the student says them. */
export interface Unit {
  kind: 'heading' | 'sentence' | 'item';
  n: number; // heading N / sentence N / item N
  para?: number; // paragraph N, for sentences in a paragraph
  block: number; // index in doc.blocks
  s: Sentence;
  lead?: boolean; // a list lead-in (counted as a sentence)
}

export function unitsOf(doc: WDoc): Unit[] {
  const out: Unit[] = [];
  let h = 0;
  let sn = 0;
  let pn = 0;
  let item = 0;
  doc.blocks.forEach((b, block) => {
    if (b.kind === 'heading') out.push({ kind: 'heading', n: ++h, block, s: b.s });
    else if (b.kind === 'paragraph') {
      pn += 1;
      for (const s of b.sentences) out.push({ kind: 'sentence', n: ++sn, para: pn, block, s });
    } else {
      out.push({ kind: 'sentence', n: ++sn, block, s: b.lead, lead: true });
      for (const s of b.items) out.push({ kind: 'item', n: ++item, block, s });
    }
  });
  return out;
}

/** Block numbers as spoken: heading 2, paragraph 1, the list. */
export function namesOf(doc: WDoc, key: string): string[] {
  let h = 0;
  let p = 0;
  for (const b of doc.blocks) {
    if (b.kind === 'heading') h += 1;
    if (b.kind === 'paragraph') p += 1;
    if (b.key === key) return b.kind === 'heading' ? [`heading ${h}`] : b.kind === 'paragraph' ? [`paragraph ${p}`] : ['the list', 'list'];
  }
  return [];
}

export const wordTokens = (s: string): string[] => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));

/** Words in headings, sentences, lead-ins and list items. List numbers are registered notation and are not counted. */
export function countWords(doc: WDoc): number {
  return unitsOf(doc).reduce((n, u) => n + wordTokens(u.s.text).length, 0);
}

/** The class of the text a block holds; a block is as risky as its riskiest sentence. */
export function blockTransform(b: Block): Cls {
  const all = b.kind === 'heading' ? [b.s] : b.kind === 'paragraph' ? b.sentences : [b.lead, ...b.items];
  const rank: Cls[] = ['T0', 'T1', 'T2', 'T3'];
  let r = b.kind === 'paragraph' ? 0 : 1; // headings and lists carry registered structure words (T1)
  for (const s of all) r = Math.max(r, rank.indexOf(s.cls));
  return rank[r];
}
export const blockAi = (b: Block): boolean => (b.kind === 'heading' ? [b.s] : b.kind === 'paragraph' ? b.sentences : [b.lead, ...b.items]).some((s) => !!s.ai);
export const blockAmber = (b: Block): boolean => (b.kind === 'heading' ? [b.s] : b.kind === 'paragraph' ? b.sentences : [b.lead, ...b.items]).some((s) => !!s.amber);
export const sentencesOf = (b: Block): Sentence[] => (b.kind === 'heading' ? [b.s] : b.kind === 'paragraph' ? b.sentences : [b.lead, ...b.items]);

/** A sentence's identity that survives practice-only changes: where its words came from in Layer A. */
export const unitKey = (s: Sentence): string => `${s.seq}:${s.span[0]}`;

/** Keys of the sentences that were removed or whose words differ between two answers (sorted). */
export function changedKeys(before: WDoc, after: WDoc): string[] {
  const a = new Map(unitsOf(after).map((u) => [unitKey(u.s), u.s.text]));
  return unitsOf(before)
    .filter((u) => a.get(unitKey(u.s)) !== u.s.text)
    .map((u) => unitKey(u.s))
    .sort();
}

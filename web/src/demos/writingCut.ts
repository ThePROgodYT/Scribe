// Demo 5, Writing: "Make it a 150-word exam answer". Extractive only: it proposes whole sentences or list items to
// remove and never rewrites anything. The student decides each cut. The word count is exact.

import { Cut, Unit, WDoc, countWords, unitsOf, wordTokens } from './writingTypes';

export const CUT_RULE =
  'Suggestion rule (not a judgement of what matters): only whole sentences and list items are proposed for removal; nothing is rewritten. Sentences are ranked by how few key facts they carry (numbers and dates, capitalised names, comparisons, causes), and the least informative go first, later ones before earlier ones when tied. Headings, list lead-ins and sentences you kept are never proposed. Nothing is removed until you approve each cut.';

const CAUSE = /\b(because|led|caused|resulted|therefore|more|less|higher|lower|greater|increased|decreased|rose|fell|doubled|tripled)\b/i;
export function keyFacts(text: string): number {
  const toks = wordTokens(text);
  let n = 0;
  toks.forEach((t, i) => {
    if (/\d/.test(t)) n += 2;
    else if (i > 0 && /^\p{Lu}/u.test(t) && !/^(I|The|This|That|These|It|They)$/.test(t.replace(/[^\p{L}]/gu, ''))) n += 1;
  });
  if (CAUSE.test(text)) n += 1;
  return n;
}

export interface CutPlan {
  cuts: Pick<Cut, 'sid' | 'block' | 'text' | 'words'>[];
  reachable: boolean;
  total: number; // words now
}

export function planCuts(doc: WDoc, limit: number, protectedSids: string[] = []): CutPlan {
  const total = countWords(doc);
  const us = unitsOf(doc);
  const cand = us.filter((u) => (u.kind === 'item' || (u.kind === 'sentence' && !u.lead)) && !protectedSids.includes(u.s.id));
  const pos = new Map(us.map((u, i) => [u.s.id, i]));
  const ranked = [...cand].sort((a, b) => keyFacts(a.s.text) - keyFacts(b.s.text) || pos.get(b.s.id)! - pos.get(a.s.id)!);
  const chosen: Unit[] = [];
  let left = total;
  for (const u of ranked) {
    if (left <= limit) break;
    chosen.push(u);
    left -= wordTokens(u.s.text).length;
  }
  // no more cuts than needed: put back any cut the limit does not require
  for (let i = chosen.length - 1; i >= 0; i--) {
    const w = wordTokens(chosen[i].s.text).length;
    if (left + w <= limit) {
      left += w;
      chosen.splice(i, 1);
    }
  }
  const order = chosen.sort((a, b) => pos.get(a.s.id)! - pos.get(b.s.id)!);
  return { cuts: order.map((u) => ({ sid: u.s.id, block: doc.blocks[u.block].key, text: u.s.text, words: wordTokens(u.s.text).length })), reachable: left <= limit, total };
}

const DANGLING = new Set(['this', 'that', 'these', 'those', 'they', 'it', 'he', 'she', 'its', 'their', 'however', 'such', 'also', 'thus', 'therefore', 'hence', 'then', 'moreover', 'furthermore', 'but', 'and', 'so', 'yet', 'both', 'another', 'consequently']);
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const leadCount = (text: string): { word: string; n: number } | undefined => {
  const m = text.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b(?:\s+\p{L}+)?/iu);
  if (!m) return undefined;
  const w = m[1].toLowerCase();
  return { word: m[0].trim(), n: NUMBERS[w] ?? parseInt(w, 10) };
};

export interface CutNotes {
  bySid: Record<string, string[]>;
  general: string[];
}

/** What a set of cuts would leave behind. The proposed cuts are treated as if all were approved. */
export function cutNotes(doc: WDoc, cuts: Cut[]): CutNotes {
  const out: CutNotes = { bySid: {}, general: [] };
  const proposed = new Set(cuts.filter((c) => c.status === 'proposed').map((c) => c.sid));
  const us = unitsOf(doc);
  const idx = new Map(us.map((u, i) => [u.s.id, i]));
  const add = (sid: string, m: string) => (out.bySid[sid] = [...(out.bySid[sid] ?? []), m]);
  for (const c of cuts.filter((x) => x.status === 'proposed')) {
    const i = idx.get(c.sid);
    if (i === undefined) continue;
    const me = us[i];
    for (let j = i + 1; j < us.length && us[j].block === me.block; j++) {
      if (proposed.has(us[j].s.id)) continue;
      const first = wordTokens(us[j].s.text)[0] ?? '';
      if (DANGLING.has(first.toLowerCase().replace(/[^\p{L}]/gu, ''))) add(c.sid, `After cut ${c.n}, ${us[j].kind === 'item' ? `list item ${us[j].n}` : `sentence ${us[j].n}`} would start with “${first.replace(/[^\p{L}]/gu, '')}” and may have lost what it refers to.`);
      break;
    }
  }
  // headings and lists left empty
  const groups: { text: string; units: Unit[] }[] = [];
  doc.blocks.forEach((b, bi) => {
    if (b.kind === 'heading') groups.push({ text: b.s.text, units: [] });
    else if (groups.length) groups[groups.length - 1].units.push(...us.filter((u) => u.block === bi));
  });
  for (const g of groups) {
    if (g.units.length && g.units.every((u) => proposed.has(u.s.id))) out.general.push(`Heading “${g.text}” would be left with nothing under it. It is kept, not removed.`);
  }
  for (const b of doc.blocks) {
    if (b.kind !== 'list') continue;
    if (!cuts.some((c) => c.block === b.key)) continue;
    const remaining = b.items.filter((it) => !proposed.has(it.id)).length;
    if (b.items.length && remaining === 0) out.general.push(`The list lead-in “${b.lead.text}” would be left with no items. It is kept, not removed.`);
    const lc = leadCount(b.lead.text);
    if (lc && remaining > 0 && remaining !== lc.n) out.general.push(`Question: the lead-in says “${lc.word}” but ${remaining} item${remaining === 1 ? '' : 's'} would remain. Do you want to change the lead-in? SCRIBE will not change it for you.`);
  }
  return out;
}

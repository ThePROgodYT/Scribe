// Demo 5, Writing: a long-form history answer (build-spec M8).
//
// The document is blocks (heading, paragraph, list); every sentence has a stable id, its own source span and its own
// transform class. ONE pure replay function (replayCited) rebuilds the whole document from the cited dictations and voice edits;
// both compile and the exam-mode grounding rules use it, so a forged heading, an extra sentence, an altered word, a proposal
// smuggled in as T0 or an unregistered node type is refused. Practice-only state (held changes, the cut plan) are their own node
// types that exam modes have no rule for.
//
// What is checked, and how each result is labelled:
//  - Facts are never checked. Content is "Not checked": SCRIBE does not check historical facts.
//  - A simulated polish (fixed rules, no AI model) is judged by claimDiff, a separate heuristic module. Meaning-preserving edits
//    are T2 (Consistent at most, never Verified); anything else is T3 and is held with a reason naming both wordings.
//  - The word count is exact, and is the only thing a deterministic checker says "Verified" about here.

import { AirStore, makeNode } from '../core/air/store';
import { can } from '../core/air/policy';
import { canonical } from '../core/air/canonical';
import { GroundingCtx, GroundingRule } from '../core/air/grounding';
import { LedgerEntry } from '../core/air/ledger';
import { entryBody } from '../core/edit';
import { Actor, AirNode, Check, OpSpec, SourceRef, Transform, Verdict } from '../core/air/types';
import {
  Block, Cls, CutPlanPayload, ListBlock, ParaBlock, ProposalPayload, SIMULATED_LABEL, NO_FACTS, TYPES, WDoc, blockAi, blockAmber, blockTransform, changedKeys, clone, countWords, namesOf, unitsOf,
} from './writingTypes';
import { DictationReport, addDictation, applyEdit, parseDocCommand, normaliseCmd, removeUnits } from './writingParse';
import { claimDelta, claimDiff } from './writingClaims';
import { Polisher, PolishItem, planPolish, simulatedPolisher } from './writingPolish';
import { CUT_RULE, cutNotes, planCuts } from './writingCut';

export { TYPES };

// ------------------------------------------------------------------ the demo script
export const WRITING_SCRIPT = {
  /** ~260 words: headings, a self-correction, fillers, a doubled word, a misspelling, an effects list and "many farmers" */
  dictation:
    'Heading: The Green Revolution in India. The Green Revolution was a period when new high-yielding varieties of wheat and rice, together with fertiliser and irrigation, spread across parts of India. ' +
    'It began in the 1970s, no wait, in the late 1960s, and it was first seen in Punjab, Haryana and western Uttar Pradesh. ' +
    'India had faced serious food shortages in the mid-1960s, and the government wanted to raise grain output quickly. ' +
    'Wheat varieties bred with the help of Norman Borlaug\'s work in Mexico were brought to India in the mid-1960s, and wheat production roughly doubled between the mid-1960s and the early 1970s. ' +
    'Scientists such as M. S. Swaminathan helped to adapt the new seeds to Indian conditions. ' +
    'Heading: Effects. There were three effects. First, wheat and rice yields rose in the regions that adopted the new seeds. ' +
    'Second, farmers in those regions became more dependent on fertiliser, irrigation and credit. ' +
    'Third, the gains were uneven between regions and between large and small farmers. ' +
    'New paragraph. Um, many farmers in Punjab and Haryana recieved higher incomes because the government offered assured prices for wheat and rice. ' +
    'This helped to build up the national food stocks that India held in later years. ' +
    'Heading: Criticism. The heavy use of fertiliser and groundwater uh caused environmental problems in some areas. ' +
    'This has been most serious in Punjab. ' +
    'The the gains were smaller for farmers in dry regions that depended on rain. ' +
    'It also changed which crops were grown, since wheat and rice received most of the support. ' +
    'A overall assessment must therefore weigh higher food production against these costs.',
  /** an explicit repair marker whose anchor is ambiguous: "in" occurs twice, so nothing is guessed */
  ambiguous: 'The scheme reached villages in Punjab in 1966, no wait in Haryana.',
  checkAnswer: 'check my answer',
  polish: 'polish my answer',
  readChange: 'read change 1',
  reject: 'reject change 1',
  readPara: 'read paragraph 1',
  cut150: 'Make it a 150-word exam answer',
  readCut: 'read cut 1',
  exportMd: 'Export as Markdown',
  exportHtml: 'Export as HTML',
  scribeEdit: 'Change fertiliser to fertilizer in sentence 1',
};

// ------------------------------------------------------------------ reading the document out of the store
const BLOCK_TYPES: string[] = [TYPES.heading, TYPES.paragraph, TYPES.list];
export const isBlockNode = (n: AirNode) => BLOCK_TYPES.includes(n.type);
export const blockNodes = (store: AirStore): AirNode<Block>[] => store.all().filter(isBlockNode) as AirNode<Block>[];
export const docFromNodes = (all: AirNode[]): WDoc => ({ blocks: all.filter(isBlockNode).map((n) => n.payload as Block) });
export const docOf = (store: AirStore): WDoc => docFromNodes(store.all());
export const proposalsOf = (store: AirStore): AirNode<ProposalPayload>[] => store.all().filter((n) => n.type === TYPES.proposal) as AirNode<ProposalPayload>[];
export const cutPlanOf = (store: AirStore): AirNode<CutPlanPayload> | undefined => store.all().find((n) => n.type === TYPES.cutplan) as AirNode<CutPlanPayload> | undefined;
const refsOf = (store: AirStore): SourceRef[] => blockNodes(store)[0]?.source.utterances.map((r) => ({ ...r })) ?? [];
const ref = (e: LedgerEntry): SourceRef => ({ id: e.seq, span: [0, e.text.length] });
const same = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);
const TYPE_OF: Record<string, string> = { heading: TYPES.heading, paragraph: TYPES.paragraph, list: TYPES.list };

export const reports = new WeakMap<AirStore, DictationReport>();

/**
 * What each voice edit did when it was made: the keys (Layer A origin) of the sentences it removed or changed. A numbered edit
 * ("delete sentence 2") names whatever sentence 2 is NOW, so replaying it against an answer that is numbered differently (the
 * student approved cuts, or polished, before it) could hit another sentence. It is replayed only if it hits the same ones.
 */
export const editRecords = new WeakMap<AirStore, Map<number, string[]>>();
export function recordEdit(store: AirStore, seq: number, before: WDoc, after: WDoc) {
  const m = editRecords.get(store) ?? new Map<number, string[]>();
  m.set(seq, changedKeys(before, after));
  editRecords.set(store, m);
}
/** Edits that were NOT replayed when the answer was last rebuilt from the student's words, each said in words. */
export const skippedEdits = new WeakMap<AirStore, string[]>();

// ------------------------------------------------------------------ the one replay
export interface Replayed {
  doc: WDoc;
  applied: SourceRef[];
  skipped: string[];
}
/**
 * Rebuild the answer from the words it cites, in order. Strict: any citation that does not apply is an error string (this is
 * what grounding uses). Lenient: such citations are skipped and reported (this is what a mode switch uses).
 */
export function replayCited(refs: SourceRef[], entry: (seq: number) => LedgerEntry | undefined, lenient = false, verify?: Map<number, string[]>): Replayed | string {
  let doc: WDoc = { blocks: [] };
  const applied: SourceRef[] = [];
  const skipped: string[] = [];
  let last = 0;
  for (const r of refs) {
    const e = entry(r.id);
    if (!e || r.id <= last || r.span[0] !== 0 || r.span[1] !== e.text.length) {
      if (lenient && e) continue;
      return 'its sources are not cited whole and in order';
    }
    last = r.id;
    if (e.kind === 'dictation') {
      doc = addDictation(doc, e.text, e.seq).doc;
      applied.push({ id: r.id, span: [0, e.text.length] });
    } else if (e.kind === 'command') {
      const cmd = parseDocCommand(normaliseCmd(entryBody(e)));
      const res = cmd ? applyEdit(doc, cmd, e.seq) : undefined;
      const faithful = !(lenient && verify && res && !('refuse' in res)) || canonical(verify.get(e.seq) ?? null) === canonical(changedKeys(doc, (res as { doc: WDoc }).doc));
      if (res && !('refuse' in res) && faithful) {
        doc = res.doc;
        applied.push({ id: r.id, span: [0, e.text.length] });
      } else if (res && !('refuse' in res)) skipped.push(`Your voice edit “${entryBody(e)}” (Layer A #${e.seq}) was NOT replayed: the same words name different sentences in your own dictation than they did when you said them, so nothing was deleted or changed. Say it again if you still want it.`);
      else if (lenient && cmd?.k === 'restore') {
        /* restoring an original: in the rebuilt answer every sentence is already original */
      } else if (lenient) skipped.push(`#${e.seq} “${entryBody(e)}” did not apply to your own words`);
      else return `Layer A #${e.seq} is not an edit that applies here`;
    } else if (lenient) skipped.push(`#${e.seq} is not dictation or a command`);
    else return `Layer A #${e.seq} is neither dictation nor a command`;
  }
  return { doc, applied, skipped };
}

// ------------------------------------------------------------------ ops
export interface PlanOpts {
  transform: Transform;
  actor: Actor;
  /** the action label for the op log */
  label: string;
}

function newNode(store: AirStore, b: Block, doc: WDoc, refs: SourceRef[]): AirNode {
  return makeNode<unknown>(
    {
      type: TYPE_OF[b.kind],
      role: b.kind,
      payload: b,
      spoken_names: namesOf(doc, b.key),
      source: { utterances: refs.map((r) => ({ ...r, span: [...r.span] as [number, number] })), transform: blockTransform(b) },
      amber: blockAmber(b) || undefined,
      aiTouched: blockAi(b) || undefined,
    },
    store,
  );
}

/** Ops that turn the stored blocks into `next`. Every block cites `refs`. One undo group. */
export function planDocUpdate(store: AirStore, next: WDoc, refs: SourceRef[], opts: PlanOpts): OpSpec[] {
  const byKey = new Map(blockNodes(store).map((n) => [(n.payload as Block).key, n]));
  const specs: OpSpec[] = [];
  const t = opts.transform;
  for (const b of next.blocks) {
    const n = byKey.get(b.key);
    if (!n) {
      const node = newNode(store, b, next, refs);
      specs.push({ kind: 'insert', target: node.id, node, transform: t, actor: opts.actor, label: `${opts.label}: ${b.kind}` });
      continue;
    }
    byKey.delete(b.key);
    if (!same(n.payload, b)) specs.push({ kind: 'replace_subtree', target: n.id, after: b, transform: t, actor: opts.actor, label: opts.label });
    const want = { utterances: refs, transform: blockTransform(b) };
    if (!same(n.source, want)) specs.push({ kind: 'set_attr', target: n.id, attr: 'source', after: want, transform: t, actor: opts.actor, label: 'record sources' });
    const names = namesOf(next, b.key);
    if (!same(n.spoken_names, names)) specs.push({ kind: 'set_attr', target: n.id, attr: 'spoken_names', after: names, transform: 'T0', actor: 'system', label: 'renumber' });
    if (!!n.amber !== blockAmber(b)) specs.push({ kind: 'set_attr', target: n.id, attr: 'amber', after: blockAmber(b) || undefined, transform: 'T0', actor: 'system', label: blockAmber(b) ? 'flag unread words' : 'unread words resolved' });
    if (!!n.aiTouched !== blockAi(b)) specs.push({ kind: 'set_attr', target: n.id, attr: 'aiTouched', after: blockAi(b) || undefined, transform: t, actor: opts.actor, label: blockAi(b) ? 'mark AI-touched' : 'no AI-touched text left' });
  }
  for (const n of byKey.values()) specs.push({ kind: 'delete', target: n.id, transform: 'T0', actor: 'student', label: `${opts.label}: remove ${n.spoken_names[0] ?? n.type}` });
  return specs;
}

export function compileWriting(text: string, entry: LedgerEntry, store: AirStore): OpSpec[] {
  const cur = docOf(store);
  const { doc, report } = addDictation(cur, text, entry.seq);
  reports.set(store, report);
  const structural = report.headings > 0 || report.lists > 0;
  return planDocUpdate(store, doc, [...refsOf(store), ref(entry)], { transform: structural ? 'T1' : 'T0', actor: 'student', label: 'dictation' });
}

/** A voice edit (change / delete / restore): the command becomes a source, so the edit can be replayed. */
export function planEdit(store: AirStore, next: WDoc, entry: LedgerEntry, label: string): OpSpec[] {
  return planDocUpdate(store, next, [...refsOf(store), ref(entry)], { transform: 'T0', actor: 'student', label });
}

// ------------------------------------------------------------------ polish, held changes, approval
const sentenceNo = (doc: WDoc, sid: string): string => {
  const u = unitsOf(doc).find((x) => x.s.id === sid);
  return u ? (u.kind === 'item' ? `list item ${u.n}` : u.kind === 'heading' ? `heading ${u.n}` : `sentence ${u.n}`) : 'a sentence that is gone';
};
export { sentenceNo };

export interface PolishPlan {
  specs: OpSpec[];
  applied: PolishItem[];
  held: { n: number; sid: string; before: string; after: string; reasons: string[] }[];
  skipped: string[]; // proposals that already exist
}

export function planPolishOps(store: AirStore, polisher: Polisher = simulatedPolisher): PolishPlan {
  const cur = docOf(store);
  const { items, doc } = planPolish(cur, polisher);
  const specs = planDocUpdate(store, doc, refsOf(store), { transform: 'T2', actor: 'ai_proposal', label: 'simulated polish (T2)' });
  const existing = proposalsOf(store);
  let n = existing.reduce((m, p) => Math.max(m, p.payload.n), 0);
  const held: PolishPlan['held'] = [];
  const skipped: string[] = [];
  const nodes = blockNodes(store);
  for (const it of items) {
    if (!it.held) continue;
    const dup = existing.find((p) => p.payload.sid === it.sid && p.payload.before === it.held!.before && p.payload.after === it.held!.after && p.payload.status !== 'approved');
    if (dup) {
      skipped.push(`change ${dup.payload.n} (${dup.payload.status})`);
      continue;
    }
    n += 1;
    const host = nodes.find((b) => unitsOf({ blocks: [b.payload] }).some((u) => u.s.id === it.sid));
    const payload: ProposalPayload = { kind: 'proposal', n, sid: it.sid, before: it.held.before, after: it.held.after, reason: it.held.diff.reasons, status: 'held', by: SIMULATED_LABEL };
    const node = makeNode<ProposalPayload>(
      { type: TYPES.proposal, role: 'proposal', payload, spoken_names: [`change ${n}`], derived_from: host ? [host.id] : [], source: { utterances: [], transform: 'T3' }, aiTouched: true },
      store,
    );
    specs.push({ kind: 'insert', target: node.id, node: node as AirNode, transform: 'T3', actor: 'ai_proposal', label: `hold change ${n} (T3, ${SIMULATED_LABEL})` });
    held.push({ n, sid: it.sid, before: it.held.before, after: it.held.after, reasons: it.held.diff.reasons });
  }
  return { specs, applied: items.filter((i) => i.applied), held, skipped };
}

export type Refusal = { refuse: string; code: 'ambiguous_reference' | 'stale_base' | 'unparseable' };

export function findProposal(store: AirStore, n: number): AirNode<ProposalPayload> | undefined {
  return proposalsOf(store).find((p) => p.payload.n === n);
}

/** Why a held change cannot be applied now (the sentence changed or the change was undone), or undefined. */
export function staleReason(store: AirStore, p: ProposalPayload): string | undefined {
  const u = unitsOf(docOf(store)).find((x) => x.s.id === p.sid);
  if (!u) return `Change ${p.n} is stale: its sentence is no longer in the answer.`;
  if (u.s.text !== p.before) return `Change ${p.n} is stale: ${sentenceNo(docOf(store), p.sid)} was edited after the change was proposed, so it is not applied.`;
  return undefined;
}

function setText(doc: WDoc, sid: string, f: (s: import('./writingTypes').Sentence) => void): WDoc {
  const d = clone(doc);
  for (const b of d.blocks) {
    const all = b.kind === 'heading' ? [b.s] : b.kind === 'paragraph' ? b.sentences : [b.lead, ...b.items];
    const s = all.find((x) => x.id === sid);
    if (s) f(s);
  }
  return d;
}

export function planApprove(store: AirStore, n: number): { specs: OpSpec[]; sid: string } | Refusal {
  const p = findProposal(store, n);
  if (!p) return { refuse: `There is no change ${n}.`, code: 'ambiguous_reference' };
  if (p.payload.status !== 'held') return { refuse: `Change ${n} was already ${p.payload.status}.`, code: 'stale_base' };
  const stale = staleReason(store, p.payload);
  if (stale) return { refuse: stale, code: 'stale_base' };
  const next = setText(docOf(store), p.payload.sid, (s) => {
    s.aiBase = s.text;
    s.text = p.payload.after;
    s.cls = 'T3';
    s.ai = 'approved';
  });
  const specs = planDocUpdate(store, next, refsOf(store), { transform: 'T3', actor: 'student', label: `approve change ${n} (T3)` });
  specs.push({ kind: 'replace_subtree', target: p.id, after: { ...p.payload, status: 'approved' }, transform: 'T3', actor: 'student', label: `approve change ${n}` });
  return { specs, sid: p.payload.sid };
}

export function planReject(store: AirStore, n: number): { specs: OpSpec[] } | Refusal {
  const p = findProposal(store, n);
  if (!p) return { refuse: `There is no change ${n}.`, code: 'ambiguous_reference' };
  if (p.payload.status !== 'held') return { refuse: `Change ${n} was already ${p.payload.status}.`, code: 'stale_base' };
  return { specs: [{ kind: 'replace_subtree', target: p.id, after: { ...p.payload, status: 'rejected' }, transform: 'T0', actor: 'student', label: `reject change ${n}` }] };
}

// ------------------------------------------------------------------ the cut plan
export function planCutOps(store: AirStore, limit: number): { specs: OpSpec[]; payload: CutPlanPayload; total: number } | Refusal {
  const doc = docOf(store);
  if (!doc.blocks.length) return { refuse: 'There is no answer to shorten yet.', code: 'ambiguous_reference' };
  const old = cutPlanOf(store);
  const kept = old ? old.payload.cuts.filter((c) => c.status === 'kept').map((c) => c.sid) : [];
  const protectedSids = [...new Set([...(old?.payload.protectedSids ?? []), ...kept])];
  const plan = planCuts(doc, limit, protectedSids);
  if (plan.total <= limit) return { refuse: `The answer is ${plan.total} words, which is already within ${limit}. Nothing to cut.`, code: 'ambiguous_reference' };
  const payload: CutPlanPayload = {
    kind: 'cutplan',
    limit,
    rule: CUT_RULE,
    protectedSids,
    reachable: plan.reachable,
    cuts: plan.cuts.map((c, i) => ({ n: i + 1, sid: c.sid, block: c.block, text: c.text, words: c.words, status: 'proposed' as const })),
  };
  const specs: OpSpec[] = [];
  if (old) specs.push({ kind: 'replace_subtree', target: old.id, after: payload, transform: 'T3', actor: 'ai_proposal', label: `re-plan the cuts for ${limit} words` });
  else {
    const node = makeNode<CutPlanPayload>({ type: TYPES.cutplan, role: 'cutplan', payload, spoken_names: ['the cut plan', 'cut plan'], source: { utterances: [], transform: 'T3' }, aiTouched: true }, store);
    specs.push({ kind: 'insert', target: node.id, node: node as AirNode, transform: 'T3', actor: 'ai_proposal', label: `propose cuts for ${limit} words (T3, a suggestion)` });
  }
  return { specs, payload, total: plan.total };
}

export function cutStale(store: AirStore, sid: string, text: string): string | undefined {
  const u = unitsOf(docOf(store)).find((x) => x.s.id === sid);
  if (!u) return 'That sentence is no longer in the answer.';
  if (u.s.text !== text) return `${sentenceNo(docOf(store), sid)} was edited after the cut was proposed, so the cut is stale. Plan the cuts again.`;
  return undefined;
}

export function planCutDecision(store: AirStore, n: number, decision: 'approve' | 'keep'): { specs: OpSpec[]; sid: string } | Refusal {
  const plan = cutPlanOf(store);
  if (!plan) return { refuse: 'There is no cut plan. Say “make it a 150-word exam answer” first.', code: 'ambiguous_reference' };
  const cut = plan.payload.cuts.find((c) => c.n === n);
  if (!cut) return { refuse: `There is no cut ${n}.`, code: 'ambiguous_reference' };
  if (cut.status !== 'proposed') return { refuse: `Cut ${n} was already ${cut.status}.`, code: 'stale_base' };
  const nextPlan: CutPlanPayload = { ...plan.payload, cuts: plan.payload.cuts.map((c) => (c.n === n ? { ...c, status: decision === 'approve' ? ('approved' as const) : ('kept' as const) } : c)) };
  const specs: OpSpec[] = [];
  if (decision === 'approve') {
    const stale = cutStale(store, cut.sid, cut.text);
    if (stale) return { refuse: stale, code: 'stale_base' };
    const res = removeForCut(store, cut.sid);
    if ('refuse' in res) return res;
    specs.push(...planDocUpdate(store, res.doc, refsOf(store), { transform: 'T3', actor: 'student', label: `approve cut ${n} (T3)` }));
  }
  specs.push({ kind: 'replace_subtree', target: plan.id, after: nextPlan, transform: decision === 'approve' ? 'T3' : 'T0', actor: 'student', label: `${decision} cut ${n}` });
  return { specs, sid: cut.sid };
}

function removeForCut(store: AirStore, sid: string): { doc: WDoc } | Refusal {
  const r = removeUnits(clone(docOf(store)), [sid], false, 'cut');
  return 'refuse' in r ? { refuse: r.refuse, code: r.code } : { doc: r.doc };
}

// ------------------------------------------------------------------ claim delta (for "check my answer")
export function aiClaimDelta(store: AirStore) {
  return aiClaimDeltaOf(docOf(store));
}
/** Claim counts over the AI-touched sentences of an answer, from (before, after) text only. */
export function aiClaimDeltaOf(doc: WDoc) {
  const before: Record<string, string> = {};
  const after: Record<string, string> = {};
  for (const u of unitsOf(doc)) {
    if (u.s.ai) {
      before[u.s.id] = u.s.aiBase ?? u.s.original;
      after[u.s.id] = u.s.text;
    }
  }
  return claimDelta(before, after);
}

// ------------------------------------------------------------------ validators
const rank: Verdict[] = ['invalid', 'conflict', 'unchecked', 'consistent', 'verified'];
const worst = (checks: Check[]): Verdict => checks.reduce<Verdict>((w, c) => (rank.indexOf(c.verdict) < rank.indexOf(w) ? c.verdict : w), 'verified');
const NOTATION_ONLY = (mode: string, what: string): Check => ({ checker: 'notation.wellformed@1', verdict: 'unchecked', detail: `${what} Content checks are off in ${mode} mode.` });

export function validateWriting(node: AirNode, store: AirStore): { status: Verdict; checks: Check[] } {
  const mode = store.mode;
  const content = can(mode, 'consistency_feedback');
  let checks: Check[] = [];
  if (isBlockNode(node)) {
    const b = node.payload as Block;
    if (!content) {
      checks = [NOTATION_ONLY(mode, `Your words are kept as said${b.kind === 'heading' ? ' (the heading words are registered structure)' : ''}.`)];
    } else {
      checks = [{ checker: 'writing.facts@1', verdict: 'unchecked', detail: `${NO_FACTS} This is your own claim.` }];
      const all = b.kind === 'heading' ? [b.s] : b.kind === 'paragraph' ? b.sentences : [b.lead, ...b.items];
      const polished = all.filter((s) => s.ai === 'polish').length;
      const approved = all.filter((s) => s.ai === 'approved').length;
      if (polished) checks.push({ checker: 'writing.claimdiff@1', verdict: 'consistent', detail: `${polished} sentence${polished === 1 ? '' : 's'} polished by the simulator (T2). The claim diff found only edits from a closed list of meaning-preserving changes. It is a word-level heuristic: Consistent, never Verified.` });
      if (approved) checks.push({ checker: 'writing.claimdiff@1', verdict: 'unchecked', detail: `${approved} sentence${approved === 1 ? '' : 's'} changed by a content change you approved yourself (T3). SCRIBE did not check it.` });
      const un = all.filter((s) => s.amber);
      if (un.length) checks.push({ checker: 'parser@1', verdict: 'unchecked', detail: `${un.length} sentence${un.length === 1 ? '' : 's'} kept exactly as typed: a possible self-correction was not applied because it was not certain. It is in the review queue.` });
    }
  } else if (node.type === TYPES.proposal) {
    const p = node.payload as ProposalPayload;
    const doc = docOf(store);
    if (p.status === 'held') {
      const stale = staleReason(store, p);
      checks = stale
        ? [{ checker: 'writing.claimdiff@1', verdict: 'unchecked', detail: stale }]
        : [{ checker: 'writing.claimdiff@1', verdict: 'conflict', detail: `${SIMULATED_LABEL} proposed a change to ${sentenceNo(doc, p.sid)} that the claim diff classes as T3: ${p.reason.join('; ')} It is held; your words are kept.`, where: [sentenceNo(doc, p.sid)], question: `Approve change ${p.n}, reject it, or read it first?` }];
    } else checks = [{ checker: 'writing.claimdiff@1', verdict: 'unchecked', detail: p.status === 'approved' ? 'You approved this content change (T3). SCRIBE did not check it.' : 'You rejected this change. Your words were kept.' }];
  } else if (node.type === TYPES.cutplan) {
    const p = node.payload as CutPlanPayload;
    const doc = docOf(store);
    const words = countWords(doc);
    const open = p.cuts.filter((c) => c.status === 'proposed').length;
    checks = [{ checker: 'writing.wordcount@1', verdict: 'verified', detail: `Word count: ${words} (headings, sentences and list items; list numbers are not counted). This is an exact count, and it is all that is verified.` }];
    checks.push(words <= p.limit ? { checker: 'writing.limit@1', verdict: 'verified', detail: `Within the limit of ${p.limit} words.` } : { checker: 'writing.limit@1', verdict: 'conflict', detail: `The limit of ${p.limit} words is not met: ${words} words remain, ${words - p.limit} too many.` });
    if (open) checks.push({ checker: 'writing.cuts@1', verdict: 'unchecked', detail: `${open} cut${open === 1 ? ' is' : 's are'} waiting for your decision. Nothing is removed until you approve it.`, question: 'Approve or keep each cut.' });
  }
  return { status: checks.length ? worst(checks) : 'unchecked', checks };
}

// ------------------------------------------------------------------ grounding (exam modes)
const kindOfType = (t: string) => t.replace('writing.', '');
const groundBlock: GroundingRule = (node, ctx: GroundingCtx) => {
  const refs = node.source.utterances;
  const r = replayCited(refs, ctx.entry, false);
  if (typeof r === 'string') return r;
  const mine = ctx.nodes().filter(isBlockNode);
  if (mine.some((n) => canonical(n.source.utterances) !== canonical(refs))) return 'the blocks of the answer do not all cite the same words';
  const keys = mine.map((n) => (n.payload as Block | undefined)?.key);
  if (canonical(keys) !== canonical(r.doc.blocks.map((b) => b.key))) return 'the answer has blocks that the cited words do not produce, or lacks blocks they do';
  const b = r.doc.blocks.find((x) => x.key === (node.payload as Block | undefined)?.key);
  if (!b || b.kind !== kindOfType(node.type)) return 'its block is not one the words produce';
  return { payload: b, spoken_names: namesOf(r.doc, b.key), role: b.kind, amber: blockAmber(b) || undefined };
};
export const WRITING_GROUNDING: Record<string, GroundingRule> = {
  [TYPES.heading]: groundBlock,
  [TYPES.paragraph]: groundBlock,
  [TYPES.list]: groundBlock,
};

/** On a mode change the answer is recompiled from the student's own words: polish, approved changes and cuts do not survive. */
export function recompileForMode(store: AirStore): OpSpec[] {
  if (store.mode === 'practice') {
    skippedEdits.delete(store);
    return [];
  }
  skippedEdits.set(store, []);
  const all = store.all();
  const nodes = all.filter(isBlockNode);
  const extras = all.filter((n) => n.type === TYPES.proposal || n.type === TYPES.cutplan);
  if (!extras.length && nodes.every((n) => !store.withheld(n.id))) return [];
  const specs: OpSpec[] = [];
  const r = replayCited(refsOf(store), (s) => store.ledger.get(s), true, editRecords.get(store) ?? new Map());
  if (typeof r === 'string') return [];
  skippedEdits.set(store, r.skipped); // cannot rebuild: leave it withheld rather than lose words
  for (const n of [...extras, ...nodes]) specs.push({ kind: 'delete', target: n.id, transform: 'T0', actor: 'student', label: `recompile for ${store.mode} mode: remove ${n.spoken_names[0] ?? n.type}` });
  for (const b of r.doc.blocks) {
    const node = newNode(store, b, r.doc, r.applied);
    specs.push({ kind: 'insert', target: node.id, node, transform: blockTransform(b) === 'T0' ? 'T0' : 'T1', actor: 'system', label: `recompile for ${store.mode} mode: ${b.kind}` });
  }
  return specs;
}

export const classWord: Record<Cls, string> = { T0: 'your words (T0)', T1: 'registered structure (T1)', T2: 'simulated polish (T2)', T3: 'approved content change (T3)' };
export type { ListBlock, ParaBlock };

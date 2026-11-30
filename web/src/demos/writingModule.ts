// Demo 5, Writing: the engine hooks (describe, voice commands, read-back) for the writing subject.

import { Engine, Result, SubjectModule } from '../core/engine';
import { AirNode } from '../core/air/types';
import { AirStore, ChangeSummary } from '../core/air/store';
import { can, requireCap } from '../core/air/policy';
import { SpeechLevel } from '../core/math/print';
import { toInt } from '../core/edit';
import {
  Block, CutPlanPayload, NO_FACTS, ProposalPayload, SIMULATED_LABEL, TYPES, UNSAFE_NOTE, WDoc, countWords, unitsOf,
} from './writingTypes';
import { applyEdit, normaliseCmd, parseDocCommand } from './writingParse';
import { claimDiff, diffSpeech } from './writingClaims';
import { cutNotes } from './writingCut';
import {
  WRITING_GROUNDING, aiClaimDelta, blockNodes, isBlockNode, compileWriting, cutPlanOf, docFromNodes, docOf, findProposal, planApprove, planCutDecision, planCutOps, planEdit, planPolishOps, planReject,
  proposalsOf, recompileForMode, recordEdit, reports, sentenceNo, skippedEdits, validateWriting,
} from './writing';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const q = (s: string) => `“${s}”`;
/** a quotation without its final full stop, so that the sentence around it can end properly */
const qs = (s: string) => q(s.replace(/[.!?]+$/, ''));
const NOTATION_NOTE = (mode: string) => `Notation checks only in ${mode} mode: no feedback.`;
const lastEntry = (store: AirStore) => store.ledger.all()[store.ledger.all().length - 1];
const ok = (say: string, change?: ChangeSummary, kind: Result['kind'] = 'command', politeness: Result['politeness'] = 'polite'): Result => ({ ok: true, say, politeness, kind, change });
const bad = (say: string, code?: string): Result => ({ ok: false, say, politeness: 'polite', kind: 'error', code });

/** the words said about the last change, for "read what changed" */
const noted = new WeakMap<AirStore, { text: string; mode: string }>();
const notes = {
  set: (store: AirStore, text: string) => void noted.set(store, { text, mode: store.mode }),
  /** what was read back in another mode, or for a document that is gone, is not repeated */
  get: (store: AirStore) => (store.lastChange && noted.get(store)?.mode === store.mode ? noted.get(store)!.text : undefined),
};

// ------------------------------------------------------------------ words for a sentence
function provenance(u: ReturnType<typeof unitsOf>[number]): string {
  const s = u.s;
  const bits: string[] = [];
  for (const k of s.struck ?? []) bits.push(`You said ${q(k.text)}, then ${q(k.marker)}, and corrected it (Layer A #${s.seq}, characters ${k.span[0]} to ${k.span[1]}).`);
  if (s.amber) bits.push('Kept exactly as typed: a possible self-correction was not applied.');
  if (s.ai === 'polish') bits.push(`Polished by the simulator (T2); it was ${q(s.aiBase ?? '')}.`);
  if (s.ai === 'approved') bits.push(`A content change you approved (T3); it was ${q(s.aiBase ?? '')}.`);
  for (const e of s.edits ?? []) bits.push(`You changed ${q(e.from)} to ${q(e.to)}.`);
  return bits.join(' ');
}

const unitName = (u: ReturnType<typeof unitsOf>[number]) => (u.kind === 'heading' ? `Heading ${u.n}` : u.kind === 'item' ? `List item ${u.n}` : u.lead ? `Sentence ${u.n} (the list lead-in)` : `Sentence ${u.n}`);

export function describeBlock(b: Block, doc: WDoc, level: SpeechLevel = 'brief'): string {
  const us = unitsOf(doc).filter((u) => doc.blocks[u.block].key === b.key);
  if (b.kind === 'heading') return `Heading ${us[0].n}: ${b.s.text}.`;
  if (b.kind === 'paragraph') {
    const head = `Paragraph ${us[0].para}, ${b.sentences.length} sentence${b.sentences.length === 1 ? '' : 's'}.`;
    return level === 'structural' ? head : `${head} ${us.map((u) => `${unitName(u)}: ${u.s.text}`).join(' ')}`;
  }
  const head = `The list, ${b.items.length} item${b.items.length === 1 ? '' : 's'}. Lead-in: ${b.lead.text}`;
  return level === 'structural' ? head : `${head} ${us.filter((u) => u.kind === 'item').map((u) => `Item ${u.n}: ${u.s.text}`).join(' ')}`;
}

function describeWriting(node: AirNode, level: SpeechLevel, store: AirStore): string {
  const doc = docOf(store);
  switch (node.type) {
    case TYPES.heading:
    case TYPES.paragraph:
    case TYPES.list:
      return describeBlock(node.payload as Block, doc, level);
    case TYPES.proposal: {
      const p = node.payload as ProposalPayload;
      return `Change ${p.n}, ${p.status}: ${q(p.before)} would become ${q(p.after)}. ${p.reason.join(' ')} (${SIMULATED_LABEL}.)`;
    }
    case TYPES.cutplan: {
      const p = node.payload as CutPlanPayload;
      return `The cut plan for ${p.limit} words: ${p.cuts.length} cut${p.cuts.length === 1 ? '' : 's'}, ${p.cuts.filter((c) => c.status === 'proposed').length} waiting for your decision. ${countWords(doc)} words now.`;
    }
  }
  return node.type;
}

// ------------------------------------------------------------------ what changed
function snapshot(store: AirStore): { doc: WDoc; held: string } {
  return { doc: docOf(store), held: JSON.stringify([proposalsOf(store).map((p) => [p.payload.n, p.payload.status]), cutPlanOf(store)?.payload.cuts.map((c) => [c.n, c.status])]) };
}
/** Only what changed: sentence by sentence, with both wordings. */
export function readChanged(before: WDoc, after: WDoc): string {
  const b = new Map(unitsOf(before).map((u) => [u.s.id, u]));
  const a = unitsOf(after);
  const out: string[] = [];
  for (const u of a) {
    const o = b.get(u.s.id);
    if (!o) out.push(`${unitName(u)} is new: ${qs(u.s.text)}.`);
    else if (o.s.text !== u.s.text) out.push(`${unitName(u)} now reads ${qs(u.s.text)}. It was ${qs(o.s.text)}.`);
  }
  const now = new Set(a.map((u) => u.s.id));
  for (const [id, u] of b) if (!now.has(id)) out.push(`${qs(u.s.text)} is gone.`);
  if (out.length > 6) return `${out.slice(0, 5).join(' ')} And ${out.length - 5} more changes.`;
  return out.join(' ');
}

function doneRead(engine: Engine, label: string, before: ReturnType<typeof snapshot>, extra = ''): Result {
  const store = engine.store;
  const changed = readChanged(before.doc, docOf(store));
  const say = `${label} ${changed || 'The text of the answer did not change.'}${extra ? ` ${extra}` : ''}`.trim();
  notes.set(store, `${changed || 'The text of the answer did not change.'}${extra ? ` ${extra}` : ''}`.trim());
  return ok(say, store.lastChange);
}

// ------------------------------------------------------------------ numbers
const ONES: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
export function numberOf(w: string): number {
  const t = w.trim().toLowerCase();
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  let total = 0;
  let cur = 0;
  for (const p of t.split(/[\s-]+/).filter((x) => x && x !== 'and')) {
    if (p in ONES) cur += ONES[p];
    else if (p in TENS) cur += TENS[p];
    else if (p === 'hundred') cur = (cur || 1) * 100;
    else return NaN;
  }
  total += cur;
  return total;
}

// ------------------------------------------------------------------ commands
const refused = (r: { refuse: string; code: string }): Result => bad(r.refuse, r.code);

function cutSpeech(store: AirStore): string {
  const plan = cutPlanOf(store);
  if (!plan) return '';
  const p = plan.payload;
  const doc = docOf(store);
  const notesFor = cutNotes(doc, p.cuts);
  const open = p.cuts.filter((c) => c.status === 'proposed');
  const lines = open.map((c) => `Cut ${c.n}, ${c.words} words, you would lose the claim ${q(c.text)}.${(notesFor.bySid[c.sid] ?? []).map((m) => ` Warning: ${m}`).join('')}`);
  return `${lines.join(' ')}${notesFor.general.length ? ` ${notesFor.general.join(' ')}` : ''}`.trim();
}

function limitLine(store: AirStore): string {
  const plan = cutPlanOf(store);
  if (!plan) return '';
  const words = countWords(docOf(store));
  const open = plan.payload.cuts.filter((c) => c.status === 'proposed').length;
  const met = words <= plan.payload.limit;
  if (met) return `${words} words now (an exact count): within the limit of ${plan.payload.limit}.`;
  return `${words} words remain (an exact count) and the limit of ${plan.payload.limit} is not met: ${words - plan.payload.limit} too many.${open ? '' : ' Say “plan the cuts again” for new suggestions that protect the sentences you kept.'}`;
}

function checkReport(engine: Engine): Result {
  requireCap(engine.mode, 'consistency_feedback', 'Checking your answer');
  const store = engine.store;
  const doc = docOf(store);
  if (!doc.blocks.length) return bad('Dictate the answer first.');
  const heads = doc.blocks.filter((b) => b.kind === 'heading').length;
  const paras = doc.blocks.filter((b) => b.kind === 'paragraph').length;
  const lists = doc.blocks.filter((b) => b.kind === 'list');
  const sents = unitsOf(doc).filter((u) => u.kind === 'sentence').length;
  const amber = unitsOf(doc).filter((u) => u.s.amber).length;
  const held = proposalsOf(store).filter((p) => p.payload.status === 'held');
  const open = cutPlanOf(store)?.payload.cuts.filter((c) => c.status === 'proposed').length ?? 0;
  const delta = aiClaimDelta(store);
  const parts = [
    `Structure: ${heads} heading${heads === 1 ? '' : 's'}, ${paras} paragraph${paras === 1 ? '' : 's'}, ${sents} sentence${sents === 1 ? '' : 's'}${lists.length ? `, a list of ${lists.map((l) => (l.kind === 'list' ? l.items.length : 0)).join(' and ')} items` : ''}. ${countWords(doc)} words (an exact count).`,
    `${NO_FACTS} Every sentence is Not checked for facts.`,
    `Claim diff (a word-level heuristic, never Verified): ${delta.added} added claims, ${delta.dropped} dropped, ${delta.changed} changed in the text of the answer now${held.length ? `; ${held.length} held change${held.length === 1 ? '' : 's'} would change claims and ${held.length === 1 ? 'is' : 'are'} not applied` : ''}.`,
  ];
  if (held.length) parts.push(`Waiting for you: ${held.map((p) => `change ${p.payload.n}`).join(', ')}.`);
  if (open) parts.push(`${open} cut${open === 1 ? ' is' : 's are'} waiting for your decision.`);
  if (amber) parts.push(`${amber} sentence${amber === 1 ? '' : 's'} kept exactly as typed (amber), because a possible self-correction was not certain.`);
  return ok(parts.join(' '), undefined, 'command', held.length || amber ? 'assertive' : 'polite');
}

function writingCommand(t: string, engine: Engine): Result | undefined {
  const store = engine.store;
  const doc = docOf(store);
  let m: RegExpMatchArray | null;

  // ---- undo / redo: read back only what changed
  const before0 = snapshot(store);
  const u = engine.undoStep(t);
  if (u && 'ok' in u) return u;
  if (u) return doneRead(engine, u.label, before0, before0.held !== snapshot(store).held ? heldNow(store) : '');

  // ---- edits that could not be replayed faithfully when the answer was rebuilt for an exam mode
  if (/^(?:what (?:was|were) skipped|read (?:the )?skipped (?:edits|changes))$/i.test(t)) {
    const sk = skippedEdits.get(store) ?? [];
    return ok(sk.length ? sk.join(' ') : 'Every voice edit you made was replayed on your own words. Nothing was skipped.');
  }

  // ---- read what changed
  if (/^(?:read (?:back )?)?what (?:has )?changed(?: in detail| briefly| slowly| structurally)?$/i.test(t)) return ok(notes.get(store) ?? 'Nothing has changed yet.');

  // ---- polish (practice only): simulated, labelled
  if (/^(?:polish|proofread|tidy up|clean up)(?: (?:my|the|this) (?:answer|text|writing|essay|work)| it)?$/i.test(t)) {
    requireCap(engine.mode, 'polish', 'Polishing your answer');
    if (!doc.blocks.length) return bad('Dictate the answer first.');
    const before = snapshot(store);
    const plan = planPolishOps(store);
    if (!plan.specs.length) return ok(`${SIMULATED_LABEL}: nothing to polish.${plan.skipped.length ? ` Already held or decided: ${plan.skipped.join(', ')}.` : ''}`);
    const change = store.apply(plan.specs, 'simulated polish');
    const nApplied = plan.applied.length;
    const diffs = plan.applied.slice(0, 4).map((i) => `${sentenceNo(docOf(store), i.sid)}: ${diffSpeech(i.applied!.diff)}`).join('; ');
    let say = `${SIMULATED_LABEL}. Applied ${nApplied} safe change${nApplied === 1 ? '' : 's'} (T2: only edits from a closed meaning-preserving list; shown as a diff, undoable, Consistent at most).`;
    if (diffs) say += ` ${diffs}${nApplied > 4 ? `; and ${nApplied - 4} more` : ''}.`;
    if (plan.held.length) {
      say += ` Held ${plan.held.length} change${plan.held.length === 1 ? '' : 's'} as T3, because the claim diff found a change of meaning. Your words are kept in the text.`;
      for (const h of plan.held) say += ` Change ${h.n} to ${sentenceNo(docOf(store), h.sid)}: ${h.reasons.join(' ')}`;
      say += ' Say “read change 1”, “approve change 1” or “reject change 1”.';
    }
    if (plan.skipped.length) say += ` Already held or decided, not repeated: ${plan.skipped.join(', ')}.`;
    const delta = aiClaimDelta(store);
    say += ` Claim diff of the text now in your answer (a word-level heuristic): ${delta.added} added claims, ${delta.dropped} dropped.`;
    say += ` ${UNSAFE_NOTE}`;
    notes.set(store, readChanged(before.doc, docOf(store)) || 'Only held changes were added; the text did not change.');
    return ok(say, change, 'command', plan.held.length ? 'assertive' : 'polite');
  }

  // ---- held changes
  if ((m = t.match(/^(approve|reject|read) (?:the )?(?:change|edit|proposal) (\w+)$/i))) {
    const n = /^\d+$/.test(m[2]) ? parseInt(m[2], 10) : toInt(m[2]);
    const verb = m[1].toLowerCase();
    requireCap(engine.mode, 'content_proposals', verb === 'approve' ? 'Approving a content change' : 'Held changes');
    const p = Number.isFinite(n) ? findProposal(store, n) : undefined;
    if (!p) return bad(`There is no change ${m[2]}.`, 'ambiguous_reference');
    if (verb === 'read') {
      const d = claimDiff(p.payload.before, p.payload.after);
      const stale = p.payload.status === 'held' ? staleNote(store, p.payload) : '';
      return ok(`Change ${n} to ${sentenceNo(docOf(store), p.payload.sid)}, ${p.payload.status}, from ${SIMULATED_LABEL}. It would turn ${q(p.payload.before)} into ${q(p.payload.after)}: ${diffSpeech(d)}. Why it is held: ${p.payload.reason.join(' ')}${stale} Your sentence ${p.payload.status === 'approved' ? 'now has the new wording' : 'keeps your wording'}.`);
    }
    const before = snapshot(store);
    if (verb === 'approve') {
      const plan = planApprove(store, n);
      if ('refuse' in plan) return refused(plan);
      store.apply(plan.specs, `approve change ${n}`);
      return doneRead(engine, `Approved change ${n}. This is a content change (T3) that you decided, so it is marked as AI-touched. Undo restores your wording.`, before);
    }
    const plan = planReject(store, n);
    if ('refuse' in plan) return refused(plan);
    store.apply(plan.specs, `reject change ${n}`);
    return doneRead(engine, `Rejected change ${n}. Your wording stays.`, before);
  }

  // ---- the 150-word answer
  if ((m = t.match(/^make (?:it|this|my answer|the answer|the whole answer) (?:into )?(?:an? )?(.+?)[ -]?words?(?: exam)?(?: answer)?$/i)) || (m = t.match(/^(?:re-?plan|plan) (?:the )?cuts(?: again)?$/i))) {
    requireCap(engine.mode, 'content_proposals', 'Shortening your answer');
    const again = !m[1];
    const limit = again ? cutPlanOf(store)?.payload.limit ?? NaN : numberOf(m[1]);
    if (!Number.isFinite(limit) || limit < 1) return bad(again ? 'There is no cut plan to repeat. Say “make it a 150-word exam answer”.' : `I could not read “${m[1]}” as a number of words.`, 'unparseable');
    const plan = planCutOps(store, limit);
    if ('refuse' in plan) return refused(plan);
    const before = snapshot(store);
    const change = store.apply(plan.specs, `propose cuts for ${limit} words`);
    const p = plan.payload;
    let say = `This is a suggestion, not a rewrite. The answer has ${plan.total} words and the limit is ${limit}. ${p.cuts.length ? `I propose ${p.cuts.length} cut${p.cuts.length === 1 ? '' : 's'}: whole sentences or list items only, nothing rewritten, and nothing is removed until you approve each one.` : 'There is nothing I may propose to cut.'} ${cutSpeech(store)}`;
    if (!p.reachable) say += ` Even with all of them the answer would be over ${limit}: headings, list lead-ins and sentences you kept are never cut.`;
    say += ` The rule is shown on screen: the least informative whole sentences go first. Say “approve cut 1” or “keep cut 1” for each; there is no approve-all.`;
    notes.set(store, readChanged(before.doc, docOf(store)) || 'Nothing in the answer changed: the cuts are only proposals.');
    return ok(say.trim(), change, 'command', 'assertive');
  }
  if ((m = t.match(/^(approve|keep|read) (?:the )?cut (\w+)$/i))) {
    const verb = m[1].toLowerCase();
    requireCap(engine.mode, 'content_proposals', 'Cuts to your answer');
    const n = /^\d+$/.test(m[2]) ? parseInt(m[2], 10) : toInt(m[2]);
    const plan = cutPlanOf(store);
    if (verb === 'read') {
      const c = plan?.payload.cuts.find((x) => x.n === n);
      if (!plan || !c) return bad(`There is no cut ${m[2]}.`, 'ambiguous_reference');
      const w = cutNotes(docOf(store), plan.payload.cuts).bySid[c.sid] ?? [];
      return ok(`Cut ${n}, ${c.status}: ${c.words} words, in ${sentenceNo(docOf(store), c.sid)}. You would drop the claim ${q(c.text)}.${w.map((x) => ` Warning: ${x}`).join('')}`);
    }
    const before = snapshot(store);
    const r = planCutDecision(store, n, verb === 'approve' ? 'approve' : 'keep');
    if ('refuse' in r) return refused(r);
    const wasText = plan?.payload.cuts.find((x) => x.n === n)?.text ?? '';
    store.apply(r.specs, `${verb} cut ${n}`);
    const open = cutPlanOf(store)!.payload.cuts.filter((c) => c.status === 'proposed').length;
    const head = verb === 'approve' ? `Approved cut ${n}: removed ${q(wasText)}. Undo brings it back.` : `Kept: cut ${n} is not made; that sentence is protected if you plan the cuts again.`;
    notes.set(store, verb === 'approve' ? `Removed ${q(wasText)}.` : `Kept ${q(wasText)}.`);
    void before;
    return ok(`${head} ${limitLine(store)} ${open ? `${open} cut${open === 1 ? '' : 's'} still waiting.` : 'All cuts are decided.'}`.trim(), store.lastChange);
  }
  if (/^(?:approve|accept) (?:all|every|each|the) (?:the )?(?:cuts?|changes?)$/i.test(t)) return bad('There is no approve-all: each cut and each change needs its own decision, so that nothing is removed or changed without you saying so.', 'unparseable');

  // ---- check my answer
  if (/^(?:check my answer|check the answer|check|check my writing)$/i.test(t)) return checkReport(engine);

  // ---- exports (the file itself is made by the UI from the stored answer)
  if ((m = t.match(/^export(?: (?:it|this|the|my answer))?(?: as)?(?: an?)?(?: the)? (markdown|md|html|web ?page|page|docx|word|pdf)$/i))) {
    if (!doc.blocks.length) return bad('Dictate the answer first.');
    if (/docx|word|pdf/i.test(m[1])) return ok('Word and PDF files are made by the Export buttons, through the export service (it must be running; the other formats work without it). This command made no file.');
    const md = /markdown|md/i.test(m[1]);
    return ok(`The ${md ? 'Markdown' : 'HTML'} file is ready: your answer only, ${countWords(doc)} words, with no held changes, diffs, cut plan or checks. Use the Export ${md ? 'Markdown' : 'HTML'} button to download it. LaTeX, Word and PDF are in the Export panel.`);
  }

  // ---- reading
  const lv = t.match(/ (slowly|in detail|detailed|structurally|briefly)$/i);
  const level: SpeechLevel = lv && /struct/i.test(lv[1]) ? 'structural' : 'detailed';
  const said = lv ? t.slice(0, lv.index) : t;
  const here = (b: Block): void => void (store.lastTouched = blockNodes(store).find((x) => x.payload.key === b.key)?.id ?? store.lastTouched);
  if ((m = said.match(/^read(?: back)?(?: (?:my |the )?(answer|everything|all|document|whole answer))?$/i))) {
    if (!doc.blocks.length) return bad('The document is empty.');
    return ok(doc.blocks.map((b) => describeBlock(b, doc, level)).join(' '));
  }
  if ((m = said.match(/^(?:read|go to) (?:the )?(sentence|paragraph|heading|list item|item|list)(?: (\w+))?$/i))) {
    const unit = m[1].toLowerCase();
    if (!doc.blocks.length) return bad('Dictate the answer first.');
    const us = unitsOf(doc);
    if (unit === 'list') {
      const lists = doc.blocks.filter((b) => b.kind === 'list');
      if (lists.length !== 1) return undefined; // the engine asks which one, with the candidates
      here(lists[0]);
      return ok(describeBlock(lists[0], doc, level));
    }
    const n = m[2] ? (/^\d+$/.test(m[2]) ? parseInt(m[2], 10) : toInt(m[2])) : NaN;
    if (!Number.isFinite(n)) return bad(`Say which ${unit}, for example “read ${unit} 2”.`, 'ambiguous_reference');
    if (unit === 'paragraph') {
      const b = doc.blocks.find((x, i) => x.kind === 'paragraph' && us.find((u) => u.block === i)?.para === n);
      if (!b) return bad(`There is no paragraph ${n}: the answer has ${doc.blocks.filter((x) => x.kind === 'paragraph').length}.`, 'ambiguous_reference');
      here(b);
      return ok(describeBlock(b, doc, level));
    }
    const kind = unit === 'heading' ? 'heading' : unit === 'sentence' ? 'sentence' : 'item';
    const u = us.find((x) => x.kind === kind && x.n === n);
    if (!u) return bad(`There is no ${unit} ${n}: the answer has ${us.filter((x) => x.kind === kind).length}.`, 'ambiguous_reference');
    here(doc.blocks[u.block]);
    const prov = provenance(u);
    return ok(`${unitName(u)}: ${u.s.text}${prov ? ` ${prov}` : ''}`);
  }

  // ---- voice edits: change X to Y / delete / restore the original (all modes, replayable)
  const cmd = parseDocCommand(t);
  if (!cmd && (m = t.match(/^delete (.+)$/i)) && !/^(everything|all|the whole answer)$/i.test(m[1])) {
    // the deletion is replayed from its own words, so they must name what they delete
    const node = engine.resolve(m[1]);
    const name = node && isBlockNode(node) ? node.spoken_names[0] : undefined;
    if (name) return bad(`${q(m[1])} is ${name}. To delete it, say “delete ${name}”, so that your words name it. Nothing was deleted.`, 'ambiguous_reference');
  }
  if (cmd) {
    if (!doc.blocks.length) return bad('Dictate the answer first.');
    const entry = lastEntry(store);
    const res = applyEdit(doc, cmd, entry.seq);
    if ('refuse' in res) return bad(res.refuse, res.code);
    const run = (): Result => {
      const fresh = docOf(store);
      const last = Math.max(0, ...(blockNodes(store)[0]?.source.utterances.map((r) => r.id) ?? [0]));
      if (entry.seq <= last) return bad('The answer changed since you asked. Say the command again.', 'stale_base');
      const r2 = applyEdit(fresh, cmd, entry.seq);
      if ('refuse' in r2) return bad(r2.refuse, r2.code);
      const before = snapshot(store);
      store.apply(planEdit(store, r2.doc, entry, r2.label), r2.label);
      recordEdit(store, entry.seq, fresh, r2.doc);
      return doneRead(engine, cmd.k === 'delete' ? `Deleted ${r2.removed} sentence${r2.removed === 1 ? '' : 's'}. Undo brings ${r2.removed === 1 ? 'it' : 'them'} back.` : cmd.k === 'restore' ? 'Restored.' : 'Done.', before, can(engine.mode, 'consistency_feedback') ? '' : NOTATION_NOTE(engine.mode));
    };
    if (cmd.k === 'delete' && res.removed > 1) {
      engine.pendingConfirm = { say: `This deletes ${res.removed} sentences or items. Say yes to confirm.`, run };
      return ok(engine.pendingConfirm.say, undefined, 'confirm', 'assertive');
    }
    return run();
  }
  if (/^(?:read|polish|approve|reject|make)\b/i.test(t) && !doc.blocks.length) return bad('Dictate the answer first.');
  return undefined;
}

/** The state of held changes and cuts, in words, after an undo or redo. */
function heldNow(store: AirStore): string {
  const ps = proposalsOf(store).map((p) => `change ${p.payload.n} is ${p.payload.status}`);
  const cuts = cutPlanOf(store)?.payload.cuts.map((c) => `cut ${c.n} is ${c.status}`) ?? [];
  const all = [...ps, ...cuts];
  return all.length ? `Now: ${all.join(', ')}.` : 'There are no held changes or cuts now.';
}

function staleNote(store: AirStore, p: ProposalPayload): string {
  const u = unitsOf(docOf(store)).find((x) => x.s.id === p.sid);
  return !u || u.s.text !== p.before ? ` This change is stale: the sentence was edited since, so it cannot be applied.` : '';
}

// ------------------------------------------------------------------ read-back after dictation
function writingAfterDictation(change: ChangeSummary, engine: Engine): Result | undefined {
  const store = engine.store;
  const rep = reports.get(store);
  if (!rep) return undefined;
  const mode = engine.mode;
  const parts: string[] = [];
  // headings and list items are counted under their own names, not as sentences
  const addedUnits = unitsOf(docOf(store)).filter((u) => rep.added.includes(u.s.id));
  const n = addedUnits.filter((u) => u.kind === 'sentence').length;
  const items = addedUnits.filter((u) => u.kind === 'item').length;
  parts.push(`Saved ${n} sentence${n === 1 ? '' : 's'}${rep.headings ? `, ${rep.headings} heading${rep.headings === 1 ? '' : 's'}` : ''}${items ? `, and ${items} list item${items === 1 ? '' : 's'}` : ''}. Headings and list numbers come only from the words you said.`);
  for (const c of rep.corrections) parts.push(`Applied your self-correction (${q(c.marker)}): you said ${q(c.said)}, then corrected it, so the text keeps only the later wording. The struck words stay visible in the provenance.`);
  if (rep.amber.length) parts.push(`${rep.amber.length} sentence${rep.amber.length === 1 ? ' was' : 's were'} kept exactly as typed (amber, in the review queue): a possible self-correction was not applied because SCRIBE could not tell with certainty which words it replaces. Nothing was guessed.`);
  parts.push(can(mode, 'consistency_feedback') ? NO_FACTS : NOTATION_NOTE(mode));
  notes.set(store, parts[0]);
  return ok(parts.join(' '), change, 'dictation', rep.amber.length ? 'assertive' : 'polite');
}

const writingDiff = (before: AirNode[], after: AirNode[]) => ({ say: readChanged(docFromNodes(before), docFromNodes(after)), covers: [...before, ...after].filter(isBlockNode).map((n) => n.id) });

export const writingModule: SubjectModule = {
  id: 'writing',
  compile: compileWriting,
  validatorPrefix: ['writing.'],
  validator: validateWriting,
  describe: describeWriting,
  command: writingCommand,
  grounding: WRITING_GROUNDING,
  onModeChange: recompileForMode,
  afterDictation: writingAfterDictation,
  diff: writingDiff,
};

export { normaliseCmd, cap };

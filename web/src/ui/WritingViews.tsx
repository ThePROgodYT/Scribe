// Renderers for the writing demo (build-spec M8): headings, paragraphs and the effects list in the student's words,
// with the class of every sentence in WORDS (not colour), word diffs that use del/ins plus the words "removed" and
// "added", held changes, and the cut plan. Nothing here says a fact was checked.

import { useState } from 'react';
import { AirNode } from '../core/air/types';
import {
  Block, CutPlanPayload, ListBlock, ParaBlock, ProposalPayload, SIMULATED_LABEL, Sentence, TYPES, UNSAFE_NOTE, NO_FACTS, countWords, unitsOf,
} from '../demos/writingTypes';
import { claimDiff, DiffTok, diffSpeech } from '../demos/writingClaims';
import { CUT_RULE, cutNotes } from '../demos/writingCut';
import { aiClaimDeltaOf, docFromNodes } from '../demos/writing';
import { FeatureStatus } from './PhysicsViews';

export const isWritingNode = (n: AirNode) => n.type.startsWith('writing.');

/** Proven / Proposed / Experimental, as the blueprint tags them. */
export function writingStatus(node: AirNode): FeatureStatus | undefined {
  switch (node.type) {
    case TYPES.heading:
    case TYPES.paragraph:
    case TYPES.list:
      return 'Proposed'; // rule-based structuring; self-correction rules are conservative
    case TYPES.proposal:
    case TYPES.cutplan:
      return 'Experimental'; // simulated polish and a heuristic selection rule
  }
  return undefined;
}

const CLASS_WORD: Record<Sentence['cls'], string> = {
  T0: 'Your words (T0)',
  T1: 'Registered notation (T1)',
  T2: 'Simulated polish (T2)',
  T3: 'Approved content change (T3)',
};

/** A word diff: struck-through and underlined, AND announced with the words "removed" and "added". */
export function DiffText({ tokens, label }: { tokens: DiffTok[]; label: string }) {
  const out: JSX.Element[] = [];
  tokens.forEach((t, i) => {
    const sp = /^[,.;:!?)]$/.test(t.text) ? '' : ' ';
    const lead = i === 0 ? '' : sp;
    if (t.op === 'eq') out.push(<span key={i}>{lead}{t.text}</span>);
    else if (t.op === 'del') out.push(<span key={i}>{lead}<del><span className="sr-only">removed: </span>{t.text}</del></span>);
    else out.push(<span key={i}>{lead}<ins><span className="sr-only">added: </span>{t.text}</ins></span>);
  });
  return <span className="diff" role="group" aria-label={label}>{out}</span>;
}

function DiffBlock({ before, after, label }: { before: string; after: string; label: string }) {
  const d = claimDiff(before, after);
  return (
    <div className="diff-block">
      <DiffText tokens={d.diff} label={label} />
      <p className="fine">{diffSpeech(d) || 'No words changed.'}</p>
    </div>
  );
}

function SentenceLine({ s, number, kind, held, onCommand }: { s: Sentence; number: number; kind: 'sentence' | 'item' | 'heading'; held?: number; onCommand: (c: string) => void }) {
  const word = kind === 'item' ? 'item' : kind;
  const label = `${kind === 'item' ? 'List item' : kind === 'heading' ? 'Heading' : 'Sentence'} ${number}`;
  const changed = s.text !== s.original || !!s.ai;
  return (
    <>
      <span className="w-label">{label}</span> <span className="w-text">{s.text}</span>
      <span className="w-meta">
        <span className={`w-class w-${s.cls}`}>{CLASS_WORD[s.cls]}</span>
        {s.amber && <span className="amber-tag">Kept as typed</span>}
        {held !== undefined && <span className="tag tag-ai">Held change {held}</span>}
      </span>
      {s.struck?.map((k, i) => (
        <p key={i} className="w-prov">
          <strong>Self-correction.</strong> You said <del><span className="sr-only">struck words: </span>{k.text}</del>, then “{k.marker}”, and corrected it. Layer A #{s.seq}, characters {k.span[0]} to {k.span[1]}.
        </p>
      ))}
      {s.amber && <p className="w-prov">{s.amber}</p>}
      {s.edits?.map((e, i) => <p key={i} className="w-prov">You changed “{e.from}” to “{e.to}” by voice (Layer A #{e.seq}).</p>)}
      {s.ai && (
        <div className="w-ai">
          <p className="w-prov"><strong>{s.ai === 'polish' ? SIMULATED_LABEL : 'A content change you approved'}.</strong> Shown as a diff against {s.aiBase ? 'the words before' : 'your words'}:</p>
          {s.aiBase !== undefined && <DiffBlock before={s.aiBase} after={s.text} label={`Changes to ${label.toLowerCase()}`} />}
        </div>
      )}
      <span className="w-btns">
        <button type="button" onClick={() => onCommand(`read ${word === 'item' ? 'list item' : word} ${number}`)} aria-label={`Read ${label.toLowerCase()}`}>Read</button>
        {changed && kind !== 'heading' && (
          <button type="button" onClick={() => onCommand(`restore the original of ${word} ${number}`)} aria-label={`Restore original of ${label.toLowerCase()}`}>Restore original</button>
        )}
      </span>
    </>
  );
}

function Blocks({ node, doc, proposals, aiOnly, onCommand }: { node: AirNode; doc: ReturnType<typeof docFromNodes>; proposals: AirNode<ProposalPayload>[]; aiOnly?: boolean; onCommand: (c: string) => void }) {
  const b = node.payload as Block;
  const us = unitsOf(doc).filter((u) => doc.blocks[u.block].key === b.key);
  const heldFor = (sid: string) => proposals.find((p) => p.payload.sid === sid && p.payload.status === 'held')?.payload.n;
  const keep = (s: Sentence) => !aiOnly || !!s.ai || heldFor(s.id) !== undefined;
  if (b.kind === 'heading') {
    return (
      <div className="w-heading">
        <SentenceLine s={b.s} number={us[0].n} kind="heading" onCommand={onCommand} />
        <p className="fine">Heading words come from what you said ({b.lead}); SCRIBE never invents a heading.</p>
      </div>
    );
  }
  if (b.kind === 'paragraph') {
    const p = b as ParaBlock;
    return (
      <ol className="w-sentences" aria-label={`Paragraph, ${p.sentences.length} sentences`}>
        {us.filter((u) => keep(u.s)).map((u) => (
          <li key={u.s.id} value={u.n} className={`${u.s.amber ? 'unread' : ''}`.trim() || undefined}>
            <SentenceLine s={u.s} number={u.n} kind="sentence" held={heldFor(u.s.id)} onCommand={onCommand} />
          </li>
        ))}
      </ol>
    );
  }
  const l = b as ListBlock;
  const lead = us.find((u) => u.lead)!;
  return (
    <div className="w-list">
      <p className="w-leadin">
        <SentenceLine s={l.lead} number={lead.n} kind="sentence" held={heldFor(l.lead.id)} onCommand={onCommand} />
      </p>
      <ol className="w-items" aria-label={`List, ${l.items.length} items`}>
        {us.filter((u) => u.kind === 'item' && keep(u.s)).map((u) => (
          <li key={u.s.id} value={u.n} className={u.s.amber ? 'unread' : undefined}>
            <SentenceLine s={u.s} number={u.n} kind="item" held={heldFor(u.s.id)} onCommand={onCommand} />
          </li>
        ))}
      </ol>
      <p className="fine">The numbers 1, 2, 3 are registered notation for your spoken “first”, “second”, “third”. Every other word is yours.</p>
    </div>
  );
}

function ProposalView({ node, nodes, onCommand }: { node: AirNode; nodes: AirNode[]; onCommand: (c: string) => void }) {
  const p = node.payload as ProposalPayload;
  const doc = docFromNodes(nodes);
  const u = unitsOf(doc).find((x) => x.s.id === p.sid);
  const stale = p.status === 'held' && (!u || u.s.text !== p.before);
  return (
    <div className="w-proposal">
      <p>
        <strong>Held change {p.n}</strong> to {u ? `${u.kind === 'item' ? 'list item' : 'sentence'} ${u.n}` : 'a sentence that is gone'} · <strong>{p.status === 'held' ? 'Held (T3)' : p.status === 'approved' ? 'Approved by you (T3)' : 'Rejected by you'}</strong>
      </p>
      <p className="fine">From {p.by}. The text of your answer keeps your wording until you approve this.</p>
      <DiffBlock before={p.before} after={p.after} label={`Held change ${p.n}`} />
      <p className="why"><strong>Why it is held:</strong> {p.reason.join(' ')}</p>
      {stale && <p className="raw"><span className="amber-tag">Stale</span> That sentence changed (or the polish was undone) after this was proposed, so it cannot be applied.</p>}
      {p.status === 'held' && (
        <div className="w-btns" role="group" aria-label={`Decide change ${p.n}`}>
          <button type="button" onClick={() => onCommand(`approve change ${p.n}`)} disabled={stale} aria-label={`Approve change ${p.n}`}>Approve change {p.n}</button>
          <button type="button" onClick={() => onCommand(`reject change ${p.n}`)} aria-label={`Reject change ${p.n}`}>Reject change {p.n}</button>
          <button type="button" onClick={() => onCommand(`read change ${p.n}`)} aria-label={`Read change ${p.n}`}>Read change {p.n}</button>
        </div>
      )}
    </div>
  );
}

function CutPlanView({ node, nodes, onCommand }: { node: AirNode; nodes: AirNode[]; onCommand: (c: string) => void }) {
  const p = node.payload as CutPlanPayload;
  const doc = docFromNodes(nodes);
  const words = countWords(doc);
  const notes = cutNotes(doc, p.cuts);
  const us = unitsOf(doc);
  const open = p.cuts.filter((c) => c.status === 'proposed').length;
  return (
    <div className="w-cuts">
      <p className="w-count">
        <strong>{words} words now</strong> (an exact count: headings, sentences and list items; list numbers are not counted). Limit {p.limit}. {words <= p.limit ? 'Within the limit.' : `Not met: ${words - p.limit} too many.`}
      </p>
      <p className="fine"><strong>This is a suggestion, not a rewrite.</strong> {CUT_RULE}</p>
      <ol className="w-cutlist" aria-label="Proposed cuts">
        {p.cuts.map((c) => {
          const at = us.find((u) => u.s.id === c.sid);
          return (
            <li key={c.n} value={c.n} className={`cut cut-${c.status}`}>
              <strong>Cut {c.n}</strong> · {c.status === 'proposed' ? 'Proposed' : c.status === 'approved' ? 'Approved: removed' : 'Kept: protected'} · {c.words} words{at ? ` · ${at.kind === 'item' ? 'list item' : 'sentence'} ${at.n}` : ''}
              <blockquote>{c.text}</blockquote>
              <p className="fine">You would drop this claim. SCRIBE does not check whether it is true or important.</p>
              {(notes.bySid[c.sid] ?? []).map((w, i) => <p key={i} className="raw"><span className="amber-tag">Warning</span> {w}</p>)}
              {c.status === 'proposed' && (
                <div className="w-btns" role="group" aria-label={`Decide cut ${c.n}`}>
                  <button type="button" onClick={() => onCommand(`approve cut ${c.n}`)} aria-label={`Approve cut ${c.n}`}>Approve cut {c.n}</button>
                  <button type="button" onClick={() => onCommand(`keep cut ${c.n}`)} aria-label={`Keep cut ${c.n}`}>Keep cut {c.n}</button>
                  <button type="button" onClick={() => onCommand(`read cut ${c.n}`)} aria-label={`Read cut ${c.n}`}>Read cut {c.n}</button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {notes.general.map((w, i) => <p key={i} className="raw"><span className="amber-tag">Note</span> {w}</p>)}
      {!p.reachable && <p className="raw"><span className="amber-tag">Note</span> Even with every proposed cut the answer is over the limit: headings, list lead-ins and sentences you kept are never cut.</p>}
      <p className="fine">There is no “approve all”: each cut is your decision. {open ? `${open} waiting.` : 'All decided.'}</p>
      {open === 0 && words > p.limit && (
        <div className="w-btns"><button type="button" onClick={() => onCommand('plan the cuts again')}>Plan the cuts again (kept sentences protected)</button></div>
      )}
    </div>
  );
}

export function WritingBody({ node, nodes = [], aiOnly, onCommand }: { node: AirNode; nodes?: AirNode[]; aiOnly?: boolean; onCommand?: (c: string) => void }) {
  const send = onCommand ?? (() => {});
  const all = nodes.length ? nodes : [node];
  if (node.type === TYPES.proposal) return <ProposalView node={node} nodes={all} onCommand={send} />;
  if (node.type === TYPES.cutplan) return <CutPlanView node={node} nodes={all} onCommand={send} />;
  const doc = docFromNodes(all);
  if (!doc.blocks.some((b) => b.key === (node.payload as Block).key)) return null;
  const proposals = all.filter((n) => n.type === TYPES.proposal) as AirNode<ProposalPayload>[];
  return <Blocks node={node} doc={doc} proposals={proposals} aiOnly={aiOnly} onCommand={send} />;
}

/** The buttons for the whole answer: polish, shorten, export. They do what the voice commands do. */
export function WritingToolbar({ nodes, mode, onCommand, onExport, skipped = [] }: { nodes: AirNode[]; mode: string; onCommand: (c: string) => void; onExport: (f: 'markdown' | 'html') => void; skipped?: string[] }) {
  const [limit, setLimit] = useState('150');
  const doc = docFromNodes(nodes);
  const n = parseInt(limit, 10);
  return (
    <section className="w-toolbar" aria-label="Answer tools">
      <p className="w-count"><strong>{countWords(doc)} words</strong> in the answer (an exact count).{mode === 'practice' ? ` ${NO_FACTS}` : ''}</p>
      {mode === 'practice' && unitsOf(doc).some((u) => u.s.ai) && (
        <p className="w-count">Claim diff of the polished text (heuristic, never Verified): <strong>{aiClaimDeltaOf(doc).added} added claims, {aiClaimDeltaOf(doc).dropped} dropped</strong>.</p>
      )}
      {skipped.length > 0 && (
        <div className="raw" role="note" aria-label="Voice edits that were not replayed">
          <span className="amber-tag">Not replayed</span> {skipped.length} voice edit{skipped.length === 1 ? ' was' : 's were'} not applied when your answer was rebuilt from your own words, because replaying {skipped.length === 1 ? 'it' : 'them'} would have changed a different sentence. Your dictated words are all still there.
          <ul>{skipped.map((s) => <li key={s}>{s}</li>)}</ul>
        </div>
      )}
      <div className="music-actions" role="group" aria-label="Polish, shorten and export">
        <button type="button" onClick={() => onCommand('polish my answer')} aria-describedby="w-practice-note">Polish my answer (simulated)</button>
        <label className="row w-limit">
          Word limit
          <input type="number" min={1} value={limit} onChange={(e) => setLimit(e.target.value)} />
        </label>
        <button type="button" onClick={() => onCommand(`make it a ${Number.isFinite(n) && n > 0 ? n : 150}-word exam answer`)} aria-describedby="w-practice-note">Make it a {Number.isFinite(n) && n > 0 ? n : 150}-word exam answer</button>
        <button type="button" onClick={() => onExport('markdown')}>Export Markdown (.md)</button>
        <button type="button" onClick={() => onExport('html')}>Export HTML</button>
      </div>
      <p className="fine" id="w-practice-note">
        Polish and shortening are practice-only{mode === 'practice' ? '' : ` and are refused in ${mode} mode`}.{mode === 'practice' ? ` ${SIMULATED_LABEL}: it has no AI model. ${UNSAFE_NOTE}` : ''} Exports hold the answer only. LaTeX, Word and PDF are in the Export panel; Word and PDF need the export service.
      </p>
    </section>
  );
}

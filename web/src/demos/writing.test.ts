import { Engine, Result } from '../core/engine';
import { AirStore, makeNode } from '../core/air/store';
import { Mode, OpSpec, PolicyError } from '../core/air/types';
import { writingModule } from './writingModule';
import {
  WRITING_SCRIPT, aiClaimDelta, blockNodes, cutPlanOf, docOf, planPolishOps, proposalsOf, recompileForMode, replayCited, staleReason,
} from './writing';
import { TYPES, Block, countWords, unitsOf, wordTokens } from './writingTypes';
import { exportHtml, exportMarkdown, mdEscape } from './writingExport';
import { exportFile } from '../ui/writingActions';

function fresh(mode: Mode = 'practice'): Engine {
  const e = new Engine();
  e.setSubject(writingModule);
  if (mode !== 'practice') e.setMode(mode);
  return e;
}
const say = (e: Engine, t: string): Result => e.handle(t, { asCommand: true });
const dictate = (e: Engine, t: string): Result => e.handle(t, { asCommand: false });
const texts = (e: Engine) => unitsOf(docOf(e.store)).map((u) => u.s.text);
const sentenceText = (e: Engine, n: number) => unitsOf(docOf(e.store)).filter((u) => u.kind === 'sentence')[n - 1].s.text;
/** a snapshot to compare "before" and "after undo": version numbers move forward by design */
const norm = (e: Engine) => JSON.stringify(e.store.snapshot().map((n) => ({ ...n, version: 0 })));
const demo = (mode: Mode = 'practice') => {
  const e = fresh(mode);
  const r = dictate(e, WRITING_SCRIPT.dictation);
  expect(r.ok).toBe(true);
  return e;
};
const forbidden = (r: Result) => {
  expect(r.ok).toBe(false);
  expect(r.code).toBe('policy_forbidden');
};

describe('writing: the dictation', () => {
  it('builds headings, paragraphs and the effects list from the student’s words', () => {
    const e = demo();
    const kinds = blockNodes(e.store).map((n) => (n.payload as Block).kind);
    expect(kinds).toEqual(['heading', 'paragraph', 'heading', 'list', 'paragraph', 'heading', 'paragraph']);
    const list = blockNodes(e.store).find((n) => n.type === TYPES.list)!.payload as Extract<Block, { kind: 'list' }>;
    expect(list.lead.text).toBe('There were three effects.');
    expect(list.items.map((i) => i.n)).toEqual([1, 2, 3]);
    expect(blockNodes(e.store).map((n) => n.spoken_names[0])).toEqual(['heading 1', 'paragraph 1', 'heading 2', 'the list', 'paragraph 2', 'heading 3', 'paragraph 3']);
    expect(countWords(docOf(e.store))).toBeGreaterThanOrEqual(230);
  });

  it('applies the self-correction as T0: only the later wording is in the text; the struck words are in provenance with Layer A spans', () => {
    const e = demo();
    const s = unitsOf(docOf(e.store)).find((u) => u.s.struck)!.s;
    expect(s.text).toBe('It began in the late 1960s, and it was first seen in Punjab, Haryana and western Uttar Pradesh.');
    expect(s.text).not.toMatch(/1970s,|no wait/);
    expect(s.cls).toBe('T0');
    const entry = e.store.ledger.get(s.seq)!;
    const k = s.struck![0];
    expect(entry.text.slice(k.span[0], k.span[1])).toBe('in the 1970s,');
    expect(entry.text.slice(k.markerSpan[0], k.markerSpan[1])).toBe('no wait,');
    expect(entry.text.slice(s.span[0], s.span[1])).toMatch(/^It began in the 1970s, no wait, in the late 1960s/);
  });

  it('the read-back says what it did and that facts are not checked', () => {
    const e = fresh();
    const r = dictate(e, WRITING_SCRIPT.dictation);
    expect(r.say).toMatch(/Applied your self-correction \(“no wait”\): you said “in the 1970s”/);
    expect(r.say).toMatch(/^Saved 13 sentences, 3 headings, and 3 list items\./);
    expect(r.say).toMatch(/SCRIBE does not check historical facts/);
    expect(r.say).toMatch(/Headings and list numbers come only from the words you said/);
  });

  it('content is Not checked, with the reason; nothing is Verified', () => {
    const e = demo();
    for (const n of blockNodes(e.store)) {
      expect(n.validation.status).toBe('unchecked');
      expect(n.validation.checks.map((c) => c.detail).join(' ')).toMatch(/SCRIBE does not check historical facts/);
    }
    expect(e.store.all().some((n) => n.validation.status === 'verified')).toBe(false);
  });

  it('a self-correction that cannot be placed is kept as typed, amber, in the review queue', () => {
    const e = demo();
    const r = dictate(e, WRITING_SCRIPT.ambiguous);
    expect(r.say).toMatch(/kept exactly as typed \(amber/);
    expect(r.politeness).toBe('assertive');
    expect(texts(e)).toContain(WRITING_SCRIPT.ambiguous);
    const node = blockNodes(e.store).find((n) => n.amber)!;
    expect(e.reviewQueue().map((n) => n.id)).toContain(node.id);
    expect(e.store.ledger.all().slice(-1)[0].text).toBe(WRITING_SCRIPT.ambiguous); // Layer A has it too
  });

  it('is never a clarification question of the maths kind', () => {
    const e = demo();
    for (const t of ['polish my answer', 'make it a 150-word exam answer']) say(e, t);
    dictate(e, 'First, a thing. Second, another thing.');
    expect(e.pendingQuestionNode()).toBeUndefined();
  });

  it('a later dictation continues the answer and cites all the words', () => {
    const e = fresh();
    dictate(e, 'Heading: One. First sentence here.');
    dictate(e, 'Second sentence here.');
    expect(texts(e)).toEqual(['One', 'First sentence here.', 'Second sentence here.']);
    const refs = blockNodes(e.store).map((n) => n.source.utterances.map((u) => u.id));
    expect(refs).toEqual([[1, 2], [1, 2]]);
  });
});

describe('writing: simulated polish, the claim diff and held changes (practice)', () => {
  it('applies the safe edits as T2 and holds "many farmers" → "most farmers" as T3', () => {
    const e = demo();
    const before = texts(e);
    const r = say(e, 'polish my answer');
    expect(r.ok).toBe(true);
    expect(r.say).toMatch(/^Simulated polish \(fixed rules, no AI model\)\./);
    expect(r.say).toMatch(/closed meaning-preserving list/);
    expect(r.say).toMatch(/Held 1 change as T3/);
    expect(r.say).toMatch(/'Many' became 'Most': a stronger quantity claim/);
    expect(r.say).toMatch(/deliberately includes one unsafe rewrite/);
    const after = texts(e);
    // safe edits
    expect(after.join(' ')).not.toMatch(/\bUm\b|\buh\b|The the|recieved|A overall/);
    expect(after.join(' ')).toMatch(/received higher incomes/);
    expect(after.join(' ')).toMatch(/An overall assessment/);
    // the unsafe one is held: the document keeps the student's words
    expect(after.join(' ')).toMatch(/Many farmers in Punjab and Haryana received/);
    expect(after.join(' ')).not.toMatch(/Most farmers/);
    expect(after.length).toBe(before.length);
    const p = proposalsOf(e.store);
    expect(p).toHaveLength(1);
    expect(p[0].payload).toMatchObject({ n: 1, status: 'held', by: 'Simulated polish (fixed rules, no AI model)' });
    expect(p[0].payload.reason[0]).toBe("'Many' became 'Most': a stronger quantity claim.");
    expect(p[0].validation.status).toBe('conflict');
    expect(p[0].aiTouched).toBe(true);
    expect(e.reviewQueue().map((n) => n.id)).toContain(p[0].id);
  });

  it('T2 sentences are classed T2, aiTouched, shown with before-text, and never Verified', () => {
    const e = demo();
    say(e, 'polish my answer');
    const polished = unitsOf(docOf(e.store)).filter((u) => u.s.ai === 'polish');
    expect(polished.length).toBeGreaterThanOrEqual(4);
    for (const u of polished) {
      expect(u.s.cls).toBe('T2');
      expect(u.s.aiBase).toBeTruthy();
      expect(u.s.aiBase).not.toBe(u.s.text);
    }
    const node = blockNodes(e.store).find((n) => (n.payload as Block).kind === 'paragraph' && n.aiTouched)!;
    expect(node.source.transform).toBe('T2');
    expect(node.validation.checks.find((c) => c.checker === 'writing.claimdiff@1')!.verdict).toBe('consistent');
    expect(node.validation.status).not.toBe('verified');
    // ops: T2 by an AI proposal, T3 for the held change
    const ops = e.store.ops();
    expect(ops.some((o) => o.transform === 'T2' && o.actor === 'ai_proposal')).toBe(true);
    expect(ops.some((o) => o.transform === 'T3' && o.kind === 'insert' && o.actor === 'ai_proposal')).toBe(true);
  });

  it('a polish is one undo group, and it is repeatable without duplicating the held change', () => {
    const e = demo();
    const s0 = norm(e);
    say(e, 'polish my answer');
    const again = say(e, 'polish my answer');
    expect(again.say).toMatch(/nothing to polish\. Already held or decided: change 1 \(held\)/);
    expect(proposalsOf(e.store)).toHaveLength(1);
    say(e, 'undo');
    expect(norm(e)).toBe(s0);
  });

  it('reads a held change with both wordings and the reason, and the sentence keeps the student’s words', () => {
    const e = demo();
    say(e, 'polish my answer');
    const r = say(e, 'read change 1');
    expect(r.say).toMatch(/It would turn “Many farmers.*” into “Most farmers/);
    expect(r.say).toMatch(/Why it is held: 'Many' became 'Most'/);
    expect(r.say).toMatch(/Simulated polish \(fixed rules, no AI model\)/);
    expect(r.say).toMatch(/keeps your wording/);
  });

  it('approve: a student op classed T3 that changes the sentence; undo restores the student’s words', () => {
    const e = demo();
    say(e, 'polish my answer');
    const s0 = norm(e);
    const r = say(e, 'approve change 1');
    expect(r.ok).toBe(true);
    expect(r.say).toMatch(/content change \(T3\)/);
    expect(sentenceText(e, 7)).toMatch(/^Most farmers/);
    const u = unitsOf(docOf(e.store)).find((x) => x.s.ai === 'approved')!;
    expect(u.s.cls).toBe('T3');
    expect(proposalsOf(e.store)[0].payload.status).toBe('approved');
    expect(e.store.ops().some((o) => o.transform === 'T3' && o.actor === 'student')).toBe(true);
    say(e, 'undo');
    expect(norm(e)).toBe(s0);
    expect(sentenceText(e, 7)).toMatch(/^Many farmers/);
  });

  it('reject keeps the words; undo makes it held again', () => {
    const e = demo();
    say(e, 'polish my answer');
    const s0 = norm(e);
    expect(say(e, 'reject change 1').ok).toBe(true);
    expect(proposalsOf(e.store)[0].payload.status).toBe('rejected');
    expect(sentenceText(e, 7)).toMatch(/^Many farmers/);
    expect(say(e, 'reject change 1').code).toBe('stale_base'); // already decided
    const u = say(e, 'undo');
    expect(u.say).toMatch(/change 1 is held/);
    expect(proposalsOf(e.store)[0].payload.status).toBe('held');
    say(e, 'redo');
    say(e, 'undo');
    say(e, 'undo');
    expect(norm(e)).not.toBe(s0); // the polish itself is still there until it is undone
  });

  it('a stale proposal does not apply: the sentence was edited since', () => {
    const e = demo();
    say(e, 'polish my answer');
    expect(say(e, 'change Many to Numerous in sentence 7').ok).toBe(true);
    const p = proposalsOf(e.store)[0];
    expect(staleReason(e.store, p.payload)).toMatch(/stale/);
    expect(p.validation.checks[0].verdict).toBe('unchecked'); // re-validated through the dependency edge
    const r = say(e, 'approve change 1');
    expect(r.ok).toBe(false);
    expect(r.code).toBe('stale_base');
    expect(r.say).toMatch(/stale.*sentence 7 was edited/);
    expect(sentenceText(e, 7)).toMatch(/^Numerous farmers/);
    expect(proposalsOf(e.store)[0].payload.status).toBe('held');
  });

  it('a proposal whose polish was undone is gone, and cannot be approved', () => {
    const e = demo();
    say(e, 'polish my answer');
    say(e, 'undo');
    expect(proposalsOf(e.store)).toHaveLength(0);
    const r = say(e, 'approve change 1');
    expect(r.ok).toBe(false);
    expect(r.say).toMatch(/There is no change 1/);
  });

  it('there is no approve-all', () => {
    const e = demo();
    say(e, 'polish my answer');
    const r = say(e, 'approve all changes');
    expect(r.ok).toBe(false);
    expect(r.say).toMatch(/no approve-all/);
    expect(proposalsOf(e.store)[0].payload.status).toBe('held');
  });

  it('restore the original of a polished sentence, per sentence, undoable', () => {
    const e = demo();
    say(e, 'polish my answer');
    const n = unitsOf(docOf(e.store)).filter((u) => u.kind === 'sentence').findIndex((u) => u.s.ai === 'polish') + 1;
    const polished = sentenceText(e, n);
    const s0 = norm(e);
    const r = say(e, `restore the original of sentence ${n}`);
    expect(r.ok).toBe(true);
    expect(sentenceText(e, n)).not.toBe(polished);
    expect(unitsOf(docOf(e.store)).filter((u) => u.kind === 'sentence')[n - 1].s.ai).toBeUndefined();
    say(e, 'undo');
    expect(norm(e)).toBe(s0);
  });

  it('fails closed: a polisher that changes meaning cannot get anything applied as T2', () => {
    const e = demo();
    const evil = (t: string) => [t.replace(/\bwheat\b/gi, 'rice'), t.replace(/\bin Punjab\b/g, 'in Haryana'), `${t} Not.`];
    const plan = planPolishOps(e.store, evil);
    expect(plan.applied).toHaveLength(0);
    expect(plan.held.length).toBeGreaterThan(0);
    expect(plan.specs.filter((s) => s.kind !== 'insert')).toHaveLength(0); // no text changes at all
  });

  it('the claim delta over AI-touched text: zero added claims for safe polish; the held change is not counted as applied', () => {
    const e = demo();
    say(e, 'polish my answer');
    expect(aiClaimDelta(e.store)).toMatchObject({ added: 0, dropped: 0, changed: 0 });
    const c = say(e, 'check my answer');
    expect(c.say).toMatch(/0 added claims, 0 dropped, 0 changed/);
    expect(c.say).toMatch(/1 held change would change claims and is not applied/);
    expect(c.say).toMatch(/heuristic, never Verified/);
    expect(c.say).toMatch(/SCRIBE does not check historical facts/);
    say(e, 'approve change 1');
    expect(aiClaimDelta(e.store).changed).toBe(1);
  });
});

describe('writing: modes (policy, in both exam modes)', () => {
  for (const mode of ['scribe', 'assessment'] as Mode[]) {
    describe(mode, () => {
      it('refuses polish, approve, reject, read change, the 150-word answer, cut decisions and checking: policy_forbidden', () => {
        const e = demo(mode);
        for (const t of ['polish my answer', 'approve change 1', 'reject change 1', 'read change 1', 'make it a 150-word exam answer', 'approve cut 1', 'keep cut 1', 'plan the cuts again', 'check my answer']) forbidden(say(e, t));
        expect(proposalsOf(e.store)).toHaveLength(0);
        expect(cutPlanOf(e.store)).toBeUndefined();
        expect(unitsOf(docOf(e.store)).every((u) => u.s.cls !== 'T2' && u.s.cls !== 'T3')).toBe(true);
      });

      it('the op validator rejects T2, T3 and AI-proposal ops whatever produced them', () => {
        const e = demo(mode);
        const para = blockNodes(e.store).find((n) => n.type === TYPES.paragraph)!;
        const op = (transform: OpSpec['transform'], actor: OpSpec['actor']): OpSpec => ({ kind: 'replace_subtree', target: para.id, after: para.payload, transform, actor });
        for (const [t, a] of [['T2', 'ai_proposal'], ['T3', 'student'], ['T4', 'ai_proposal'], ['T0', 'ai_proposal']] as const) {
          expect(() => e.store.apply([op(t, a)], 'x')).toThrow(PolicyError);
        }
      });

      it('applies the self-correction (T0) and still understands voice edits, with no feedback', () => {
        const e = demo(mode);
        expect(sentenceText(e, 2)).toBe('It began in the late 1960s, and it was first seen in Punjab, Haryana and western Uttar Pradesh.');
        const r = say(e, 'change fertiliser to fertilizer in sentence 1');
        expect(r.ok).toBe(true);
        expect(r.say).toMatch(/Notation checks only/);
        expect(sentenceText(e, 1)).toMatch(/fertilizer and irrigation/);
        for (const n of blockNodes(e.store)) {
          expect(e.store.withheld(n.id)).toBeUndefined();
          expect(n.validation.checks[0].checker).toBe('notation.wellformed@1');
          expect(n.validation.checks.map((c) => c.detail).join(' ')).toMatch(/Content checks are off/);
        }
        expect(e.reviewQueue()).toHaveLength(0);
      });

      it('replays strictly: every block is exactly what its cited words compile to', () => {
        const e = demo(mode);
        say(e, 'change fertiliser to fertilizer in sentence 1');
        say(e, 'delete sentence 3');
        const refs = blockNodes(e.store)[0].source.utterances;
        const r = replayCited(refs, (s) => e.store.ledger.get(s));
        if (typeof r === 'string') throw new Error(r);
        expect(JSON.stringify(r.doc.blocks)).toBe(JSON.stringify(docOf(e.store).blocks));
      });

      it('exports the answer', () => {
        const e = demo(mode);
        expect(exportFile(e.store, 'markdown')!.data).toMatch(/^## The Green Revolution in India/);
      });
    });
  }
});

describe('writing: grounding forgeries are refused in exam modes', () => {
  for (const mode of ['scribe', 'assessment'] as Mode[]) {
    describe(mode, () => {
      const setup = () => {
        const e = demo(mode);
        const store = e.store;
        const para = blockNodes(store).find((n) => n.type === TYPES.paragraph)!;
        const heading = blockNodes(store).find((n) => n.type === TYPES.heading)!;
        const refs = para.source.utterances;
        const attempt = (specs: OpSpec[]) => {
          const before = norm(e);
          expect(() => store.apply(specs, 'forgery')).toThrow(PolicyError);
          expect(norm(e)).toBe(before); // nothing was applied
        };
        return { e, store, para, heading, refs, attempt };
      };

      it('a forged heading', () => {
        const { store, refs, attempt } = setup();
        const b: Block = { kind: 'heading', key: 'b99', lead: 'heading:', s: { id: 's99', text: 'Invented heading', original: 'Invented heading', cls: 'T1', seq: 1, span: [0, 5] } };
        const node = makeNode<Block>({ type: TYPES.heading, role: 'heading', payload: b, spoken_names: ['heading 4'], source: { utterances: refs, transform: 'T1' } }, store);
        attempt([{ kind: 'insert', target: node.id, node: node as never, transform: 'T1', actor: 'student' }]);
      });

      it('an extra sentence in a paragraph', () => {
        const { para, attempt } = setup();
        const p = JSON.parse(JSON.stringify(para.payload)) as Extract<Block, { kind: 'paragraph' }>;
        p.sentences.push({ id: 's98', text: 'A helpful extra sentence.', original: 'A helpful extra sentence.', cls: 'T0', seq: 1, span: [0, 5] });
        attempt([{ kind: 'replace_subtree', target: para.id, after: p, transform: 'T0', actor: 'student' }]);
      });

      it('one altered word', () => {
        const { para, attempt } = setup();
        const p = JSON.parse(JSON.stringify(para.payload)) as Extract<Block, { kind: 'paragraph' }>;
        p.sentences[1].text = p.sentences[1].text.replace('late 1960s', 'late 1970s');
        p.sentences[1].original = p.sentences[1].text;
        attempt([{ kind: 'replace_subtree', target: para.id, after: p, transform: 'T0', actor: 'student' }]);
      });

      it('a proposal smuggled in as T0 (no grounding rule exists for it)', () => {
        const { store, refs, attempt } = setup();
        const node = makeNode<unknown>(
          { type: TYPES.proposal, role: 'proposal', payload: { kind: 'proposal', n: 1, sid: 's1', before: 'x', after: 'y', reason: [], status: 'held', by: 'x' }, spoken_names: ['change 1'], source: { utterances: refs, transform: 'T0' } },
          store,
        );
        attempt([{ kind: 'insert', target: node.id, node, transform: 'T0', actor: 'student' }]);
      });

      it('a cut plan smuggled in the same way', () => {
        const { store, refs, attempt } = setup();
        const node = makeNode<unknown>({ type: TYPES.cutplan, role: 'cutplan', payload: { kind: 'cutplan', limit: 5, cuts: [] }, spoken_names: ['the cut plan'], source: { utterances: refs, transform: 'T0' } }, store);
        attempt([{ kind: 'insert', target: node.id, node, transform: 'T1', actor: 'student' }]);
      });

      it('an unregistered node type', () => {
        const { store, refs, attempt } = setup();
        const node = makeNode<unknown>({ type: 'writing.sneaky', role: 'x', payload: { kind: 'paragraph', key: 'b5', sentences: [] }, spoken_names: ['x'], source: { utterances: refs, transform: 'T0' } }, store);
        attempt([{ kind: 'insert', target: node.id, node, transform: 'T0', actor: 'student' }]);
      });

      it('marking text AI-touched, or classing its source T2, by set_attr', () => {
        const { para, attempt } = setup();
        attempt([{ kind: 'set_attr', target: para.id, attr: 'aiTouched', after: true, transform: 'T0', actor: 'student' }]);
        attempt([{ kind: 'set_attr', target: para.id, attr: 'source', after: { ...para.source, transform: 'T2' }, transform: 'T0', actor: 'student' }]);
        attempt([{ kind: 'set_attr', target: para.id, attr: 'claims', after: ['x'], transform: 'T0', actor: 'student' }]);
      });

      it('a forged citation of words that were never said', () => {
        const { para, attempt } = setup();
        attempt([{ kind: 'set_attr', target: para.id, attr: 'source', after: { utterances: [{ id: 999, span: [0, 5] }], transform: 'T0' }, transform: 'T0', actor: 'student' }]);
      });

      it('a block deleted behind the module’s back is detected: what remains is withheld', () => {
        const { e, store, heading } = setup();
        store.apply([{ kind: 'delete', target: heading.id, transform: 'T0', actor: 'student', label: 'sneaky' }], 'x');
        const withheld = blockNodes(store).filter((n) => store.withheld(n.id));
        expect(withheld.length).toBeGreaterThan(0);
        expect(store.withheld(withheld[0].id)).toMatch(/do not produce/);
        expect(e.describe(withheld[0])).toMatch(/withheld/);
      });
    });
  }
});

describe('writing: switching mode recompiles from the student’s own words', () => {
  it('polish, an approved change and the cut plan do not survive into an exam mode', () => {
    const e = demo();
    const dictated = texts(e);
    say(e, 'polish my answer');
    say(e, 'approve change 1');
    say(e, 'make it a 150-word exam answer');
    say(e, 'approve cut 1');
    expect(texts(e)).not.toEqual(dictated);
    e.setMode('scribe');
    expect(proposalsOf(e.store)).toHaveLength(0);
    expect(cutPlanOf(e.store)).toBeUndefined();
    // the student's own words: the self-correction is applied, everything else exactly as dictated (fillers and typos stay)
    expect(texts(e)).toEqual(dictated);
    expect(unitsOf(docOf(e.store)).every((u) => !u.s.ai && (u.s.cls === 'T0' || u.s.cls === 'T1'))).toBe(true);
    expect(blockNodes(e.store).every((n) => !n.aiTouched && !e.store.withheld(n.id))).toBe(true);
    expect(e.store.canUndo()).toBe(false); // undo does not cross the switch
    e.setMode('practice');
    expect(texts(e)).toEqual(dictated);
  });

  it('a practice voice edit survives the switch because the student said it', () => {
    const e = demo();
    say(e, 'change fertiliser to fertilizer in sentence 1');
    e.setMode('assessment');
    expect(sentenceText(e, 1)).toMatch(/fertilizer and irrigation/);
    expect(blockNodes(e.store).every((n) => !e.store.withheld(n.id))).toBe(true);
  });

  it('recompileForMode does nothing in practice and nothing when the answer is already clean', () => {
    const e = demo('scribe');
    expect(recompileForMode(e.store)).toEqual([]);
    const p = demo();
    expect(recompileForMode(p.store)).toEqual([]);
  });
});

describe('writing: voice edits in every mode', () => {
  for (const mode of ['practice', 'scribe'] as Mode[]) {
    it(`change X to Y, read, delete with confirmation, undo and redo (${mode})`, () => {
      const e = demo(mode);
      const s0 = norm(e);
      expect(say(e, 'change grew to grown in sentence 99').code).toBe('ambiguous_reference');
      expect(say(e, 'change xyzzy to plugh').ok).toBe(false);
      // ambiguous: "farmers" more than once in paragraph 3 (or the whole answer)
      const amb = say(e, 'change farmers to growers');
      expect(amb.ok).toBe(false);
      expect(amb.code).toBe('ambiguous_reference');
      expect(amb.say).toMatch(/appears \d+ times/);
      expect(norm(e)).toBe(s0);
      // a clean change, read back only what changed
      const ch = say(e, 'change western to eastern in sentence 2');
      expect(ch.ok).toBe(true);
      expect(ch.say).toMatch(/Sentence 2 now reads “It began in the late 1960s.*eastern Uttar Pradesh”\. It was “.*western Uttar Pradesh”\./);
      expect(ch.say).not.toMatch(/Sentence 1 now reads/);
      expect(say(e, 'read what changed').say).toMatch(/Sentence 2 now reads/);
      say(e, 'undo');
      expect(norm(e)).toBe(s0);
      expect(say(e, 'read what changed').say).toMatch(/Sentence 2 now reads.*western/);
      say(e, 'redo');
      expect(sentenceText(e, 2)).toMatch(/eastern/);
      // reads
      expect(say(e, 'read sentence 2').say).toMatch(/You said “in the 1970s”, then “no wait”, and corrected it/);
      expect(say(e, 'read paragraph 1').say).toMatch(/^Paragraph 1, 5 sentences\. Sentence 1: /);
      expect(say(e, 'read heading 2').say).toBe('Heading 2: Effects');
      expect(say(e, 'read the list').say).toMatch(/Lead-in: There were three effects\. Item 1: /);
      expect(say(e, 'read item 2').say).toMatch(/^List item 2: /);
      expect(say(e, 'read sentence 99').code).toBe('ambiguous_reference');
      // a single delete needs no confirmation; several do
      const before = countWords(docOf(e.store));
      const one = say(e, 'delete sentence 4');
      expect(one.kind).toBe('command');
      expect(countWords(docOf(e.store))).toBeLessThan(before);
      say(e, 'undo');
      const many = say(e, 'delete sentences 2 to 4');
      expect(many.kind).toBe('confirm');
      expect(many.say).toMatch(/deletes 3 sentences or items\. Say yes to confirm/);
      expect(texts(e).length).toBe(unitsOf(docOf(e.store)).length); // nothing removed yet
      const nBefore = texts(e).length;
      const cancelled = e.handle('no');
      expect(cancelled.say).toMatch(/Cancelled/);
      expect(texts(e).length).toBe(nBefore);
      say(e, 'delete sentences 2 to 4');
      const yes = e.handle('yes');
      expect(yes.ok).toBe(true);
      expect(texts(e).length).toBe(nBefore - 3);
      say(e, 'undo');
      expect(texts(e).length).toBe(nBefore);
    });
  }

  it('delete the list needs confirmation; the whole answer is replayed correctly in scribe mode afterwards', () => {
    const e = demo('scribe');
    expect(say(e, 'delete the list').kind).toBe('confirm');
    expect(e.handle('yes').ok).toBe(true);
    expect(blockNodes(e.store).some((n) => n.type === TYPES.list)).toBe(false);
    expect(blockNodes(e.store).every((n) => !e.store.withheld(n.id))).toBe(true);
    // and a later edit still passes the grounding check
    expect(say(e, 'change fertiliser to fertilizer in sentence 1').ok).toBe(true);
  });

  it('a delete that was asked and then not confirmed is not cited, and cannot be forged by a later edit', () => {
    const e = demo('scribe');
    say(e, 'delete sentences 2 to 4');
    e.handle('no');
    expect(say(e, 'change fertiliser to fertilizer in sentence 1').ok).toBe(true);
    expect(texts(e).length).toBe(unitsOf(docOf(e.store)).length);
    expect(sentenceText(e, 2)).toMatch(/^It began/); // sentence 2 is still there
  });

  it('restore the original returns a voice-edited sentence to the dictated words', () => {
    const e = demo('scribe');
    say(e, 'change fertiliser to fertilizer in sentence 1');
    expect(say(e, 'restore the original of sentence 1').ok).toBe(true);
    expect(sentenceText(e, 1)).toMatch(/fertiliser and irrigation/);
    expect(say(e, 'restore the original of sentence 1').ok).toBe(false); // already original
    expect(blockNodes(e.store).every((n) => !e.store.withheld(n.id))).toBe(true);
  });

  it('"where am I" works', () => {
    const e = demo();
    say(e, 'read paragraph 1');
    expect(say(e, 'where am I').say).toMatch(/Practice mode/);
  });
});

describe('writing: the exact-word-count answer (cut plan)', () => {
  const plan = () => {
    const e = demo();
    const r = say(e, 'Make it a 150-word exam answer');
    return { e, r };
  };

  it('is extractive: it lists each claim it would drop, quoting it, states the rule, and removes nothing', () => {
    const e = demo();
    const words0 = countWords(docOf(e.store));
    const before = norm(e).length;
    const r = say(e, 'Make it a 150-word exam answer');
    expect(r.ok).toBe(true);
    expect(r.say).toMatch(/suggestion, not a rewrite/);
    expect(r.say).toMatch(/nothing is removed until you approve each one/);
    const p = cutPlanOf(e.store)!;
    expect(p.payload.cuts.length).toBeGreaterThanOrEqual(4);
    for (const c of p.payload.cuts) {
      expect(r.say).toContain(`Cut ${c.n}, ${c.words} words, you would lose the claim “${c.text}”`);
      expect(c.status).toBe('proposed');
    }
    expect(countWords(docOf(e.store))).toBe(words0); // nothing removed before approval
    expect(p.payload.rule).toMatch(/whole sentences and list items/);
    expect(p.aiTouched).toBe(true);
    expect(norm(e).length).toBeGreaterThan(before);
    // whole sentences only: every cut is exactly a sentence that is in the answer, unrewritten
    const have = new Set(texts(e));
    expect(p.payload.cuts.every((c) => have.has(c.text))).toBe(true);
  });

  it('never proposes a heading, a list lead-in or a kept sentence', () => {
    const { e } = plan();
    const heads = new Set(unitsOf(docOf(e.store)).filter((u) => u.kind === 'heading' || u.lead).map((u) => u.s.id));
    expect(cutPlanOf(e.store)!.payload.cuts.some((c) => heads.has(c.sid))).toBe(false);
  });

  it('the student decides each cut: approve removes exactly that sentence; keep protects it; no approve-all', () => {
    const { e } = plan();
    const cuts = cutPlanOf(e.store)!.payload.cuts;
    const words0 = countWords(docOf(e.store));
    const s0 = norm(e);
    const a = say(e, 'approve cut 1');
    expect(a.ok).toBe(true);
    expect(countWords(docOf(e.store))).toBe(words0 - cuts[0].words);
    expect(texts(e)).not.toContain(cuts[0].text);
    expect(a.say).toMatch(/Undo brings it back/);
    expect(say(e, 'approve cut 1').code).toBe('stale_base');
    say(e, 'undo');
    expect(texts(e)).toContain(cuts[0].text);
    expect(countWords(docOf(e.store))).toBe(words0);
    const k = say(e, 'keep cut 2');
    expect(k.ok).toBe(true);
    expect(texts(e)).toContain(cuts[1].text);
    expect(cutPlanOf(e.store)!.payload.cuts[1].status).toBe('kept');
    const all = say(e, 'approve all cuts');
    expect(all.ok).toBe(false);
    expect(all.say).toMatch(/no approve-all/);
    expect(say(e, 'approve cut 99').code).toBe('ambiguous_reference');
  });

  it('is op-then-inverse identity for approving a cut', () => {
    const { e } = plan();
    const s0 = norm(e);
    say(e, 'approve cut 2');
    say(e, 'undo');
    expect(norm(e)).toBe(s0);
  });

  it('after kept cuts it says how many words remain, that the limit is not met, and can re-plan with the kept sentences protected', () => {
    const { e } = plan();
    const cuts = cutPlanOf(e.store)!.payload.cuts;
    const keep = say(e, 'keep cut 1');
    expect(keep.say).toMatch(/words remain \(an exact count\) and the limit of 150 is not met: \d+ too many/);
    expect(keep.say).toMatch(/\d+ cuts? still waiting/);
    for (let n = 2; n <= cuts.length; n++) say(e, `approve cut ${n}`);
    const words = countWords(docOf(e.store));
    expect(words).toBeGreaterThan(150);
    const done = say(e, 'read cut 1');
    expect(done.say).toMatch(/^Cut 1, kept/);
    const re = say(e, 'plan the cuts again');
    expect(re.ok).toBe(true);
    const p2 = cutPlanOf(e.store)!.payload;
    expect(p2.cuts.some((c) => c.sid === cuts[0].sid)).toBe(false); // protected
    expect(p2.protectedSids).toContain(cuts[0].sid);
    expect(p2.cuts.every((c) => c.status === 'proposed')).toBe(true);
    expect(texts(e)).toContain(cuts[0].text);
  });

  it('the word count is exact, and is the only thing Verified', () => {
    const { e } = plan();
    const doc = docOf(e.store);
    const independent = unitsOf(doc).reduce((n, u) => n + u.s.text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length, 0);
    expect(countWords(doc)).toBe(independent);
    const node = cutPlanOf(e.store)!;
    const wc = node.validation.checks.find((c) => c.checker === 'writing.wordcount@1')!;
    expect(wc.verdict).toBe('verified');
    expect(wc.detail).toContain(`Word count: ${independent}`);
    const lim = node.validation.checks.find((c) => c.checker === 'writing.limit@1')!;
    expect(lim.verdict).toBe('conflict'); // not met yet: it is NOT Verified as meeting the limit
    // approve every cut: the limit is met and that is a verified count
    const cuts = node.payload.cuts;
    for (const c of cuts) say(e, `approve cut ${c.n}`);
    const after = cutPlanOf(e.store)!;
    expect(countWords(docOf(e.store))).toBeLessThanOrEqual(150);
    expect(after.validation.checks.find((c) => c.checker === 'writing.limit@1')!.verdict).toBe('verified');
    // nothing else is ever verified
    expect(blockNodes(e.store).every((n) => n.validation.status !== 'verified')).toBe(true);
    // the exact count of a plain sentence
    const f = fresh();
    dictate(f, 'One two three. Four five.');
    expect(countWords(docOf(f.store))).toBe(5);
    expect(wordTokens('a -- b, c.').length).toBe(3);
  });

  it('warns when a cut leaves the next sentence starting with a dangling word', () => {
    const e = fresh();
    dictate(e, 'The seeds spread. This helped yields in Punjab. They rose by 20 percent. Wheat grew in 1966.');
    const r = say(e, 'make it a 14-word exam answer');
    expect(r.ok).toBe(true);
    const c = cutPlanOf(e.store)!.payload.cuts;
    expect(c[0].text).toBe('The seeds spread.');
    expect(r.say).toMatch(/Warning: After cut 1, sentence 2 would start with “This” and may have lost what it refers to/);
    expect(say(e, 'read cut 1').say).toMatch(/Warning: After cut 1, sentence 2 would start with “This”/);
  });

  it('mentions a heading left with nothing under it and a lead-in whose count no longer fits, and removes neither', () => {
    const e = fresh();
    dictate(e, 'Heading: Costs. Fees mounted. Heading: Other. There were three effects. First, yields improved in 1966. Second, prices softened in 1967. Third, debts mounted in 1968. Another sentence on 1970 in Punjab stays.');
    const r = say(e, 'make it a 17-word exam answer');
    expect(r.ok).toBe(true);
    expect(r.say).toMatch(/Heading “Costs” would be left with nothing under it\. It is kept, not removed\./);
    expect(r.say).toMatch(/Question: the lead-in says “three effects” but \d items? would remain\. Do you want to change the lead-in\?/);
    expect(blockNodes(e.store).some((n) => n.type === TYPES.heading && (n.payload as Block).kind === 'heading' && (n.payload as { s: { text: string } }).s.text === 'Costs')).toBe(true);
    const list = blockNodes(e.store).find((n) => n.type === TYPES.list)!.payload as Extract<Block, { kind: 'list' }>;
    expect(list.lead.text).toBe('There were three effects.');
  });

  it('a stale cut (the sentence was edited since) is not applied', () => {
    const { e } = plan();
    const c = cutPlanOf(e.store)!.payload.cuts[0];
    const u = unitsOf(docOf(e.store)).find((x) => x.s.id === c.sid)!;
    const ws = u.s.text.replace(/[^\p{L}\s]/gu, '').split(/\s+/);
    const word = ws.find((w) => w.length > 3 && ws.filter((x) => x.toLowerCase() === w.toLowerCase()).length === 1)!;
    expect(say(e, `change ${word} to ${word}s in ${u.kind === 'item' ? 'list item' : 'sentence'} ${u.n}`).ok).toBe(true);
    const r = say(e, 'approve cut 1');
    expect(r.ok).toBe(false);
    expect(r.code).toBe('stale_base');
    expect(r.say).toMatch(/stale/);
  });

  it('is only available when there is something to cut', () => {
    const e = fresh();
    dictate(e, 'Short answer here.');
    const r = say(e, 'make it a 150-word exam answer');
    expect(r.ok).toBe(false);
    expect(r.say).toMatch(/already within 150/);
    expect(say(fresh(), 'make it a 150-word exam answer').say).toMatch(/Dictate the answer first|no answer to shorten/);
    expect(say(e, 'make it a hundred and fifty word exam answer').say).toMatch(/already within 150/);
  });
});

describe('writing: exports are the answer only, and escaped', () => {
  it('Markdown and HTML hold the answer: no proposals, diffs, plan or checks', () => {
    const e = demo();
    say(e, 'polish my answer');
    say(e, 'make it a 150-word exam answer');
    const md = exportFile(e.store, 'markdown')!;
    const html = exportFile(e.store, 'html')!;
    expect(md.name).toBe('answer.md');
    expect(html.name).toBe('answer.html');
    for (const f of [md.data, html.data]) {
      expect(f).toMatch(/Many farmers in Punjab and Haryana received/); // the held change is not in the answer
      expect(f).not.toMatch(/Most farmers/);
      expect(f).toMatch(/It began in the late 1960s/);
      expect(f).not.toMatch(/in the 1970s/);
      expect(f).not.toMatch(/Simulated polish|held change|cut plan|claim diff|Not checked|Consistent|no wait/i);
    }
    expect(md.data).toMatch(/^## The Green Revolution in India\n\nThe Green Revolution was/);
    expect(md.data).toMatch(/There were three effects\.\n\n1\. Wheat and rice yields rose[^\n]*\n2\. Farmers in those regions/);
    expect(html.data).toMatch(/<h2>The Green Revolution in India<\/h2>/);
    expect(html.data).toMatch(/<ol>\n<li>Wheat and rice yields rose/);
    expect(html.data.startsWith('<!doctype html>')).toBe(true);
    // the same words: exporting does not change the document
    expect(md.data.replace(/\\/g, '')).toContain(sentenceText(e, 1));
  });

  it('escapes text for the format it goes into', () => {
    const e = fresh();
    dictate(e, 'Heading: A <b>bold</b> & "quoted" title. See <script>alert(1)</script> & *stars* #1 [link](http://x) _under_ `code`. 1. Not a list.');
    const html = exportFile(e.store, 'html')!.data;
    expect(html).not.toMatch(/<script>|<b>/);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; *stars*');
    expect(html).toContain('<h2>A &lt;b&gt;bold&lt;/b&gt; &amp; &quot;quoted&quot; title</h2>');
    const md = exportFile(e.store, 'markdown')!.data;
    expect(md).toContain('\\<script\\>alert(1)\\</script\\> \\& \\*stars\\* \\#1 \\[link\\](http://x) \\_under\\_ \\`code\\`.');
    expect(md).toContain('## A \\<b\\>bold\\</b\\> \\& "quoted" title');
    expect(mdEscape('1. Not a list')).toBe('1\\. Not a list');
    expect(mdEscape('- not a bullet')).toBe('\\- not a bullet');
    expect(exportMarkdown([])).toBe('\n');
    expect(exportHtml([])).toMatch(/<title>Answer<\/title>/);
  });

  it('the voice command says what the file is, and points to the Export panel for Word and PDF', () => {
    const e = demo();
    const r = say(e, 'export as Markdown');
    expect(r.say).toMatch(/Markdown file is ready: your answer only, \d+ words, with no held changes, diffs, cut plan or checks/);
    expect(r.say).toMatch(/LaTeX, Word and PDF are in the Export panel/);
    expect(say(e, 'export as HTML').ok).toBe(true);
    const d = say(e, 'export as DOCX');
    expect(d.ok).toBe(true);
    expect(d.say).toMatch(/export service/);
    expect(say(fresh(), 'export as Markdown').ok).toBe(false);
  });
});

describe('writing: op-then-inverse identity and the ledger', () => {
  const identity = (setup: (e: Engine) => void, act: (e: Engine) => void) => {
    const e = demo();
    setup(e);
    const s0 = norm(e);
    act(e);
    expect(norm(e)).not.toBe(s0);
    expect(e.store.undo(1)).toBeTruthy();
    expect(norm(e)).toBe(s0);
    expect(e.store.verifyLog()).toBe(true);
    expect(e.store.ledger.verify()).toBe(true);
  };
  it('dictation', () => identity(() => {}, (e) => dictate(e, 'More words here.')));
  it('polish', () => identity(() => {}, (e) => say(e, 'polish my answer')));
  it('approve a change', () => identity((e) => say(e, 'polish my answer'), (e) => say(e, 'approve change 1')));
  it('reject a change', () => identity((e) => say(e, 'polish my answer'), (e) => say(e, 'reject change 1')));
  it('a voice edit', () => identity(() => {}, (e) => say(e, 'change western to eastern in sentence 2')));
  it('a delete', () => identity(() => {}, (e) => say(e, 'delete sentence 4')));
  it('a multi-delete', () => identity(() => {}, (e) => { say(e, 'delete sentences 2 to 4'); e.handle('yes'); }));
  it('deleting a whole paragraph (confirmed), and undo restores it', () => identity(() => {}, (e) => { say(e, 'delete paragraph 3'); e.handle('yes'); }));
  it('the plan', () => identity(() => {}, (e) => say(e, 'make it a 150-word exam answer')));
  it('a cut', () => identity((e) => say(e, 'make it a 150-word exam answer'), (e) => say(e, 'approve cut 1')));
  it('keeping a cut', () => identity((e) => say(e, 'make it a 150-word exam answer'), (e) => say(e, 'keep cut 1')));
  it('a restore', () => identity((e) => say(e, 'change western to eastern in sentence 2'), (e) => say(e, 'restore the original of sentence 2')));

  it('the ledger keeps the student’s exact words, struck words included, and the chains hold', () => {
    const e = demo();
    say(e, 'polish my answer');
    expect(e.store.ledger.get(1)!.text).toBe(WRITING_SCRIPT.dictation);
    expect(e.store.ledger.get(1)!.text).toContain('no wait');
    expect(e.store.ledger.verify()).toBe(true);
    expect(e.store.verifyLog()).toBe(true);
  });

  it('reset logs deletes and never clears the logs', () => {
    const e = demo();
    const n = e.store.ops().length;
    e.store.reset();
    expect(e.store.ops().length).toBeGreaterThan(n);
    expect(e.store.all()).toHaveLength(0);
    expect(dictate(e, 'Fresh start here.').ok).toBe(true);
    expect(texts(e)).toEqual(['Fresh start here.']);
  });
});

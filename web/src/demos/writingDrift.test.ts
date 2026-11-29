// Numbered voice edits name whatever sentence N is AT THE MOMENT they are said. After the student approves cuts or skips
// ahead, replaying them against the rebuilt (uncut) answer could delete or change a different sentence. They must be
// replayed only if they hit the same sentences, otherwise skipped, visibly, with every dictated word kept.

import { Engine } from '../core/engine';
import { writingModule } from './writingModule';
import { blockNodes, cutPlanOf, docOf, skippedEdits } from './writing';
import { unitKey, unitsOf, WDoc } from './writingTypes';

const fresh = () => {
  const e = new Engine();
  e.setSubject(writingModule);
  return e;
};
const say = (e: Engine, t: string) => e.handle(t, { asCommand: true });
const dictate = (e: Engine, t: string) => e.handle(t, { asCommand: false });
const texts = (e: Engine) => unitsOf(docOf(e.store)).map((u) => u.s.text);
const approveCutStartingWith = (e: Engine, start: string) => {
  const c = cutPlanOf(e.store)!.payload.cuts.find((x) => x.text.startsWith(start));
  if (!c) throw new Error(`no cut starting ${start}`);
  const r = say(e, `approve cut ${c.n}`);
  expect(r.ok).toBe(true);
};

describe('numbered edits are replayed only if they hit the same sentences', () => {
  it('the reported repro: two cuts, then delete and change by number, then scribe mode', () => {
    const e = fresh();
    dictate(e, 'Alpha grew fast. Um, beta beta rose in the plains. Gamma fell down there. Delta stayed the same. Epsilon rose too.');
    expect(say(e, 'make it a 12-word exam answer').ok).toBe(true);
    const cuts = cutPlanOf(e.store)!.payload.cuts;
    expect(cuts[0].text).toBe('Alpha grew fast.');
    expect(cuts[1].text).toBe('Delta stayed the same.');
    say(e, 'approve cut 1');
    say(e, 'approve cut 2');
    expect(say(e, 'delete sentence 2').ok).toBe(true); // Gamma
    expect(texts(e)).not.toContain('Gamma fell down there.');
    expect(say(e, 'change rose to fell in sentence 2').ok).toBe(true); // Epsilon
    expect(texts(e)).toContain('Epsilon fell too.');
    e.setMode('scribe');
    // every dictated word is back, and neither numbered edit landed on another sentence
    expect(texts(e)).toEqual(['Alpha grew fast.', 'Um, beta beta rose in the plains.', 'Gamma fell down there.', 'Delta stayed the same.', 'Epsilon rose too.']);
    const sk = skippedEdits.get(e.store)!;
    expect(sk).toHaveLength(2);
    expect(sk[0]).toMatch(/“delete sentence 2”.*NOT replayed.*nothing was deleted or changed/);
    expect(sk[1]).toMatch(/“change rose to fell in sentence 2”.*NOT replayed/);
    expect(say(e, 'what was skipped').say).toMatch(/NOT replayed/);
    expect(blockNodes(e.store).every((n) => !e.store.withheld(n.id))).toBe(true);
    // and the exam answer keeps working: a new edit is replayed faithfully
    expect(say(e, 'change plains to hills in sentence 2').ok).toBe(true);
  });

  it('paragraph numbers', () => {
    const e = fresh();
    dictate(e, 'Heading: Top. Aaa grew. New paragraph. Bbb grew in 1966 across Punjab. New paragraph. Ccc grew in 1967 across Haryana.');
    say(e, 'make it a 13-word exam answer');
    approveCutStartingWith(e, 'Aaa');
    expect(say(e, 'delete paragraph 2').ok).toBe(true); // Ccc, now paragraph 2
    expect(texts(e).some((t) => t.startsWith('Ccc'))).toBe(false);
    e.setMode('assessment');
    expect(texts(e)).toEqual(['Top', 'Aaa grew.', 'Bbb grew in 1966 across Punjab.', 'Ccc grew in 1967 across Haryana.']);
    expect(skippedEdits.get(e.store)).toHaveLength(1);
  });

  it('list item numbers', () => {
    const e = fresh();
    dictate(e, 'There were three effects. First, aaa grew early. Second, bbb fell in 1967. Third, ccc grew in 1968.');
    say(e, 'make it a 12-word exam answer');
    const cuts = cutPlanOf(e.store)!.payload.cuts;
    expect(cuts.length).toBeGreaterThanOrEqual(1);
    approveCutStartingWith(e, 'Aaa');
    const item2 = unitsOf(docOf(e.store)).filter((u) => u.kind === 'item')[1]?.s.text;
    expect(item2).toBeTruthy();
    const word = item2!.split(' ')[1];
    expect(say(e, `change ${word} to changed in item 2`).ok).toBe(true);
    e.setMode('scribe');
    const items = unitsOf(docOf(e.store)).filter((u) => u.kind === 'item').map((u) => u.s.text);
    expect(items).toEqual(['Aaa grew early.', 'Bbb fell in 1967.', 'Ccc grew in 1968.']);
    expect(skippedEdits.get(e.store)!.length).toBe(1);
  });

  it('heading numbers: a faithful chain is replayed, not skipped', () => {
    const e = fresh();
    dictate(e, 'Heading: One. Aaa. Heading: Two. Bbb. Heading: Three. Ccc.');
    expect(say(e, 'delete heading 2').ok).toBe(true);
    expect(say(e, 'change Three to Last in heading 2').ok).toBe(true);
    e.setMode('scribe');
    expect(texts(e)).toEqual(['One', 'Aaa.', 'Bbb.', 'Last', 'Ccc.'].filter((t) => t !== 'Two'));
    expect(skippedEdits.get(e.store) ?? []).toEqual([]);
  });

  it('restore the original after a cut shifted the numbering', () => {
    const e = fresh();
    dictate(e, 'Aaa grew. Bbb rose in 1966 across Punjab. Um, ccc fell in 1967 across Haryana.');
    say(e, 'make it a 13-word exam answer');
    approveCutStartingWith(e, 'Aaa');
    say(e, 'polish my answer');
    expect(texts(e)[1]).toBe('Ccc fell in 1967 across Haryana.');
    expect(say(e, 'restore the original of sentence 2').ok).toBe(true);
    expect(texts(e)[1]).toBe('Um, ccc fell in 1967 across Haryana.');
    e.setMode('scribe');
    expect(texts(e)).toEqual(['Aaa grew.', 'Bbb rose in 1966 across Punjab.', 'Um, ccc fell in 1967 across Haryana.']);
  });

  it('an edit made after polish and an approved T3 change keeps working; one made on the approved wording is not replayed', () => {
    const e = fresh();
    dictate(e, 'Many farmers gained. Beta rose.');
    say(e, 'polish my answer');
    say(e, 'approve change 1');
    expect(texts(e)[0]).toBe('Most farmers gained.');
    expect(say(e, 'change beta to gamma in sentence 2').ok).toBe(true);
    expect(say(e, 'change most to a few in sentence 1').ok).toBe(true);
    e.setMode('scribe');
    expect(texts(e)).toEqual(['Many farmers gained.', 'Gamma rose.']);
    expect(skippedEdits.get(e.store)!).toHaveLength(1);
    expect(skippedEdits.get(e.store)![0]).toMatch(/change most to a few in sentence 1/);
  });

  it('an edit made after undoing a delete is replayed (the undone delete is not cited at all)', () => {
    const e = fresh();
    dictate(e, 'Aaa grew. Bbb rose. Ccc fell.');
    say(e, 'delete sentence 2');
    say(e, 'undo');
    expect(say(e, 'change fell to slipped in sentence 3').ok).toBe(true);
    e.setMode('scribe');
    expect(texts(e)).toEqual(['Aaa grew.', 'Bbb rose.', 'Ccc slipped.']);
    expect(skippedEdits.get(e.store) ?? []).toEqual([]);
  });

  it('a session that started in an exam mode behaves as before: nothing is skipped, edits replay strictly', () => {
    const e = fresh();
    e.setMode('scribe');
    dictate(e, 'Aaa grew. Bbb rose. Ccc fell.');
    say(e, 'delete sentence 2');
    say(e, 'change fell to slipped in sentence 2');
    expect(texts(e)).toEqual(['Aaa grew.', 'Ccc slipped.']);
    e.setMode('assessment');
    expect(texts(e)).toEqual(['Aaa grew.', 'Ccc slipped.']);
    expect(skippedEdits.get(e.store) ?? []).toEqual([]);
    expect(blockNodes(e.store).every((n) => !e.store.withheld(n.id))).toBe(true);
  });
});

// ------------------------------------------------------------------ property: random practice sessions, then an exam mode
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
const NAMES = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa', 'Lambda', 'Sigma'];
const TAILS = ['rose in 1966 across Punjab.', 'fell down there.', 'stayed the same.', 'grew fast.', 'rose too.', 'was said by many farmers.', 'changed again in the plains.'];

describe('property: after any practice session, switching to scribe loses no sentence the student did not delete and alters none they did not edit', () => {
  it('holds for 250 random sessions of dictations, polish, cuts, held changes and numbered voice edits', { timeout: 30000 }, () => {
    const r = rng(2024);
    const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
    let skippedTotal = 0;
    let exercised = 0;
    for (let round = 0; round < 250; round++) {
      const e = fresh();
      let n = 0;
      const originals = new Map<string, string>();
      const everSeen = new Set<string>();
      const deleted = new Set<string>();
      const edited = new Set<string>();
      const scan = () => {
        for (const u of unitsOf(docOf(e.store))) {
          const k = unitKey(u.s);
          everSeen.add(k);
          if (!originals.has(k)) originals.set(k, u.s.original);
        }
      };
      const around = (t: string) => {
        const before: WDoc = docOf(e.store);
        const res = say(e, t);
        const after: WDoc = docOf(e.store);
        const kb = new Set(unitsOf(before).map((u) => unitKey(u.s)));
        const ka = new Set(unitsOf(after).map((u) => unitKey(u.s)));
        if (res.ok && res.kind !== 'confirm') {
          if (/^delete sentence/.test(t)) for (const k of kb) if (!ka.has(k)) deleted.add(k);
          if (/^(change|restore)/.test(t)) {
            const old = new Map(unitsOf(before).map((u) => [unitKey(u.s), u.s.text]));
            for (const u of unitsOf(after)) if (old.get(unitKey(u.s)) !== u.s.text) edited.add(unitKey(u.s));
          }
        }
        return res;
      };
      const steps = 4 + Math.floor(r() * 9);
      for (let i = 0; i < steps; i++) {
        const k = r();
        const count = unitsOf(docOf(e.store)).filter((u) => u.kind === 'sentence').length;
        if (i === 0 || k < 0.2) {
          const m = 2 + Math.floor(r() * 3);
          const sents = Array.from({ length: m }, () => `${r() < 0.3 ? 'Um, ' : ''}${NAMES[n++ % NAMES.length]}${Math.floor(n / NAMES.length) || ''} ${pick(TAILS)}`);
          dictate(e, `${r() < 0.2 ? 'New paragraph. ' : ''}${sents.join(' ')}`);
          scan();
        } else if (k < 0.3) say(e, 'polish my answer');
        else if (k < 0.45) say(e, `make it a ${8 + Math.floor(r() * 30)}-word exam answer`);
        else if (k < 0.58) say(e, `${pick(['approve', 'approve', 'keep'])} cut ${1 + Math.floor(r() * 4)}`);
        else if (k < 0.64) say(e, `approve change ${1 + Math.floor(r() * 2)}`);
        else if (k < 0.8) around(`change ${pick(['rose', 'fell', 'grew', 'same', 'many', 'most'])} to ${pick(['slipped', 'climbed', 'stayed'])} in sentence ${1 + Math.floor(r() * (count || 1))}`);
        else if (k < 0.92) around(`delete sentence ${1 + Math.floor(r() * (count || 1))}`);
        else around(`restore the original of sentence ${1 + Math.floor(r() * (count || 1))}`);
        scan();
      }
      e.setMode('scribe');
      const exam = new Map(unitsOf(docOf(e.store)).map((u) => [unitKey(u.s), u.s.text]));
      for (const k of everSeen) if (!deleted.has(k)) expect(exam.has(k), `round ${round}: ${k} is missing`).toBe(true);
      for (const [k, t] of exam) if (!edited.has(k)) expect(t, `round ${round}: ${k} was altered`).toBe(originals.get(k));
      expect(blockNodes(e.store).every((nn) => !e.store.withheld(nn.id))).toBe(true);
      skippedTotal += skippedEdits.get(e.store)?.length ?? 0;
      if (deleted.size || edited.size) exercised++;
    }
    expect(exercised).toBeGreaterThan(100);
    expect(skippedTotal).toBeGreaterThan(0); // the generator really produces drift
  });
});

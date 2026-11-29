import { addDictation, answerWords, applyEdit, parseDocCommand, repair, tokenize } from './writingParse';
import { WDoc, unitsOf, Block } from './writingTypes';

const compile = (text: string, base: WDoc = { blocks: [] }, seq = 1) => addDictation(base, text, seq);
const sentences = (doc: WDoc) => unitsOf(doc).map((u) => u.s);
const fix = (text: string) => {
  const d = compile(text).doc;
  const s = sentences(d);
  expect(s).toHaveLength(1);
  return s[0];
};

// ------------------------------------------------------------------ self-correction: golden set
const GOLDEN: [string, string, string][] = [
  ['date for date', 'It began in the 1970s, no wait, in the late 1960s, and it spread.', 'It began in the late 1960s, and it spread.'],
  ['no punctuation at all', 'It began in the 1970s no wait in the late 1960s and it spread.', 'It began in the late 1960s and it spread.'],
  ['the blueprint wording', 'Adoption grew in the 1970s, no wait, starting in the late 1960s.', 'Adoption grew starting in the late 1960s.'],
  ['bare date', 'Yields rose in 1968, no sorry, 1969.', 'Yields rose in 1969.'],
  ['date without the preposition repeated', 'It began in the 1970s, no wait, the late 1960s.', 'It began in the late 1960s.'],
  ['quantity with the same qualifier', 'Output reached about 40 percent, no wait, about 60 percent of the land.', 'Output reached about 60 percent of the land.'],
  ['quantity with a preposition', 'Wheat rose by 20 percent, scratch that, by 30 percent.', 'Wheat rose by 30 percent.'],
  ['spoken numbers', 'Farmers grew forty percent, no wait, sixty percent more.', 'Farmers grew sixty percent more.'],
  ['same preposition, short phrase', 'The seeds came from Mexico, no wait, from the Philippines.', 'The seeds came from the Philippines.'],
  ['"I mean" with a comma', 'Prices rose in 1970, I mean 1971.', 'Prices rose in 1971.'],
  ['"correction" with a comma', 'Prices rose in 1970, correction, 1971.', 'Prices rose in 1971.'],
  ['two corrections in a row', 'It started in 1960, no wait, 1962, no wait, 1964.', 'It started in 1964.'],
  ['uppercase after "No wait"', 'It began in the 1970s, No wait, in the late 1960s.', 'It began in the late 1960s.'],
  ['decade words', 'Wheat spread in the seventies, no wait, in the sixties.', 'Wheat spread in the sixties.'],
];
describe('self-correction: the golden set', () => {
  it.each(GOLDEN)('%s', (_name, said, want) => {
    const s = fix(said);
    expect(s.text).toBe(want);
    expect(s.amber).toBeUndefined();
    expect(s.struck?.length).toBeGreaterThanOrEqual(1);
  });

  it('keeps the struck words and the marker with Layer A spans', () => {
    const said = 'It began in the 1970s, no wait, in the late 1960s, and it spread.';
    const s = fix(said);
    const k = s.struck![0];
    expect(said.slice(k.span[0], k.span[1])).toBe('in the 1970s,');
    expect(k.text).toBe('in the 1970s');
    expect(said.slice(k.markerSpan[0], k.markerSpan[1])).toBe('no wait,');
    expect(k.marker).toBe('no wait');
    expect(s.original).toBe(s.text); // the repaired words are what "restore the original" returns to
  });

  it('records both corrections of a chain', () => {
    expect(fix('It started in 1960, no wait, 1962, no wait, 1964.').struck!.map((k) => k.text)).toEqual(['1960', '1962']);
  });

  it('does not touch a sentence without a marker', () => {
    const s = fix('It began in the late 1960s, and it spread.');
    expect(s.struck).toBeUndefined();
    expect(s.amber).toBeUndefined();
  });
});

// ------------------------------------------------------------------ false positives: silently deleting words is the worst failure
const KEEP: [string, string][] = [
  ['ordinary prose "no wait"', 'There was no wait for seeds.'],
  ['"no wait" after "with"', 'Farmers with no wait in Punjab gained.'],
  ['"no wait" after "had"', 'The queue had no wait in Punjab in 1970.'],
  ['"no wait" then a different noun phrase', 'In the 1970s, no wait times were reported.'],
  ['marker at the start of a sentence', 'No wait, in the late 1960s.'],
  ['marker at the end', 'It began in the 1970s, no wait.'],
  ['"scratch that" alone', 'Scratch that.'],
  ['a date replaced by a place', 'Yields rose in Punjab, no wait, in 1969.'],
  ['a place replaced by a date', 'Yields rose in 1969, no wait, in Punjab.'],
  ['preposition occurs twice: ambiguous anchor', 'The scheme reached villages in Punjab in 1966, no wait in Haryana.'],
  ['a long clause before the marker', 'The seeds came from Mexico and were planted, no wait, from the Philippines.'],
  ['different prepositions for a date', 'It began in the 1970s, no wait, by 1969.'],
  ['quantity with different qualifiers', 'Output reached about 40 percent, no wait, 60 percent.'],
  ['unit missing on one side', 'It reached 40 percent, no wait, sixty.'],
  ['"no wait" after an article', 'There is a no wait policy.'],
  ['a different noun for a number', 'Five farmers, no wait, six villages.'],
];
describe('self-correction: false positives keep every word, amber', () => {
  it.each(KEEP)('%s', (_n, said) => {
    const d = compile(said).doc;
    const s = sentences(d);
    // every dictated word survives, in order, whatever else happens
    expect(s.map((x) => x.text).join(' ')).toBe(said);
    expect(s.some((x) => x.amber)).toBe(true);
    expect(s.every((x) => !x.struck)).toBe(true);
  });

  it.each([
    ['"I mean" as ordinary prose', 'By this I mean that farmers gained.'],
    ['"correction" as a noun', 'The correction was minor.'],
    ['"mean" in "I mean to say"', 'I mean to finish the answer.'],
    ['first without a comma', 'First introduced in Punjab, the seeds spread.'],
    ['the first seeds', 'The first wheat seeds arrived in 1966.'],
  ])('%s is plain prose: unchanged and not even flagged', (_n, said) => {
    const d = compile(said).doc;
    expect(d.blocks).toHaveLength(1);
    expect(d.blocks[0].kind).toBe('paragraph');
    const s = sentences(d);
    expect(s.map((x) => x.text).join(' ')).toBe(said);
    expect(s.every((x) => !x.amber && !x.struck)).toBe(true);
  });

  it('a correction in one sentence never touches the sentence before it', () => {
    const d = compile('The programme began in Punjab in 1966. No wait, in Haryana.').doc;
    expect(sentences(d).map((x) => x.text)).toEqual(['The programme began in Punjab in 1966.', 'No wait, in Haryana.']);
    expect(sentences(d)[1].amber).toBeTruthy();
  });

  it('repair() on its own: unresolved means the tokens come back untouched', () => {
    const toks = tokenize('There was no wait for seeds.');
    const r = repair(toks);
    expect(r.toks).toEqual(toks);
    expect(r.amber).toMatch(/not applied/);
  });
});

// ------------------------------------------------------------------ structure
describe('structure comes only from the student’s words', () => {
  it('headings: "heading:" and "new heading"', () => {
    const d = compile('Heading: Causes. Seeds spread. New heading effects. Yields rose.').doc;
    expect(d.blocks.map((b) => b.kind)).toEqual(['heading', 'paragraph', 'heading', 'paragraph']);
    const h = d.blocks.filter((b): b is Extract<Block, { kind: 'heading' }> => b.kind === 'heading');
    expect(h.map((b) => b.s.text)).toEqual(['Causes', 'effects']);
    expect(h.map((b) => b.lead)).toEqual(['heading:', 'new heading']);
    expect(h[0].s.cls).toBe('T1');
  });

  it('never invents a heading, and "heading" in prose is just a word', () => {
    const d = compile('Heading south, the seeds travelled. The yields rose. Headings are useful.').doc;
    expect(d.blocks.map((b) => b.kind)).toEqual(['paragraph']);
  });

  it('a heading announced with no words is kept amber, not invented', () => {
    const d = compile('Heading: .').doc;
    expect(d.blocks[0].kind).toBe('heading');
    expect(sentences(d)[0].amber).toBeTruthy();
  });

  it('"new paragraph" starts a paragraph; plain text continues the open one', () => {
    const d = compile('One two. Three four. New paragraph. Five six.').doc;
    expect(d.blocks.map((b) => b.kind)).toEqual(['paragraph', 'paragraph']);
    const more = compile('Seven eight.', d, 2).doc;
    expect(more.blocks).toHaveLength(2); // continues paragraph 2
    expect((more.blocks[1] as Extract<Block, { kind: 'paragraph' }>).sentences).toHaveLength(2);
  });

  it('a list from enumerators after a lead-in; first becomes 1.', () => {
    const d = compile('There were three effects. First, yields rose. Second, prices fell. Third, debts grew.').doc;
    expect(d.blocks).toHaveLength(1);
    const l = d.blocks[0];
    expect(l.kind).toBe('list');
    if (l.kind !== 'list') return;
    expect(l.lead.text).toBe('There were three effects.');
    expect(l.items.map((i) => [i.n, i.text, i.cls, i.enumerator])).toEqual([
      [1, 'Yields rose.', 'T1', 'First,'],
      [2, 'Prices fell.', 'T1', 'Second,'],
      [3, 'Debts grew.', 'T1', 'Third,'],
    ]);
  });

  it('a lead-in in the middle of a paragraph splits it; later sentences start a new paragraph', () => {
    const d = compile('Seeds spread. There were two reasons. First, water. Second, credit. Then yields rose.').doc;
    expect(d.blocks.map((b) => b.kind)).toEqual(['paragraph', 'list', 'paragraph']);
  });

  it('a list continues in a later dictation', () => {
    const a = compile('There were three effects. First, yields rose. Second, prices fell.').doc;
    const b = compile('Third, debts grew.', a, 2).doc;
    expect((b.blocks[0] as Extract<Block, { kind: 'list' }>).items.map((i) => i.n)).toEqual([1, 2, 3]);
  });

  it.each([
    ['no lead-in', 'The weather was dry. First, yields rose. Second, prices fell.'],
    ['one item only', 'There were two effects. First, yields rose. Then prices fell.'],
    ['out of order', 'There were two effects. First, yields rose. Third, prices fell.'],
    ['"first" with no comma', 'There were two effects. First yields rose. Second prices fell.'],
    ['"first" in prose', 'The first wheat seeds arrived. First introduced in Punjab, they spread.'],
    ['lead-in is not a lead-in', 'The farmers sat down. First, yields rose. Second, prices fell.'],
  ])('is not a list: %s', (_n, said) => {
    const d = compile(said).doc;
    expect(d.blocks.every((b) => b.kind !== 'list')).toBe(true);
    // and every word is still there
    expect(answerWords(d).join(' ')).toBe(said.split(/\s+/).join(' '));
  });

  it('abbreviations and initials do not end a sentence', () => {
    const s = sentences(compile('Scientists such as M. S. Swaminathan helped, e.g. with seeds. Dr. Singh agreed.').doc).map((x) => x.text);
    expect(s).toEqual(['Scientists such as M. S. Swaminathan helped, e.g. with seeds.', 'Dr. Singh agreed.']);
  });

  it('stable sentence ids and spans', () => {
    const text = 'One two. Three four.';
    const d = compile(text, { blocks: [] }, 7).doc;
    const s = sentences(d);
    expect(s.map((x) => x.id)).toEqual(['s1', 's2']);
    expect(s.map((x) => text.slice(x.span[0], x.span[1]))).toEqual(['One two.', 'Three four.']);
    expect(s.every((x) => x.seq === 7)).toBe(true);
    const d2 = compile('Five six.', d, 8).doc;
    expect(sentences(d2).map((x) => x.id)).toEqual(['s1', 's2', 's3']);
  });
});

// ------------------------------------------------------------------ the words guarantee
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
const VOCAB = ['farmers', 'wheat', 'rice', 'seeds', 'water', 'credit', 'yields', 'rose', 'fell', 'in', 'Punjab', 'many', 'the', 'and', 'of', 'new', 'older', 'markets', 'prices', 'grew', 'because', 'help', 'was', 'were'];

describe('property: apart from registered structure words, the output words are the dictated words in order', () => {
  it('holds for 300 random dictations (headings, new paragraphs, lists, plain sentences)', () => {
    const r = rng(12345);
    const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
    for (let round = 0; round < 300; round++) {
      const said: string[] = [];
      const expected: string[] = [];
      const words = (n: number) => Array.from({ length: n }, () => pick(VOCAB));
      const plain = () => {
        const w = words(2 + Math.floor(r() * 6));
        said.push(`${w.join(' ')}.`);
        expected.push(...w);
      };
      const n = 1 + Math.floor(r() * 6);
      for (let i = 0; i < n; i++) {
        const k = r();
        if (k < 0.15) {
          const w = words(1 + Math.floor(r() * 3));
          said.push(`Heading: ${w.join(' ')}.`);
          expected.push(...w);
        } else if (k < 0.3) said.push('New paragraph.');
        else if (k < 0.45) {
          const lead = words(2 + Math.floor(r() * 3));
          const items = [words(2), words(3), words(2)].slice(0, 2 + Math.floor(r() * 2));
          said.push(`There were ${items.length} effects ${lead.join(' ')}.`);
          expected.push('There', 'were', String(items.length), 'effects', ...lead);
          items.forEach((it, j) => {
            said.push(`${['First', 'Second', 'Third'][j]}, ${it.join(' ')}.`);
            expected.push(...it); // the enumerator word becomes 1. 2. 3.
          });
        } else plain();
      }
      const doc = compile(said.join(' ')).doc;
      const norm = (xs: string[]) => xs.map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
      expect(norm(answerWords(doc))).toEqual(norm(expected));
    }
  });

  it('holds across self-corrections once the struck words and the marker are accounted for', () => {
    const d = compile('Heading: Start. It began in the 1970s, no wait, in the late 1960s, and it spread. There was no wait for seeds.').doc;
    const out = answerWords(d).join(' ');
    expect(out).toBe('Start It began in the late 1960s, and it spread. There was no wait for seeds.');
    const struck = sentences(d).flatMap((s) => s.struck ?? []);
    expect(struck.map((k) => k.text)).toEqual(['in the 1970s']);
  });
});

// ------------------------------------------------------------------ voice edits
describe('voice edit parsing and application', () => {
  const doc = compile('The farmers grew wheat. The farmers sold wheat. Prices rose.').doc;
  it('parses the forms', () => {
    expect(parseDocCommand('change wheat to rice in sentence 1')).toEqual({ k: 'change', x: 'wheat', y: 'rice', scope: { unit: 'sentence', from: 1, to: undefined } });
    expect(parseDocCommand('in paragraph 1, change prices to costs')?.k).toBe('change');
    expect(parseDocCommand('delete sentences 2 to 3')).toEqual({ k: 'delete', scope: { unit: 'sentence', from: 2, to: 3 } });
    expect(parseDocCommand('restore the original of sentence two')).toEqual({ k: 'restore', scope: { unit: 'sentence', from: 2, to: undefined } });
    expect(parseDocCommand('change the denominator to x plus one')).toBeUndefined();
    expect(parseDocCommand('delete everything')).toBeUndefined();
  });
  it('an unambiguous change', () => {
    const r = applyEdit(doc, { k: 'change', x: 'wheat', y: 'rice', scope: { unit: 'sentence', from: 1 } }, 5);
    if ('refuse' in r) throw new Error(r.refuse);
    expect(sentences(r.doc)[0].text).toBe('The farmers grew rice.');
    expect(sentences(r.doc)[0].edits).toEqual([{ seq: 5, from: 'wheat', to: 'rice' }]);
    expect(sentences(r.doc)[1].text).toBe('The farmers sold wheat.');
  });
  it('X twice in the scope is ambiguous: it asks and changes nothing', () => {
    const r = applyEdit(doc, { k: 'change', x: 'farmers', y: 'growers', scope: { unit: 'paragraph', from: 1 } }, 5);
    expect('refuse' in r && r.code).toBe('ambiguous_reference');
    expect('refuse' in r && r.refuse).toMatch(/appears 2 times.*sentence 1 and in sentence 2.*Nothing was changed/);
  });
  it('X twice in the same sentence also asks', () => {
    const d = compile('Wheat and more wheat grew.').doc;
    const r = applyEdit(d, { k: 'change', x: 'wheat', y: 'rice' }, 5);
    expect('refuse' in r && r.refuse).toMatch(/appears 2 times in sentence 1/);
  });
  it('undefined targets are errors', () => {
    expect('refuse' in applyEdit(doc, { k: 'change', x: 'wheat', y: 'rice', scope: { unit: 'sentence', from: 9 } }, 5)).toBe(true);
    expect('refuse' in applyEdit(doc, { k: 'change', x: 'barley', y: 'rice' }, 5)).toBe(true);
    expect('refuse' in applyEdit(doc, { k: 'delete', scope: { unit: 'heading', from: 1 } }, 5)).toBe(true);
    expect('refuse' in applyEdit(doc, { k: 'delete', scope: { unit: 'list', from: 1 } }, 5)).toBe(true);
  });
  it('a capital at the start of the sentence is kept', () => {
    const r2 = applyEdit(compile('Many grew.').doc, { k: 'change', x: 'many', y: 'most' }, 5);
    if ('refuse' in r2) throw new Error('x');
    expect(sentences(r2.doc)[0].text).toBe('Most grew.');
  });
  it('delete renumbers list items and keeps the lead-in', () => {
    const d = compile('There were three effects. First, a b. Second, c d. Third, e f.').doc;
    const r = applyEdit(d, { k: 'delete', scope: { unit: 'item', from: 2 } }, 5);
    if ('refuse' in r) throw new Error(r.refuse);
    const l = r.doc.blocks[0] as Extract<Block, { kind: 'list' }>;
    expect(l.items.map((i) => [i.n, i.text])).toEqual([[1, 'A b.'], [2, 'E f.']]);
    expect(l.lead.text).toBe('There were three effects.');
    const lead = applyEdit(d, { k: 'delete', scope: { unit: 'sentence', from: 1 } }, 5);
    expect('refuse' in lead).toBe(true); // the lead-in is deleted only with its list
  });
});

// ------------------------------------------------------------------ regression: a correction never reaches into a quotation or a bracket
describe('self-correction and quotation marks / brackets', () => {
  const kept = (said: string) => {
    const s = sentences(compile(said).doc);
    expect(s.map((x) => x.text).join(' ')).toBe(said); // every character survives, quotes included
    expect(s.some((x) => x.amber)).toBe(true);
    expect(s.every((x) => !x.struck)).toBe(true);
  };
  it.each([
    ['straight double quotes, marker inside', 'The government said "in 1970, no wait, in 1971".'],
    ['curly double quotes', 'The government said “in 1970, no wait, in 1971”.'],
    ['single quotes', "The government said 'in 1970, no wait, in 1971'."],
    ['curly single quotes', 'The government said ‘in 1970, no wait, in 1971’.'],
    ['guillemets', 'The government said «in 1970, no wait, in 1971».'],
    ['German low quotes', 'The government said „in 1970, no wait, in 1971“.'],
    ['round brackets', 'The scheme began (in 1970, no wait, in 1971) in Punjab.'],
    ['square brackets', 'The scheme began [in 1970, no wait, in 1971] in Punjab.'],
    ['curly brackets', 'The scheme began {in 1970, no wait, in 1971} in Punjab.'],
    ['the struck span would contain a quote', 'He said it began "in 1970", no wait, in 1971.'],
    ['the struck span would contain a bracket', 'It began (in 1970), no wait, in 1971.'],
    ['a quote opens before the marker, closes after', 'She called it "a failure in 1970, no wait, in 1971 at best".'],
    ['quote around the marker', 'It began in 1970, "no wait", in 1971.'],
  ])('%s: every word and mark kept, amber', (_n, said) => kept(said));

  it('quotes elsewhere in the sentence do not stop an ordinary correction', () => {
    expect(fix('The paper called it "historic", and it began in 1970, no wait, in 1971.').text).toBe('The paper called it "historic", and it began in 1971.');
    expect(fix("Borlaug's seeds came in 1970, no wait, in 1971.").text).toBe("Borlaug's seeds came in 1971.");
  });
});

import { claimDelta, claimDiff, diffSpeech } from './writingClaims';

type Row = [string, string, 'T2' | 'T3', string?];

// Each pair is checked in BOTH directions. The claim diff takes (before, after) and nothing else.
const SAFE: Row[] = [
  ['Um, the farmers adopted seeds.', 'The farmers adopted seeds.', 'T2'],
  ['The farmers uh adopted seeds.', 'The farmers adopted seeds.', 'T2'],
  ['Hmm, yields rose.', 'Yields rose.', 'T2'],
  ['The the farmers adopted seeds.', 'The farmers adopted seeds.', 'T2'],
  ['Yields of of wheat rose.', 'Yields of wheat rose.', 'T2'],
  ['A overall view helps.', 'An overall view helps.', 'T2'],
  ['He saw an cow.', 'He saw a cow.', 'T2'],
  ['They recieved loans.', 'They received loans.', 'T2'],
  ['They seperate the grain.', 'They separate the grain.', 'T2'],
  ['The fertiliser helped.', 'The fertilizer helped.', 'T2'],
  ['Farmers adopted seeds', 'Farmers adopted seeds.', 'T2'],
  ['However the yields rose.', 'However, the yields rose.', 'T2'],
  ['farmers adopted seeds.', 'Farmers adopted seeds.', 'T2'],
  ['Um, farmers uh adopted the the seeds', 'Farmers adopted the seeds.', 'T2'],
];
const UNSAFE: Row[] = [
  ['Many farmers gained.', 'Most farmers gained.', 'T3', "'Many' became 'Most': a stronger quantity claim."],
  ['Some farmers gained.', 'All farmers gained.', 'T3', 'quantity'],
  ['Few farmers gained.', 'A few farmers gained.', 'T3', 'mean different things'],
  ['Little water was used.', 'A little water was used.', 'T3', 'mean different things'],
  ['Farmers gained half.', 'Farmers gained most.', 'T3', 'quantity'],
  ['Almost all farmers gained.', 'All farmers gained.', 'T3', 'hedge'],
  ['Yields may rise.', 'Yields will rise.', 'T3', 'certainty'],
  ['Yields probably rose.', 'Yields rose.', 'T3', 'hedge'],
  ['Yields rose.', 'Yields did not rise.', 'T3', 'negation'],
  ['Farmers adopted seeds.', 'Farmers never adopted seeds.', 'T3', 'negation'],
  ['Yields rose in the 1970s.', 'Yields rose in the 1960s.', 'T3', 'number'],
  ['Output rose by 20 percent.', 'Output rose by 30 percent.', 'T3', 'number'],
  ['Farmers adopted seeds in 1966.', 'Farmers adopted seeds in 1996.', 'T3', 'number'],
  ['Wheat output was higher than rice output.', 'Wheat output was lower than rice output.', 'T3', 'comparison'],
  ['Yields rose because of seeds.', 'Yields rose despite seeds.', 'T3', 'causal'],
  ['The seeds caused the rise.', 'The seeds led to the rise.', 'T3', 'causal'],
  ['Wheat spread to Punjab.', 'Wheat spread to Haryana.', 'T3', 'name'],
  ['The farmers adopted the seeds.', 'The seeds adopted the farmers.', 'T3', 'different order'],
  ['Farmers adopted seeds.', 'Farmers adopt seeds.', 'T3', 'tense'],
  ['Rice is grown.', 'Rice was grown.', 'T3', 'tense'],
  ['There is many farmers.', 'There was many farmers.', 'T3', 'tense'],
  ['Farmers had had seeds.', 'Farmers had seeds.', 'T3', 'unlisted'],
  ['He said that that was true.', 'He said that was true.', 'T3', 'unlisted'],
  ['The seeds were very good.', 'The seeds were good.', 'T3', 'unlisted'],
  ['It was like a disaster.', 'It was a disaster.', 'T3', 'unlisted'],
  ['It was kind of a disaster.', 'It was a disaster.', 'T3', 'unlisted'],
  ['Farmers adopted new seeds.', 'Farmers adopted seeds.', 'T3', 'unlisted'],
  ['Farmers adopted seeds and credit.', 'Farmers adopted seeds or credit.', 'T3', 'unlisted'],
  ['Farmers who used seeds, benefited.', 'Farmers, who used seeds, benefited.', 'T3', 'punctuation'],
  ['Farmers adopted seeds.', 'Farmers adopted seeds?', 'T3', 'punctuation'],
  ['Farmers adopted seeds.', 'Farmers adopted seeds!', 'T3', 'punctuation'],
  ['US farmers gained.', 'us farmers gained.', 'T3', 'capital letter'],
  ['Um, many farmers gained.', 'Most farmers gained.', 'T3', 'quantity'],
  ['Farmers adopted the seeds.', 'Farmers adopted those seeds.', 'T3', 'unlisted'],
  ['The government gave loans.', 'The government gave grants.', 'T3', 'unlisted'],
  ['Farmers, however, gained.', 'Farmers gained.', 'T3', 'unlisted'],
];

describe('claim diff: the mutation table, both directions', () => {
  it('has at least 40 pairs', () => {
    expect(SAFE.length + UNSAFE.length).toBeGreaterThanOrEqual(40);
  });
  it.each(SAFE)('meaning-preserving: %s <-> %s', (a, b, cls) => {
    expect(claimDiff(a, b).cls).toBe(cls);
    expect(claimDiff(b, a).cls).toBe(cls);
    expect(claimDiff(a, b).changes).toEqual([]);
    expect(claimDiff(a, b).safe.length).toBeGreaterThan(0);
  });
  it.each(UNSAFE)('changes a claim: %s <-> %s', (a, b, cls, why) => {
    for (const [x, y] of [[a, b], [b, a]]) {
      const d = claimDiff(x, y);
      expect(d.cls).toBe(cls);
      expect(d.changes.length).toBeGreaterThan(0);
      expect(d.reasons.every((r) => r.length > 10)).toBe(true);
    }
    if (why) expect([claimDiff(a, b).reasons.join(' '), claimDiff(a, b).changes.map((c) => c.kind).join(' ')].join(' ').toLowerCase()).toContain(why.toLowerCase());
  });

  it('names both wordings, for the example in the blueprint', () => {
    const d = claimDiff('Many farmers gained.', 'Most farmers gained.');
    expect(d.reasons).toEqual(["'Many' became 'Most': a stronger quantity claim."]);
    const e = claimDiff('many farmers gained', 'most farmers gained');
    expect(e.reasons).toEqual(["'many' became 'most': a stronger quantity claim."]);
    expect(claimDiff('most farmers gained', 'many farmers gained').reasons).toEqual(["'most' became 'many': a weaker quantity claim."]);
  });

  it('the blueprint example: monotonic strengthened into proportional is not on the list, so it is T3', () => {
    const d = claimDiff('Mass is constant, so acceleration increases when force increases.', 'Acceleration is proportional to force.');
    expect(d.cls).toBe('T3');
  });

  it('identical text is "same"', () => {
    expect(claimDiff('Yields rose.', 'Yields rose.').cls).toBe('same');
  });

  it('one unsafe edit among safe ones makes the whole sentence T3 and still reports the safe ones', () => {
    const d = claimDiff('Um, many farmers recieved loans.', 'Most farmers received loans.');
    expect(d.cls).toBe('T3');
    expect(d.changes).toHaveLength(1);
    expect(d.safe.join(' ')).toMatch(/spelling/);
  });

  it('is independent of how the change was made: only the two strings matter', () => {
    // a rule that "fixes a typo" but really rewrites a number is judged on the words alone
    expect(claimDiff('They recieved 20 loans.', 'They received 30 loans.').cls).toBe('T3');
    expect(claimDiff('They recieved 20 loans.', 'They received 20 loans.').cls).toBe('T2');
  });

  it('fails closed on anything it has no entry for', () => {
    for (const [a, b] of [['Seeds help.', 'Seeds assist.'], ['Seeds help us.', 'Seeds help them.'], ['It rained.', 'It poured.'], ['A farmer.', 'The farmer.']]) {
      expect(claimDiff(a, b).cls).toBe('T3');
    }
  });

  it('claim counts over a document', () => {
    const d = claimDelta({ s1: 'Many farmers gained.', s2: 'Yields rose.', s3: 'Gone.' }, { s1: 'Most farmers gained.', s2: 'Yields rose.', s4: 'New.' });
    expect(d).toMatchObject({ added: 1, dropped: 1, changed: 1 });
    expect(claimDelta({ s1: 'Um, yields rose.' }, { s1: 'Yields rose.' })).toMatchObject({ added: 0, dropped: 0, changed: 0 });
  });

  it('a diff you can read aloud', () => {
    expect(diffSpeech(claimDiff('Um, yields recieved help.', 'Yields received help.'))).toMatch(/removed “Um ,”.*“recieved” changed to “received”/);
  });
});

// ------------------------------------------------------------------ regression: agreement is a change of number unless it is clearly safe
describe('claim diff: agreement edits (is/are, was/were, has/have, does/do)', () => {
  const T = (a: string, b: string, cls: 'T2' | 'T3') => expect(claimDiff(a, b).cls).toBe(cls);
  it('towards disagreement is T3', () => {
    T('The farmers were poor.', 'The farmers was poor.', 'T3');
    T('They were poor.', 'They was poor.', 'T3');
    T('He has gone.', 'He have gone.', 'T3');
    T('Yields are rising.', 'Yields is rising.', 'T3');
    T('They do help.', 'They does help.', 'T3');
    expect(claimDiff('The farmers were poor.', 'The farmers was poor.').reasons[0]).toMatch(/'were' became 'was'.*number/);
  });
  it('towards agreement with a clear subject is T2', () => {
    T('They was poor.', 'They were poor.', 'T2');
    T('We was late.', 'We were late.', 'T2');
    T('You was right.', 'You were right.', 'T2');
    T('The farmers was poor.', 'The farmers were poor.', 'T2');
    T('Yields is rising.', 'Yields are rising.', 'T2');
    T('He have gone.', 'He has gone.', 'T2');
    T('It do help.', 'It does help.', 'T2');
    T('There is many farmers.', 'There are many farmers.', 'T2');
    T('There was several problems.', 'There were several problems.', 'T2');
  });
  it('an unknown or invariant noun, an unclear subject, a subjunctive: T3 in both directions', () => {
    for (const [a, b] of [
      ['The sheep was sold.', 'The sheep were sold.'],
      ['The data was clear.', 'The data were clear.'],
      ['The series was long.', 'The series were long.'],
      ['The farmer is poor.', 'The farmer are poor.'],
      ['The number of farmers was high.', 'The number of farmers were high.'],
      ['Farmers in Punjab is rich.', 'Farmers in Punjab are rich.'],
      ['Wheat and rice is grown.', 'Wheat and rice are grown.'],
      ['Each of the farmers is paid.', 'Each of the farmers are paid.'],
      ['If it was cheaper, they bought it.', 'If it were cheaper, they bought it.'],
      ['I wish he was here.', 'I wish he were here.'],
      ['There is some water.', 'There are some water.'],
    ]) {
      T(a, b, 'T3');
      T(b, a, 'T3');
    }
  });
});

// ------------------------------------------------------------------ regression: a capital letter can be a name
describe('claim diff: capital letters', () => {
  const T = (a: string, b: string, cls: 'T2' | 'T3') => {
    expect(claimDiff(a, b).cls).toBe(cls);
    expect(claimDiff(b, a).cls).toBe(cls);
  };
  it('losing or gaining a capital inside a sentence is T3', () => {
    T('The Union gained.', 'The union gained.', 'T3');
    T('Farmers in Punjab gained.', 'Farmers in punjab gained.', 'T3');
    T('The Green Revolution began.', 'The green revolution began.', 'T3');
    T('US farmers gained.', 'us farmers gained.', 'T3');
    T('The Reserve Bank lent.', 'The reserve bank lent.', 'T3');
    expect(claimDiff('The Union gained.', 'The union gained.').reasons[0]).toMatch(/'Union' became 'union'.*name/);
  });
  it('the first letter of the sentence, and a bare i, are T2', () => {
    T('farmers gained.', 'Farmers gained.', 'T2');
    T('um, farmers gained.', 'Farmers gained.', 'T2');
    T('Um, farmers gained.', 'farmers gained.', 'T2');
    T('Then i left.', 'Then I left.', 'T2');
    // not the whole word: "union" -> "UNION" is more than a first letter
    T('Union gained.', 'UNION gained.', 'T3');
  });
});

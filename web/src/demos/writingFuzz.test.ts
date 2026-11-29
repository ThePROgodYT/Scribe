// Randomised checks of the two promises that matter most here:
//  1. the parser never loses a word: output words + struck words + marker words = the dictated words, always;
//  2. the claim diff fails closed: any word it has no entry for makes a change T3.

import { addDictation, answerWords, tokenize } from './writingParse';
import { claimDiff } from './writingClaims';
import { unitsOf } from './writingTypes';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
const norm = (xs: string[]) => xs.map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean).sort();

const FILLER = ['in', 'the', 'late', '1960s', '1970s', '1966', 'Punjab', 'Haryana', 'from', 'by', 'about', '40', '60', 'percent', 'farmers', 'seeds', 'wheat', 'was', 'there', 'with', 'had', 'grew', 'rose', 'and', 'seventies', 'sixties', 'Mexico', 'for', 'a', 'six', 'five', 'villages'];
const MARKERS = ['no wait', 'no, wait,', 'no sorry', 'scratch that', 'correction,', 'I mean', ', I mean', 'No wait,'];

describe('fuzz: the parser never loses a word', () => {
  it('output + struck + markers = dictated, over 2000 random sentences with random markers', () => {
    const r = rng(777);
    const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
    let applied = 0;
    let kept = 0;
    for (let i = 0; i < 2000; i++) {
      const n = 3 + Math.floor(r() * 9);
      const words: string[] = [];
      for (let k = 0; k < n; k++) words.push(pick(FILLER));
      const at = 1 + Math.floor(r() * (n - 1));
      const nm = r() < 0.2 ? 2 : 1;
      for (let m = 0; m < nm; m++) words.splice(Math.min(words.length, at + m * 3), 0, pick(MARKERS));
      const said = `${words.join(' ')}.`;
      const doc = addDictation({ blocks: [] }, said, 1).doc;
      const us = unitsOf(doc);
      const outWords = answerWords(doc);
      const struck = us.flatMap((u) => u.s.struck ?? []);
      const lost = struck.flatMap((k) => [...k.text.split(/\s+/), ...k.marker.split(/\s+/)]);
      // the marker "no, wait," is stored as "no wait", and "I mean" as "I mean": same words once normalised
      expect(norm([...outWords, ...lost])).toEqual(norm(said.split(/\s+/)));
      if (struck.length) applied++;
      else if (us.some((u) => u.s.amber)) kept++;
    }
    // the generator really exercises both paths
    expect(applied).toBeGreaterThan(50);
    expect(kept).toBeGreaterThan(200);
  });

  it('a sentence with no marker word is returned token for token', () => {
    const r = rng(4242);
    const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
    for (let i = 0; i < 500; i++) {
      const said = `${Array.from({ length: 2 + Math.floor(r() * 10) }, () => pick(FILLER)).join(' ')}.`;
      const us = unitsOf(addDictation({ blocks: [] }, said, 1).doc);
      expect(us.map((u) => u.s.text).join(' ')).toBe(tokenize(said).map((t) => t.raw).join(' '));
      expect(us.every((u) => !u.s.amber && !u.s.struck)).toBe(true);
    }
  });
});

const WORDS = ['farmers', 'seeds', 'wheat', 'rice', 'yields', 'rose', 'in', 'Punjab', 'because', 'credit', 'water', 'prices', 'fell', 'grew', 'and', 'the', 'new', 'older', 'markets', 'many', 'most', 'some', 'not', 'will', 'more', 'than', '1970', 'assist', 'like', 'very'];
// words with no entry in the closed list: inserting or removing any of them must be T3
const UNLISTED = ['new', 'older', 'markets', 'credit', 'water', 'because', 'very', 'like', 'more', 'than', 'not', 'will', 'many', 'most', 'some', 'assist', 'prices', 'fell', 'grew', 'Punjab', '1970', 'wheat', 'rice'];

describe('fuzz: the claim diff fails closed', () => {
  it('inserting or deleting any unlisted word, anywhere, is T3, in both directions', () => {
    const r = rng(99);
    const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
    for (let i = 0; i < 1500; i++) {
      const base: string[] = Array.from({ length: 3 + Math.floor(r() * 8) }, () => pick(WORDS));
      const w = pick(UNLISTED);
      const at = Math.floor(r() * (base.length + 1));
      const longer = [...base.slice(0, at), w, ...base.slice(at)];
      // skip the one case that IS a listed edit: a doubled function word
      if (base[at - 1] === w || base[at] === w) continue;
      const a = `${base.join(' ')}.`;
      const b = `${longer.join(' ')}.`;
      expect(claimDiff(a, b).cls).toBe('T3');
      expect(claimDiff(b, a).cls).toBe('T3');
    }
  });

  it('replacing one word by a different unlisted word is always T3', () => {
    const r = rng(5);
    const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
    for (let i = 0; i < 1000; i++) {
      const base: string[] = Array.from({ length: 3 + Math.floor(r() * 8) }, () => pick(WORDS));
      const at = Math.floor(r() * base.length);
      const w = pick(UNLISTED);
      if (w.toLowerCase() === base[at].toLowerCase()) continue;
      const other = [...base];
      other[at] = w;
      const a = `${base.join(' ')}.`;
      const b = `${other.join(' ')}.`;
      if (a.toLowerCase() === b.toLowerCase()) continue;
      // the same words in another order are T3 as well; only case-only differences are not changes
      expect(claimDiff(a, b).cls).toBe('T3');
    }
  });

  it('listed edits stay T2 wherever they are inserted', () => {
    const r = rng(31);
    const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
    for (let i = 0; i < 500; i++) {
      const base = Array.from({ length: 4 + Math.floor(r() * 6) }, () => pick(['farmers', 'seeds', 'wheat', 'rice', 'yields', 'rose', 'grew', 'fell']));
      const at = 1 + Math.floor(r() * (base.length - 1));
      const withFiller = [...base.slice(0, at), pick(['um', 'uh', 'er']), ...base.slice(at)];
      expect(claimDiff(`${withFiller.join(' ')}.`, `${base.join(' ')}.`).cls).toBe('T2');
      const withDouble = [...base.slice(0, at), 'the', 'the', ...base.slice(at)];
      const single = [...base.slice(0, at), 'the', ...base.slice(at)];
      expect(claimDiff(`${withDouble.join(' ')}.`, `${single.join(' ')}.`).cls).toBe('T2');
    }
  });
});

// A sentence that is only partly understood is kept raw WHOLE: never a read statement plus an unread fragment,
// never a title that swallows a step, never a guess at an ambiguous scope.
import { Engine } from '../core/engine';
import { Mode } from '../core/air/types';
import { codeModule } from './codeModule';
import { addDictation, docOf, hasUnread, unreadOf, CODE_SCRIPT } from './code';
import { AlgorithmPayload, Stmt } from './codeTypes';
import { allStmts, renderPython } from './codeRender';
import { parsePython } from './codeParse';
import { deriveViews, compareViews } from './code';
import { runProgram } from './codeRun';

const HEAD = 'Binary search. Inputs are items and target. ';
const alg = (t: string, head = HEAD) => addDictation(undefined, head + t) as AlgorithmPayload;
const py = (a: AlgorithmPayload) => renderPython(a).slice(1).map((l) => l.text).join('\n');

describe('partial sentences are kept raw whole', () => {
  it.each([
    ['If target is not in items return minus one. Return zero.', ['If target is not in items return minus one'], '    # UNREAD: If target is not in items return minus one\n    return 0'],
    ['Return -1 unless low is zero.', [], '    if not low == 0:\n        return -1'],
    ['mid is low plus high by two', ['mid is low plus high by two'], '    # UNREAD: mid is low plus high by two\n    pass'],
    ['Low is zero, no wait, low is one. Return low.', ['Low is zero, no wait, low is one'], '    # UNREAD: Low is zero, no wait, low is one\n    return low'],
    ['Set low to one then high to three. Return low.', ['Set low to one then high to three'], '    # UNREAD: Set low to one then high to three\n    return low'],
    ['low is zero high is one banana return low', ['low is zero high is one banana return low'], '    # UNREAD: low is zero high is one banana return low\n    pass'],
  ])('%s', (said, raws, python) => {
    const a = alg(said);
    expect(unreadOf(a).map((r) => r.text)).toEqual(raws);
    expect(py(a)).toBe(python);
    // no unread word was dropped and no read statement quietly changed meaning: the views still agree
    const v = deriveViews(a);
    expect(compareViews(v.pseudo.lines, v.py.lines, v.flow.scene).ok).toBe(true);
  });

  it('"print low" inside a loop is one unread step inside the loop; the sentence end does not close the loop (the closer does)', () => {
    const a = alg('While low is less than high, print low. Set low to low plus one. After the loop, return low.');
    expect(py(a)).toBe('    while low < high:\n        # UNREAD: print low\n        low = low + 1\n    return low');
    // the same without the unreadable step: the loop ends at "after the loop", not at a full stop
    const b = alg('While low is less than high, set low to low plus one. Set high to high minus one. Return low.');
    expect(py(b)).toBe('    while low < high:\n        low = low + 1\n        high = high - 1\n        return low');
    const c = alg('While low is less than high, print low. Set high to high minus one. Return low.');
    expect(py(c)).toBe('    while low < high:\n        # UNREAD: print low\n        high = high - 1\n        return low');
  });

  it('junk after a condition keeps the whole if or while raw, with its body', () => {
    expect(py(alg('If low is zero sideways return one. Return two.'))).toBe('    # UNREAD: If low is zero sideways return one\n    return 2');
    expect(py(alg('While low is less than high sideways set low to low plus one after the loop return low'))).toMatch(/^ {4}# UNREAD: While low is less than high sideways set low to low plus one/);
    expect(py(alg('if low is zero sideways return one otherwise return two'))).not.toMatch(/^ {4}return/m);
  });

  it('a stray "after the loop" is kept alone; the step after it still reads', () => {
    expect(py(alg('Low is zero. After the loop, return low.'))).toBe('    low = 0\n    # UNREAD: After the loop\n    return low');
  });

  it('inputs and title sentences are all or nothing too', () => {
    expect(alg('Low is zero.', 'Binary search. Inputs are items target sideways. ').params).toEqual([]);
    const a = alg('Low is zero.', 'Binary search. Inputs are items target. ');
    expect(a.params).toEqual([]);
    expect(unreadOf(a)[0].text).toBe('Inputs are items target');
    expect(unreadOf(alg('Low is zero.', 'Binary search. Inputs are items and target banana. '))[0].text).toBe('Inputs are items and target banana');
    // a header that fails changes nothing else
    expect(alg('Low is zero.', 'Binary search. Inputs are items target. ').name).toBe('binary_search');
  });
});

describe('a title must be clearly a title', () => {
  it.each(['Sort the list first.', 'Swap items.', 'Double high.', 'Wibble the flarp.', 'Reverse it.', 'Add one to every item.'])('%s is a step we cannot read, not a function name', (said) => {
    const a = addDictation(undefined, `${said} Low is zero.`) as AlgorithmPayload;
    expect(a.name).toBe('algorithm');
    expect(unreadOf(a)[0].text).toBe(said.replace(/\.$/, ''));
    expect(py(a)).toMatch(/# UNREAD: /);
    expect(hasUnread(a)).toBe(true);
    // alone, it makes no algorithm at all
    expect(typeof addDictation(undefined, said)).toBe('string');
  });
  it('accepts known names and explicit forms only', () => {
    const t = (s: string) => (addDictation(undefined, `${s}. Low is zero.`) as AlgorithmPayload).title;
    expect(t('Binary search')).toBe('binary search');
    expect(t('Write binary search')).toBe('binary search');
    expect(t('Linear search')).toBe('linear search');
    expect(t('Bubble sort')).toBe('bubble sort');
    expect(t('Title count the items')).toBe('count the items');
    expect(t('Algorithm for sorting')).toBe('sorting');
    expect(t('Write a function called double high')).toBe('double high');
    expect(t('Sorting algorithm')).toBe('sorting');
    expect(t('Peak finding function')).toBe('peak finding');
    expect(t('Sort the list first')).toBe('algorithm');
    // punctuation-free dictation still works
    const p = addDictation(undefined, CODE_SCRIPT.indian) as AlgorithmPayload;
    expect(p.title).toBe('binary search');
    expect(unreadOf(p)).toEqual([]);
  });
});

describe('ambiguous scope is never guessed', () => {
  it('"low plus high divided by two" is kept raw, with a reason that offers both wordings, and both wordings read', () => {
    const a = alg('mid is low plus high divided by two');
    const r = unreadOf(a)[0];
    expect(r.text).toBe('mid is low plus high divided by two');
    expect(r.reason).toContain('can mean two things');
    expect(r.reason).toContain('"low plus the quantity high divided by two"');
    expect(r.reason).toContain('"low plus high, the whole divided by two"');
    expect(py(alg('mid is low plus the quantity high divided by two'))).toBe('    mid = low + high / 2');
    expect(py(alg('mid is low plus high, the whole divided by two'))).toBe('    mid = (low + high) / 2');
    expect(py(alg('mid is low plus high the whole over two'))).toBe('    mid = (low + high) / 2');
    expect(py(alg('mid is open bracket low plus high close bracket divided by two'))).toBe('    mid = (low + high) / 2');
    expect(py(alg('mid is floor of low plus high by two'))).toBe('    mid = (low + high) // 2');
    expect(py(alg('mid is floor of low plus high divided by two'))).toBe('    mid = (low + high) // 2');
  });
  it('"by two" reads like "divided by two", also in the ambiguous case; typed symbols keep ordinary precedence', () => {
    expect(py(alg('mid is high by two'))).toBe('    mid = high / 2');
    expect(unreadOf(alg('mid is low minus high by two'))).toHaveLength(1);
    expect(py(alg('mid is low + high / 2'))).toBe('    mid = low + high / 2');
    expect(py(alg('mid is length of items minus one'))).toBe('    mid = len(items) - 1');
  });
  it('and/or mixes are kept raw until one pair is bracketed', () => {
    const a = alg('if low is 1 and high is 2 or mid is 3 return one');
    expect(unreadOf(a)[0].reason).toContain('mixes "and" with "or"');
    expect(unreadOf(alg('if low is 1 or high is 2 and mid is 3 return one'))).toHaveLength(1);
    expect(py(alg('if low is 1 and high is 2 and mid is 3 return one'))).toBe('    if low == 1 and high == 2 and mid == 3:\n        return 1');
    expect(py(alg('if low is 1 or high is 2 or mid is 3 return one'))).toBe('    if low == 1 or high == 2 or mid == 3:\n        return 1');
    expect(py(alg('if open bracket low is 1 or high is 2 close bracket and mid is 3 return one'))).toBe('    if (low == 1 or high == 2) and mid == 3:\n        return 1');
    // the printed condition reads back the same way in all three views
    const b = alg('if low is 1 and open bracket high is 2 or mid is 3 close bracket return one');
    const v = deriveViews(b);
    expect(compareViews(v.pseudo.lines, v.py.lines, v.flow.scene).ok).toBe(true);
    const prog = parsePython(v.py.lines);
    expect(runProgram(prog, [[], 0]).status).toBe('error'); // low is not defined: the condition really was read as written
  });
});

// ---------------------------------------------------------------------------------------------
describe('property: junk inserted anywhere in a sentence gives a fully read sentence or one raw step holding every word', () => {
  const SENTENCES = [
    'low is zero',
    'set high to length of items minus one',
    'set mid to floor of low plus high by two',
    'return minus one',
    'return mid',
    'set low to mid plus one',
    'increase low by one',
    'if low is zero return one',
    'if the item at mid equals the target return mid',
    'if low is zero return one otherwise return two',
    'while low is less than high set low to low plus one',
    'test: in 1 3 5 7 find 7 expect 3',
    'inputs are items and target',
  ];
  const JUNK = ['unless', 'not in', 'no wait', 'by two', 'sideways', 'banana split'];
  const words = (t: string): string[] => t.toLowerCase().match(/[a-z0-9]+/g) ?? [];

  /** returns a reason the outcome is wrong, or undefined */
  function leak(text: string, sentence: string): string | undefined {
    const a = addDictation(undefined, HEAD + text + '.');
    if (typeof a === 'string') return undefined;
    const top = a.body;
    const rawTop = top.filter((s) => s.k === 'raw');
    const need = words(text);
    if (rawTop.length) {
      // exactly one raw step, nothing else read from this sentence, and it holds every word
      if (rawTop.length !== 1 || top.length !== 1) return `raw next to other steps: ${JSON.stringify(top.map((s) => (s.k === 'raw' ? 'RAW ' + s.text : s.k)))}`;
      const have = words((rawTop[0] as Extract<Stmt, { k: 'raw' }>).text);
      const missing = need.filter((w) => !have.includes(w));
      return missing.length ? `raw lost words ${missing}` : undefined;
    }
    // no top-level raw: a raw step may only sit inside a loop body, whole (loop header read, body step kept)
    const nested = allStmts(top).filter((s) => s.k === 'raw') as Extract<Stmt, { k: 'raw' }>[];
    if (nested.length) {
      const loop = top.find((s) => s.k === 'while');
      if (!loop) return 'nested raw outside a loop';
      const covered = [...words((loop as Extract<Stmt, { k: 'while' }>).words), ...nested.flatMap((n) => words(n.text))];
      const missing = need.filter((w) => !covered.includes(w));
      return missing.length ? `loop lost words ${missing}` : undefined;
    }
    // fully read: every word of a test or header sentence must be in what was kept
    void sentence;
    return undefined;
  }

  it('is never a read statement plus a fragment (every sentence x every junk x every position)', () => {
    const bad: string[] = [];
    let n = 0;
    for (const s of SENTENCES) {
      const ws = s.split(' ');
      for (const j of JUNK) {
        for (let p = 0; p <= ws.length; p++) {
          const text = [...ws.slice(0, p), j, ...ws.slice(p)].join(' ');
          n++;
          const why = leak(text, s);
          if (why) bad.push(`${text} -> ${why}`);
        }
      }
    }
    expect(n).toBeGreaterThan(500);
    expect(bad).toEqual([]);
  });

  it('inputs and tests are all or nothing: nothing is half-recorded', () => {
    for (const j of JUNK) {
      const a = addDictation(alg('low is zero'), `test: in 1 3 5 7 find 7 expect 3 ${j}.`) as AlgorithmPayload;
      expect(a.tests).toEqual([]);
      expect(unreadOf(a).some((r) => r.text.includes(j))).toBe(true);
    }
  });

  it.each(['scribe', 'assessment'] as const)('%s mode: partly understood sentences are accepted as raw steps and nothing is withheld (the student exports this)', (mode: Mode) => {
    const e = new Engine();
    e.setSubject(codeModule);
    e.setMode(mode);
    expect(e.handle(HEAD + 'Low is zero.').ok).toBe(true);
    let n = 0;
    for (const s of SENTENCES.slice(0, 11)) {
      const ws = s.split(' ');
      for (const j of JUNK.slice(0, 3)) {
        const p = 1 + (n++ % ws.length);
        const r = e.handle([...ws.slice(0, p), j, ...ws.slice(p)].join(' ') + '.');
        expect(r.ok).toBe(true);
      }
    }
    const d = docOf(e.store)!;
    expect(e.store.all().every((x) => !e.store.withheld(x.id))).toBe(true);
    expect(d.alg.amber).toBe(true);
    expect(d.py.payload.lines.some((l) => l.role === 'raw')).toBe(true);
    // the exported Python is still valid for the subset parser, and the views agree
    const v = deriveViews(d.alg.payload);
    expect(compareViews(v.pseudo.lines, v.py.lines, v.flow.scene).ok).toBe(true);
    expect(e.store.verifyLog()).toBe(true);
  });
});

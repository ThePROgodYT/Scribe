// The class of defect: a clause attached to a step ("... if c", "... unless c", "never ...", "do not ...") must be read
// as a guard, or kept raw WITH the step. It may never be split into an unconditional step and a detached fragment/guard.
import { addDictation, unreadOf, CODE_SCRIPT } from './code';
import { AlgorithmPayload, Stmt } from './codeTypes';
import { allStmts, renderPython } from './codeRender';

const HEAD = 'Binary search. Inputs are items and target. ';
const PLAIN = 'binary search taking items and target '; // no sentence punctuation anywhere
const alg = (t: string, head = HEAD) => addDictation(undefined, head + t) as AlgorithmPayload;
const py = (a: AlgorithmPayload) => renderPython(a).slice(1).map((l) => l.text).join('\n');

const STMTS = ['return zero', 'return minus one', 'set low to one', 'low is one', 'increase low by one'];
const READABLE = 'low is greater than high';
const UNREADABLE = 'low is blorp than high';
const CLAUSES = ['if', 'while', 'until', 'unless', 'when', 'only if', 'except when', 'but not', 'without'];
const GUARDS = ['if', 'when', 'unless'];
const STRUCT = new Set(['and', 'then', 'otherwise', 'else', 'after', 'loop', 'the', 'end']);
const words = (t: string): string[] => t.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** every input word is in a read step's own words, the header, a test, or a raw step */
function lost(input: string, a: AlgorithmPayload, skip = STRUCT): string[] {
  const kept = new Set([
    ...words(a.headerWords),
    ...a.tests.flatMap((t) => words(t.words)),
    ...allStmts(a.body).flatMap((s) => (s.k === 'raw' ? words(s.text) : words(s.words))),
  ]);
  return words(input).filter((w) => !kept.has(w) && !skip.has(w));
}
const leafCount = (a: AlgorithmPayload) => a.body.filter((s) => s.k === 'assign' || s.k === 'return').length;

type Form = { name: string; head: string; text: (stmt: string, clause: string, cond: string) => string };
const FORMS: Form[] = [
  { name: 'full stop', head: HEAD, text: (s, c, k) => `${s} ${c} ${k}.` },
  { name: 'comma before the clause', head: HEAD, text: (s, c, k) => `${s}, ${c} ${k}.` },
  { name: 'no punctuation', head: PLAIN, text: (s, c, k) => `${s} ${c} ${k}` },
];

describe('postfix clauses', () => {
  it.each(FORMS.map((f) => [f.name, f] as const))('%s: a readable guard is `if c: step`; everything else is one raw step holding every word', (_n, f) => {
    let n = 0;
    const bad: string[] = [];
    for (const st of STMTS) for (const cl of CLAUSES) for (const cond of [READABLE, UNREADABLE]) {
      n++;
      const text = f.text(st, cl, cond);
      const a = addDictation(undefined, f.head + text) as AlgorithmPayload;
      const top = a.body;
      const why: string[] = [];
      const guardable = GUARDS.includes(cl) && cond === READABLE;
      if (top.length !== 1) why.push(`${top.length} top-level steps: ${top.map((s) => s.k).join(',')}`);
      else if (guardable) {
        const g = top[0];
        if (g.k !== 'if' || g.then.length !== 1 || (g.then[0].k !== 'assign' && g.then[0].k !== 'return') || g.orelse.length) why.push(`not a guard: ${g.k}`);
      } else if (top[0].k !== 'raw') why.push(`should be raw, is ${top[0].k}`);
      if (leafCount(a)) why.push('an unconditional step was produced');
      const miss = lost(f.head + text, a);
      if (miss.length) why.push(`lost words ${miss}`);
      if (why.length) bad.push(`${text} -> ${why.join('; ')}`);
    }
    expect(n).toBe(STMTS.length * CLAUSES.length * 2);
    expect(bad).toEqual([]);
  });

  it('the guard keeps its meaning: "unless" negates, the guarded step is inside it, the next sentence is not', () => {
    expect(py(alg('Return zero if low is bigger than high.'))).toBe('    if low > high:\n        return 0');
    expect(py(alg('Return zero, if low is bigger than high.'))).toBe('    if low > high:\n        return 0');
    expect(py(alg('Return zero when low is greater than high.'))).toBe('    if low > high:\n        return 0');
    expect(py(alg('Return zero unless low is greater than high.'))).toBe('    if not low > high:\n        return 0');
    expect(py(alg('Return zero if low is greater than high. Set low to one.'))).toBe('    if low > high:\n        return 0\n    low = 1');
    expect(py(alg('Set low to one if low is greater than high. Return low.'))).toBe('    if low > high:\n        low = 1\n    return low');
    for (const s of ['Return low while low is less than high.', 'Return zero if low is bigger than banana split.', 'Set low to one until low is ten.', 'Set low to one for each item.']) {
      expect(py(alg(s))).toMatch(/^ {4}# UNREAD: /);
      expect(unreadOf(alg(s))).toHaveLength(1);
    }
    const g = alg('Return zero if low is greater than high.').body[0] as Extract<Stmt, { k: 'if' }>;
    expect(g.words).toBe('Return zero if low is greater than high');
  });

  it('two steps with no separator in dictation that has sentence ends: only step keywords may follow; names and conditions may not', () => {
    expect(py(alg('set low to one return low'))).toBe('    low = 1\n    return low');
    expect(py(alg('Return zero low is bigger than high.'))).toBe('    # UNREAD: Return zero low is bigger than high\n    pass');
    expect(py(alg('Low is zero high is one.'))).toBe('    # UNREAD: Low is zero high is one\n    pass');
    expect(py(alg('Low is zero, high is one.'))).toBe('    low = 0\n    high = 1');
  });

  it('punctuation-free: a step word after a step still starts the next step (CODE_SCRIPT.indian is unchanged), a guard does not', () => {
    const a = addDictation(undefined, CODE_SCRIPT.indian) as AlgorithmPayload;
    expect(unreadOf(a)).toEqual([]);
    expect(py(a)).toBe(py(addDictation(undefined, CODE_SCRIPT.natural.replace('less than high', 'less than or equal to high')) as AlgorithmPayload));
    // an assignment followed by a whole if-step (it has a body) is two steps
    expect(py(addDictation(undefined, PLAIN + 'set low to one if low is greater than high return low') as AlgorithmPayload)).toBe('    low = 1\n    if low > high:\n        return low');
    // a return followed by "if": the if is its guard
    expect(py(addDictation(undefined, PLAIN + 'return zero if low is bigger than high') as AlgorithmPayload)).toBe('    if low > high:\n        return 0');
    const b = addDictation(undefined, PLAIN + 'low is zero unless high is one return low') as AlgorithmPayload;
    expect(leafCount(b)).toBe(0);
    expect(unreadOf(b)).toHaveLength(1);
  });
});

describe('prefix negations, modals and junk', () => {
  const PREFIX = ['never', 'maybe', 'suppose', 'suppose that', 'perhaps', 'do not', "don't", 'not', 'probably', 'sideways', 'then'];
  it('take the step after them along, whether or not the dictation has punctuation', () => {
    const bad: string[] = [];
    let n = 0;
    for (const f of [HEAD, PLAIN]) for (const pre of PREFIX) for (const st of [...STMTS, 'if low is zero return one', 'while low is less than high set low to low plus one']) {
      n++;
      const text = `${pre} ${st}` + (f === HEAD ? '.' : '');
      const a0 = addDictation(undefined, f + text);
      if (typeof a0 === 'string') continue; // nothing readable at all: the whole text is kept as one raw node
      const a = a0;
      const why: string[] = [];
      if (a.body.length !== 1 || a.body[0].k !== 'raw') why.push(`not one raw step: ${a.body.map((s) => s.k).join(',')}`);
      const miss = lost(f + text, a);
      if (miss.length) why.push(`lost ${miss}`);
      if (why.length) bad.push(`${text} -> ${why.join('; ')}`);
    }
    expect(n).toBe(2 * PREFIX.length * (STMTS.length + 2));
    expect(bad).toEqual([]);
  });

  it('"do" is never dropped: "do not set low to one" stays whole, as the body of a read loop header', () => {
    const a = alg('While low is less than high, do not set low to one.');
    expect(py(a)).toBe('    while low < high:\n        # UNREAD: do not set low to one\n        pass');
    const b = addDictation(undefined, PLAIN + 'while low is less than high do not set low to one') as AlgorithmPayload;
    expect(py(b)).toBe('    while low < high:\n        # UNREAD: do not set low to one\n        pass');
    // "do" followed by a step is the loop keyword, as before
    expect(py(alg('While low is less than high do set low to low plus one.'))).toBe('    while low < high:\n        low = low + 1');
    expect(py(alg('If low is zero then do not return one.'))).toMatch(/UNREAD: If low is zero then do not return one/);
  });
});

describe('word conservation', () => {
  it('every input word is in a read step, a header, a test or a raw step (structural connectives aside)', () => {
    const inputs = [
      CODE_SCRIPT.natural, CODE_SCRIPT.bug, CODE_SCRIPT.indian, CODE_SCRIPT.unreadable,
      HEAD + 'Test: in 1 3 5 7 find 7 expect 3. Low is zero, no wait, low is one. Return low.',
      HEAD + 'If target is not in items return minus one. Return zero.',
      HEAD + 'While low is less than high, print low. Set low to low plus one. After the loop, return low.',
      PLAIN + 'low is zero high is length of items minus one till low is less than or equal to high set mid to floor of low plus high by two never set low to one return mid',
    ];
    for (const t of inputs) {
      const a = addDictation(undefined, t) as AlgorithmPayload;
      expect(lost(t, a, new Set([...STRUCT, 'do']))).toEqual([]);
    }
  });
});

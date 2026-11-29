import { Engine } from '../core/engine';
import { Mode } from '../core/air/types';
import { makeNode } from '../core/air/store';
import { codeModule } from './codeModule';
import {
  CODE_SCRIPT, TYPES, addDictation, applyCodeCommand, behave, compareViews, deriveViews, docOf, locate, structureOf, behaviourOf, testChecks, validateCode, hasUnread, unreadOf,
} from './code';
import { AlgorithmPayload, CodeLine, Scene } from './codeTypes';
import { describeScene, exportHtml, pythonSource, renderPython, renderPseudo } from './codeRender';
import { PyProgram, parsePython, parsePseudoExpr, parsePyExpr, canon, pyToCfg, pseudoToCfg, sceneToCfg, compareCfg } from './codeParse';
import { TestRun, aiTests, linearSearch, localise, repr, runProgram, runSuite, guardsOf } from './codeRun';
import { CPYTHON_SNIPPETS, CPYTHON_VARIANTS } from './codeCpythonTable';
import { printExpr } from './codeRender';
import { Expr } from './codeTypes';

function fresh(mode: Mode = 'practice') {
  const e = new Engine();
  e.setSubject(codeModule);
  e.setMode(mode);
  return e;
}
const doc = (e: Engine) => docOf(e.store)!;
const alg = (e: Engine) => doc(e).alg.payload;
const pyLines = (e: Engine) => doc(e).py.payload.lines.map((l) => l.text);
const lineWith = (lines: CodeLine[], needle: string) => lines.find((l) => l.text.includes(needle))!;
const HEAD = 'Inputs are items and target. ';
const ir = (text: string) => addDictation(undefined, HEAD + text) as AlgorithmPayload;
const body = (text: string) => renderPython(ir(text)).slice(1).map((l) => l.text).join('\n');
const cmd = (e: Engine, t: string) => e.handle(t, { asCommand: true });
const checkOf = (e: Engine, prefix: string) => doc(e).alg.validation.checks.find((c) => c.checker.startsWith(prefix));
const ids = (a: AlgorithmPayload) => JSON.stringify(a.body.map(function walk(s: any): any { return [s.id, ...(s.then ?? s.body ?? []).map(walk), ...(s.orelse ?? []).map(walk)]; }));

// ---------------------------------------------------------------------------------------------
describe('English -> IR: golden utterances (dictation forms, Indian English, no punctuation)', () => {
  const GOLDEN: [string, string][] = [
    ['low is zero', '    low = 0'],
    ['Low is zero.', '    low = 0'],
    ['LOW IS ZERO', '    low = 0'],
    ['let low be zero', '    low = 0'],
    ['set low to 0', '    low = 0'],
    ['low = 0', '    low = 0'],
    ['low equals zero', '    low = 0'],
    ['initialise low to zero', '    low = 0'],
    ['set high to length of items minus one', '    high = len(items) - 1'],
    ['set high to the length of items minus 1', '    high = len(items) - 1'],
    ['high = len(items) - 1', '    high = len(items) - 1'],
    ['set mid to floor of low plus high by two', '    mid = (low + high) // 2'],
    ['set mid to the floor of low plus high divided by two', '    mid = (low + high) // 2'],
    // literal precedence: "low plus high divided by two" is low + (high / 2). Nothing is reinterpreted.
    ['mid is low plus the quantity high divided by two', '    mid = low + high / 2'],
    ['mid is low plus high, the whole divided by two', '    mid = (low + high) / 2'],
    ['mid is low plus high the whole by two', '    mid = (low + high) / 2'],
    ['mid is high by two', '    mid = high / 2'],
    ['mid is low divided by two plus high', '    mid = low / 2 + high'],
    ['if open bracket low is 1 and high is 2 close bracket or mid is 3 return one', '    if low == 1 and high == 2 or mid == 3:\n        return 1'],
    ['if low is 1 and open bracket high is 2 or mid is 3 close bracket return one', '    if low == 1 and (high == 2 or mid == 3):\n        return 1'],
    ['if (low plus one) is less than high return one', '    if low + 1 < high:\n        return 1'],
    ['set mid to open bracket low plus high close bracket divided by two', '    mid = (low + high) / 2'],
    ['set mid to (low plus high) over 2', '    mid = (low + high) / 2'],
    ['set mid to low times two plus high', '    mid = low * 2 + high'],
    ['set mid to low plus high times two', '    mid = low + high * 2'],
    ['set mid to low minus high minus one', '    mid = low - high - 1'],
    ['set r to low mod two', '    r = low % 2'],
    ['set mid to minus low', '    mid = -low'],
    ['set value to the item at mid', '    value = items[mid]'],
    ['set value to the middle item', '    value = items[mid]'],
    ['set value to the item at index mid minus one', '    value = items[mid] - 1'],
    ['set last to the item at minus one', '    last = items[-1]'],
    ['increase low by one', '    low = low + 1'],
    ['decrement high', '    high = high - 1'],
    ['return minus one', '    return -1'],
    ['return', '    return'],
    ['set x to 3.5', '    x = 3.5'],
    ['set x to twenty', '    x = 20'],
    ['while low is less than high, set low to low plus one', '    while low < high:\n        low = low + 1'],
    ['till low is less than or equal to high set low to low plus one', '    while low <= high:\n        low = low + 1'],
    ['until low is greater than high, set low to low plus one', '    while not low > high:\n        low = low + 1'],
    ['as long as low is at most high set low to low plus one', '    while low <= high:\n        low = low + 1'],
    ['if low is not equal to high return low', '    if low != high:\n        return low'],
    ['if low is not zero return low', '    if low != 0:\n        return low'],
    ['if low is greater than or equal to high return low otherwise return high', '    if low >= high:\n        return low\n    else:\n        return high'],
    ['if low is less than high and mid is less than high return mid', '    if low < high and mid < high:\n        return mid'],
    ['if low equals one or high equals two return low', '    if low == 1 or high == 2:\n        return low'],
    ['if not low equals one return low', '    if not low == 1:\n        return low'],
    ['if low equals one return one otherwise if low equals two return two otherwise return three', '    if low == 1:\n        return 1\n    elif low == 2:\n        return 2\n    else:\n        return 3'],
    // nested ifs: the otherwise binds to the nearest if
    ['if low is zero, if high is zero, return one. otherwise return two', '    if low == 0:\n        if high == 0:\n            return 1\n        else:\n            return 2'],
    ['if low is zero set low to one and then set high to two', '    if low == 0:\n        low = 1\n        high = 2'],
  ];
  it.each(GOLDEN)('%s', (said, py) => {
    expect(body(said)).toBe(py);
  });
  it(`has at least 40 golden utterances`, () => expect(GOLDEN.length).toBeGreaterThanOrEqual(40));

  it('the whole dictation with no punctuation at all, "till" for while, gives the same algorithm as the punctuated one', () => {
    const a = addDictation(undefined, CODE_SCRIPT.indian) as AlgorithmPayload;
    const b = addDictation(undefined, CODE_SCRIPT.natural.replace('less than high', 'less than or equal to high')) as AlgorithmPayload;
    expect(renderPython(a).map((l) => l.text)).toEqual(renderPython(b).map((l) => l.text));
    expect(a.name).toBe('binary_search');
    expect(a.params).toEqual(['items', 'target']);
  });

  it('title and inputs: the function header is a registered scaffold made from the title and the named inputs', () => {
    const t = (s: string) => addDictation(undefined, s) as AlgorithmPayload;
    expect(t('Write binary search of items for target. Low is zero.')).toMatchObject({ name: 'binary_search', params: ['items', 'target'] });
    expect(t('Linear search taking arr and key. Low is zero.')).toMatchObject({ name: 'linear_search', params: ['arr', 'key'] });
    expect(t('Binary search, inputs are items and target. Low is zero.')).toMatchObject({ name: 'binary_search', params: ['items', 'target'] });
    expect(t('Greatest common divisor. Inputs are a and b. Return a.')).toMatchObject({ name: 'greatest_common_divisor', params: ['a', 'b'] });
    expect(t('Binary search. Given a sorted list items and a target. Low is zero.')).toMatchObject({ params: ['items', 'target'] });
    // no title and no inputs: nothing is invented beyond the registered default name
    expect(t('Low is zero.')).toMatchObject({ name: 'algorithm', params: [] });
    expect(t('Return. Class is one.').name).toBe('algorithm');
  });

  it('"mid" said bare is the index variable; the item at mid is items[mid]. The two are never merged', () => {
    expect(body('if mid is less than the target return mid')).toBe('    if mid < target:\n        return mid');
    expect(body('if the item at mid is less than the target return mid')).toBe('    if items[mid] < target:\n        return mid');
    expect(body('if the middle item is less than the target return mid')).toBe('    if items[mid] < target:\n        return mid');
  });

  it('a name that needs a list but no input was named is kept unread, not guessed', () => {
    const a = addDictation(undefined, 'Low is zero. Set v to the item at low.') as AlgorithmPayload;
    expect(unreadOf(a)).toHaveLength(1);
    expect(unreadOf(a)[0].reason).toMatch(/needs a list/);
  });

  it('every statement keeps the student\'s own words', () => {
    const a = addDictation(undefined, CODE_SCRIPT.natural) as AlgorithmPayload;
    const w: string[] = [];
    (function walk(xs: any[]) { for (const s of xs) { w.push(s.words); walk(s.then ?? s.body ?? []); walk(s.orelse ?? []); } })(a.body);
    expect(w).toContain('set high to mid minus one');
    expect(w).toContain('While low is less than high');
    expect(w).toContain('Low is zero');
    expect(a.headerWords).toMatch(/Binary search\. Inputs are items and target/);
  });

  it('Python keywords and prototype names are not crashes', () => {
    for (const w of ['constructor', 'toString', '__proto__', 'valueOf', 'hasOwnProperty']) {
      expect(() => addDictation(undefined, HEAD + `set ${w} to one. return ${w}.`)).not.toThrow();
    }
    expect(body('set constructor to one return constructor')).toBe('    constructor = 1\n    return constructor');
    expect(body('set class to one')).toMatch(/# UNREAD: set class to one/);
  });
});

describe('student tests by dictation', () => {
  const parse = (t: string) => (addDictation(ir('low is zero'), t) as AlgorithmPayload).tests;
  it.each([
    ['test: in 1 3 5 7 find 7 expect 3', [1, 3, 5, 7], 7, 3],
    ['Test in 1, 3, 5, 7 find 4 expect not found', [1, 3, 5, 7], 4, -1],
    ['test: empty list find 3 expect not found', [], 3, -1],
    ['test: in minus 3 minus 1 find minus 1 expect 1', [-3, -1], -1, 1],
    ['test: in one three five find five should return two', [1, 3, 5], 5, 2],
    ['test: list 2 4 6 search for 6 expected 2', [2, 4, 6], 6, 2],
    ['test: in 1 3 find 3 expect minus one', [1, 3], 3, -1],
  ])('%s', (said, items, target, expect_) => {
    const t = parse(said);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ items, target, expect: expect_, words: said });
  });
  it('an unreadable test is kept unread, never half-read', () => {
    const a = addDictation(ir('low is zero'), 'test: in 1 3 find') as AlgorithmPayload;
    expect(a.tests).toHaveLength(0);
    expect(unreadOf(a)[0].text).toBe('test: in 1 3 find');
  });
  it('a test can also be added as a command, and it is the student\'s', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.indian);
    const r = cmd(e, CODE_SCRIPT.studentTest);
    expect(r.ok).toBe(true);
    expect(r.say).toMatch(/Saved your test \(a student test\)/);
    expect(alg(e).tests).toHaveLength(1);
  });
  it('a test before any algorithm is refused, not stored', () => {
    const e = fresh();
    expect(cmd(e, CODE_SCRIPT.studentTest)).toMatchObject({ ok: false, say: 'Dictate the algorithm first, then add tests.' });
  });
});

// ---------------------------------------------------------------------------------------------
describe('one IR, three projections, shared statement ids', () => {
  it('pseudocode, Python and the flowchart come from one set of statements', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.natural);
    expect(e.store.all().map((n) => n.type)).toEqual([TYPES.algorithm, TYPES.pseudocode, TYPES.python, TYPES.flowchart]);
    const d = doc(e);
    for (const n of [d.pseudo, d.py, d.flow]) expect(n.derived_from).toEqual([d.alg.id]);
    expect(d.py.payload.lines.map((l) => l.text).join('\n')).toBe(
      ['def binary_search(items, target):', '    low = 0', '    high = len(items) - 1', '    while low < high:', '        mid = (low + high) // 2', '        if items[mid] == target:', '            return mid',
        '        elif items[mid] < target:', '            low = mid + 1', '        else:', '            high = mid - 1', '    return -1'].join('\n'),
    );
    expect(d.pseudo.payload.lines.map((l) => l.text).join('\n')).toBe(
      ['FUNCTION binary_search(items, target)', '    low ← 0', '    high ← length(items) - 1', '    WHILE low < high DO', '        mid ← floor((low + high) / 2)', '        IF items[mid] = target THEN', '            RETURN mid',
        '        ELSE IF items[mid] < target THEN', '            low ← mid + 1', '        ELSE', '            high ← mid - 1', '    RETURN -1'].join('\n'),
    );
  });

  it('every statement id maps to a pseudocode line, a Python line and a flowchart box, and nothing else is shared', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.natural);
    const d = doc(e);
    const steps: string[] = [];
    (function walk(xs: any[]) { for (const s of xs) { steps.push(s.id); walk(s.then ?? s.body ?? []); walk(s.orelse ?? []); } })(d.alg.payload.body);
    expect(steps).toHaveLength(10);
    for (const id of steps) {
      const l = locate(id, d.alg.payload, d.pseudo.payload.lines, d.py.payload.lines, d.flow.payload.scene);
      expect(l.pseudoLine && l.pyLine && l.box).toBeTruthy();
      expect(d.pseudo.payload.lines[l.pseudoLine! - 1].stmt).toBe(id);
      expect(d.py.payload.lines[l.pyLine! - 1].stmt).toBe(id);
      expect(d.flow.payload.scene.nodes.find((n) => n.n === l.box)!.stmt).toBe(id);
    }
    // an else line belongs to its if
    const elseLine = d.py.payload.lines.find((l) => l.role === 'else')!;
    expect(d.pseudo.payload.lines.find((l) => l.role === 'else')!.stmt).toBe(elseLine.stmt);
  });

  it('read line N maps the three views to each other and quotes the student', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.natural);
    const r = cmd(e, 'read line 9');
    expect(r.say).toBe('Pseudocode line 9: low gets mid plus 1. In Python that is line 9, and in the flowchart it is box 9. You said “set low to mid plus one”.');
    expect(cmd(e, 'read python line 10').say).toMatch(/Python line 10: else\. In the pseudocode that is line 10 \(the else\)/);
    expect(cmd(e, 'read line 99')).toMatchObject({ ok: false, say: 'There is no pseudocode line 99: it has 12 lines.' });
  });

  it('the flowchart has a structural description generated from its scene, and numbers match the reports', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.natural);
    const scene = doc(e).flow.payload.scene;
    const text = describeScene(scene, 'detailed');
    expect(text).toMatch(/^Flowchart with 11 boxes and 12 arrows, 3 decisions\./);
    expect(text).toMatch(/Box 4, decision: low < high \?; yes goes to box 5, no goes to box 11\./);
    expect(text).toMatch(/Box 9, step: low ← mid \+ 1; then box 4\./);
    expect(describeScene(scene, 'structural')).toBe('Flowchart with 11 boxes and 12 arrows, 3 decisions.');
    expect(cmd(e, 'read the flowchart').say).toContain(text);
    // positions are integers and no box overlaps another
    for (const a of scene.nodes) for (const b of scene.nodes) {
      if (a.id >= b.id) continue;
      const overlap = Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;
      expect(overlap).toBe(false);
    }
    expect(scene.nodes.every((n) => Number.isInteger(n.x) && Number.isInteger(n.y))).toBe(true);
  });

  it('derivation is deterministic', () => {
    const a = ir('if low is zero return one otherwise return two');
    expect(JSON.stringify(deriveViews(a))).toBe(JSON.stringify(deriveViews(JSON.parse(JSON.stringify(a)))));
    const e = fresh();
    e.handle(CODE_SCRIPT.natural);
    expect(JSON.stringify(doc(e).py.payload)).toBe(JSON.stringify(deriveViews(alg(e)).py));
    expect(JSON.stringify(doc(e).flow.payload)).toBe(JSON.stringify(deriveViews(alg(e)).flow));
  });

  it('read-aloud works for every node, at three levels', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.natural);
    expect(cmd(e, 'read the algorithm').say).toMatch(/^The algorithm: binary search, with inputs items and target, 10 steps in your words\./);
    expect(cmd(e, 'read the algorithm structurally').say).toMatch(/1 loop, 2 decisions\./);
    expect(cmd(e, 'read the algorithm in detail').say).toMatch(/Step 1, you said “Low is zero”\. Step 2/);
    expect(cmd(e, 'read the pseudocode').say).toMatch(/^The pseudocode, 12 lines\. Line 1: function binary_search with inputs items and target\. Line 2: low gets 0\./);
    expect(cmd(e, 'read the python structurally').say).toMatch(/12 lines, 1 loop, 2 decisions\./);
    expect(cmd(e, 'read the code').say).toMatch(/^The Python, 12 lines\. Line 1: define binary_search/);
  });
});

// ---------------------------------------------------------------------------------------------
describe('structure: CFGs read back from each view\'s own text, compared (Verified = the views agree)', () => {
  const natural = () => {
    const a = addDictation(undefined, CODE_SCRIPT.natural) as AlgorithmPayload;
    return { a, v: deriveViews(a) };
  };
  const compare = (pseudo: CodeLine[], py: CodeLine[], scene: Scene) => compareViews(pseudo, py, scene);
  const drop = (lines: CodeLine[], i: number) => lines.filter((l) => l.n !== i);
  const edit = (lines: CodeLine[], i: number, f: (t: string) => string) => lines.map((l) => (l.n === i ? { ...l, text: f(l.text) } : l));

  it('agreement is Verified, for several algorithms, and says only that the views agree', () => {
    for (const text of [CODE_SCRIPT.natural, CODE_SCRIPT.bug, CODE_SCRIPT.indian, HEAD + 'if low is zero return one otherwise return two', HEAD + 'set x to one']) {
      const a = addDictation(undefined, text) as AlgorithmPayload;
      const v = deriveViews(a);
      const s = compare(v.pseudo.lines, v.py.lines, v.flow.scene);
      expect(s.conflicts).toEqual([]);
      expect(s.ok).toBe(true);
    }
    const e = fresh();
    e.handle(CODE_SCRIPT.natural);
    const c = checkOf(e, 'code.cfg-compare')!;
    expect(c.verdict).toBe('verified');
    expect(c.detail).toMatch(/each read back from their own text or boxes/);
    expect(c.detail).toMatch(/does not say the algorithm is right/);
  });

  it('the three CFGs are built independently: the Python one from parsed Python text, the pseudocode one from its text, the flowchart one from boxes', () => {
    const { v } = natural();
    const py = pyToCfg(parsePython(v.py.lines), v.py.lines);
    const ps = pseudoToCfg(v.pseudo.lines);
    const fc = sceneToCfg(v.flow.scene);
    expect(py.view).toBe('python');
    expect(ps.view).toBe('pseudocode');
    expect(fc.view).toBe('flowchart');
    for (const g of [py, ps, fc]) expect(g.nodes.filter((n) => n.label.startsWith('cond')).length).toBe(3);
    // labels are canonical expressions, not display text
    expect(py.nodes.map((n) => n.label)).toContain('cond (< low high)');
    expect(ps.nodes.map((n) => n.label)).toContain('cond (< low high)');
    expect(fc.nodes.map((n) => n.label)).toContain('cond (< low high)');
    expect(compareCfg(py, ps)).toEqual([]);
    expect(compareCfg(py, fc)).toEqual([]);
  });

  it('mutation: a changed operator in the pseudocode is a conflict naming both locations', () => {
    const { v } = natural();
    const n = lineWith(v.pseudo.lines, 'WHILE low < high').n;
    const s = compare(edit(v.pseudo.lines, n, (t) => t.replace('<', '≤')), v.py.lines, v.flow.scene);
    expect(s.ok).toBe(false);
    expect(s.conflicts[0].where).toEqual([`pseudocode line ${n}`, `Python line ${lineWith(v.py.lines, 'while low').n}`]);
    expect(s.conflicts[0].detail).toMatch(/^The pseudocode has pseudocode line 4 "WHILE low ≤ high DO" where the Python has Python line 4 "while low < high:"\./);
  });
  it('mutation: a changed operator in the Python', () => {
    const { v } = natural();
    const n = lineWith(v.py.lines, 'elif items[mid] < target').n;
    const s = compare(v.pseudo.lines, edit(v.py.lines, n, (t) => t.replace('<', '>')), v.flow.scene);
    expect(s.ok).toBe(false);
    expect(s.conflicts[0].where).toEqual([`pseudocode line ${n}`, `Python line ${n}`]);
    expect(s.conflicts[0].detail).toMatch(/ELSE IF items\[mid\] < target THEN/);
    expect(s.conflicts[0].detail).toMatch(/elif items\[mid\] > target:/);
  });
  it('mutation: a changed operator in the flowchart box', () => {
    const { v } = natural();
    const scene: Scene = { ...v.flow.scene, nodes: v.flow.scene.nodes.map((b) => (b.text === 'low < high ?' ? { ...b, text: 'low ≤ high ?' } : b)) };
    const s = compare(v.pseudo.lines, v.py.lines, scene);
    expect(s.ok).toBe(false);
    expect(s.conflicts.some((c) => c.where.includes('flowchart box 4') && c.where.some((w) => /line 4$/.test(w)))).toBe(true);
  });
  it('mutation: yes and no swapped in the flowchart', () => {
    const { v } = natural();
    const box6 = v.flow.scene.nodes.find((b) => b.text === 'items[mid] = target ?')!;
    const edges = v.flow.scene.edges.map((e) => (e.from === box6.id ? { ...e, label: e.label === 'yes' ? ('no' as const) : ('yes' as const) } : e));
    const s = compare(v.pseudo.lines, v.py.lines, { ...v.flow.scene, edges });
    expect(s.ok).toBe(false);
    const c = s.conflicts[0];
    expect(c.detail).toMatch(/Following the yes arrow from/);
    expect(c.where.some((w) => w.startsWith('flowchart box'))).toBe(true);
    expect(c.where.some((w) => /^(Python|pseudocode) line/.test(w))).toBe(true);
  });
  it('mutation: if and else swapped in the text of a view', () => {
    const a = addDictation(undefined, HEAD + 'if low is zero return one otherwise return two') as AlgorithmPayload;
    const v = deriveViews(a);
    const r1 = lineWith(v.py.lines, 'return 1').n;
    const r2 = lineWith(v.py.lines, 'return 2').n;
    const swapped = v.py.lines.map((l) => (l.n === r1 ? { ...l, text: l.text.replace('1', '2') } : l.n === r2 ? { ...l, text: l.text.replace('2', '1') } : l));
    const s = compare(v.pseudo.lines, swapped, v.flow.scene);
    expect(s.ok).toBe(false);
    expect(s.conflicts[0].where).toEqual([`pseudocode line ${r1}`, `Python line ${r1}`]);
    expect(s.conflicts[0].detail).toMatch(/Following the yes arrow from pseudocode line 2 "IF low = 0 THEN" \(pseudocode\) and Python line 2 "if low == 0:" \(python\)/);
  });
  it('mutation: a deleted line in each view', () => {
    const { v } = natural();
    const s1 = compare(drop(v.pseudo.lines, 3), v.py.lines, v.flow.scene);
    expect(s1.ok).toBe(false);
    expect(s1.conflicts[0].where).toEqual(['pseudocode line 3', 'Python line 3']);
    const s2 = compare(v.pseudo.lines, drop(v.py.lines, 2), v.flow.scene);
    expect(s2.ok).toBe(false);
    expect(s2.conflicts[0].where).toEqual(['pseudocode line 2', 'Python line 2']);
    // a deleted arrow in the flowchart
    const edges = v.flow.scene.edges.filter((e) => !(e.from === 'fc2' && e.to === 'fc3'));
    const s3 = compare(v.pseudo.lines, v.py.lines, { ...v.flow.scene, edges });
    expect(s3.ok).toBe(false);
    expect(s3.conflicts[0].where.some((w) => w === 'flowchart box 2')).toBe(true);
  });
  it('mutation: a view that no longer parses is a conflict too, not a pass', () => {
    const { v } = natural();
    const s = compare(v.pseudo.lines, edit(v.py.lines, 4, () => '    while low <'), v.flow.scene);
    expect(s.ok).toBe(false);
    expect(s.conflicts[0].detail).toMatch(/The Python could not be read back/);
    expect(s.conflicts[0].where).toEqual(['Python line 4']);
  });
  it('statements no path reaches must still agree', () => {
    const a = addDictation(undefined, HEAD + 'return one. set x to two') as AlgorithmPayload;
    const v = deriveViews(a);
    expect(compare(v.pseudo.lines, v.py.lines, v.flow.scene).ok).toBe(true);
    const s = compare(drop(v.pseudo.lines, 3), v.py.lines, v.flow.scene);
    expect(s.ok).toBe(false);
  });

  it('through the store: a stored view that was tampered with makes the node and the algorithm Conflict, naming both lines', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.indian);
    const d = doc(e);
    const n = lineWith(d.py.payload.lines, 'while low <= high').n;
    const bad = { ...d.py.payload, lines: d.py.payload.lines.map((l) => (l.n === n ? { ...l, text: l.text.replace('<=', '<') } : l)) };
    e.store.apply([{ kind: 'replace_subtree', target: d.py.id, after: bad, transform: 'T1', actor: 'system', label: 'tamper' }], 'tamper');
    const py = e.store.get(d.py.id)!;
    expect(py.validation.status).toBe('conflict');
    expect(py.validation.checks[0].detail).toMatch(/is not what your algorithm produces any more/);
    const struct = structureOf(doc(e));
    expect(struct.ok).toBe(false);
    expect(struct.conflicts[0].where).toEqual(['pseudocode line 4', 'Python line 4']);
    // editing a view directly re-validates that view; a mode round trip re-validates everything
    e.setMode('scribe');
    e.setMode('practice');
    const s = checkOf(e, 'code.cfg-compare')!;
    expect(s.verdict).toBe('conflict');
    expect(s.where).toEqual(['pseudocode line 4', 'Python line 4']);
    expect(s.question).toMatch(/Which do you mean/);
    // report, don't fix: nothing was changed behind the student's back
    expect(e.store.get(d.py.id)!.payload).toEqual(bad);
    expect(e.reviewQueue().map((x) => x.type)).toEqual(expect.arrayContaining([TYPES.algorithm, TYPES.python]));
  });
});

// ---------------------------------------------------------------------------------------------
describe('interpreter semantics: the Python subset, not CPython, checked against recorded CPython 3.12 results', () => {
  const lines = (src: string) => src.replace(/\n$/, '').split('\n').map((text) => ({ text }));
  const outcome = (src: string, items: number[], target: number): string => {
    const r = runProgram(parsePython(lines(src)), [items, target]);
    if (r.status === 'ok') return `OK|${repr(r.value)}`;
    if (r.status === 'error') return `ERR|${r.name}|${r.message}`;
    return `${r.status.toUpperCase()}|${(r as { reason?: string }).reason ?? ''}`;
  };
  const snippets = CPYTHON_SNIPPETS.filter((s) => !s.src.includes('9007199254740991'));
  it.each(snippets.map((s) => [s.src.split('\n')[1].trim().slice(0, 60) + (s.src.split('\n').length > 3 ? ' ...' : ''), s] as const))('%s', (_n, s) => {
    expect(outcome(s.src, s.items, s.target)).toBe(s.cpython);
  });
  it('has at least 60 recorded CPython cases', () => expect(CPYTHON_SNIPPETS.length).toBeGreaterThanOrEqual(60));

  it('integers beyond 2^53 are not computed (CPython would): the run is Unchecked, never a wrong answer', () => {
    const s = CPYTHON_SNIPPETS.find((x) => x.src.includes('9007199254740991'))!;
    expect(s.cpython).toBe('OK|9007199254740992');
    expect(outcome(s.src, s.items, s.target)).toBe('BUDGET|range');
  });

  it('whole generated algorithms give the same results as CPython on every recorded input (correct and buggy)', () => {
    let n = 0;
    for (const v of CPYTHON_VARIANTS) {
      const a = addDictation(undefined, v.text) as AlgorithmPayload;
      const views = deriveViews(a);
      const prog = parsePython(views.py.lines);
      const runs = runSuite(prog, [...aiTests(), { id: 'x1', label: 'student', items: [1, 3, 5, 7], target: 7, expected: 3 }]);
      runs.forEach((r, i) => {
        const got = r.infinite ? 'TIMEOUT' : r.outcome === 'budget' ? 'BUDGET' : r.errorName ? `ERR|${r.errorName}|${r.got.replace(/^[A-Za-z]+( \(a kind of NameError\))?: /, '')}` : `OK|${r.got}`;
        expect(`${v.name} ${JSON.stringify(r.items)} ${r.target}: ${got}`).toBe(`${v.name} ${JSON.stringify(r.items)} ${r.target}: ${v.results[i]}`);
        n++;
      });
    }
    expect(n).toBeGreaterThanOrEqual(500);
    expect(CPYTHON_VARIANTS.map((v) => v.name)).toEqual(expect.arrayContaining(['natural', 'fixed', 'bug', 'nolow', 'floatmid', 'endless', 'oob']));
  });

  it('a missing "low is zero" is reported as an error and is never filled in (UnboundLocalError is a kind of NameError)', () => {
    const e = fresh();
    e.handle(CPYTHON_VARIANTS.find((v) => v.name === 'nolow')!.text);
    expect(pyLines(e).join('\n')).not.toMatch(/low = 0/);
    const c = checkOf(e, 'code.tests')!;
    expect(c.verdict).toBe('conflict');
    expect(c.detail).toMatch(/got UnboundLocalError \(a kind of NameError\): cannot access local variable 'low' where it is not associated with a value\./);
    expect(c.detail).toMatch(/26 of 26 tests failed/);
    // a name that is never assigned anywhere is a plain NameError
    expect(outcome('def f(items, target):\n    return x', [], 0)).toBe("ERR|NameError|name 'x' is not defined");
  });

  it('a float index is a TypeError, as in Python (this is what "divided by two" does)', () => {
    const e = fresh();
    e.handle(CPYTHON_VARIANTS.find((v) => v.name === 'floatmid')!.text);
    expect(checkOf(e, 'code.tests')!.detail).toMatch(/got TypeError: list indices must be integers or slices, not float/);
  });

  describe('budgets and endless loops', () => {
    it('a repeated machine state at a loop head is a provably endless loop: the test FAILS', () => {
      const e = fresh();
      e.handle(CPYTHON_VARIANTS.find((v) => v.name === 'endless')!.text);
      const c = checkOf(e, 'code.tests')!;
      expect(c.verdict).toBe('conflict');
      expect(c.detail).toMatch(/got an endless loop: the same values came round again at the loop on Python line 4/);
      expect(runProgram(parsePython(lines('def f(a, b):\n    while 1 == 1:\n        pass')), [[], 0])).toMatchObject({ status: 'endless', line: 2 });
    });
    it('merely hitting the step limit is Unchecked, never a pass or a fail', () => {
      const e = fresh();
      e.handle('Title count. Inputs are items and target. Low is zero. While low is less than 100000000, set low to low plus one. After the loop, return low.');
      const c = checkOf(e, 'code.tests')!;
      expect(c.verdict).toBe('unchecked');
      expect(c.detail).toMatch(/0 of 26 tests passed and 26 could not be decided within the step and time budget, so nothing is claimed/);
      expect(doc(e).alg.validation.status).toBe('unchecked');
      const beh = behaviourOf(doc(e));
      expect(beh.runs.every((r) => r.outcome === 'budget')).toBe(true);
      expect(beh.runs[0].got).toBe('unknown: it used all 20000 allowed steps without finishing');
      expect(beh.suspects).toEqual([]); // budget runs are not evidence
    });
    it('the 2 second budget, with an injected clock, also gives Unchecked, and later tests are not run', () => {
      const prog = parsePython(lines('def f(items, target):\n    return 1'));
      let t = 0;
      const runs = runSuite(prog, aiTests().slice(0, 5), { now: () => (t += 1500), budgetMs: 2000 });
      expect(runs.map((r) => r.outcome)).toEqual(['fail', 'budget', 'budget', 'budget', 'budget']); // f always returns 1; the first test also runs, the rest are not decided
      expect(runs.slice(1).every((r) => /2 second budget/.test(r.got))).toBe(true);
      const r = runProgram(parsePython(lines('def f(a, b):\n    i = 0\n    while i < 1000000:\n        i = i + 1\n    return i')), [[], 0], { deadline: 5, now: (() => { let c = 0; return () => (c += 10); })() });
      expect(r).toMatchObject({ status: 'budget', reason: 'time' });
    });
    it('arity errors read like Python', () => {
      const e = fresh();
      e.handle('Binary search. Low is zero. Return low.');
      expect(checkOf(e, 'code.tests')!.detail).toMatch(/got TypeError: binary_search\(\) takes 0 positional arguments but 2 were given/);
    });
  });
});

describe('expression printing and reading are inverses (property test, seeded)', () => {
  let seed = 12345;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const VARS = ['low', 'high', 'mid', 'items', 'target', 'x'];
  const gen = (d: number): Expr => {
    const leaf = (): Expr => (rnd(3) === 0 ? { k: 'num', v: rnd(50) } : { k: 'var', name: VARS[rnd(VARS.length)] });
    if (d <= 0) return leaf();
    switch (rnd(11)) {
      case 0: return { k: 'bin', op: (['+', '-', '*', '/', '//', '%'] as const)[rnd(6)], l: gen(d - 1), r: gen(d - 1) };
      case 1: return { k: 'bin', op: (['<', '<=', '>', '>=', '==', '!='] as const)[rnd(6)], l: gen(d - 1), r: gen(d - 1) };
      case 2: return { k: 'neg', e: gen(d - 1) };
      case 3: return { k: 'not', e: gen(d - 1) };
      case 4: return { k: 'and', l: gen(d - 1), r: gen(d - 1) };
      case 5: return { k: 'or', l: gen(d - 1), r: gen(d - 1) };
      case 6: return { k: 'index', arr: { k: 'var', name: 'items' }, idx: gen(d - 1) };
      case 7: return { k: 'len', arg: { k: 'var', name: 'items' } };
      case 8: return { k: 'bin', op: '+', l: gen(d - 1), r: gen(d - 1) };
      default: return leaf();
    }
  };
  it('render -> parse gives the same expression, in Python and in pseudocode (300 random expressions)', () => {
    for (let i = 0; i < 300; i++) {
      const e = gen(4);
      const py = printExpr(e, 'py');
      const ps = printExpr(e, 'ps');
      expect(canon(parsePyExpr(py))).toBe(canon(e));
      expect(canon(parsePseudoExpr(ps))).toBe(canon(e));
    }
  });
  it('random whole programs: all three views read back to the same CFG (150 programs)', () => {
    const stmtGen = (d: number, ids: { n: number }): any => {
      const id = `s${++ids.n}`;
      const c = rnd(d > 0 ? 5 : 3);
      if (c === 0) return { id, k: 'assign', name: VARS[rnd(VARS.length)], expr: gen(2), words: 'w' };
      if (c === 1) return { id, k: 'return', expr: rnd(2) ? gen(2) : undefined, words: 'w' };
      if (c === 2) return { id, k: 'assign', name: 'x', expr: gen(1), words: 'w' };
      const blk = () => Array.from({ length: 1 + rnd(2) }, () => stmtGen(d - 1, ids));
      if (c === 3) return { id, k: 'if', cond: gen(2), then: blk(), orelse: rnd(2) ? blk() : [], words: 'w' };
      return { id, k: 'while', cond: gen(2), body: blk(), words: 'w' };
    };
    for (let i = 0; i < 150; i++) {
      const ids = { n: 0 };
      const a: AlgorithmPayload = { kind: 'algorithm', title: 't', name: 't', params: ['items', 'target'], headerWords: '', body: Array.from({ length: 1 + rnd(4) }, () => stmtGen(3, ids)), tests: [], next: 99 };
      const v = deriveViews(a);
      const s = compareViews(v.pseudo.lines, v.py.lines, v.flow.scene);
      expect(s.conflicts.map((c) => c.detail)).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe('verdicts: tests never prove correctness; a failure names input, expected and got', () => {
  it('all tests pass: Consistent, never Verified', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.indian);
    const t = checkOf(e, 'code.tests')!;
    expect(t.verdict).toBe('consistent');
    expect(t.detail).toMatch(/^26 tests passed \(0 student tests, 26 AI tests\)\. Passing tests do not prove the algorithm is correct\./);
    expect(t.detail).toMatch(/in-browser interpreter of a Python subset, not by CPython/);
    expect(doc(e).alg.validation.checks.map((c) => c.verdict)).not.toContain('conflict');
    expect(doc(e).alg.validation.status).toBe('consistent'); // the structure check is Verified, the tests are only Consistent
    expect(doc(e).alg.validation.checks.filter((c) => c.verdict === 'verified').map((c) => c.checker)).toEqual(['code.cfg-compare@1']);
  });

  it('a failing test is a Conflict with input, expected and got, and the label (student or AI)', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.natural);
    const t = checkOf(e, 'code.tests')!;
    expect(t.verdict).toBe('conflict');
    expect(t.detail).toMatch(/^Test failed \(AI test, expected answer from a linear search\): items \[5\], target 5: expected 0, got -1\. 6 of 26 tests failed \(0 student tests, 26 AI tests\)\./);
    expect(t.question).toMatch(/Which do you mean: is the expected answer 0 right for items \[5\], target 5, or is the algorithm meant to behave differently\?/);
    expect(t.where![0]).toBe(`${doc(e).alg.id}/test/a2`);
    // the student's own test is labelled as theirs and is reported first
    e.handle(CODE_SCRIPT.studentTest);
    const s = checkOf(e, 'code.tests')!;
    expect(s.detail).toMatch(/^Test failed \(student test\): items \[1, 3, 5, 7\], target 7: expected 3, got -1\. 7 of 27 tests failed \(1 student test, 26 AI tests\)\./);
    expect(e.reviewQueue().map((n) => n.type)).toContain(TYPES.algorithm);
  });

  it('an unsorted student test is flagged as possibly wrong itself', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.indian);
    cmd(e, 'test: in 9 3 5 find 9 expect 0');
    const t = checkOf(e, 'code.tests')!;
    expect(t.detail).toMatch(/This list is not sorted, so the test itself may be the problem/);
  });

  it('AI tests take their expected answers from a plain linear search, say so, and are check material only', () => {
    const tests = aiTests();
    expect(tests).toHaveLength(26);
    expect(tests.every((t) => t.label === 'AI' && t.expected === linearSearch(t.items, t.target))).toBe(true);
    expect(tests.every((t) => t.items.every((x, i) => i === 0 || t.items[i - 1] < x))).toBe(true); // sorted, no repeats
    const e = fresh();
    e.handle(CODE_SCRIPT.natural);
    cmd(e, CODE_SCRIPT.studentTest);
    // never nodes, never in any payload, never exported
    const dump = JSON.stringify(e.store.snapshot());
    expect(dump).not.toMatch(/"label":"AI"|a\d+"?,"label"|aiTouched":true/);
    expect(e.store.all().every((n) => !n.aiTouched && n.source.transform !== 'T4')).toBe(true);
    expect(e.store.ops().every((o) => o.transform !== 'T4' && o.actor !== 'ai_proposal')).toBe(true);
    const d = doc(e);
    const html = exportHtml(d.alg.payload, d.pseudo.payload.lines, d.py.payload.lines, d.flow.payload.scene);
    const py = pythonSource(d.py.payload.lines);
    for (const out of [html, py]) {
      expect(out).not.toMatch(/AI test|linear search|expected|student test|Ochiai|suspicious/i);
    }
    expect(JSON.stringify(d.alg.payload.tests)).toBe(JSON.stringify([{ id: 't11', items: [1, 3, 5, 7], target: 7, expect: 3, words: 'Test: in 1 3 5 7 find 7 expect 3' }]));
  });

  it('a heading never turns a heuristic into a verdict', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.bug);
    const loc = checkOf(e, 'code.localise')!;
    expect(loc.verdict).toBe('unchecked');
    expect(loc.detail).toMatch(/^Heuristic, not a verdict/);
    expect(loc.detail).toMatch(/Most suspicious:/);
    expect(loc.detail).not.toMatch(/the bug is/i);
  });
});

// ---------------------------------------------------------------------------------------------
describe('spectrum-based localisation (Ochiai)', () => {
  it('the bug "if mid is less than the target, set high to mid minus one" is localised to that branch, in all three views', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.bug);
    const d = doc(e);
    const beh = behaviourOf(d);
    expect(beh.fail).toBeGreaterThan(0);
    const top = beh.suspects[0];
    const loc = locate(top.stmt, d.alg.payload, d.pseudo.payload.lines, d.py.payload.lines, d.flow.payload.scene);
    // line numbers come from the rendered text, not from this test
    const pyAssign = d.py.payload.lines.filter((l) => l.text.trim() === 'high = mid - 1');
    const pyCond = lineWith(d.py.payload.lines, 'elif mid < target');
    expect(loc.pyLine).toBe(pyAssign[0].n);
    expect(loc.pyLine).toBe(pyCond.n + 1); // the statement directly under the buggy condition
    expect(d.pseudo.payload.lines[loc.pseudoLine! - 1].text.trim()).toBe('high ← mid - 1');
    expect(d.flow.payload.scene.nodes.find((n) => n.n === loc.box)!.text).toBe('high ← mid - 1');
    expect(loc.words).toBe('set high to mid minus one');
    const guard = guardsOf(d.alg.payload.body).get(top.stmt)!;
    const gl = locate(guard.stmt, d.alg.payload, d.pseudo.payload.lines, d.py.payload.lines, d.flow.payload.scene);
    expect(gl.pyLine).toBe(pyCond.n);
    expect(gl.words).toBe('if mid is less than the target');
    // the report names pseudocode line, Python line and flowchart box, quotes the student, and is labelled a heuristic
    const c = checkOf(e, 'code.localise')!;
    expect(c.detail).toContain(`Most suspicious: pseudocode line ${loc.pseudoLine} "high ← mid - 1", Python line ${loc.pyLine} "high = mid - 1", flowchart box ${loc.box} "high ← mid - 1". You said “set high to mid minus one”.`);
    expect(c.detail).toContain(`It sits in the branch of pseudocode line ${gl.pseudoLine} / Python line ${gl.pyLine}, where you said “if mid is less than the target”.`);
    expect(c.detail).toMatch(/Ochiai 0\.\d\d: used by \d+ of \d+ failing and \d+ of \d+ passing runs/);
    expect(c.where![0]).toBe(`${d.alg.id}/stmt/${top.stmt}`);
  });

  it('it may ask whether "mid" meant the index or the item at mid, and never silently reinterprets it', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.bug);
    const q = checkOf(e, 'code.localise')!.question!;
    expect(q).toBe('You said "mid" in “if mid is less than the target”. I kept it as the variable mid (the position), not as the item at mid. Which did you mean?');
    expect(pyLines(e).join('\n')).toContain('elif mid < target:');
    expect(pyLines(e).join('\n')).not.toContain('items[mid] < target:\n            high');
    // no such question where there is nothing to ask
    const f = fresh();
    f.handle(CODE_SCRIPT.natural);
    expect(checkOf(f, 'code.localise')!.question).toBeUndefined();
  });

  it('is deterministic, and ties are broken by branch coverage, where the run stopped, then program order', () => {
    const run = () => {
      const e = fresh();
      e.handle(CODE_SCRIPT.bug);
      return behaviourOf(doc(e)).suspects.map((s) => `${s.stmt}:${s.score.toFixed(6)}:${s.edge.toFixed(6)}:${s.ends.toFixed(3)}:${s.tied}`);
    };
    expect(run()).toEqual(run());
    // a hand-built tie: two statements with identical spectra are ordered by the tie-breaks, and flagged as tied
    const mk = (outcome: 'pass' | 'fail', lines: number[], last: number) => ({ id: 'r', label: 'AI', items: [], target: 0, expected: 0, outcome, got: '', unsorted: false, lines, branches: [], last }) as TestRun;
    const m = new Map([[2, 'sA'], [3, 'sB'], [4, 'sC']]);
    const ranked = localise([mk('fail', [2, 3], 3), mk('pass', [2], 2)], m, ['sA', 'sB'], new Map());
    expect(ranked.map((s) => s.stmt)).toEqual(['sB', 'sA']); // sB: ef 1 ep 0 beats sA: ef 1 ep 1
    // identical spectra: the one where the failing run stopped comes first, then program order; the plain ties are flagged
    const tie = localise([mk('fail', [2, 3, 4], 4)], m, ['sA', 'sB', 'sC'], new Map());
    expect(tie.map((s) => [s.stmt, s.score, s.tied])).toEqual([['sC', 1, false], ['sA', 1, true], ['sB', 1, true]]);
  });

  it('where a run raised an error is evidence: the missing-step case points at the line that raised it, and says the fault may be a missing step', () => {
    const e = fresh();
    e.handle(CPYTHON_VARIANTS.find((v) => v.name === 'nolow')!.text);
    const c = checkOf(e, 'code.localise')!;
    expect(c.detail).toMatch(/or a step may be missing/);
    const d = doc(e);
    const top = behaviourOf(d).suspects[0];
    expect(locate(top.stmt, d.alg.payload, d.pseudo.payload.lines, d.py.payload.lines, d.flow.payload.scene).pyLine).toBe(lineWith(d.py.payload.lines, 'while low').n);
  });

  it('a passing suite localises nothing', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.indian);
    expect(checkOf(e, 'code.localise')).toBeUndefined();
    expect(behaviourOf(doc(e)).suspects).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe('Demo 4 voice edits: all three views, tests re-run, only what changed is read back', () => {
  it('"Change the loop condition to low less than or equal to high" fixes the natural variant', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.natural);
    cmd(e, CODE_SCRIPT.studentTest);
    expect(checkOf(e, 'code.tests')!.verdict).toBe('conflict');
    const before = ids(alg(e));
    const r = cmd(e, CODE_SCRIPT.fixLoop);
    expect(r.ok).toBe(true);
    expect(pyLines(e)[3]).toBe('    while low <= high:');
    expect(doc(e).pseudo.payload.lines[3].text).toBe('    WHILE low ≤ high DO');
    expect(doc(e).flow.payload.scene.nodes.find((n) => n.n === 4)!.text).toBe('low ≤ high ?');
    expect(ids(alg(e))).toBe(before); // the same statement ids: every view keeps pointing at the same step
    expect(checkOf(e, 'code.tests')!.verdict).toBe('consistent');
    expect(checkOf(e, 'code.tests')!.detail).toMatch(/^27 tests passed \(1 student test, 26 AI tests\)/);
    // read back only what changed
    expect(r.say).toBe(
      'Done: change the condition of the loop. You said “low less than or equal to high”. Pseudocode line 4 was "WHILE low < high DO" and is now "WHILE low ≤ high DO". Python line 4 was "while low < high:" and is now "while low <= high:". Flowchart box 4 was "low < high ?" and is now "low ≤ high ?". ' +
        'Structure: Verified, the three views agree (they do not say the algorithm is right). Tests: Consistent. ' + checkOf(e, 'code.tests')!.detail,
    );
    expect(r.say).not.toMatch(/Line 2|line 2 /);
    expect(r.politeness).toBe('polite');
  });

  it('undo is the identity: the exact earlier document comes back, and redo reapplies', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.natural);
    const snap = (x: Engine) => JSON.stringify(x.store.snapshot().map((n) => ({ id: n.id, payload: n.payload, source: n.source, amber: n.amber, validation: n.validation })));
    const before = snap(e);
    const mid = e.store.ops().length;
    cmd(e, CODE_SCRIPT.fixLoop);
    const after = snap(e);
    expect(after).not.toBe(before);
    const u = cmd(e, 'undo');
    expect(snap(e)).toBe(before);
    expect(u.say).toMatch(/^Undone\. Pseudocode line 4 was "WHILE low ≤ high DO" and is now "WHILE low < high DO"\./);
    expect(u.say).toMatch(/Tests: Conflict\./);
    const r = cmd(e, 'redo');
    expect(snap(e)).toBe(after);
    expect(r.say).toMatch(/^Redone\./);
    expect(e.store.verifyLog()).toBe(true);
    expect(e.store.ops().length).toBeGreaterThan(mid);
    expect(cmd(e, 'redo')).toMatchObject({ ok: false, say: 'Nothing to redo.' });
    cmd(e, 'undo');
    cmd(e, 'undo');
    expect(cmd(e, 'undo')).toMatchObject({ ok: false, say: 'Nothing to undo.' });
  });

  it('edit by line number (pseudocode by default, Python by name), by condition, assignment and return', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.indian);
    expect(cmd(e, 'change line 9 to set low to mid plus two').ok).toBe(true);
    expect(pyLines(e)[8]).toBe('            low = mid + 2');
    expect(cmd(e, 'change the condition on python line 8 to the item at mid is greater than the target').ok).toBe(true);
    expect(pyLines(e)[7]).toBe('        elif items[mid] > target:');
    expect(cmd(e, 'change the assignment on line 11 to high is mid').ok).toBe(true);
    expect(pyLines(e)[10]).toBe('            high = mid');
    expect(cmd(e, 'change the return on line 12 to return one').ok).toBe(true);
    expect(pyLines(e)[11]).toBe('    return 1');
    expect(cmd(e, 'change line 12 to return minus one').ok).toBe(true);
    // each edit kept the statement ids, so the line-to-box mapping is stable
    expect(doc(e).flow.payload.scene.nodes.find((n) => n.stmt === doc(e).py.payload.lines[8].stmt)!.text).toBe('low ← mid + 2');
  });

  it('delete a line (confirmation for a compound step), insert after a line, and undo each', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.indian);
    const before = pyLines(e).join('\n');
    expect(cmd(e, 'delete line 5').ok).toBe(true);
    expect(pyLines(e).join('\n')).not.toMatch(/mid = \(low/);
    cmd(e, 'undo');
    expect(pyLines(e).join('\n')).toBe(before);
    // a compound step deletes more than one object: spoken confirmation first
    const r = cmd(e, 'delete line 6');
    expect(r.kind).toBe('confirm');
    expect(r.say).toBe('This deletes 5 steps of your algorithm. Say yes to confirm.');
    expect(pyLines(e).join('\n')).toBe(before);
    expect(e.handle('no').say).toMatch(/Cancelled/);
    cmd(e, 'delete line 6');
    expect(e.handle('yes').ok).toBe(true);
    expect(pyLines(e).join('\n')).not.toMatch(/if items\[mid\] == target/);
    cmd(e, 'undo');
    expect(pyLines(e).join('\n')).toBe(before);
    expect(cmd(e, 'add set count to zero after line 3').ok).toBe(true);
    expect(pyLines(e)[3]).toBe('    count = 0');
    expect(cmd(e, 'after line 4, insert increase count by one').ok).toBe(true);
    expect(pyLines(e)[4]).toBe('    count = count + 1');
    cmd(e, 'undo');
    cmd(e, 'undo');
    expect(pyLines(e).join('\n')).toBe(before);
  });

  it('edits on a missing target are refused with a reason and change nothing', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.indian);
    const ops = e.store.ops().length;
    const refused = (t: string, re: RegExp, code?: string) => {
      const r = cmd(e, t);
      expect(r.ok).toBe(false);
      expect(r.say).toMatch(re);
      if (code) expect(r.code).toBe(code);
    };
    refused('change line 99 to set low to one', /There is no pseudocode line 99: it has 12 lines\./);
    refused('change python line 0 to set low to one', /There is no Python line 0/);
    refused('delete line 99', /There is no pseudocode line 99/);
    refused('add set x to one after line 99', /There is no pseudocode line 99/);
    refused('change line 1 to set low to one', /is the function header/);
    refused('change line 10 to set low to one', /is an else: it has no condition or value to change/);
    refused('change the condition on line 2 to low is zero', /is not a condition/);
    refused('change the assignment on line 4 to low is zero', /is a condition, not an assignment/);
    refused('change line 4 to wibble the flarp', /I could not read "wibble the flarp" as a condition .* Nothing was changed\./);
    refused('change line 2 to wibble the flarp', /I could not read "wibble the flarp" as a step/);
    refused('change line 2 to if low is zero return one', /not a single assignment or return/);
    refused('delete line 1', /function header and is not deleted by voice/);
    refused('delete line 10', /is not one of your steps/);
    expect(e.store.ops().length).toBe(ops);
    expect(pyLines(e).join('\n')).toBe(pyLinesOf(CODE_SCRIPT.indian));
    // no loop / two loops
    const none = fresh();
    none.handle(HEAD + 'low is zero');
    expect(cmd(none, CODE_SCRIPT.fixLoop).say).toBe('There is no loop in your algorithm, so there is no loop condition to change.');
    const two = fresh();
    two.handle(HEAD + 'while low is less than one, set low to low plus one. after the loop, while high is less than one, set high to high plus one');
    expect(cmd(two, CODE_SCRIPT.fixLoop)).toMatchObject({ ok: false, code: 'ambiguous_reference' });
    expect(cmd(two, CODE_SCRIPT.fixLoop).say).toMatch(/There are 2 loops\. Say which/);
  });

  it('duplicated conditions: an edit by line changes only that line', () => {
    const e = fresh();
    e.handle(HEAD + 'if low is zero return one. if low is zero return two. return three');
    expect(pyLines(e).slice(1, 5)).toEqual(['    if low == 0:', '        return 1', '    if low == 0:', '        return 2']);
    cmd(e, 'change line 4 to low is one');
    expect(pyLines(e).slice(1, 5)).toEqual(['    if low == 0:', '        return 1', '    if low == 1:', '        return 2']);
  });

  it('nested ifs and an else-only branch edit correctly', () => {
    const e = fresh();
    e.handle(HEAD + 'if low is zero, if high is zero, return one. otherwise return two. return three');
    expect(pyLines(e).join('\n')).toBe('def algorithm(items, target):\n    if low == 0:\n        if high == 0:\n            return 1\n        else:\n            return 2\n    return 3');
    expect(cmd(e, 'change line 3 to high is one').ok).toBe(true);
    expect(pyLines(e)[2]).toBe('        if high == 1:');
    expect(cmd(e, 'add set low to nine after line 5').ok).toBe(true); // after the else line: first step of the else
    expect(pyLines(e).slice(4, 7)).toEqual(['        else:', '            low = 9', '            return 2']);
  });

  it('voice edits in scribe mode apply, with notation only, and no hint', () => {
    const e = fresh('scribe');
    e.handle(CODE_SCRIPT.natural);
    const r = cmd(e, CODE_SCRIPT.fixLoop);
    expect(r.ok).toBe(true);
    expect(r.say).toBe('Done: change the condition of the loop. You said “low less than or equal to high”. Pseudocode line 4 was "WHILE low < high DO" and is now "WHILE low ≤ high DO". Python line 4 was "while low < high:" and is now "while low <= high:". Flowchart box 4 was "low < high ?" and is now "low ≤ high ?". Notation checks only in scribe mode: no tests, no feedback.');
    expect(pyLines(e)[3]).toBe('    while low <= high:');
    expect(cmd(e, 'undo').say).toMatch(/^Undone\./);
    expect(pyLines(e)[3]).toBe('    while low < high:');
  });

  it('empty document: every command says to dictate first, nothing crashes', () => {
    const e = fresh();
    for (const t of ['read the pseudocode', 'read the python', 'read the flowchart', 'read the algorithm', 'read line 3', 'run the tests', 'check my answer', CODE_SCRIPT.fixLoop, 'change line 2 to low is one', 'delete line 2', 'add x is one after line 1', 'export python', 'export html', CODE_SCRIPT.studentTest, 'where is the bug']) {
      const r = cmd(e, t);
      expect(r.ok).toBe(false);
      expect(r.say).toMatch(/Dictate the algorithm first/);
    }
    expect(cmd(e, 'undo')).toMatchObject({ ok: false, say: 'Nothing to undo.' });
    expect(e.store.all()).toEqual([]);
  });

  it('the algorithm and its views are linked: not deleted one at a time; "delete everything" asks first', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.indian);
    expect(cmd(e, 'delete the pseudocode')).toMatchObject({ ok: false });
    expect(cmd(e, 'delete the pseudocode').say).toMatch(/linked to the rest of the algorithm/);
    expect(e.store.all()).toHaveLength(4);
    const r = cmd(e, 'delete everything');
    expect(r.kind).toBe('confirm');
    expect(e.handle('yes').ok).toBe(true);
    expect(e.store.all()).toHaveLength(0);
    cmd(e, 'undo');
    expect(e.store.all()).toHaveLength(4);
  });

  it('reset starts a new document: the old one is in the op log and undo does not cross it', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.natural);
    const ops = e.store.ops().length;
    e.store.reset();
    expect(e.store.all()).toHaveLength(0);
    expect(e.store.ops().length).toBeGreaterThan(ops);
    expect(e.store.verifyLog()).toBe(true);
    expect(cmd(e, 'undo').ok).toBe(false);
    e.handle(CODE_SCRIPT.bug);
    expect(pyLines(e).join('\n')).toMatch(/elif mid < target/);
  });
});

function pyLinesOf(text: string) {
  return renderPython(addDictation(undefined, text) as AlgorithmPayload).map((l) => l.text).join('\n');
}

// ---------------------------------------------------------------------------------------------
describe('never lose words: unread sentences', () => {
  it('an unreadable middle sentence is kept as typed, amber, in the review queue, visible in all three views, and the algorithm says it is incomplete', () => {
    const e = fresh();
    const r = e.handle(CODE_SCRIPT.unreadable);
    const a = alg(e);
    expect(hasUnread(a)).toBe(true);
    const un = unreadOf(a);
    expect(un.map((u) => u.text)).toEqual(['Then wibble the flarp sideways', 'After the loop']);
    expect(doc(e).alg.amber).toBe(true);
    expect(e.reviewQueue().map((n) => n.type)).toContain(TYPES.algorithm);
    expect(pyLines(e).join('\n')).toBe('def binary_search(items, target):\n    low = 0\n    # UNREAD: Then wibble the flarp sideways\n    # UNREAD: After the loop\n    return -1');
    expect(doc(e).pseudo.payload.lines[2].text).toBe('    UNREAD: Then wibble the flarp sideways');
    expect(doc(e).flow.payload.scene.nodes.filter((n) => n.kind === 'raw').map((n) => n.text)).toEqual(['unread: Then wibble the flarp sideways', 'unread: After the loop']);
    // the three views still agree about what they show
    expect(structureOf(doc(e)).ok).toBe(true);
    // the tests are not run on words that were not understood
    const t = checkOf(e, 'code.tests')!;
    expect(t.verdict).toBe('unchecked');
    expect(t.detail).toMatch(/2 sentences were not understood, so the algorithm is incomplete and the tests were not run/);
    // and it says so, instead of reading back a complete-looking algorithm
    expect(r.say).toMatch(/2 sentences could not be read and are kept exactly as typed \(amber, in the review queue\)\. The algorithm is INCOMPLETE: nothing was guessed and no step was added for you\./);
    expect(cmd(e, 'read the algorithm').say).toMatch(/2 sentences were not understood and are kept as typed, so the algorithm is incomplete: “Then wibble the flarp sideways”; “After the loop”\./);
    expect(r.politeness).toBe('assertive');
  });

  it('the Python export of an algorithm with unread words is still valid Python (a comment-only block gets pass)', () => {
    const a = addDictation(undefined, 'Binary search. Inputs are items and target. Wibble the flarp.') as AlgorithmPayload;
    expect(renderPython(a).map((l) => l.text)).toEqual(['def binary_search(items, target):', '    # UNREAD: Wibble the flarp', '    pass']);
    expect(renderPseudo(a).map((l) => l.text)).toEqual(['FUNCTION binary_search(items, target)', '    UNREAD: Wibble the flarp']);
    const v = deriveViews(a);
    expect(compareViews(v.pseudo.lines, v.py.lines, v.flow.scene).ok).toBe(true);
  });

  it('text that cannot be read at all, with no algorithm yet, is kept raw (amber) and nothing is made', () => {
    const e = fresh();
    for (const said of ['low is', '))) (((', 'while low is less than high']) {
      const f = fresh();
      const r = f.handle(said);
      expect(f.store.all().map((n) => n.type)).toEqual([TYPES.raw]);
      expect(f.store.all()[0].amber).toBe(true);
      expect(f.store.all()[0].payload).toMatchObject({ kind: 'raw', text: said });
      expect(r.say).toMatch(/^I could not read that: .*Your words are kept exactly as typed \(amber\) and added to the review queue\. Nothing was guessed and no algorithm was made\./);
      expect(f.reviewQueue()).toHaveLength(1);
      expect(f.store.all()[0].validation.status).toBe('unchecked');
    }
    expect(e.handle('...').ok).toBe(true);
    expect(e.handle('   ').ok).toBe(false);
  });

  it('unreadable text after an algorithm exists is added as a visible unread step, not dropped', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.indian);
    e.handle('then do the clever thing');
    expect(unreadOf(alg(e))).toHaveLength(1);
    expect(pyLines(e).join('\n')).toMatch(/# UNREAD: then do the clever thing/);
    expect(checkOf(e, 'code.tests')!.verdict).toBe('unchecked');
    expect(doc(e).alg.amber).toBe(true);
    // it is resolved only by the student: replace that line by a step they can say
    const n = doc(e).pseudo.payload.lines.find((l) => l.role === 'raw')!.n;
    expect(cmd(e, `change line ${n} to return minus one`).ok).toBe(true);
    expect(unreadOf(alg(e))).toHaveLength(0);
    expect(doc(e).alg.amber).toBeUndefined();
  });

  it('adversarial text does not throw: while with no body, stray otherwise, stray closer, numbers, symbols', () => {
    for (const t of ['while low is less than high', 'otherwise return one', 'after the loop', 'end if', 'if', 'return return return', 'set to', 'set low to', '12345', '))) ((( ]]]', 'low is is is', 'if low is zero then then then', 'while', 'test', 'test:', 'inputs are', 'a'.repeat(5000), 'low is 99999999999999999999999999', 'set low to one plus plus two', 'set x to floor of']) {
      const e = fresh();
      e.handle(HEAD + 'low is zero');
      expect(() => e.handle(t)).not.toThrow();
      expect(e.store.verifyLog()).toBe(true);
      // the views always re-derive and agree
      expect(docOf(e.store)).toBeTruthy();
      expect(structureOf(doc(e)).ok).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe('modes: scribe and assessment run no tests, no localisation, no hints', () => {
  const FORBIDDEN_WORDS = /Test failed|tests? passed|suspicious|Ochiai|AI test|heuristic|expected \d|Which do you mean|linear search/i;
  const allSpeech = (e: Engine) => [
    ...['read the algorithm', 'read the pseudocode', 'read the python', 'read the flowchart', 'read line 9', 'read what changed', 'where am I', 'status'].map((c) => cmd(e, c).say),
  ].join(' ');

  it.each(['scribe', 'assessment'] as const)('%s mode: notation compiles; nothing is run, localised or hinted', (mode) => {
    const e = fresh(mode);
    const r = e.handle(CODE_SCRIPT.bug);
    expect(r.ok).toBe(true);
    expect(r.say).toMatch(new RegExp(`Notation checks only in ${mode} mode: no tests, no feedback\\.`));
    expect(r.say).not.toMatch(FORBIDDEN_WORDS);
    expect(r.politeness).toBe('polite');
    for (const n of e.store.all()) {
      expect(n.validation.status).toBe('unchecked');
      expect(n.validation.checks).toHaveLength(1);
      expect(n.validation.checks[0].checker).toBe('notation.wellformed@1');
      expect(n.validation.checks[0].detail).toMatch(new RegExp(`Content checks are off in ${mode} mode\\.`));
      expect(e.store.withheld(n.id)).toBeUndefined();
    }
    expect(checkOf(e, 'code.tests')).toBeUndefined();
    expect(checkOf(e, 'code.localise')).toBeUndefined();
    expect(allSpeech(e)).not.toMatch(FORBIDDEN_WORDS);
    // the test dictation is stored as the student's words and is not run
    const t = cmd(e, CODE_SCRIPT.studentTest);
    expect(t.ok).toBe(true);
    expect(t.say).toMatch(/It is stored with your words and is not run in this mode\./);
    expect(t.say).not.toMatch(FORBIDDEN_WORDS);
    expect(alg(e).tests).toHaveLength(1);
    expect(checkOf(e, 'code.tests')).toBeUndefined();
  });

  it.each(['scribe', 'assessment'] as const)('%s mode: "run the tests" and its relatives are refused with policy_forbidden', (mode) => {
    const e = fresh(mode);
    e.handle(CODE_SCRIPT.bug);
    const ops = e.store.ops().length;
    for (const t of ['run the tests', 'Run the tests', 'run my tests', 'run the AI tests', 'check my answer', 'check', 'test it', 'where is the bug', 'what is suspicious', 'explain the failure', 'run tests']) {
      const r = cmd(e, t);
      expect(r).toMatchObject({ ok: false, code: 'policy_forbidden', politeness: 'assertive' });
      expect(r.say).toMatch(new RegExp(`is not available in ${mode} mode\\.`));
    }
    expect(e.store.ops().length).toBe(ops);
  });

  it('T3/T4, AI proposals and polish are refused by the op validator, whatever the caller says', () => {
    const e = fresh('scribe');
    e.handle(CODE_SCRIPT.natural);
    const d = doc(e);
    expect(() => e.store.apply([{ kind: 'replace_subtree', target: d.alg.id, after: d.alg.payload, transform: 'T4', actor: 'ai_proposal', label: 'add tests' }], 'x')).toThrow(/never allowed in scribe mode/);
    expect(() => e.store.apply([{ kind: 'replace_subtree', target: d.alg.id, after: d.alg.payload, transform: 'T2', actor: 'student', label: 'polish' }], 'x')).toThrow(/Language polish \(T2\) is off/);
  });

  it('practice -> scribe: test results and localisation do not carry over (validation, node speech, document)', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.bug);
    cmd(e, CODE_SCRIPT.studentTest);
    expect(checkOf(e, 'code.tests')!.verdict).toBe('conflict');
    expect(checkOf(e, 'code.localise')).toBeTruthy();
    expect(doc(e).alg.validation.status).toBe('conflict');
    e.setMode('scribe');
    for (const n of e.store.all()) expect(n.validation.checks.map((c) => c.checker)).toEqual(['notation.wellformed@1']);
    expect(doc(e).alg.validation.status).toBe('unchecked');
    expect(JSON.stringify(e.store.all().map((n) => n.validation))).not.toMatch(FORBIDDEN_WORDS);
    expect(allSpeech(e)).not.toMatch(FORBIDDEN_WORDS);
    for (const n of e.store.all()) expect(e.describe(n, 'brief')).not.toMatch(FORBIDDEN_WORDS);
    expect(e.reviewQueue()).toEqual([]);
    expect(cmd(e, 'read what changed').say).not.toMatch(FORBIDDEN_WORDS);
    // and back: the same algorithm is checked again
    e.setMode('practice');
    expect(checkOf(e, 'code.tests')!.verdict).toBe('conflict');
    expect(checkOf(e, 'code.localise')).toBeTruthy();
    expect(e.reviewQueue().length).toBeGreaterThan(0);
  });

  it('scribe -> practice -> scribe -> assessment: the switch is an undo boundary and nothing is withheld', () => {
    const e = fresh('scribe');
    e.handle(CODE_SCRIPT.natural);
    cmd(e, CODE_SCRIPT.fixLoop);
    e.setMode('practice');
    expect(e.store.canUndo()).toBe(false);
    expect(checkOf(e, 'code.tests')!.verdict).toBe('consistent');
    e.setMode('assessment');
    expect(checkOf(e, 'code.tests')).toBeUndefined();
    expect(e.store.all().every((n) => !e.store.withheld(n.id))).toBe(true);
  });

  it('exports are available in every mode, and are exactly the answer', () => {
    for (const mode of ['practice', 'scribe', 'assessment'] as const) {
      const e = fresh(mode);
      e.handle(CODE_SCRIPT.natural);
      expect(cmd(e, 'export python').say).toBe('The Python file is ready: 12 lines, exactly the Python shown, in binary_search.py. Use the Export Python button to download it.');
      expect(cmd(e, 'export html').say).toMatch(/It holds your answer only, with no test results/);
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe('grounding in exam modes: legitimate work is accepted, tampered payloads are refused', () => {
  it('accepts dictation, a student test, voice edits, undo and unread sentences in scribe mode', () => {
    const e = fresh('scribe');
    expect(e.handle(CODE_SCRIPT.natural).ok).toBe(true);
    expect(cmd(e, CODE_SCRIPT.studentTest).ok).toBe(true);
    expect(cmd(e, CODE_SCRIPT.fixLoop).ok).toBe(true);
    expect(cmd(e, 'change line 9 to set low to mid plus two').ok).toBe(true);
    expect(cmd(e, 'delete line 5').ok).toBe(true);
    expect(cmd(e, 'add set mid to zero after line 4').ok).toBe(true);
    expect(cmd(e, 'undo the last two').ok).toBe(true);
    expect(e.handle('then wibble the flarp').ok).toBe(true);
    expect(e.store.all().every((n) => !e.store.withheld(n.id))).toBe(true);
    expect(doc(e).alg.amber).toBe(true);
    expect(e.store.verifyLog()).toBe(true);
  });

  it('accepts a raw node and an unread-only dictation under grounding', () => {
    const e = fresh('assessment');
    e.handle('low is');
    expect(e.store.all().map((n) => n.type)).toEqual([TYPES.raw]);
    expect(e.store.withheld(e.store.all()[0].id)).toBeUndefined();
  });

  const tamper = (mutate: (e: Engine, d: ReturnType<typeof doc>) => void) => {
    const e = fresh('scribe');
    e.handle(CODE_SCRIPT.natural);
    expect(() => mutate(e, doc(e))).toThrow(/grounding check/);
    // nothing was applied
    expect(pyLinesOf(CODE_SCRIPT.natural)).toBe(pyLines(e).join('\n'));
  };
  const swap = (e: Engine, id: string, after: unknown, label = 'forged') => e.store.apply([{ kind: 'replace_subtree', target: id, after, transform: 'T1', actor: 'system', label }], label);

  it('refuses a Python view that is not what the words compile to', () => tamper((e, d) => swap(e, d.py.id, { ...d.py.payload, lines: d.py.payload.lines.map((l) => (l.n === 4 ? { ...l, text: '    while low <= high:' } : l)) })));
  it('refuses a flowchart with a forged box', () => tamper((e, d) => swap(e, d.flow.id, { ...d.flow.payload, scene: { ...d.flow.payload.scene, nodes: d.flow.payload.scene.nodes.map((n) => (n.n === 2 ? { ...n, text: 'low ← 1' } : n)) } })));
  it('refuses a pseudocode view with a forged line', () => tamper((e, d) => swap(e, d.pseudo.id, { ...d.pseudo.payload, lines: d.pseudo.payload.lines.slice(0, 5) })));
  it('refuses an algorithm with a step the words never said (an "AI addition")', () =>
    tamper((e, d) => swap(e, d.alg.id, { ...d.alg.payload, body: [{ id: 's99', k: 'assign', name: 'low', expr: { k: 'num', v: 0 }, words: 'low is zero' }, ...d.alg.payload.body] })));
  it('refuses an AI test smuggled into the student tests', () =>
    tamper((e, d) => swap(e, d.alg.id, { ...d.alg.payload, tests: [{ id: 't50', items: [1, 2, 3], target: 2, expect: 1, words: 'AI test' }] })));
  it('refuses a different title or name than the words give', () => tamper((e, d) => swap(e, d.alg.id, { ...d.alg.payload, name: 'solve', title: 'solve' })));
  it('refuses a node with an unregistered type (no grounding rule: fail closed)', () =>
    tamper((e, d) => {
      const n = makeNode({ type: 'code.aitest', payload: { items: [1], target: 1, expected: 0 }, spoken_names: ['the ai test'], source: { utterances: [d.alg.source.utterances[0]], transform: 'T1' } }, e.store);
      e.store.apply([{ kind: 'insert', target: n.id, node: n, transform: 'T1', actor: 'system', label: 'ai test' }], 'ai test');
    }));
  it('refuses a node that cites no words, and an amber flag that does not match', () => {
    tamper((e, d) => e.store.apply([{ kind: 'set_attr', target: d.alg.id, attr: 'amber', after: true, transform: 'T1', actor: 'student', label: 'flag' }], 'flag'));
    tamper((e, d) => e.store.apply([{ kind: 'set_attr', target: d.alg.id, attr: 'source', after: { utterances: [], transform: 'T1' }, transform: 'T1', actor: 'student', label: 'cites nothing' }], 'x'));
    tamper((e, d) => e.store.apply([{ kind: 'set_attr', target: d.py.id, attr: 'validation', after: { status: 'verified', checks: [] }, transform: 'T1', actor: 'system', label: 'x' }], 'x'));
  });
  it('refuses a derived view whose sources are not the sources of the algorithm', () =>
    tamper((e, d) => e.store.apply([{ kind: 'set_attr', target: d.py.id, attr: 'source', after: { utterances: [], transform: 'T1' }, transform: 'T1', actor: 'system', label: 'x' }], 'x')));
  it('refuses a raw node whose text is not the words it cites', () => {
    const e = fresh('scribe');
    e.handle(CODE_SCRIPT.natural);
    const n = makeNode({ type: TYPES.raw, payload: { kind: 'raw', text: 'something else', reason: 'x' }, spoken_names: ['the unread text'], source: { utterances: [{ id: 1, span: [0, 5] }], transform: 'T0' }, amber: true }, e.store);
    expect(() => e.store.apply([{ kind: 'insert', target: n.id, node: n, transform: 'T0', actor: 'student', label: 'raw' }], 'raw')).toThrow(/grounding check/);
  });
  it('refuses an edit command that does not replay from the ledger (the cited command text is not an edit)', () => {
    const e = fresh('scribe');
    e.handle(CODE_SCRIPT.natural);
    const d = doc(e);
    const entry = e.store.ledger.append('read the pseudocode', { kind: 'command' });
    const specs = [
      { kind: 'replace_subtree' as const, target: d.alg.id, after: { ...d.alg.payload, body: d.alg.payload.body.slice(1) }, transform: 'T1' as const, actor: 'student' as const, label: 'x' },
      { kind: 'set_attr' as const, target: d.alg.id, attr: 'source', after: { utterances: [...d.alg.source.utterances, { id: entry.seq, span: [0, entry.text.length] }], transform: 'T1' }, transform: 'T1' as const, actor: 'student' as const, label: 'x' },
    ];
    expect(() => e.store.apply(specs, 'x')).toThrow(/grounding check/);
  });

  it('in practice mode the same forged payload is not blocked by grounding, but the validator flags it', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.natural);
    const d = doc(e);
    swap(e, d.py.id, { ...d.py.payload, lines: d.py.payload.lines.map((l) => (l.n === 4 ? { ...l, text: '    while low <= high:' } : l)) });
    expect(e.store.get(d.py.id)!.validation.status).toBe('conflict');
    e.setMode('scribe'); // a forged node is withheld once exam rules apply
    expect(e.store.withheld(d.py.id)).toMatch(/content is not what the cited words compile to/);
    expect(e.describe(e.store.get(d.py.id)!)).toMatch(/is withheld in scribe mode/);
  });
});

describe('validator unit checks', () => {
  it('testChecks is pure over the stored views', () => {
    const e = fresh();
    e.handle(CODE_SCRIPT.natural);
    const d = doc(e);
    const b = behave(d.alg.payload, structureOf(d), d.py.payload.lines);
    expect(testChecks(d, b).map((c) => c.checker)).toEqual(['code.tests@1', 'code.localise-ochiai@1']);
    expect(validateCode(d.alg, e.store).checks.map((c) => c.checker)).toEqual(['code.cfg-compare@1', 'code.tests@1', 'code.localise-ochiai@1']);
  });
});

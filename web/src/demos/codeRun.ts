// Demo 4, Code: the in-browser interpreter, the test suites and the fault localisation (build-spec M7).
//
// This is NOT CPython and it is not Pyodide (Pyodide is not bundled, so the app works offline).
// It runs the AST parsed from the Python TEXT of the Python view, a small subset: one function,
// integers, floats, booleans, None, lists, len(), + - * / // %, comparisons, and/or/not,
// if/elif/else, while, return. It follows Python's own rules where the subset reaches them:
// floor division, negative indexing, IndexError, TypeError for a float index, NameError and
// UnboundLocalError for unset variables, ZeroDivisionError.
//
// A run ends one of four ways: it returned a value, it raised an error, the same machine state
// came round again at a loop head (provably endless, because nothing outside the state can
// change what happens next), or it ran out of steps or time (then it is NOT known: Unchecked,
// never a pass and never a fail).

import { Expr, Stmt, StudentTest } from './codeTypes';
import { PyProgram, PyStmt } from './codeParse';

export class PyFloat {
  constructor(public v: number) {}
}
export type Val = number | PyFloat | boolean | null | Val[];

export class PyError extends Error {
  constructor(public pyName: string, message: string, public line: number) {
    super(message);
  }
}
class Budget extends Error {
  constructor(public reason: 'steps' | 'time' | 'range') {
    super(reason);
  }
}
class Endless extends Error {
  constructor(public line: number) {
    super('endless');
  }
}

export const typeName = (v: Val): string => (typeof v === 'number' ? 'int' : v instanceof PyFloat ? 'float' : typeof v === 'boolean' ? 'bool' : v === null ? 'NoneType' : 'list');
const floatRepr = (n: number) => (Object.is(n, -0) ? '-0.0' : Number.isNaN(n) ? 'nan' : !Number.isFinite(n) ? (n > 0 ? 'inf' : '-inf') : Number.isInteger(n) && Math.abs(n) < 1e16 ? `${n}.0` : String(n));
export function repr(v: Val): string {
  if (typeof v === 'number') return String(v);
  if (v instanceof PyFloat) return floatRepr(v.v);
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (v === null) return 'None';
  return `[${v.map(repr).join(', ')}]`;
}

const truthy = (v: Val): boolean => (typeof v === 'number' ? v !== 0 : v instanceof PyFloat ? v.v !== 0 : typeof v === 'boolean' ? v : v === null ? false : v.length > 0);
const numeric = (v: Val): { n: number; f: boolean } | undefined =>
  typeof v === 'number' ? { n: v, f: false } : typeof v === 'boolean' ? { n: v ? 1 : 0, f: false } : v instanceof PyFloat ? { n: v.v, f: true } : undefined;
const same = (a: Val, b: Val): boolean => {
  const x = numeric(a);
  const y = numeric(b);
  if (x && y) return x.n === y.n;
  if (a === null || b === null) return a === b;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((e, i) => same(e, b[i]));
  return false;
};

function assignedNames(body: PyStmt[], out = new Set<string>()): Set<string> {
  for (const s of body) {
    if (s.k === 'assign') out.add(s.name);
    if (s.k === 'if') { assignedNames(s.then, out); assignedNames(s.orelse, out); }
    if (s.k === 'while') assignedNames(s.body, out);
  }
  return out;
}

export interface RunOpts {
  maxSteps?: number;
  deadline?: number; // absolute, in the units of `now`
  now?: () => number;
}
export type Outcome =
  | { status: 'ok'; value: Val }
  | { status: 'error'; name: string; message: string; line: number }
  | { status: 'endless'; line: number }
  | { status: 'budget'; reason: 'steps' | 'time' | 'range' };
export type RunResult = Outcome & { lines: Set<number>; branches: Set<string>; last: number; steps: number };

export const DEFAULT_STEPS = 20000;
export const DEFAULT_BUDGET_MS = 2000;

export function runProgram(prog: PyProgram, args: Val[], o: RunOpts = {}): RunResult {
  const lines = new Set<number>();
  const branches = new Set<string>();
  let last = 0;
  let steps = 0;
  const maxSteps = o.maxSteps ?? DEFAULT_STEPS;
  const now = o.now ?? (() => Date.now());
  const assigned = assignedNames(prog.body);
  const env = new Map<string, Val>();
  const seen = new Set<string>();
  let cur = prog.headerLine;

  const err = (name: string, msg: string): never => {
    throw new PyError(name, msg, cur);
  };
  const tick = () => {
    if (++steps > maxSteps) throw new Budget('steps');
    if ((steps & 31) === 0 && o.deadline !== undefined && now() > o.deadline) throw new Budget('time');
  };
  const safe = (n: number): number => {
    if (!Number.isSafeInteger(n)) throw new Budget('range');
    return n;
  };
  const envKey = () => [...env.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${repr(v)}`).join(';');

  const arith = (op: string, a: Val, b: Val): Val => {
    if (op === '+' && Array.isArray(a) && Array.isArray(b)) return [...a, ...b];
    if (op === '+' && Array.isArray(a)) return err('TypeError', `can only concatenate list (not "${typeName(b)}") to list`);
    const x = numeric(a);
    const y = numeric(b);
    if (!x || !y) return err('TypeError', `unsupported operand type(s) for ${op}: '${typeName(a)}' and '${typeName(b)}'`);
    const fl = x.f || y.f;
    const wrap = (n: number): Val => (fl ? new PyFloat(n) : safe(n));
    switch (op) {
      case '+': return wrap(x.n + y.n);
      case '-': return wrap(x.n - y.n);
      case '*': return wrap(x.n * y.n);
      case '/':
        if (y.n === 0) return err('ZeroDivisionError', 'division by zero');
        return new PyFloat(x.n / y.n);
      case '//':
        if (y.n === 0) return err('ZeroDivisionError', fl ? 'float floor division by zero' : 'integer division or modulo by zero');
        return wrap(Math.floor(x.n / y.n));
      case '%': {
        if (y.n === 0) return err('ZeroDivisionError', fl ? 'float modulo' : 'integer modulo by zero');
        let r = x.n % y.n;
        if (r !== 0 && r < 0 !== y.n < 0) r += y.n;
        return wrap(r);
      }
    }
    return err('SystemError', `unknown operator ${op}`);
  };
  const compare = (op: string, a: Val, b: Val): boolean => {
    if (op === '==') return same(a, b);
    if (op === '!=') return !same(a, b);
    const x = numeric(a);
    const y = numeric(b);
    if (!x || !y) return err('TypeError', `'${op}' not supported between instances of '${typeName(a)}' and '${typeName(b)}'`);
    return op === '<' ? x.n < y.n : op === '<=' ? x.n <= y.n : op === '>' ? x.n > y.n : x.n >= y.n;
  };

  const ev = (e: Expr): Val => {
    switch (e.k) {
      case 'num': return e.f ? new PyFloat(e.v) : e.v;
      case 'bool': return e.v;
      case 'none': return null;
      case 'var': {
        if (env.has(e.name)) return env.get(e.name)!;
        if (assigned.has(e.name)) return err('UnboundLocalError', `cannot access local variable '${e.name}' where it is not associated with a value`);
        return err('NameError', `name '${e.name}' is not defined`);
      }
      case 'len': {
        const v = ev(e.arg);
        if (!Array.isArray(v)) return err('TypeError', `object of type '${typeName(v)}' has no len()`);
        return v.length;
      }
      case 'index': {
        const a = ev(e.arr);
        const i = ev(e.idx);
        if (!Array.isArray(a)) return err('TypeError', `'${typeName(a)}' object is not subscriptable`);
        if (typeof i !== 'number' && typeof i !== 'boolean') return err('TypeError', `list indices must be integers or slices, not ${typeName(i)}`);
        let k = typeof i === 'boolean' ? (i ? 1 : 0) : i;
        if (k < 0) k += a.length;
        if (k < 0 || k >= a.length) return err('IndexError', 'list index out of range');
        return a[k];
      }
      case 'neg': {
        const v = ev(e.e);
        const n = numeric(v);
        if (!n) return err('TypeError', `bad operand type for unary -: '${typeName(v)}'`);
        return n.f ? new PyFloat(-n.n) : -n.n === 0 ? 0 : -n.n;
      }
      case 'not': return !truthy(ev(e.e));
      case 'and': { const l = ev(e.l); return truthy(l) ? ev(e.r) : l; }
      case 'or': { const l = ev(e.l); return truthy(l) ? l : ev(e.r); }
      case 'bin': {
        const l = ev(e.l);
        const r = ev(e.r);
        return ['<', '<=', '>', '>=', '==', '!='].includes(e.op) ? compare(e.op, l, r) : arith(e.op, l, r);
      }
    }
  };

  type Done = { value: Val } | undefined;
  const block = (xs: PyStmt[]): Done => {
    for (const s of xs) {
      const d = stmt(s);
      if (d) return d;
    }
    return undefined;
  };
  const stmt = (s: PyStmt): Done => {
    switch (s.k) {
      case 'pass': case 'raw': return undefined;
      case 'assign': tick(); cur = s.line; last = s.line; lines.add(s.line); env.set(s.name, ev(s.expr)); return undefined;
      case 'return': tick(); cur = s.line; last = s.line; lines.add(s.line); return { value: s.expr ? ev(s.expr) : null };
      case 'if': {
        tick(); cur = s.line; last = s.line; lines.add(s.line);
        const c = truthy(ev(s.cond));
        branches.add(`B${s.line}${c ? 'T' : 'F'}`);
        return block(c ? s.then : s.orelse);
      }
      case 'while':
        for (;;) {
          cur = s.line;
          const key = `${s.line}|${envKey()}`;
          if (seen.has(key)) throw new Endless(s.line);
          seen.add(key);
          tick(); last = s.line; lines.add(s.line);
          const c = truthy(ev(s.cond));
          branches.add(`B${s.line}${c ? 'T' : 'F'}`);
          if (!c) return undefined;
          const d = block(s.body);
          if (d) return d;
        }
    }
  };

  const finish = (r: Outcome): RunResult => ({ ...r, lines, branches, last, steps });
  try {
    if (args.length !== prog.params.length) {
      const n = prog.params.length;
      const missing = prog.params.slice(args.length);
      if (args.length < n) return finish({ status: 'error', name: 'TypeError', message: `${prog.name}() missing ${missing.length} required positional argument${missing.length === 1 ? '' : 's'}: ${missing.map((m) => `'${m}'`).join(' and ')}`, line: prog.headerLine });
      return finish({ status: 'error', name: 'TypeError', message: `${prog.name}() takes ${n} positional argument${n === 1 ? '' : 's'} but ${args.length} ${args.length === 1 ? 'was' : 'were'} given`, line: prog.headerLine });
    }
    prog.params.forEach((p, i) => env.set(p, args[i]));
    const d = block(prog.body);
    return finish({ status: 'ok', value: d ? d.value : null });
  } catch (e) {
    if (e instanceof PyError) return finish({ status: 'error', name: e.pyName, message: e.message, line: e.line });
    if (e instanceof Budget) return finish({ status: 'budget', reason: e.reason });
    if (e instanceof Endless) return finish({ status: 'endless', line: e.line });
    throw e;
  }
}

// ------------------------------------------------------------------ tests
export interface CodeTest {
  id: string;
  label: 'student' | 'AI';
  items: number[];
  target: number;
  expected: number;
}
export type Verdict3 = 'pass' | 'fail' | 'budget';
export interface TestRun extends CodeTest {
  outcome: Verdict3;
  got: string; // what happened, in words
  line?: number; // Python line where it failed or stopped
  unsorted: boolean;
  lines: number[];
  branches: string[];
  last: number;
  infinite?: boolean;
  errorName?: string;
}

/** The oracle for every AI test: a trivial linear search (first index of the target, else -1). */
export function linearSearch(items: number[], target: number): number {
  for (let i = 0; i < items.length; i++) if (items[i] === target) return i;
  return -1;
}
export const ORACLE_NOTE = 'AI tests take their expected answer from a plain linear search: the index of the target in the list, or -1 when it is not there. Their lists are sorted and have no repeats.';

const AI_LISTS: { items: number[]; targets: number[] }[] = [
  { items: [], targets: [3] },
  { items: [5], targets: [5, 1, 9] },
  { items: [1, 3], targets: [1, 3, 0, 2, 4] },
  { items: [1, 3, 5, 7, 9], targets: [1, 3, 5, 7, 9, 0, 2, 4, 6, 8, 10] },
  { items: [1, 3, 5, 7, 9, 11, 13, 15], targets: [1, 7, 15, 0, 8, 16] },
];
export function aiTests(): CodeTest[] {
  const out: CodeTest[] = [];
  for (const l of AI_LISTS) for (const t of l.targets) out.push({ id: `a${out.length + 1}`, label: 'AI', items: l.items, target: t, expected: linearSearch(l.items, t) });
  return out;
}
export const studentTests = (ts: StudentTest[]): CodeTest[] => ts.map((t) => ({ id: t.id, label: 'student', items: t.items, target: t.target, expected: t.expect }));

const isSorted = (xs: number[]) => xs.every((x, i) => i === 0 || xs[i - 1] < x);
const arg = (items: number[]): Val => [...items];

export function runSuite(prog: PyProgram, tests: CodeTest[], o: { maxSteps?: number; budgetMs?: number; now?: () => number } = {}): TestRun[] {
  const now = o.now ?? (() => Date.now());
  const deadline = now() + (o.budgetMs ?? DEFAULT_BUDGET_MS);
  return tests.map((t): TestRun => {
    const base = { ...t, unsorted: !isSorted(t.items), lines: [] as number[], branches: [] as string[], last: 0 };
    if (now() > deadline) return { ...base, outcome: 'budget', got: 'not run: the 2 second budget for the whole test run was used up' };
    const r = runProgram(prog, [arg(t.items), t.target], { maxSteps: o.maxSteps, deadline, now });
    const cov = { lines: [...r.lines].sort((a, b) => a - b), branches: [...r.branches].sort(), last: r.last };
    if (r.status === 'budget') {
      const why = r.reason === 'time' ? 'ran past the 2 second budget' : r.reason === 'steps' ? `used all ${o.maxSteps ?? DEFAULT_STEPS} allowed steps without finishing` : 'needed an integer larger than this interpreter handles';
      return { ...base, ...cov, outcome: 'budget', got: `unknown: it ${why}` };
    }
    if (r.status === 'endless') return { ...base, ...cov, outcome: 'fail', infinite: true, line: r.line, got: `an endless loop: the same values came round again at the loop on Python line ${r.line}` };
    if (r.status === 'error') return { ...base, ...cov, outcome: 'fail', line: r.line, errorName: r.name, got: `${r.name}${r.name === 'UnboundLocalError' ? ' (a kind of NameError)' : ''}: ${r.message}` };
    const n = numeric(r.value);
    const ok = !!n && !Array.isArray(r.value) && n.n === t.expected;
    return { ...base, ...cov, outcome: ok ? 'pass' : 'fail', got: repr(r.value) };
  });
}

export const listText = (xs: number[]) => `[${xs.join(', ')}]`;
export const describeTest = (t: Pick<CodeTest, 'items' | 'target'>) => `items ${listText(t.items)}, target ${t.target}`;

// ------------------------------------------------------------------ spectrum-based localisation (Ochiai)
export interface Guard {
  stmt: string; // the if / while whose block this statement is in
  edge: 'T' | 'F';
}
export function guardsOf(body: Stmt[]): Map<string, Guard> {
  const g = new Map<string, Guard>();
  const walk = (xs: Stmt[], guard?: Guard) => {
    for (const s of xs) {
      if (guard) g.set(s.id, guard);
      if (s.k === 'if') { walk(s.then, { stmt: s.id, edge: 'T' }); walk(s.orelse, { stmt: s.id, edge: 'F' }); }
      if (s.k === 'while') walk(s.body, { stmt: s.id, edge: 'T' });
    }
  };
  walk(body);
  return g;
}

export interface Suspect {
  stmt: string;
  score: number; // Ochiai, 0..1
  edge: number; // the same measure on the branch edge that leads here (or on its own branches)
  ends: number; // share of failing runs that stopped on this statement
  ef: number;
  ep: number;
  tied: boolean;
}
const ochiai = (ef: number, ep: number, F: number) => (ef === 0 ? 0 : ef / Math.sqrt(F * (ef + ep)));

/**
 * Ochiai over the statements the passing and failing runs executed. Ties are broken
 * deterministically, by legitimate coverage and not by any knowledge of the bug:
 *   1. the Ochiai score of the statement;
 *   2. the Ochiai score of the branch edge that leads to it (or of its own branches);
 *   3. the share of failing runs that stopped on it (where an error was raised);
 *   4. program order.
 * Budget runs are left out: nobody knows whether they pass.
 */
export function localise(runs: TestRun[], lineToStmt: Map<number, string>, order: string[], guards: Map<string, Guard>): Suspect[] {
  const known = runs.filter((r) => r.outcome !== 'budget');
  const F = known.filter((r) => r.outcome === 'fail').length;
  if (!F) return [];
  const stmtsOf = (r: TestRun) => new Set(r.lines.map((l) => lineToStmt.get(l)).filter((x): x is string => !!x));
  const edgesOf = (r: TestRun) => new Set(r.branches.map((b) => { const m = b.match(/^B(\d+)([TF])$/); const s = m ? lineToStmt.get(+m[1]) : undefined; return s ? `${s}:${m![2]}` : ''; }).filter(Boolean));
  const cov = known.map((r) => ({ fail: r.outcome === 'fail', s: stmtsOf(r), e: edgesOf(r), last: lineToStmt.get(r.last) }));
  const count = (has: (c: (typeof cov)[number]) => boolean) => {
    let ef = 0;
    let ep = 0;
    for (const c of cov) if (has(c)) c.fail ? ef++ : ep++;
    return { ef, ep };
  };
  const out: Suspect[] = order.map((id) => {
    const { ef, ep } = count((c) => c.s.has(id));
    const edgeScore = (key: string) => { const x = count((c) => c.e.has(key)); return ochiai(x.ef, x.ep, F); };
    const g = guards.get(id);
    const own = Math.max(edgeScore(`${id}:T`), edgeScore(`${id}:F`));
    const lead = g ? edgeScore(`${g.stmt}:${g.edge}`) : 0;
    const ends = cov.filter((c) => c.fail && c.last === id).length / F;
    return { stmt: id, score: ochiai(ef, ep, F), edge: Math.max(own, lead), ends, ef, ep, tied: false };
  });
  const pos = new Map(order.map((id, i) => [id, i]));
  out.sort((a, b) => b.score - a.score || b.edge - a.edge || b.ends - a.ends || pos.get(a.stmt)! - pos.get(b.stmt)!);
  const ranked = out.filter((s) => s.score > 0);
  ranked.forEach((s, i) => {
    const o = ranked[i - 1];
    const n = ranked[i + 1];
    const eq = (x?: Suspect) => !!x && Math.abs(x.score - s.score) < 1e-12 && Math.abs(x.edge - s.edge) < 1e-12 && Math.abs(x.ends - s.ends) < 1e-12;
    s.tied = eq(o) || eq(n);
  });
  return ranked;
}

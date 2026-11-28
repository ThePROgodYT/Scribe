// Maths AST: the canonical form of a `math.*` AIR payload (blueprint §6).
// Every node may carry a local id ("t1", "t2", …) so a command such as
// "change the denominator" can address exactly one sub-node.

export type FnName = 'sin' | 'cos' | 'tan' | 'ln' | 'log' | 'sqrt';

export type MathNode =
  | { k: 'num'; v: number; id?: string }
  | { k: 'sym'; name: string; id?: string }
  | { k: 'add'; args: MathNode[]; id?: string }
  | { k: 'mul'; args: MathNode[]; id?: string }
  | { k: 'neg'; arg: MathNode; id?: string }
  | { k: 'div'; num: MathNode; den: MathNode; id?: string }
  | { k: 'pow'; base: MathNode; exp: MathNode; id?: string }
  | { k: 'fn'; name: FnName; arg: MathNode; id?: string }
  | { k: 'int'; body: MathNode; v: string; id?: string }
  | { k: 'deriv'; body: MathNode; v: string; id?: string }
  | { k: 'eq'; lhs: MathNode; rhs: MathNode; id?: string };

// ---- constructors (they keep add/mul flat so structure is canonical) ----
export const num = (v: number): MathNode => ({ k: 'num', v });
export const sym = (name: string): MathNode => ({ k: 'sym', name });
export const neg = (arg: MathNode): MathNode => ({ k: 'neg', arg });
export const div = (n: MathNode, d: MathNode): MathNode => ({ k: 'div', num: n, den: d });
export const pow = (b: MathNode, e: MathNode): MathNode => ({ k: 'pow', base: b, exp: e });
export const fn = (name: FnName, arg: MathNode): MathNode => ({ k: 'fn', name, arg });
export const integral = (body: MathNode, v = 'x'): MathNode => ({ k: 'int', body, v });
export const deriv = (body: MathNode, v = 'x'): MathNode => ({ k: 'deriv', body, v });
export const eq = (lhs: MathNode, rhs: MathNode): MathNode => ({ k: 'eq', lhs, rhs });

export function add(...xs: MathNode[]): MathNode {
  const args: MathNode[] = [];
  for (const x of xs) {
    if (x.k === 'add') args.push(...x.args);
    else args.push(x);
  }
  return args.length === 1 ? args[0] : { k: 'add', args };
}

export function mul(...xs: MathNode[]): MathNode {
  const args: MathNode[] = [];
  for (const x of xs) {
    if (x.k === 'mul') args.push(...x.args);
    else args.push(x);
  }
  return args.length === 1 ? args[0] : { k: 'mul', args };
}

export function children(n: MathNode): MathNode[] {
  switch (n.k) {
    case 'num':
    case 'sym':
      return [];
    case 'add':
    case 'mul':
      return n.args;
    case 'neg':
      return [n.arg];
    case 'div':
      return [n.num, n.den];
    case 'pow':
      return [n.base, n.exp];
    case 'fn':
      return [n.arg];
    case 'int':
    case 'deriv':
      return [n.body];
    case 'eq':
      return [n.lhs, n.rhs];
  }
}

/** Rebuild a node with each child transformed by f (ids are preserved). */
export function mapChildren(n: MathNode, f: (c: MathNode) => MathNode): MathNode {
  switch (n.k) {
    case 'num':
    case 'sym':
      return { ...n };
    case 'add':
      return { ...n, args: n.args.map(f) };
    case 'mul':
      return { ...n, args: n.args.map(f) };
    case 'neg':
      return { ...n, arg: f(n.arg) };
    case 'div':
      return { ...n, num: f(n.num), den: f(n.den) };
    case 'pow':
      return { ...n, base: f(n.base), exp: f(n.exp) };
    case 'fn':
      return { ...n, arg: f(n.arg) };
    case 'int':
      return { ...n, body: f(n.body) };
    case 'deriv':
      return { ...n, body: f(n.body) };
    case 'eq':
      return { ...n, lhs: f(n.lhs), rhs: f(n.rhs) };
  }
}

/** Assign pre-order local ids t1, t2, … (stable for a given structure). */
export function assignIds(n: MathNode, prefix = 't'): MathNode {
  let counter = 0;
  const walk = (m: MathNode): MathNode => {
    const id = `${prefix}${++counter}`;
    const out = mapChildren(m, walk);
    return { ...out, id };
  };
  return walk(n);
}

export function stripIds(n: MathNode): MathNode {
  const out = mapChildren(n, stripIds) as MathNode & { id?: string };
  delete out.id;
  return out;
}

export function equalAst(a: MathNode, b: MathNode): boolean {
  if (a.k !== b.k) return false;
  if (a.k === 'num') return a.v === (b as typeof a).v;
  if (a.k === 'sym') return a.name === (b as typeof a).name;
  if (a.k === 'fn' && a.name !== (b as typeof a).name) return false;
  if ((a.k === 'int' || a.k === 'deriv') && a.v !== (b as typeof a).v) return false;
  const ca = children(a);
  const cb = children(b);
  return ca.length === cb.length && ca.every((c, i) => equalAst(c, cb[i]));
}

export function findById(n: MathNode, id: string): MathNode | undefined {
  if (n.id === id) return n;
  for (const c of children(n)) {
    const hit = findById(c, id);
    if (hit) return hit;
  }
  return undefined;
}

export function replaceById(n: MathNode, id: string, repl: MathNode): MathNode {
  if (n.id === id) return { ...repl, id };
  return mapChildren(n, (c) => replaceById(c, id, repl));
}

/** First node (pre-order) satisfying pred. */
export function findFirst(n: MathNode, pred: (m: MathNode) => boolean): MathNode | undefined {
  if (pred(n)) return n;
  for (const c of children(n)) {
    const hit = findFirst(c, pred);
    if (hit) return hit;
  }
  return undefined;
}

export function freeSymbols(n: MathNode, acc = new Set<string>()): Set<string> {
  if (n.k === 'sym') acc.add(n.name);
  for (const c of children(n)) freeSymbols(c, acc);
  if (n.k === 'int' || n.k === 'deriv') acc.add(n.v);
  return acc;
}

export function contains(n: MathNode, pred: (m: MathNode) => boolean): boolean {
  return findFirst(n, pred) !== undefined;
}

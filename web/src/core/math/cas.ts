// A small, deterministic CAS for the offline client (blueprint §7 checker
// registry). Canonical form = expanded sum of monomials with exact rational
// coefficients. Two expressions with identical canonical forms are equal by
// construction → "verified". Agreement only under numeric probing → at most
// "consistent". The backend re-checks with SymPy when it is reachable.

import {
  MathNode, add, mul, neg, div, pow, num, sym, fn, integral, children, freeSymbols, stripIds,
} from './ast';
import { toText } from './print';

// ------------------------------------------------------------------ rationals
export class Frac {
  readonly n: number;
  readonly d: number;
  constructor(n: number, d = 1) {
    if (d === 0) throw new Error('division by zero');
    if (d < 0) {
      n = -n;
      d = -d;
    }
    const g = gcd(Math.abs(n), d) || 1;
    this.n = n / g;
    this.d = d / g;
  }
  static of(v: number): Frac {
    if (Number.isInteger(v)) return new Frac(v, 1);
    const s = String(v);
    const dec = s.includes('.') ? s.split('.')[1].length : 0;
    const scale = 10 ** Math.min(dec, 9);
    return new Frac(Math.round(v * scale), scale);
  }
  add(o: Frac) {
    return new Frac(this.n * o.d + o.n * this.d, this.d * o.d);
  }
  mul(o: Frac) {
    return new Frac(this.n * o.n, this.d * o.d);
  }
  inv() {
    return new Frac(this.d, this.n);
  }
  neg() {
    return new Frac(-this.n, this.d);
  }
  isZero() {
    return this.n === 0;
  }
  isOne() {
    return this.n === 1 && this.d === 1;
  }
  isInt() {
    return this.d === 1;
  }
  value() {
    return this.n / this.d;
  }
  key() {
    return this.d === 1 ? `${this.n}` : `${this.n}/${this.d}`;
  }
}
function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

// ------------------------------------------------------------------ polynomials
type Factor = [atom: string, exp: Frac];
interface Term {
  coeff: Frac;
  factors: Factor[]; // sorted by atom key
}
export type Poly = Map<string, Term>;

export class Budget {
  private start = Date.now();
  constructor(private ms = 2000, private maxTerms = 4000) {}
  check(p?: Poly) {
    if (Date.now() - this.start > this.ms) throw new CheckerTimeout();
    if (p && p.size > this.maxTerms) throw new CheckerTimeout();
  }
}
export class CheckerTimeout extends Error {
  constructor() {
    super('checker budget exceeded');
  }
}

const atoms = new Map<string, MathNode>(); // atom key → AST (for rebuilding)

function termKey(f: Factor[]): string {
  return f.map(([a, e]) => `${a}^${e.key()}`).join('·');
}
function mkTerm(coeff: Frac, factors: Factor[]): Term {
  const merged = new Map<string, Frac>();
  for (const [a, e] of factors) merged.set(a, (merged.get(a) ?? new Frac(0)).add(e));
  const fs = [...merged.entries()].filter(([, e]) => !e.isZero()).sort((x, y) => (x[0] < y[0] ? -1 : 1));
  return { coeff, factors: fs };
}
function addTerm(p: Poly, t: Term) {
  if (t.coeff.isZero()) return;
  const k = termKey(t.factors);
  const cur = p.get(k);
  if (!cur) p.set(k, t);
  else {
    const c = cur.coeff.add(t.coeff);
    if (c.isZero()) p.delete(k);
    else p.set(k, { coeff: c, factors: cur.factors });
  }
}
const constPoly = (c: Frac): Poly => {
  const p: Poly = new Map();
  addTerm(p, { coeff: c, factors: [] });
  return p;
};
const atomPoly = (key: string, node: MathNode): Poly => {
  atoms.set(key, stripIds(node));
  const p: Poly = new Map();
  addTerm(p, { coeff: new Frac(1), factors: [[key, new Frac(1)]] });
  return p;
};
function polyAdd(a: Poly, b: Poly): Poly {
  const p: Poly = new Map(a);
  for (const t of b.values()) addTerm(p, t);
  return p;
}
function polyScale(a: Poly, c: Frac): Poly {
  const p: Poly = new Map();
  for (const t of a.values()) addTerm(p, { coeff: t.coeff.mul(c), factors: t.factors });
  return p;
}
function polyMul(a: Poly, b: Poly, budget: Budget): Poly {
  const p: Poly = new Map();
  for (const x of a.values())
    for (const y of b.values()) addTerm(p, mkTerm(x.coeff.mul(y.coeff), [...x.factors, ...y.factors]));
  budget.check(p);
  return p;
}
export function polyKey(p: Poly): string {
  return [...p.entries()]
    .sort((x, y) => (x[0] < y[0] ? -1 : 1))
    .map(([k, t]) => `${t.coeff.key()}*${k}`)
    .join(' + ');
}
function single(p: Poly): Term | undefined {
  return p.size === 1 ? [...p.values()][0] : undefined;
}
function asConst(p: Poly): Frac | undefined {
  if (p.size === 0) return new Frac(0);
  const t = single(p);
  return t && t.factors.length === 0 ? t.coeff : undefined;
}

/** Canonical (expanded) polynomial form. */
export function canon(n: MathNode, budget = new Budget()): Poly {
  budget.check();
  switch (n.k) {
    case 'num':
      return constPoly(Frac.of(n.v));
    case 'sym':
      return atomPoly(`s:${n.name}`, n);
    case 'add':
      return n.args.reduce((acc, a) => polyAdd(acc, canon(a, budget)), new Map() as Poly);
    case 'neg':
      return polyScale(canon(n.arg, budget), new Frac(-1));
    case 'mul':
      return n.args.reduce((acc, a) => polyMul(acc, canon(a, budget), budget), constPoly(new Frac(1)));
    case 'div': {
      const d = canon(n.den, budget);
      return polyMul(canon(n.num, budget), invert(d, n.den), budget);
    }
    case 'pow': {
      if (n.base.k === 'sym' && n.base.name === 'e') {
        const ep = canon(n.exp, budget);
        const key = `exp:${polyKey(ep)}`;
        return atomPoly(key, pow(sym('e'), toAstPoly(ep)));
      }
      const ep = canon(n.exp, budget);
      const c = asConst(ep);
      const base = canon(n.base, budget);
      if (c && c.isInt() && Math.abs(c.n) <= 8) {
        let out = constPoly(new Frac(1));
        const b = c.n >= 0 ? base : invert(base, n.base);
        for (let i = 0; i < Math.abs(c.n); i++) out = polyMul(out, b, budget);
        return out;
      }
      const t = single(base);
      if (c && t && t.coeff.isOne()) {
        return new Map([[termKey(t.factors.map(([a, e]) => [a, e.mul(c)])), mkTerm(new Frac(1), t.factors.map(([a, e]) => [a, e.mul(c)]))]]);
      }
      return atomPoly(`pow:${polyKey(base)}^${polyKey(ep)}`, n);
    }
    case 'fn': {
      const a = canon(n.arg, budget);
      if (n.name === 'sqrt') return canon(pow(n.arg, div(num(1), num(2))), budget);
      return atomPoly(`fn:${n.name}(${polyKey(a)})`, fn(n.name, toAstPoly(a)));
    }
    case 'int':
      return atomPoly(`int:${polyKey(canon(n.body, budget))}:${n.v}`, integral(toAstPoly(canon(n.body, budget)), n.v));
    case 'deriv':
      return canon(diff(n.body, n.v), budget);
    case 'eq':
      throw new Error('cannot canonicalise an equation');
  }
}

function invert(p: Poly, orig: MathNode): Poly {
  const t = single(p);
  if (!t) return atomPoly(`inv:${polyKey(p)}`, div(num(1), orig));
  if (t.coeff.isZero()) throw new Error('division by zero');
  return new Map([[termKey(t.factors.map(([a, e]) => [a, e.neg()])), mkTerm(t.coeff.inv(), t.factors.map(([a, e]) => [a, e.neg()]))]]);
}

// ------------------------------------------------------------------ back to AST
function dependsOn(t: Term, v: string): boolean {
  return t.factors.some(([a]) => a === `s:${v}` || a.includes(`s:${v}`));
}
function degreeIn(t: Term, v: string): number {
  const f = t.factors.find(([a]) => a === `s:${v}`);
  return f ? f[1].value() : 0;
}
function fracNode(c: Frac): MathNode {
  return c.isInt() ? num(c.n) : div(num(c.n), num(c.d));
}
function factorNode([a, e]: Factor): MathNode {
  const base = atoms.get(a)!;
  if (e.isOne()) return base;
  if (e.n < 0) {
    const pos = new Frac(-e.n, e.d);
    return div(num(1), pos.isOne() ? base : pow(base, fracNode(pos)));
  }
  return pow(base, fracNode(e));
}

export function toAstPoly(p: Poly, mainVar = 'x'): MathNode {
  if (p.size === 0) return num(0);
  const terms = [...p.values()].sort((x, y) => {
    const dx = degreeIn(y, mainVar) - degreeIn(x, mainVar);
    if (dx) return dx;
    const ex = Number(dependsOn(y, mainVar)) - Number(dependsOn(x, mainVar));
    if (ex) return ex;
    const fx = y.factors.length - x.factors.length;
    if (fx) return fx;
    return termKey(x.factors) < termKey(y.factors) ? -1 : 1;
  });
  const nodes = terms.map((t) => {
    const negc = t.coeff.n < 0;
    const c = negc ? t.coeff.neg() : t.coeff;
    const rank = (a: string) => (a.startsWith('s:') ? 0 : a.startsWith('int:') ? 2 : a.startsWith('inv:') ? 3 : 1);
    const fs = [...t.factors].sort((x, y) => rank(x[0]) - rank(y[0]) || (x[0] < y[0] ? -1 : 1)).map(factorNode);
    let body: MathNode;
    if (fs.length === 0) body = fracNode(c);
    else if (c.isOne()) body = mul(...fs);
    else body = mul(fracNode(c), ...fs);
    return negc ? neg(body) : body;
  });
  return add(...nodes);
}

export function simplify(n: MathNode, mainVar = 'x'): MathNode {
  if (n.k === 'eq') return { k: 'eq', lhs: simplify(n.lhs, mainVar), rhs: simplify(n.rhs, mainVar) };
  return toAstPoly(canon(n), mainVar);
}

// ------------------------------------------------------------------ calculus
const isConstWrt = (n: MathNode, v: string) => !freeSymbols(n).has(v) || (n.k === 'sym' && n.name !== v);

export function diff(n: MathNode, v = 'x'): MathNode {
  switch (n.k) {
    case 'num':
      return num(0);
    case 'sym':
      return num(n.name === v ? 1 : 0);
    case 'add':
      return add(...n.args.map((a) => diff(a, v)));
    case 'neg':
      return neg(diff(n.arg, v));
    case 'mul':
      return add(
        ...n.args.map((_, i) => mul(...n.args.map((b, j) => (i === j ? diff(b, v) : b)))),
      );
    case 'div':
      return div(add(mul(diff(n.num, v), n.den), neg(mul(n.num, diff(n.den, v)))), pow(n.den, num(2)));
    case 'pow': {
      if (n.base.k === 'sym' && n.base.name === 'e') return mul(n, diff(n.exp, v));
      if (isConstWrt(n.exp, v)) return mul(n.exp, pow(n.base, add(n.exp, num(-1))), diff(n.base, v));
      // general: d(u^w) = u^w (w' ln u + w u'/u)
      return mul(n, add(mul(diff(n.exp, v), fn('ln', n.base)), div(mul(n.exp, diff(n.base, v)), n.base)));
    }
    case 'fn': {
      const u = n.arg;
      const du = diff(u, v);
      switch (n.name) {
        case 'sin':
          return mul(fn('cos', u), du);
        case 'cos':
          return neg(mul(fn('sin', u), du));
        case 'tan':
          return div(du, pow(fn('cos', u), num(2)));
        case 'ln':
          return div(du, u);
        case 'log':
          return div(du, mul(u, fn('ln', num(10))));
        case 'sqrt':
          return div(du, mul(num(2), fn('sqrt', u)));
      }
      break;
    }
    case 'int':
      if (n.v === v) return n.body; // fundamental theorem: d/dx ∫ f dx = f
      return integral(diff(n.body, v), n.v);
    case 'deriv':
      return diff(diff(n.body, n.v), v);
    case 'eq':
      return { k: 'eq', lhs: diff(n.lhs, v), rhs: diff(n.rhs, v) };
  }
  throw new Error('cannot differentiate');
}

// ------------------------------------------------------------------ numeric
function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100000) / 10000 + 0.5;
}

export function evaluate(n: MathNode, env: Record<string, number>): number {
  switch (n.k) {
    case 'num':
      return n.v;
    case 'sym':
      if (n.name in env) return env[n.name];
      if (n.name === 'e') return Math.E;
      if (n.name === 'pi') return Math.PI;
      return NaN;
    case 'add':
      return n.args.reduce((s, a) => s + evaluate(a, env), 0);
    case 'mul':
      return n.args.reduce((s, a) => s * evaluate(a, env), 1);
    case 'neg':
      return -evaluate(n.arg, env);
    case 'div':
      return evaluate(n.num, env) / evaluate(n.den, env);
    case 'pow':
      return Math.pow(evaluate(n.base, env), evaluate(n.exp, env));
    case 'fn': {
      const a = evaluate(n.arg, env);
      return { sin: Math.sin, cos: Math.cos, tan: Math.tan, ln: Math.log, log: Math.log10, sqrt: Math.sqrt }[n.name](a);
    }
    case 'int':
      // opaque: a deterministic pseudo-value per distinct integrand, so equal
      // integrals agree and different ones (almost surely) don't
      return hashString(toText(stripIds(n))) * (1 + Object.values(env).reduce((s, x) => s + x, 0));
    case 'deriv':
      return evaluate(diff(n.body, n.v), env);
    case 'eq':
      return evaluate(n.lhs, env) - evaluate(n.rhs, env);
  }
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Numeric probing at seeded random points. true = agree everywhere probed. */
export function numericallyEqual(a: MathNode, b: MathNode, points = 12, seed = 7): boolean {
  if (a.k === 'eq' && b.k === 'eq')
    return numericallyEqual(a.lhs, b.lhs, points, seed) && numericallyEqual(a.rhs, b.rhs, points, seed);
  if ((a.k === 'eq') !== (b.k === 'eq')) return false;
  const vars = [...new Set([...freeSymbols(a), ...freeSymbols(b)])].filter((s) => s !== 'e' && s !== 'pi');
  const rnd = mulberry32(seed);
  let valid = 0;
  for (let i = 0; i < points * 3 && valid < points; i++) {
    const env: Record<string, number> = {};
    for (const v of vars) env[v] = 0.3 + rnd() * 2.2;
    const x = evaluate(a, env);
    const y = evaluate(b, env);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    valid++;
    if (Math.abs(x - y) > 1e-7 * Math.max(1, Math.abs(x), Math.abs(y))) return false;
  }
  return valid >= 5;
}

export type EquivResult =
  | { verdict: 'verified'; method: 'symbolic' }
  | { verdict: 'consistent'; method: 'numeric' }
  | { verdict: 'conflict'; method: 'symbolic' | 'numeric' }
  | { verdict: 'unchecked'; method: 'timeout' };

/** Deterministic equivalence: symbolic canonical forms first, numeric probe second. */
export function equivalent(a: MathNode, b: MathNode, budgetMs = 2000): EquivResult {
  try {
    if (a.k !== 'eq' && b.k !== 'eq') {
      const budget = new Budget(budgetMs);
      if (polyKey(canon(add(a, neg(b)), budget)) === '') return { verdict: 'verified', method: 'symbolic' };
    }
  } catch (e) {
    if (e instanceof CheckerTimeout) return { verdict: 'unchecked', method: 'timeout' };
  }
  return numericallyEqual(a, b)
    ? { verdict: 'consistent', method: 'numeric' }
    : { verdict: 'conflict', method: 'numeric' };
}

// ------------------------------------------------------------------ rewriting
/** "Take F common": e.g. x e^x − e^x + C  →  e^x (x − 1) + C. */
export function factorOut(expr: MathNode, factor: MathNode, mainVar = 'x'): MathNode | undefined {
  const f = single(canon(factor));
  if (!f || f.factors.length === 0) return undefined;
  const terms = expr.k === 'add' ? expr.args : [expr];
  const inner: MathNode[] = [];
  const rest: MathNode[] = [];
  for (const t of terms) {
    const tp = canon(t);
    const contains =
      tp.size > 0 &&
      [...tp.values()].every((term) =>
        f.factors.every(([a, e]) => {
          const g = term.factors.find(([b]) => b === a);
          return !!g && g[1].value() >= e.value();
        }),
      );
    if (contains) inner.push(toAstPoly(canon(div(t, factor)), mainVar));
    else rest.push(stripIds(t));
  }
  if (!inner.length) return undefined;
  const grouped = mul(stripIds(factor), inner.length === 1 ? inner[0] : add(...inner));
  return rest.length ? add(grouped, ...rest) : grouped;
}

export { children };

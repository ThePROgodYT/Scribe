// Deterministic dimensional analysis (blueprint §5 physics row, §7 checker
// registry "Dimensional analysis"). There is no turnkey SymPy here (the client
// is offline), so this is our own small checker: every quantity is an
// exponent vector over mass M, length L and time T. Angles and coefficients
// are dimensionless. A symbol without a known unit is reported, never guessed.

import { MathNode } from '../math/ast';
import { toPlain } from '../math/print';

export interface Dim {
  M: number;
  L: number;
  T: number;
}

export const DIMLESS: Dim = { M: 0, L: 0, T: 0 };
export const MASS: Dim = { M: 1, L: 0, T: 0 };
export const LENGTH: Dim = { M: 0, L: 1, T: 0 };
export const TIME: Dim = { M: 0, L: 0, T: 1 };
export const VELOCITY: Dim = { M: 0, L: 1, T: -1 };
export const ACCEL: Dim = { M: 0, L: 1, T: -2 };
export const FORCE: Dim = { M: 1, L: 1, T: -2 };

export class DimensionError extends Error {
  /** `unchecked`: no verdict (a unit is not known, or the expression has no value); otherwise a units error. */
  constructor(message: string, readonly unchecked = false) {
    super(message);
  }
}

const EPS = 1e-9;
export const dimEq = (a: Dim, b: Dim) => Math.abs(a.M - b.M) < EPS && Math.abs(a.L - b.L) < EPS && Math.abs(a.T - b.T) < EPS;
const isDimless = (d: Dim) => dimEq(d, DIMLESS);
/**
 * null: a zero written as such, which fits any unit (v = 0 is fine whatever v is). It is never the result of
 * cancelling (x - x, 1 - 1) or of a symbol, and every other part of the expression is still checked.
 * The backend follows the same rule (fixtures/parity/dimensions.json).
 */
type DimOrZero = Dim | null;
const plus = (a: DimOrZero, b: DimOrZero): DimOrZero => a && b && { M: a.M + b.M, L: a.L + b.L, T: a.T + b.T };
const scale = <D extends DimOrZero>(a: D, k: number): D => a && ({ M: a.M * k, L: a.L * k, T: a.T * k } as D);
const noValue = (what: string) => new DimensionError(`There is ${what}, so there is nothing to check.`, true);

const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '.': '·' };
const sup = (k: number) => (k === 1 ? '' : Number.isInteger(k) ? String(k).split('').map((c) => SUP[c] ?? c).join('') : `^${+k.toFixed(3)}`);

/** SI unit text for a dimension vector, e.g. kg·m/s². */
export function formatUnit(d: Dim): string {
  if (isDimless(d)) return 'dimensionless';
  const parts: [string, number][] = [['kg', d.M], ['m', d.L], ['s', d.T]];
  const top = parts.filter(([, k]) => k > EPS).map(([u, k]) => u + sup(k));
  const bottom = parts.filter(([, k]) => k < -EPS).map(([u, k]) => u + sup(-k));
  const num = top.length ? top.join('·') : '1';
  return bottom.length ? `${num}/${bottom.join('·')}` : num;
}

/** Dimension vector text, e.g. "M L T⁻²"; "1" when dimensionless. */
export function formatDim(d: Dim): string {
  if (isDimless(d)) return '1';
  return ([['M', d.M], ['L', d.L], ['T', d.T]] as [string, number][])
    .filter(([, k]) => Math.abs(k) > EPS)
    .map(([s, k]) => s + sup(k))
    .join(' ');
}

/** A number written with minus signs and divisions only: 2, -(1/2), 1/(1/2). */
function literalExponent(e: MathNode): number | undefined {
  if (e.k === 'num') return e.v;
  if (e.k === 'neg') {
    const v = literalExponent(e.arg);
    return v === undefined ? undefined : -v;
  }
  if (e.k === 'div') {
    const a = literalExponent(e.num);
    const b = literalExponent(e.den);
    return a === undefined || !b ? undefined : a / b;
  }
  return undefined;
}

function dimOrZero(n: MathNode, env: Record<string, Dim>): DimOrZero {
  switch (n.k) {
    case 'num':
      return n.v === 0 ? null : DIMLESS; // -0 too
    case 'sym': {
      const d = env[n.name];
      if (!d) throw new DimensionError(`No unit is known for ${toPlain(n)}.`, true);
      return d;
    }
    case 'neg':
      return dimOrZero(n.arg, env);
    case 'add': {
      const ds = n.args.map((arg) => ({ arg, d: dimOrZero(arg, env) })).filter((t): t is { arg: MathNode; d: Dim } => t.d !== null);
      for (const { arg, d } of ds.slice(1)) {
        if (!dimEq(ds[0].d, d)) {
          throw new DimensionError(`${toPlain(ds[0].arg)} has units ${formatUnit(ds[0].d)} but ${toPlain(arg.k === 'neg' ? arg.arg : arg)} has units ${formatUnit(d)}, so they cannot be added.`);
        }
      }
      return ds.length ? ds[0].d : null;
    }
    case 'mul':
      return n.args.map((a) => dimOrZero(a, env)).reduce<DimOrZero>(plus, DIMLESS);
    case 'div': {
      const top = dimOrZero(n.num, env);
      const bottom = dimOrZero(n.den, env);
      if (!bottom) throw noValue('a division by zero');
      return plus(top, scale(bottom, -1));
    }
    case 'pow': {
      const b = dimOrZero(n.base, env);
      const k = literalExponent(n.exp);
      if (k !== undefined) {
        if (!b && k <= 0) throw noValue('zero to a power that is not positive');
        return scale(b, k);
      }
      const e = dimOrZero(n.exp, env);
      if (e && !isDimless(e)) throw new DimensionError(`The exponent ${toPlain(n.exp)} must be dimensionless.`);
      if (!b) throw noValue('zero to a power that may not be positive');
      if (!isDimless(b)) throw new DimensionError(`${toPlain(n.base)} has units ${formatUnit(b)}, so it cannot be raised to the symbolic power ${toPlain(n.exp)}.`);
      return DIMLESS;
    }
    case 'fn': {
      const a = dimOrZero(n.arg, env);
      if (!a && (n.name === 'ln' || n.name === 'log')) throw noValue('the logarithm of zero');
      if (n.name === 'sqrt') return scale(a, 0.5);
      if (a && !isDimless(a)) throw new DimensionError(`${n.name} needs a dimensionless argument, but ${toPlain(n.arg)} has units ${formatUnit(a)}.`);
      return DIMLESS;
    }
    case 'deriv':
    case 'int': {
      const d = env[n.v];
      if (!d) throw new DimensionError(`No unit is known for ${toPlain({ k: 'sym', name: n.v })}.`, true);
      return plus(dimOrZero(n.body, env), scale(d, n.k === 'int' ? 1 : -1));
    }
    case 'eq':
      throw new DimensionError('An equation has no single unit; check both sides.');
  }
}

/** Dimension of an expression, or a DimensionError explaining why it has none. A zero, which fits any unit, gives DIMLESS. */
export const dimOf = (n: MathNode, env: Record<string, Dim>): Dim => dimOrZero(n, env) ?? DIMLESS;

export type DimCheck = { ok: true; dim: Dim } | { ok: false; detail: string; unchecked?: true };

/** Both sides of an equation must have the same dimension vector. */
export function checkDimensions(e: MathNode, env: Record<string, Dim>): DimCheck {
  try {
    if (e.k !== 'eq') return { ok: true, dim: dimOf(e, env) };
    const l = dimOrZero(e.lhs, env);
    const r = dimOrZero(e.rhs, env);
    if (!l || !r) return { ok: true, dim: l ?? r ?? DIMLESS };
    if (!dimEq(l, r)) return { ok: false, detail: `The left side has units ${formatUnit(l)} but the right side has units ${formatUnit(r)}.` };
    return { ok: true, dim: l };
  } catch (err) {
    if (err instanceof DimensionError) return { ok: false, detail: err.message, ...(err.unchecked ? { unchecked: true as const } : {}) };
    throw err;
  }
}

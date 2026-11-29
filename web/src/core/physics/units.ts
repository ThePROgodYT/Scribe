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

export class DimensionError extends Error {}

const EPS = 1e-9;
export const dimEq = (a: Dim, b: Dim) => Math.abs(a.M - b.M) < EPS && Math.abs(a.L - b.L) < EPS && Math.abs(a.T - b.T) < EPS;
const isDimless = (d: Dim) => dimEq(d, DIMLESS);
const plus = (a: Dim, b: Dim): Dim => ({ M: a.M + b.M, L: a.L + b.L, T: a.T + b.T });
const scale = (a: Dim, k: number): Dim => ({ M: a.M * k, L: a.L * k, T: a.T * k });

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

/** Dimension of an expression, or a DimensionError explaining why it has none. */
export function dimOf(n: MathNode, env: Record<string, Dim>): Dim {
  switch (n.k) {
    case 'num':
      return DIMLESS;
    case 'sym': {
      const d = env[n.name];
      if (!d) throw new DimensionError(`No unit is known for ${toPlain(n)}.`);
      return d;
    }
    case 'neg':
      return dimOf(n.arg, env);
    case 'add': {
      const ds = n.args.map((a) => dimOf(a, env));
      for (let i = 1; i < ds.length; i++) {
        if (!dimEq(ds[0], ds[i])) {
          const ai = n.args[i];
          throw new DimensionError(`${toPlain(n.args[0])} has units ${formatUnit(ds[0])} but ${toPlain(ai.k === 'neg' ? ai.arg : ai)} has units ${formatUnit(ds[i])}, so they cannot be added.`);
        }
      }
      return ds[0];
    }
    case 'mul':
      return n.args.reduce<Dim>((acc, a) => plus(acc, dimOf(a, env)), DIMLESS);
    case 'div':
      return plus(dimOf(n.num, env), scale(dimOf(n.den, env), -1));
    case 'pow': {
      const b = dimOf(n.base, env);
      if (n.exp.k === 'num') return scale(b, n.exp.v);
      if (n.exp.k === 'neg' && n.exp.arg.k === 'num') return scale(b, -n.exp.arg.v);
      if (n.exp.k === 'div' && n.exp.num.k === 'num' && n.exp.den.k === 'num') return scale(b, n.exp.num.v / n.exp.den.v);
      const e = dimOf(n.exp, env);
      if (!isDimless(e)) throw new DimensionError(`The exponent ${toPlain(n.exp)} must be dimensionless.`);
      if (!isDimless(b)) throw new DimensionError(`${toPlain(n.base)} has units ${formatUnit(b)}, so it cannot be raised to the symbolic power ${toPlain(n.exp)}.`);
      return DIMLESS;
    }
    case 'fn': {
      const a = dimOf(n.arg, env);
      if (n.name === 'sqrt') return scale(a, 0.5);
      if (!isDimless(a)) throw new DimensionError(`${n.name} needs a dimensionless argument, but ${toPlain(n.arg)} has units ${formatUnit(a)}.`);
      return DIMLESS;
    }
    case 'deriv':
      return plus(dimOf(n.body, env), scale(env[n.v] ?? DIMLESS, -1));
    case 'int':
      return plus(dimOf(n.body, env), env[n.v] ?? DIMLESS);
    case 'eq':
      throw new DimensionError('An equation has no single unit; check both sides.');
  }
}

export type DimCheck = { ok: true; dim: Dim } | { ok: false; detail: string };

/** Both sides of an equation must have the same dimension vector. */
export function checkDimensions(e: MathNode, env: Record<string, Dim>): DimCheck {
  try {
    if (e.k !== 'eq') return { ok: true, dim: dimOf(e, env) };
    const l = dimOf(e.lhs, env);
    const r = dimOf(e.rhs, env);
    if (!dimEq(l, r)) return { ok: false, detail: `The left side has units ${formatUnit(l)} but the right side has units ${formatUnit(r)}.` };
    return { ok: true, dim: l };
  } catch (err) {
    if (err instanceof DimensionError) return { ok: false, detail: err.message };
    throw err;
  }
}

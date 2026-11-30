// A maths tree that came from outside this page. Checked node by node before anything renders, speaks or evaluates it:
// known kinds, exact fields, finite numbers, small, shallow, and only what SCRIBE can display without changing its meaning.

import { MathNode, add, mul, neg, num } from './ast';
import { GREEK } from './lexer';

export const MAX_NODES = 400; // the same limits as backend/app/trust/mathast.py
export const MAX_DEPTH = 40;
const FNS = ['sin', 'cos', 'tan', 'ln', 'log', 'sqrt'];
const FIELDS: Record<string, readonly string[]> = {
  num: ['v'], sym: ['name'], add: ['args'], mul: ['args'], neg: ['arg'], div: ['num', 'den'], pow: ['base', 'exp'],
  fn: ['name', 'arg'], int: ['body', 'v'], deriv: ['body', 'v'], eq: ['lhs', 'rhs'],
};
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** Names that are shown and spoken as one symbol. "x1" would be drawn like x times 1. */
const isName = (x: unknown): x is string => typeof x === 'string' && (/^[A-Za-z]$/.test(x) || (GREEK as readonly string[]).includes(x));
const isVariable = (x: unknown): x is string => isName(x) && x !== 'e' && x !== 'pi';
/** Numbers are drawn with at most six decimals: one that would be drawn differently is refused. */
const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= 1e15 && +x.toFixed(6) === x;

/** The tree in the parser's own normal form, or undefined. */
export function readUntrusted(x: unknown): MathNode | undefined {
  let left = MAX_NODES;
  const need = (c: boolean) => {
    if (!c) throw new TypeError('not a maths tree');
  };
  const read = (n: unknown, depth: number): MathNode => {
    need(depth <= MAX_DEPTH && --left >= 0 && !!n && typeof n === 'object' && !Array.isArray(n));
    const o = n as Record<string, unknown>;
    const fields = typeof o.k === 'string' && has(FIELDS, o.k) ? FIELDS[o.k] : undefined;
    need(!!fields && Object.keys(o).length === fields.length + 1 && fields.every((f) => has(o, f)));
    const at = (f: string) => read(o[f], depth + 1);
    switch (o.k) {
      case 'num': {
        need(isNumber(o.v));
        const v = o.v as number;
        return v < 0 ? neg(num(-v)) : num(Math.abs(v)); // a bare -3 would be drawn without the brackets it needs
      }
      case 'sym':
        need(isName(o.name));
        return { k: 'sym', name: o.name as string };
      case 'add':
      case 'mul': {
        need(Array.isArray(o.args) && o.args.length >= 2);
        const args = (o.args as unknown[]).map((a) => read(a, depth + 1));
        return o.k === 'add' ? add(...args) : mul(...args);
      }
      case 'neg':
        return neg(at('arg'));
      case 'div':
        return { k: 'div', num: at('num'), den: at('den') };
      case 'pow':
        return { k: 'pow', base: at('base'), exp: at('exp') };
      case 'fn':
        need(FNS.includes(o.name as string));
        return { k: 'fn', name: o.name as 'sin', arg: at('arg') };
      case 'int':
      case 'deriv':
        need(isVariable(o.v));
        return { k: o.k, body: at('body'), v: o.v as string };
      default:
        need(depth === 1); // an equation stands alone
        return { k: 'eq', lhs: at('lhs'), rhs: at('rhs') };
    }
  };
  try {
    return read(x, 1);
  } catch {
    return undefined;
  }
}

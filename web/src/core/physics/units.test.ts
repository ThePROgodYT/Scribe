import { parseMath } from '../math/parser';
import { stripIds, sym, eq, mul, pow, num, add } from '../math/ast';
import { ACCEL, DIMLESS, FORCE, LENGTH, MASS, TIME, VELOCITY, Dim, DimensionError, checkDimensions, dimOf, dimEq, formatUnit } from './units';

const P = (s: string) => stripIds(parseMath(s));
const ENV: Record<string, Dim> = { m: MASS, g: ACCEL, a: ACCEL, theta: DIMLESS, mu: DIMLESS, N: FORCE, f: FORCE, F: FORCE, t: TIME, v: VELOCITY, x: LENGTH };

describe('dimension checker (M/L/T exponent vectors)', () => {
  it('symbols and products', () => {
    expect(dimOf(sym('g'), ENV)).toEqual(ACCEL);
    expect(dimEq(dimOf(P('m g'), ENV), FORCE)).toBe(true);
    expect(dimEq(dimOf(P('m g cos theta'), ENV), FORCE)).toBe(true);
    expect(dimEq(dimOf(P('mu times m g cos theta'), ENV), FORCE)).toBe(true);
  });
  it('a = g(sin θ − μ cos θ) balances', () => {
    const e = eq(sym('a'), P('g open bracket sin theta minus mu cos theta close bracket'));
    const r = checkDimensions(e, ENV);
    expect(r.ok).toBe(true);
    if (r.ok) expect(formatUnit(r.dim)).toBe('m/s²');
  });
  it('a = g(sin θ − μ cos θ) − F/m balances (applied force)', () => {
    const e = eq(sym('a'), add(P('g open bracket sin theta minus mu cos theta close bracket'), { k: 'neg', arg: { k: 'div', num: sym('F'), den: sym('m') } }));
    expect(checkDimensions(e, ENV).ok).toBe(true);
  });
  it('division and numeric powers', () => {
    expect(dimEq(dimOf(P('x over t'), ENV), VELOCITY)).toBe(true);
    expect(dimEq(dimOf(P('v squared over x'), ENV), ACCEL)).toBe(true);
    expect(dimEq(dimOf(P('square root of x'), ENV), { M: 0, L: 0.5, T: 0 })).toBe(true);
    expect(dimEq(dimOf(pow(sym('t'), num(-1)), ENV), { M: 0, L: 0, T: -1 })).toBe(true);
  });
  it('unbalanced equation v = a t² is rejected with both sides named', () => {
    const r = checkDimensions(eq(sym('v'), mul(sym('a'), pow(sym('t'), num(2)))), ENV);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.detail).toBe('The left side has units m/s but the right side has units m.');
  });
  it('adding unlike quantities is an error', () => {
    expect(() => dimOf(P('m plus g'), ENV)).toThrow(DimensionError);
    expect(() => dimOf(P('m plus g'), ENV)).toThrow(/kg.*m\/s²/);
  });
  it('trig functions need a dimensionless argument', () => {
    expect(() => dimOf(P('sin m'), ENV)).toThrow(/sin needs a dimensionless argument/);
    expect(dimOf(P('sin theta'), ENV)).toEqual(DIMLESS);
  });
  it('unknown symbols are reported, never guessed', () => {
    expect(() => dimOf(sym('q'), ENV)).toThrow(/No unit is known for q/);
  });
  it('symbolic exponents must be dimensionless and apply to dimensionless bases', () => {
    expect(dimOf(pow(sym('e'), sym('mu')), { ...ENV, e: DIMLESS })).toEqual(DIMLESS);
    expect(() => dimOf(pow(sym('m'), sym('mu')), ENV)).toThrow(DimensionError);
  });
  it('a zero fits any unit; the whole table is in air/parity.test.ts', () => {
    const r = checkDimensions(eq(sym('v'), num(0)), ENV);
    expect(r).toEqual({ ok: true, dim: VELOCITY });
    expect(checkDimensions(eq(num(0), sym('F')), ENV)).toEqual({ ok: true, dim: FORCE });
    expect(checkDimensions(add(sym('v'), num(0)), ENV)).toEqual({ ok: true, dim: VELOCITY });
    expect(checkDimensions(eq(sym('v'), num(5)), ENV)).toEqual({ ok: false, detail: 'The left side has units m/s but the right side has units dimensionless.' });
    expect(checkDimensions({ k: 'div', num: sym('v'), den: num(0) }, ENV)).toMatchObject({ ok: false, unchecked: true });
    expect(checkDimensions(sym('q'), ENV)).toMatchObject({ ok: false, unchecked: true });
  });
  it('formats SI units', () => {
    expect(formatUnit(FORCE)).toBe('kg·m/s²');
    expect(formatUnit(ACCEL)).toBe('m/s²');
    expect(formatUnit(VELOCITY)).toBe('m/s');
    expect(formatUnit(MASS)).toBe('kg');
    expect(formatUnit(DIMLESS)).toBe('dimensionless');
  });
});

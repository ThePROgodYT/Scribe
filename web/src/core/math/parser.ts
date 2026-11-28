// Pratt parser with N-best candidates (blueprint §4.1 step 4, §4.4).
// The real spoken-maths ambiguities are SCOPE ambiguities: how far does a
// denominator ("divided by x minus one") or an exponent ("e to the x plus 1")
// reach? Each such operator is a choice point: TIGHT (standard precedence) or
// GREEDY (extends over following simple +/- terms). We enumerate the
// combinations, prune implausible readings, and return ranked candidates.

import { MathNode, add, mul, neg, div, pow, fn, integral, deriv, eq, num, sym, assignIds } from './ast';

const sqrtNode = (arg: MathNode): MathNode => fn('sqrt', arg);
const assignIdsSafe = (n: MathNode): MathNode => assignIds(n);
import { Token, tokenize } from './lexer';

export type Mode = 'tight' | 'greedy';

export interface ChoiceRecord {
  kind: 'div' | 'pow';
  mode: Mode;
  rhs: MathNode; // the denominator / exponent this reading produced
  effective: boolean; // false when greedy produced the same scope as tight
}

export interface Candidate {
  ast: MathNode;
  score: number;
  choices: ChoiceRecord[];
}

export class ParseError extends Error {
  constructor(message: string, public unknown: string[] = []) {
    super(message);
  }
}

class Implausible extends Error {}

const BP = { eq: 1, wpost: 5, add: 10, mul: 20, unary: 25, pow: 30, post: 35 } as const;
const GREEDY_BP = 9; // just below add: consumes following +/- terms, stops at '='

function startsPrimary(t: Token | undefined): boolean {
  if (!t) return false;
  return ['num', 'id', 'lp', 'fn', 'sqrt', 'int', 'ddx', 'half'].includes(t.t);
}

function isSimpleAtom(n: MathNode): boolean {
  if (n.k === 'num') return true;
  if (n.k === 'sym') return n.name !== 'C';
  if (n.k === 'neg') return isSimpleAtom(n.arg);
  return false;
}

class Parser {
  pos = 0;
  ci = 0;
  records: ChoiceRecord[] = [];
  constructor(private toks: Token[], private vector: Mode[]) {}

  peek(o = 0): Token | undefined {
    return this.toks[this.pos + o];
  }
  next(): Token {
    const t = this.toks[this.pos++];
    if (!t) throw new ParseError('Unexpected end of expression');
    return t;
  }

  private scoped(kind: 'div' | 'pow', tightBp: number): MathNode {
    const mode: Mode = this.vector[this.ci++] ?? 'tight';
    if (mode === 'tight') {
      const rhs = this.parseExpr(tightBp);
      this.records.push({ kind, mode, rhs, effective: true });
      return rhs;
    }
    const rhs = this.parseExpr(GREEDY_BP);
    if (rhs.k !== 'add') {
      // greedy reached no further than tight would: not a distinct reading
      this.records.push({ kind, mode, rhs, effective: false });
      return rhs;
    }
    if (!rhs.args.slice(1).every(isSimpleAtom)) throw new Implausible();
    this.records.push({ kind, mode, rhs, effective: true });
    return rhs;
  }

  parseExpr(minBp: number): MathNode {
    let left = this.nud();
    for (;;) {
      const t = this.peek();
      if (!t) break;
      if (t.t === 'op') {
        const lbp = t.v === '=' ? BP.eq : t.v === '+' || t.v === '-' ? BP.add : t.v === '^' ? BP.pow : BP.mul;
        if (lbp <= minBp) break;
        this.next();
        if (t.v === '+') left = add(left, this.parseExpr(BP.add));
        else if (t.v === '-') left = add(left, neg(this.parseExpr(BP.add)));
        else if (t.v === '*') left = mul(left, this.parseExpr(BP.mul));
        else if (t.v === '/') left = div(left, this.scoped('div', BP.mul));
        else if (t.v === '^') left = pow(left, this.scoped('pow', BP.pow - 1));
        else left = eq(left, this.parseExpr(BP.eq));
        continue;
      }
      if (t.t === 'sq' || t.t === 'cube') {
        if (BP.post <= minBp) break;
        this.next();
        left = pow(left, num(t.t === 'sq' ? 2 : 3));
        continue;
      }
      if (t.t === 'wsq' || t.t === 'wcube') {
        if (BP.wpost <= minBp) break;
        this.next();
        left = pow(left, num(t.t === 'wsq' ? 2 : 3));
        continue;
      }
      if (t.t === 'wdiv') {
        if (BP.wpost <= minBp) break;
        this.next();
        left = div(left, this.scoped('div', BP.mul));
        continue;
      }
      if (startsPrimary(t)) {
        // implicit multiplication: "x e to the x", "2 x", "half g t squared"
        if (BP.mul <= minBp) break;
        left = mul(left, this.parseExpr(BP.mul));
        continue;
      }
      break;
    }
    return left;
  }

  nud(): MathNode {
    const t = this.next();
    switch (t.t) {
      case 'num':
        return num(t.v);
      case 'id':
        return sym(t.name);
      case 'half':
        return div(num(1), num(2));
      case 'lp': {
        const e = this.parseExpr(0);
        const r = this.next();
        if (r.t !== 'rp') throw new ParseError('Missing close bracket');
        return e;
      }
      case 'op':
        if (t.v === '-') return neg(this.parseExpr(BP.unary));
        if (t.v === '+') return this.parseExpr(BP.unary);
        throw new ParseError(`Unexpected "${t.v}"`);
      case 'fn':
        return fn(t.name, this.parseExpr(BP.pow));
      case 'sqrt':
        return sqrtNode(this.parseExpr(BP.pow));
      case 'int': {
        const body = this.parseExpr(BP.eq);
        const d = this.next();
        if (d.t !== 'dv') throw new ParseError('An integral needs its "d x" at the end');
        return integral(body, d.v);
      }
      case 'ddx':
        return deriv(this.parseExpr(BP.mul), t.v);
      case 'unknown':
        throw new ParseError(`I don't know the word "${t.text}"`, [t.text]);
      default:
        throw new ParseError('Unexpected symbol in expression');
    }
  }
}

function parseWith(toks: Token[], vector: Mode[]): { ast: MathNode; records: ChoiceRecord[] } {
  const p = new Parser(toks, vector);
  const ast = p.parseExpr(0);
  if (p.pos < toks.length) {
    const t = toks[p.pos];
    if (t.t === 'unknown') throw new ParseError(`I don't know the word "${t.text}"`, [t.text]);
    if (t.t === 'rp') throw new ParseError('Extra close bracket');
    if (t.t === 'dv') throw new ParseError(`"d ${t.v}" without an integral`);
    throw new ParseError('Could not read the whole expression');
  }
  return { ast, records: p.records };
}

/** Parse a single reading with standard precedence (top candidate). */
export function parseMath(text: string): MathNode {
  return assignIdsSafe(parseWith(tokenize(text), []).ast);
}

/** All plausible readings, best first. Throws ParseError if none parse. */
export function parseCandidates(text: string, maxPoints = 4): Candidate[] {
  const toks = tokenize(text);
  const unknown = toks.filter((t) => t.t === 'unknown').map((t) => (t as { text: string }).text);
  if (unknown.length) throw new ParseError(`I don't know the word "${unknown[0]}"`, unknown);
  const base = parseWith(toks, []);
  const points = Math.min(base.records.length, maxPoints);
  const out: Candidate[] = [];
  for (let mask = 0; mask < 1 << points; mask++) {
    const vector: Mode[] = [];
    for (let i = 0; i < points; i++) vector.push(mask & (1 << i) ? 'greedy' : 'tight');
    try {
      const r = parseWith(toks, vector);
      if (r.records.some((c) => c.mode === 'greedy' && !c.effective)) continue; // duplicate of tight
      const score = r.records.reduce((s, c) => s * (c.mode === 'greedy' ? 0.45 : 0.55), 1);
      out.push({ ast: assignIdsSafe(r.ast), score, choices: r.records });
    } catch (e) {
      if (e instanceof Implausible || e instanceof ParseError) continue;
      throw e;
    }
  }
  out.sort((a, b) => b.score - a.score);
  return out;
}

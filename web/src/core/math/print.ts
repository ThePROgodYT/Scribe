// AST → LaTeX, round-trip text, plain message text, and speech (blueprint §8:
// brief / detailed / structural read-back).

import { MathNode } from './ast';

const GREEK_LATEX = new Set([
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'theta', 'lambda', 'mu', 'pi', 'rho', 'sigma',
  'tau', 'phi', 'omega',
]);
const GREEK_CHAR: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ',
  pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', omega: 'ω',
};

export function prec(n: MathNode): number {
  switch (n.k) {
    case 'eq':
      return 1;
    case 'add':
      return 10;
    case 'mul':
    case 'div':
    case 'int':
    case 'deriv':
      return 20;
    case 'neg':
      return 25;
    case 'pow':
      return 30;
    default:
      return 100;
  }
}

const fmtNum = (v: number) => (Number.isInteger(v) ? String(v) : String(+v.toFixed(6)));

// ---------------------------------------------------------------- text
/** Unambiguous symbolic text; parseMath(toText(a)) gives back a (round-trip). */
export function toText(n: MathNode): string {
  const w = (c: MathNode, cond: boolean) => (cond ? `(${toText(c)})` : toText(c));
  switch (n.k) {
    case 'num':
      return fmtNum(n.v);
    case 'sym':
      return n.name;
    case 'add':
      return n.args
        .map((a, i) => {
          if (i === 0) return w(a, prec(a) <= 10);
          if (a.k === 'neg') return ` - ${w(a.arg, prec(a.arg) <= 10)}`;
          return ` + ${w(a, prec(a) <= 10)}`;
        })
        .join('');
    case 'mul':
      return n.args.map((a) => w(a, prec(a) <= 20)).join('*');
    case 'neg':
      return `-${w(n.arg, prec(n.arg) <= 25)}`;
    case 'div':
      return `${w(n.num, prec(n.num) < 100)}/${w(n.den, prec(n.den) < 100)}`;
    case 'pow':
      return `${w(n.base, prec(n.base) < 100)}^${w(n.exp, prec(n.exp) < 100)}`;
    case 'fn':
      return `${n.name}(${toText(n.arg)})`;
    case 'int':
      return `∫(${toText(n.body)}) d${n.v}`;
    case 'deriv':
      return `d/d${n.v}(${toText(n.body)})`;
    case 'eq':
      return `${toText(n.lhs)} = ${toText(n.rhs)}`;
  }
}

// ---------------------------------------------------------------- LaTeX
export function toLatex(n: MathNode): string {
  const paren = (s: string) => `\\left(${s}\\right)`;
  const w = (c: MathNode, cond: boolean) => (cond ? paren(toLatex(c)) : toLatex(c));
  switch (n.k) {
    case 'num':
      return fmtNum(n.v);
    case 'sym':
      return GREEK_LATEX.has(n.name) ? `\\${n.name}` : n.name;
    case 'add':
      return n.args
        .map((a, i) => {
          if (i === 0) return w(a, a.k === 'eq');
          if (a.k === 'neg') return ` - ${w(a.arg, prec(a.arg) <= 10)}`;
          return ` + ${w(a, prec(a) <= 10)}`;
        })
        .join('');
    case 'mul': {
      let s = '';
      n.args.forEach((a, i) => {
        const part = w(a, prec(a) <= 10 || (i > 0 && a.k === 'neg'));
        if (i === 0) s = part;
        else {
          const prev = n.args[i - 1];
          const needDot = a.k === 'num' || (prev.k === 'num' && a.k === 'num');
          s += needDot ? ` \\cdot ${part}` : ` ${part}`;
        }
      });
      return s;
    }
    case 'neg':
      return `-${w(n.arg, prec(n.arg) <= 10)}`;
    case 'div':
      return `\\frac{${toLatex(n.num)}}{${toLatex(n.den)}}`;
    case 'pow': {
      const base = n.base.k === 'fn' && n.base.name !== 'sqrt'
        ? paren(toLatex(n.base))
        : w(n.base, prec(n.base) < 100);
      return `${base}^{${toLatex(n.exp)}}`;
    }
    case 'fn':
      if (n.name === 'sqrt') return `\\sqrt{${toLatex(n.arg)}}`;
      return `\\${n.name}${prec(n.arg) >= 100 ? ` ${toLatex(n.arg)}` : paren(toLatex(n.arg))}`;
    case 'int':
      return `\\int ${w(n.body, prec(n.body) <= 10)} \\, d${n.v}`;
    case 'deriv':
      return `\\frac{d}{d${n.v}}${paren(toLatex(n.body))}`;
    case 'eq':
      return `${toLatex(n.lhs)} = ${toLatex(n.rhs)}`;
  }
}

// ---------------------------------------------------------------- plain (messages)
/** Compact human text for messages, e.g. "x e^x + 2e^x". */
export function toPlain(n: MathNode): string {
  const w = (c: MathNode, cond: boolean) => (cond ? `(${toPlain(c)})` : toPlain(c));
  switch (n.k) {
    case 'num':
      return fmtNum(n.v);
    case 'sym':
      return GREEK_CHAR[n.name] ?? n.name;
    case 'add':
      return n.args
        .map((a, i) => {
          if (i === 0) return w(a, a.k === 'eq');
          if (a.k === 'neg') return ` - ${w(a.arg, prec(a.arg) <= 10)}`;
          return ` + ${w(a, prec(a) <= 10)}`;
        })
        .join('');
    case 'mul': {
      let s = '';
      n.args.forEach((a, i) => {
        const part = w(a, prec(a) <= 10 || (i > 0 && a.k === 'neg'));
        if (i === 0) s = part;
        else s += n.args[i - 1].k === 'num' && a.k !== 'num' ? part : ` ${part}`;
      });
      return s;
    }
    case 'neg':
      return `-${w(n.arg, prec(n.arg) <= 10)}`;
    case 'div':
      return `${w(n.num, prec(n.num) <= 25)}/${w(n.den, prec(n.den) <= 25)}`;
    case 'pow':
      return `${w(n.base, prec(n.base) < 100)}^${prec(n.exp) < 100 ? `(${toPlain(n.exp)})` : toPlain(n.exp)}`;
    case 'fn':
      return `${n.name === 'sqrt' ? '√' : n.name}(${toPlain(n.arg)})`;
    case 'int':
      return `∫ ${toPlain(n.body)} d${n.v}`;
    case 'deriv':
      return `d/d${n.v} (${toPlain(n.body)})`;
    case 'eq':
      return `${toPlain(n.lhs)} = ${toPlain(n.rhs)}`;
  }
}

// ---------------------------------------------------------------- speech
const WORDS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen',
  'nineteen', 'twenty',
];
export function numberWords(v: number): string {
  if (Number.isInteger(v) && v >= 0 && v <= 20) return WORDS[v];
  return fmtNum(v);
}
const SYM_SPEECH: Record<string, string> = { C: 'C', e: 'e' };
const FN_SPEECH: Record<string, string> = {
  sin: 'sine', cos: 'cos', tan: 'tan', ln: 'natural log', log: 'log', sqrt: 'square root',
};

export type SpeechLevel = 'brief' | 'detailed' | 'structural';

const isHalf = (n: MathNode) =>
  n.k === 'div' && n.num.k === 'num' && n.num.v === 1 && n.den.k === 'num' && n.den.v === 2;

function compound(n: MathNode): boolean {
  return prec(n) < 30;
}

function brief(n: MathNode): string {
  switch (n.k) {
    case 'num':
      return numberWords(n.v);
    case 'sym':
      return SYM_SPEECH[n.name] ?? n.name;
    case 'add':
      return n.args
        .map((a, i) => (a.k === 'neg' ? `${i ? '' : ''}minus ${brief(a.arg)}` : i ? `plus ${brief(a)}` : brief(a)))
        .join(' ');
    case 'mul':
      return n.args.map((a) => (a.k === 'add' ? `the quantity ${brief(a)},` : brief(a))).join(' ');
    case 'neg':
      return `minus ${brief(n.arg)}`;
    case 'div':
      if (isHalf(n)) return 'half';
      if (compound(n.num) || compound(n.den)) return `${brief(n.num)}, over ${brief(n.den)}`;
      return `${brief(n.num)} over ${brief(n.den)}`;
    case 'pow': {
      const b = compound(n.base) ? `${brief(n.base)},` : brief(n.base);
      if (n.exp.k === 'num' && n.exp.v === 2) return `${b} squared`;
      if (n.exp.k === 'num' && n.exp.v === 3) return `${b} cubed`;
      if (n.base.k === 'sym' && n.base.name === 'e') return `e to the ${brief(n.exp)}`;
      return `${b} to the power ${brief(n.exp)}`;
    }
    case 'fn':
      return `${FN_SPEECH[n.name]} of ${brief(n.arg)}`;
    case 'int':
      return `the integral of ${brief(n.body)}, d ${n.v}`;
    case 'deriv':
      return `d by d ${n.v} of ${brief(n.body)}`;
    case 'eq':
      return `${brief(n.lhs)} equals ${brief(n.rhs)}`;
  }
}

function detailed(n: MathNode): string {
  switch (n.k) {
    case 'num':
    case 'sym':
      return brief(n);
    case 'add':
      return n.args
        .map((a, i) => (a.k === 'neg' ? `minus ${detailed(a.arg)}` : i ? `plus ${detailed(a)}` : detailed(a)))
        .join(' ');
    case 'mul':
      return n.args.map(detailed).join(' times ');
    case 'neg':
      return `negative ${detailed(n.arg)}`;
    case 'div':
      return `fraction: numerator ${detailed(n.num)}; denominator ${detailed(n.den)}; end fraction`;
    case 'pow':
      return `${detailed(n.base)} raised to the power ${detailed(n.exp)}, end power`;
    case 'fn':
      return `${FN_SPEECH[n.name]} of ${detailed(n.arg)}, end ${FN_SPEECH[n.name]}`;
    case 'int':
      return `integral of ${detailed(n.body)}, with respect to ${n.v}, end integral`;
    case 'deriv':
      return `derivative with respect to ${n.v} of ${detailed(n.body)}, end derivative`;
    case 'eq':
      return `left side: ${detailed(n.lhs)}. equals. right side: ${detailed(n.rhs)}`;
  }
}

function shape(n: MathNode): string {
  switch (n.k) {
    case 'num':
      return 'a number';
    case 'sym':
      return `the symbol ${brief(n)}`;
    case 'add':
      return `a sum of ${numberWords(n.args.length)} terms`;
    case 'mul':
      return `a product of ${numberWords(n.args.length)} factors`;
    case 'neg':
      return `a negative ${shape(n.arg)}`;
    case 'div':
      return 'a fraction';
    case 'pow':
      return 'a power';
    case 'fn':
      return `a ${FN_SPEECH[n.name]}`;
    case 'int':
      return 'an integral';
    case 'deriv':
      return 'a derivative';
    case 'eq':
      return 'an equation';
  }
}

function structural(n: MathNode): string {
  switch (n.k) {
    case 'div':
      return `a fraction with two parts. Numerator: ${shape(n.num)}. Denominator: ${shape(n.den)}.`;
    case 'eq':
      return `an equation. Left side: ${shape(n.lhs)}. Right side: ${shape(n.rhs)}.`;
    case 'add':
      return `${shape(n)}: ${n.args.map(shape).join('; ')}.`;
    case 'pow':
      return `a power. Base: ${shape(n.base)}. Exponent: ${shape(n.exp)}.`;
    case 'int':
      return `an integral with respect to ${n.v}. Integrand: ${shape(n.body)}.`;
    default:
      return `${shape(n)}.`;
  }
}

export function speak(n: MathNode, level: SpeechLevel = 'brief'): string {
  const s = level === 'brief' ? brief(n) : level === 'detailed' ? detailed(n) : structural(n);
  return s.replace(/\s+,/g, ',').replace(/,,/g, ',').replace(/\s+/g, ' ').trim();
}

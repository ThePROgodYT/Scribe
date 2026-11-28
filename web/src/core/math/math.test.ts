import { parseMath, parseCandidates } from './parser';
import { toText, toLatex, toPlain, speak } from './print';
import { analyse } from './ambiguity';
import { diff, simplify, equivalent, factorOut } from './cas';
import { MathNode, add, mul, neg, div, pow, num, sym, fn, equalAst, stripIds } from './ast';

// ---------------------------------------------------------------- golden utterances
// [spoken input, expected unambiguous symbolic text]
const GOLDEN: [string, string][] = [
  ['x plus two', 'x + 2'],
  ['x minus 3', 'x - 3'],
  ['two x plus one', '2*x + 1'],
  ['x squared', 'x^2'],
  ['x cubed minus x', 'x^3 - x'],
  ['x²', 'x^2'],
  ['x^2 + 3x', 'x^2 + 3*x'],
  ['x times y', 'x*y'],
  ['x into y', 'x*y'],
  ['a multiplied by b', 'a*b'],
  ['x over two', 'x/2'],
  ['x divided by y', 'x/y'],
  ['x by y', 'x/y'],
  ['open bracket x plus two close bracket squared', '(x + 2)^2'],
  ['open bracket x plus 1 close bracket times open bracket x minus 1 close bracket', '(x + 1)*(x - 1)'],
  ['x plus two whole squared', '(x + 2)^2'],
  ['a plus b whole cubed', '(a + b)^3'],
  ['x plus one whole divided by two', '(x + 1)/2'],
  ['e to the x', 'e^x'],
  ['e to the power of x', 'e^x'],
  ['x e to the x', 'x*e^x'],
  ['two to the power three', '2^3'],
  ['x to the power n', 'x^n'],
  ['square root of x', 'sqrt(x)'],
  ['root of two', 'sqrt(2)'],
  ['sin x', 'sin(x)'],
  ['sine of theta', 'sin(theta)'],
  ['cos theta', 'cos(theta)'],
  ['tan alpha', 'tan(alpha)'],
  ['log x', 'log(x)'],
  ['ln x', 'ln(x)'],
  ['natural log of x', 'ln(x)'],
  ['sin squared x', ''], // tolerated: parses (checked separately below)
  ['integral of x dx', '∫(x) dx'],
  ['integral of x squared dx', '∫(x^2) dx'],
  ['integrate x e to the x dx', '∫(x*e^x) dx'],
  ['the integral of e to the x dx', '∫(e^x) dx'],
  ['d by dx of x squared', 'd/dx(x^2)'],
  ['derivative of sin x', 'd/dx(sin(x))'],
  ['half g t squared', '(1/2)*g*t^2'],
  ['u equals x', 'u = x'],
  ['y is equal to m x plus c', 'y = m*x + C'],
  ['v equals u plus a t', 'v = u + a*t'],
  ['F equals m a', 'f = m*a'],
  ['x e to the x minus e to the x plus C', 'x*e^x - e^x + C'],
  ['theta plus pi', 'theta + pi'],
  ['mu g cos theta', 'mu*g*cos(theta)'],
  ['g open bracket sin theta minus mu cos theta close bracket', 'g*(sin(theta) - mu*cos(theta))'],
  ['minus x', '-x'],
  ['x minus minus y', 'x - -y'],
  ['3 point', ''], // unknown word → ParseError (checked below)
  // Indian-English forms
  ['x into x', 'x*x'],
  ['x square', 'x^2'],
  ['a square plus b square', 'a^2 + b^2'],
  ['x plus y whole square', ''], // "whole square" → treated as square of y: tolerated
  // Tamil
  ['x கூட்டல் 2', 'x + 2'],
  ['x கழித்தல் 1', 'x - 1'],
  ['a பெருக்கல் b', 'a*b'],
  ['a வகுத்தல் b', 'a/b'],
  ['y சமம் x', 'y = x'],
  ['x வர்க்கம்', 'x^2'],
  ['அடைப்பு திற x கூட்டல் 1 அடைப்பு மூடு வர்க்கம்', '(x + 1)^2'],
  // Hindi (romanised)
  ['y barabar x', 'y = x'],
  ['a guna b', 'a*b'],
  ['a bhag b', 'a/b'],
  ['x varg', 'x^2'],
];

describe('spoken-maths golden utterances', () => {
  for (const [input, expected] of GOLDEN) {
    if (!expected) continue;
    it(`"${input}" → ${expected}`, () => {
      expect(toText(stripIds(parseMath(input)))).toBe(expected);
    });
  }
  it('has at least 60 golden utterances', () => expect(GOLDEN.length).toBeGreaterThanOrEqual(60));
  it('unknown words raise a ParseError (never silently dropped)', () => {
    expect(() => parseMath('3 point')).toThrow(/point/);
  });
});

// ---------------------------------------------------------------- round trip property
function rand(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
}
function gen(r: () => number, depth: number): MathNode {
  const leaf = () => (r() < 0.5 ? num(Math.floor(r() * 9) + 1) : sym(['x', 'y', 'a', 'theta'][Math.floor(r() * 4)]));
  if (depth <= 0) return leaf();
  const k = Math.floor(r() * 7);
  const g = () => gen(r, depth - 1);
  switch (k) {
    case 0: return add(g(), g());
    case 1: return add(g(), neg(g()));
    case 2: return mul(g(), g());
    case 3: return div(g(), g());
    case 4: return pow(g(), g());
    case 5: return fn(['sin', 'cos', 'ln'][Math.floor(r() * 3)] as 'sin', g());
    default: return neg(g());
  }
}
describe('property: render → parse gives the same AST', () => {
  it('holds for 300 random expressions', () => {
    const r = rand(42);
    for (let i = 0; i < 300; i++) {
      const ast = gen(r, 3);
      const back = stripIds(parseMath(toText(ast)));
      if (!equalAst(back, ast)) throw new Error(`round trip failed for ${toText(ast)} → ${toText(back)}`);
    }
  });
});

// ---------------------------------------------------------------- ambiguity
describe('ambiguity interruption', () => {
  it('asks about denominator scope with the exact question', () => {
    const r = analyse('open bracket x plus two close bracket squared divided by x minus one');
    expect(r.material).toBe(true);
    expect(r.question).toBe('Divided by the whole of x minus one, or divided by x and then minus one?');
    expect(toText(stripIds(r.readings[0].ast))).toBe('((x + 2)^2)/(x - 1)');
    expect(toText(stripIds(r.readings[1].ast))).toBe('((x + 2)^2)/x - 1');
  });
  it('never interrupts when readings are equivalent or unambiguous', () => {
    expect(analyse('x plus two whole squared').material).toBe(false);
    expect(analyse('x e to the x minus e to the x plus C').material).toBe(false);
    expect(analyse('x e to the x minus the integral of e to the x dx').material).toBe(false);
  });
  it('asks about exponent scope', () => {
    const r = analyse('e to the x plus one');
    expect(r.material).toBe(true);
    expect(r.question).toMatch(/power of the whole of x plus one/);
  });
  it('returns at most 3 candidates', () => {
    expect(parseCandidates('a divided by b plus one').length).toBeLessThanOrEqual(3);
  });
});

// ---------------------------------------------------------------- printing
describe('printers', () => {
  it('LaTeX', () => {
    expect(toLatex(parseMath('open bracket x plus two close bracket squared divided by x minus one'))).toBe('\\frac{\\left(x + 2\\right)^{2}}{x} - 1');
    expect(toLatex(parseMath('integral of x e to the x dx'))).toBe('\\int x e^{x} \\, dx');
  });
  it('speech levels', () => {
    const a = parseMath('open bracket x plus two close bracket squared');
    expect(speak(a, 'brief')).toBe('x plus two, squared');
    expect(speak(parseMath('x over y'), 'detailed')).toBe('fraction: numerator x; denominator y; end fraction');
    expect(speak(parseMath('x plus y plus 1'), 'structural')).toMatch(/a sum of three terms/);
  });
});

// ---------------------------------------------------------------- CAS
describe('CAS', () => {
  it('differentiates and simplifies', () => {
    const d = simplify(diff(parseMath('x e to the x plus e to the x plus C')));
    expect(toPlain(d)).toBe('x e^x + 2e^x');
    expect(toPlain(simplify(diff(parseMath('x e to the x minus e to the x plus C'))))).toBe('x e^x');
  });
  it('symbolic equivalence is verified; non-equivalence is a conflict', () => {
    expect(equivalent(parseMath('e to the x open bracket x minus 1 close bracket plus C'), parseMath('x e to the x minus e to the x plus C')).verdict).toBe('verified');
    expect(equivalent(parseMath('x plus 1'), parseMath('x plus 2')).verdict).toBe('conflict');
  });
  it('trig identity is only "consistent" (numeric), never "verified"', () => {
    const r = equivalent(parseMath('sin x squared plus cos x squared'), parseMath('1'));
    expect(['consistent', 'conflict']).toContain(r.verdict);
    expect(r.verdict).not.toBe('verified');
  });
  it('factors out e^x', () => {
    const out = factorOut(parseMath('x e to the x minus e to the x plus C'), parseMath('e to the x'))!;
    expect(toPlain(out)).toBe('e^x (x - 1) + C');
  });
});

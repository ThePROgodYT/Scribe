// Spoken-maths lexicon (blueprint §4.1 step 1). Turns dictated text, from any
// keyboard (L1) or the in-app recogniser (L2), into tokens. Accepts spoken
// English / Indian-English, Tamil and Hindi forms, and typed symbols (x², x^2).

export type Token =
  | { t: 'num'; v: number }
  | { t: 'id'; name: string }
  | { t: 'op'; v: '+' | '-' | '*' | '/' | '^' | '=' }
  | { t: 'lp' }
  | { t: 'rp' }
  | { t: 'fn'; name: 'sin' | 'cos' | 'tan' | 'ln' | 'log' }
  | { t: 'sqrt' }
  | { t: 'sq' }
  | { t: 'cube' }
  | { t: 'wsq' }
  | { t: 'wcube' }
  | { t: 'wdiv' }
  | { t: 'int' }
  | { t: 'dv'; v: string }
  | { t: 'ddx'; v: string }
  | { t: 'half' }
  | { t: 'unknown'; text: string };

export const GREEK = [
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'theta', 'lambda', 'mu', 'pi', 'rho',
  'sigma', 'tau', 'phi', 'omega',
] as const;

const GREEK_CHARS: Record<string, string> = {
  'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'ε': 'epsilon', 'θ': 'theta',
  'λ': 'lambda', 'μ': 'mu', 'π': 'pi', 'ρ': 'rho', 'σ': 'sigma', 'τ': 'tau', 'φ': 'phi', 'ω': 'omega',
};

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  // Hindi
  ek: 1, do: 2, teen: 3, char: 4, paanch: 5,
  // Tamil
  'ஒன்று': 1, 'இரண்டு': 2, 'மூன்று': 3, 'நான்கு': 4, 'ஐந்து': 5,
};

// Ordered phrase rules. Longest / most specific first. Tamil rules use plain
// substring matching because \b does not see Tamil letters as word characters.
const RULES: [RegExp, string][] = [
  [/அடைப்பு\s*திற|\bopen (?:the )?(?:bracket|brackets|paren|parenthesis)\b|\bbracket open\b|\bkhula kosht?h?ak\b/g, ' ( '],
  [/அடைப்பு\s*மூடு|\bclose (?:the )?(?:bracket|brackets|paren|parenthesis)\b|\bbracket close\b|\bband kosht?h?ak\b/g, ' ) '],
  [/\b(?:the )?whole squared\b|\ball squared\b/g, ' WSQ '],
  [/\b(?:the )?whole cubed\b/g, ' WCUBE '],
  [/\b(?:the )?whole (?:divided by|over)\b|\ball over\b/g, ' WDIV '],
  [/\bd by d ?([a-z])(?: of)?\b|\bd ?\/ ?d([a-z])\b/g, ' DDX_$1$2 '],
  [/\b(?:the )?derivative of\b/g, ' DDX_x '],
  [/\b(?:the )?integral of\b|\bintegrate\b|∫/g, ' INT '],
  [/\bd ([xyztuvrsw])\b(?=\s*(?:[.,;)]|$|\band\b|\bwhich\b|\bplus\b|\bminus\b|=|\+|-))/g, ' DV_$1 '],
  [/\bd([xyztuvrsw])\b/g, ' DV_$1 '],
  [/\bsquare root(?: of)?\b|\broot of\b|√/g, ' SQRT '],
  [/\bto the power of\b|\bto the power\b|\braised to(?: the power)?(?: of)?\b|\bto the\b|\bpower\b/g, ' ^ '],
  [/வர்க்கம்|\bsquared\b|\bsquare\b|\bvarg\b|²/g, ' SQ '],
  [/\bcubed\b|\bcube\b|³/g, ' CUBE '],
  [/பெருக்கல்|\bmultiplied by\b|\btimes\b|\binto\b|\bguna\b|×|·/g, ' * '],
  [/வகுத்தல்|\bdivided by\b|\bover\b|\bbhag\b|÷/g, ' / '],
  [/கூட்டல்|\bplus\b|\bjod\b|\bjama\b/g, ' + '],
  [/கழித்தல்|\bminus\b|\bghata\b|\bless\b|−|–/g, ' - '],
  [/சமம்|\bis equal to\b|\bequal to\b|\bequals\b|\bequal\b|\bis\b|\bbarabar\b|\bhai\b/g, ' = '],
  [/\bnatural log(?:arithm)?(?: of)?\b|\bln(?: of)?\b|\blog e(?: of)?\b/g, ' FN_ln '],
  [/\blog(?:arithm)?(?: of)?\b/g, ' FN_log '],
  [/\bsine(?: of)?\b|\bsin(?: of)?\b/g, ' FN_sin '],
  [/\bcosine(?: of)?\b|\bcos(?: of)?\b/g, ' FN_cos '],
  [/\btangent(?: of)?\b|\btan(?: of)?\b/g, ' FN_tan '],
  [/\b(?:a |one )?half(?: of)?\b|\baadha\b/g, ' HALF '],
  [/\bby\b/g, ' / '],
  [/\b(?:the|of|then|so|we get|gives|get)\b/g, ' '],
];

/** Lower-case, map Greek characters, apply phrase rules. Returns spaced text. */
export function normalise(input: string): string {
  let s = ` ${input} `;
  for (const [ch, name] of Object.entries(GREEK_CHARS)) s = s.split(ch).join(` ${name} `);
  s = s.toLowerCase();
  s = s.replace(/[“”"']/g, ' ');
  // trailing sentence punctuation is not maths
  s = s.replace(/[.,;:!?](?=\s|$)/g, ' ');
  for (const [re, rep] of RULES) s = s.replace(re, rep);
  return s.replace(/\s+/g, ' ').trim();
}

export function tokenize(input: string): Token[] {
  const norm = normalise(input);
  const out: Token[] = [];
  const re = /\d+(?:\.\d+)?|[A-Za-z_][A-Za-z_0-9]*|[஀-௿]+|[()+\-*/^=]|\S/g;
  for (const m of norm.matchAll(re)) {
    const w = m[0];
    if (/^\d/.test(w)) out.push({ t: 'num', v: parseFloat(w) });
    else if (w === '(') out.push({ t: 'lp' });
    else if (w === ')') out.push({ t: 'rp' });
    else if ('+-*/^='.includes(w)) out.push({ t: 'op', v: w as '+' });
    else if (w === 'SQ' || w === 'sq') out.push({ t: 'sq' });
    else if (w === 'CUBE' || w === 'cube') out.push({ t: 'cube' });
    else if (w === 'WSQ' || w === 'wsq') out.push({ t: 'wsq' });
    else if (w === 'WCUBE' || w === 'wcube') out.push({ t: 'wcube' });
    else if (w === 'WDIV' || w === 'wdiv') out.push({ t: 'wdiv' });
    else if (w === 'SQRT' || w === 'sqrt') out.push({ t: 'sqrt' });
    else if (w === 'INT' || w === 'int') out.push({ t: 'int' });
    else if (w === 'HALF' || w === 'half') out.push({ t: 'half' });
    else if (/^(FN|fn)_/.test(w)) out.push({ t: 'fn', name: w.slice(3) as 'sin' });
    else if (/^(DV|dv)_[a-z]$/.test(w)) out.push({ t: 'dv', v: w.slice(3) });
    else if (/^(DDX|ddx)_[a-z]$/.test(w)) out.push({ t: 'ddx', v: w.slice(4) });
    else if (w in NUMBER_WORDS) out.push({ t: 'num', v: NUMBER_WORDS[w] });
    else if ((GREEK as readonly string[]).includes(w)) out.push({ t: 'id', name: w });
    else if (/^[a-z]$/.test(w)) out.push({ t: 'id', name: w === 'c' ? 'C' : w });
    else if (w === 'ex' || w === 'eks') out.push({ t: 'id', name: 'x' });
    else out.push({ t: 'unknown', text: w });
  }
  return out;
}

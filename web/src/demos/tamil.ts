// Tamil variant of the physics demo (blueprint §4.7). Tamil dictation is
// parsed straight into the language-neutral claim set, realised in English for
// the written answer, and realised back in Tamil for the read-back check, so the
// student verifies the translation. Physics terms come ONLY from this small
// curated glossary, never from free translation, and every entry is marked
// "needs teacher review" until a subject teacher signs it off.

import { MathNode } from '../core/math/ast';

export const REVIEW_LABEL = 'needs teacher review';

export interface GlossaryEntry {
  ta: string; // stem as it appears in running Tamil text
  en: string;
  review: typeof REVIEW_LABEL;
}
export interface GlossaryHit {
  ta: string;
  en: string;
}

const G = (ta: string, en: string): GlossaryEntry => ({ ta, en, review: REVIEW_LABEL });

export const TA_GLOSSARY: GlossaryEntry[] = [
  G('கட்டை', 'block'),
  G('நிறை', 'mass'),
  G('சாய்தள', 'incline'),
  G('சொரசொரப்பான', 'rough'),
  G('கோணம்', 'angle'),
  G('சறுக்கு', 'slides'),
  G('ஓய்விலிருந்து', 'from rest'),
  G('ஈர்ப்பு விசை', 'gravity'),
  G('செங்குத்தாக கீழ்நோக்கி', 'vertically downwards'),
  G('உராய்வு விசை', 'friction'),
  G('சாய்வில் மேல்நோக்கி', 'up the slope'),
  G('சாய்வில் கீழ்நோக்கி', 'down the slope'),
  G('செங்குத்து விசை', 'normal force'),
  G('சாய்தளத்திற்கு செங்குத்த', 'perpendicular to the slope'),
  G('முடுக்கம்', 'acceleration'),
  G('பாகை', 'degrees'),
  G('செலுத்தப்பட்ட விசை', 'applied force'),
];

// Maths words already in the M1 spoken-maths lexicon (not physics terms).
const MATH_WORDS: [RegExp, string][] = [
  [/அடைப்பு\s*திற/g, 'open bracket'],
  [/அடைப்பு\s*மூடு/g, 'close bracket'],
  [/கழித்தல்/g, 'minus'],
  [/கூட்டல்/g, 'plus'],
  [/பெருக்கல்/g, 'times'],
  [/வகுத்தல்/g, 'over'],
  [/வர்க்கம்/g, 'squared'],
];

const TAMIL = /[஀-௿]/;
export const isTamil = (s: string) => TAMIL.test(s);

/** Turn a mixed Tamil/Latin maths fragment into English maths words, dropping Tamil case endings. */
function latin(fragment: string): string {
  let s = fragment;
  for (const [re, en] of MATH_WORDS) s = s.replace(re, ` ${en} `);
  s = s.replace(/செங்குத்து\s*விசை[஀-௿]*/g, ' the normal force ');
  s = s.replace(/[஀-௿]+/g, ' ');
  return s.replace(/[,.]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Realise one Tamil sentence as the canonical English sentence the rule-based
 * extractor reads. Returns undefined when no glossary pattern applies (the
 * caller then keeps the words as typed and marks them amber).
 */
export function tamilToEnglish(s: string): { en: string; hits: GlossaryHit[] } | undefined {
  const hits = TA_GLOSSARY.filter((g) => s.includes(g.ta)).map(({ ta, en }) => ({ ta, en }));
  const has = (t: string) => s.includes(t);
  let m: RegExpMatchArray | null;

  if (has('கட்டை') && has('சறுக்கு')) {
    const mass = s.match(/நிறை\s+([A-Za-z])\b/)?.[1];
    const angle = s.match(/கோணம்\s+([A-Za-z]+)/)?.[1];
    const rest = has('ஓய்விலிருந்து') ? ' starts from rest and' : '';
    const dir = has('மேலே') ? ' up' : has('கீழே') ? ' down' : '';
    const incline = has('சாய்தள');
    const rough = has('சொரசொரப்பான') ? 'rough ' : '';
    const where = incline ? ` a ${rough}incline` : '';
    return { en: `A block${mass ? ` of mass ${mass}` : ''}${rest} slides${dir}${where}${angle ? ` at angle ${angle}` : ''}.`, hits };
  }
  if (has('உராய்வு')) {
    const dir = has('மேல்நோக்கி') ? ' up the slope' : has('கீழ்நோக்கி') ? ' down the slope' : '';
    m = s.match(/அது\s+(.+?)\s*சமம்/);
    const mag = m ? ` and equals ${latin(m[1])}` : '';
    return { en: `Friction acts${dir}${mag}.`, hits };
  }
  if ((m = s.match(/செங்குத்து\s+விசை\s+([A-Za-z])\b/)) || has('செங்குத்து விசை')) {
    const symbol = m ? ` ${m[1]}` : '';
    const mag = s.match(/அது\s+(.+?)\s*(?:க்குச்?\s*)?சமம்/);
    const perp = has('சாய்தளத்திற்கு செங்குத்த') ? ' is perpendicular to the slope' : '';
    return { en: `The normal force${symbol}${perp}${mag ? ` and equals ${latin(mag[1])}` : ''}.`, hits };
  }
  if (has('ஈர்ப்பு') || has('எடை')) {
    const expr = s.match(/(?:ஈர்ப்பு\s+விசை|எடை)\s+([A-Za-z0-9 ]+?)\s+(?=[஀-௿])/)?.[1];
    return { en: `Gravity${expr ? ` ${expr.trim()}` : ''} acts${has('கீழ்நோக்கி') ? ' vertically downwards' : ''}.`, hits };
  }
  if ((m = s.match(/முடுக்கம்\s+(.+)$/))) {
    const rhs = latin(m[1].replace(/(?:க்குச்?\s*)?சமம்/g, ' '));
    return { en: `So the acceleration is ${rhs}.`, hits };
  }
  if (has('பாகை') || /\bmu\s+\d/.test(s)) {
    const parts: string[] = [];
    const ang = s.match(/கோணம்\s+(\d+(?:\.\d+)?)\s*பாகை/);
    const mu = s.match(/\bmu\s+(\d*\.?\d+)/);
    const g = s.match(/\bg\s+(\d+(?:\.\d+)?)/);
    if (ang) parts.push(`the angle is ${ang[1]} degrees`);
    if (mu) parts.push(`mu is ${mu[1]}`);
    if (g) parts.push(`g is ${g[1]}`);
    if (!parts.length) return undefined;
    const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
    return { en: `${text.charAt(0).toUpperCase()}${text.slice(1)}.`, hits };
  }
  return undefined;
}

// ------------------------------------------------------------------ Tamil read-back
const fmtNum = (v: number) => (Number.isInteger(v) ? String(v) : String(+v.toFixed(6)));

/** Speak a maths AST with the Tamil operator words of the M1 lexicon. Symbols stay as symbols. */
export function speakTa(n: MathNode): string {
  const s = (m: MathNode): string => {
    switch (m.k) {
      case 'num':
        return fmtNum(m.v);
      case 'sym':
        return m.name;
      case 'add':
        return m.args.map((a, i) => (a.k === 'neg' ? `கழித்தல் ${s(a.arg)}` : i ? `கூட்டல் ${s(a)}` : s(a))).join(' ');
      case 'neg':
        return `கழித்தல் ${s(m.arg)}`;
      case 'mul':
        return m.args.map((a) => (a.k === 'add' ? `அடைப்பு திற ${s(a)} அடைப்பு மூடு` : s(a))).join(' ');
      case 'div':
        return `${s(m.num)} வகுத்தல் ${s(m.den)}`;
      case 'pow':
        return m.exp.k === 'num' && m.exp.v === 2 ? `${s(m.base)} வர்க்கம்` : `${s(m.base)} power ${s(m.exp)}`;
      case 'fn':
        return `${m.name} ${s(m.arg)}`;
      case 'eq':
        return `${s(m.lhs)} சமம் ${s(m.rhs)}`;
      default:
        return '';
    }
  };
  return s(n).replace(/\s+/g, ' ').trim();
}

export const TA = {
  block: 'கட்டை',
  down: 'சாய்தளத்தில் கீழே சறுக்குகிறது',
  up: 'சாய்தளத்தில் மேலே சறுக்குகிறது',
  weight: 'ஈர்ப்பு விசை',
  vertDown: 'செங்குத்தாக கீழ்நோக்கி',
  friction: 'உராய்வு விசை',
  upSlope: 'சாய்வில் மேல்நோக்கி',
  downSlope: 'சாய்வில் கீழ்நோக்கி',
  normal: 'செங்குத்து விசை',
  perp: 'சாய்தளத்திற்கு செங்குத்தாக',
  applied: 'செலுத்தப்பட்ட விசை',
  accel: 'முடுக்கம்',
  angle: 'கோணம்',
  degrees: 'பாகை',
  equals: 'சமம்',
  mass: 'நிறை',
};

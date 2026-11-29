// Demo 2 — Physics: a block on a rough incline (build-spec M5, the hero demo).
//
// Rule-based claim extraction (no LLM) turns dictated sentences into a claim
// set held in three AIR claim nodes (setup, forces, parameters). Five linked
// projections hang off it through `derived_from` edges:
//   prose ─▶ claims ─▶ equations (authored by the student, checked)
//                    ─▶ free-body diagram (DERIVED from force claims)
//                    ─▶ v–t graph (DERIVED from equation + parameters)
//                    ─▶ variables + units table (DERIVED)
// Derived payloads are recomputed by typed ops in the same undo group as the
// edit that caused them, and only for nodes downstream of that edit.

import { MathNode, add, mul, neg, div, sym, eq, fn, num, stripIds, mapChildren, freeSymbols, equalAst } from '../core/math/ast';
import { parseMath } from '../core/math/parser';
import { equivalent, evaluate } from '../core/math/cas';
import { toPlain } from '../core/math/print';
import { AirStore, makeNode, newId } from '../core/air/store';
import { AirNode, Check, Mode, OpSpec, SourceRef, Verdict } from '../core/air/types';
import { can } from '../core/air/policy';
import { canonical } from '../core/air/canonical';
import { GroundingCtx, GroundingRule } from '../core/air/grounding';
import { normaliseCommand } from '../core/edit';
import { LedgerEntry } from '../core/air/ledger';
import { ACCEL, DIMLESS, Dim, FORCE, MASS, TIME, VELOCITY, checkDimensions, formatDim, formatUnit } from '../core/physics/units';
import { ForceClaim, ForceDir, ForceKind, FbdScene, buildFbd, dirDeg, DIR_WORDS, KIND_NAME, forceLabel } from '../core/physics/fbd';
import { Point, fitSlope, sampleLine, fmt2 } from '../core/physics/graph';
import { GlossaryHit, isTamil, tamilToEnglish } from './tamil';
import { OralPayload, assessAnswer } from './oral';

// ------------------------------------------------------------------ payloads
export type MotionDir = 'down-slope' | 'up-slope' | 'rest';

export interface Sentence {
  n: number;
  text: string; // English realisation (or the words as typed)
  src?: string; // original Tamil words, when dictated in Tamil
  seq: number; // Layer A ledger entry
  span: [number, number];
  unread?: boolean; // no claim found: kept as typed, amber
  notes?: string[];
}
export interface ProsePayload {
  kind: 'prose';
  lang: 'en' | 'ta';
  sentences: Sentence[];
  glossary: GlossaryHit[];
}
export interface SetupPayload {
  kind: 'setup';
  body: { label: string; mass: string; massStated?: boolean; sentence?: number };
  motion?: { dir: MotionDir; sentence?: number; commandSeq?: number };
  surface: { rough?: boolean; angleSym: string; angleStated?: boolean; sentence?: number };
  fromRest?: { sentence: number };
  assumptions: { id: string; text: string; sentence: number }[];
}
export interface ForcesPayload {
  kind: 'forces';
  forces: PForce[];
  commands?: number[]; // Layer A seqs of the voice edits applied here (for replay)
}
/** A force claim; `dir` may be missing when the student did not state one. */
export type PForce = Omit<ForceClaim, 'dir'> & { dir?: ForceDir };
export interface Param {
  sym: string;
  value: number;
  unit: string; // 'deg' | '' | 'm/s²' | 'kg' | 'N'
  sentence?: number;
  commandSeq?: number;
}
export interface ParamsPayload {
  kind: 'params';
  params: Param[];
  commands?: number[];
}
export interface EqLine {
  id: string;
  quantity: string;
  expr: MathNode; // an eq node
  sentence?: number;
}
export interface EquationsPayload {
  kind: 'equations';
  lines: EqLine[];
}
export interface GraphPayload {
  kind: 'graph';
  plotted: boolean;
  reason?: string;
  a?: number;
  v0: number;
  tMax: number;
  points: Point[];
  eqLine?: string;
  inputs?: string;
  assumedStart?: boolean;
}
export interface TableRow {
  sym: string;
  meaning: string;
  unit: string;
  dim: string;
  value?: string;
  source: string;
}
export interface TablePayload {
  kind: 'table';
  rows: TableRow[];
}
export type PhysicsPayload = ProsePayload | SetupPayload | ForcesPayload | ParamsPayload | EquationsPayload | FbdScene | GraphPayload | TablePayload | OralPayload;

export interface PhysState {
  setup: SetupPayload;
  forces: ForcesPayload;
  params: ParamsPayload;
  equations: EquationsPayload;
}

export const TYPES = {
  prose: 'text.prose',
  equations: 'physics.equations',
  fbd: 'diagram.fbd',
  graph: 'data.graph',
  table: 'data.table',
  setup: 'physics.claims.setup',
  forces: 'physics.claims.forces',
  params: 'physics.claims.params',
  oral: 'oral.defence',
} as const;
type DocKey = keyof Omit<typeof TYPES, 'oral'>;
export type Doc = { [K in DocKey]: AirNode };
export const PROJECTIONS: DocKey[] = ['prose', 'equations', 'fbd', 'graph', 'table'];
const DERIVED: DocKey[] = ['fbd', 'graph', 'table'];

export const NAMES: Record<DocKey, string[]> = {
  prose: ['the prose', 'prose', 'the explanation', 'my explanation', 'the sentences'],
  equations: ['the equations', 'equations'],
  fbd: ['the free-body diagram', 'free-body diagram', 'the free body diagram', 'the diagram', 'the fbd', 'the force diagram'],
  graph: ['the v–t graph', 'the graph', 'the v-t graph', 'the velocity-time graph', 'the velocity time graph'],
  table: ['the variables table', 'the table', 'the variables', 'the units table', 'the variables and units table'],
  setup: ['the setup', 'the motion', 'the assumptions'],
  forces: ['the forces', 'the force claims'],
  params: ['the parameters', 'the values'],
};
const eqNames = (k: number) => [...NAMES.equations, ...Array.from({ length: k }, (_, i) => `equation ${i + 1}`)];

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const GREEK: Record<string, string> = { theta: 'θ', mu: 'μ', alpha: 'α', beta: 'β', phi: 'φ' };
export const pretty = (s: string) => GREEK[s] ?? s;

// ------------------------------------------------------------------ scripted dictation
export const PHYSICS_SCRIPT = {
  correct:
    'A block of mass m starts from rest and slides down a rough incline at angle theta. Gravity m g acts vertically downwards. Friction acts up the slope and equals mu times the normal force. The normal force N is perpendicular to the slope and equals m g cos theta. So the acceleration is g open bracket sin theta minus mu cos theta close bracket. The angle is 37 degrees, mu is 0.2 and g is 9.8 metres per second squared.',
  conflict:
    'A block of mass m starts from rest and slides down a rough incline at angle theta. Gravity m g acts vertically downwards. Friction acts down the slope and equals mu times the normal force. The normal force N is perpendicular to the slope and equals m g cos theta. So the acceleration is g open bracket sin theta minus mu cos theta close bracket. The angle is 37 degrees, mu is 0.2 and g is 9.8 metres per second squared.',
  resolve: 'Friction acts up the slope.',
  addForce: 'Add an applied force F up the slope at the centre',
  fixEquation: 'So the acceleration is g open bracket sin theta minus mu cos theta close bracket minus F over m. F is 4 newtons and m is 2 kilograms.',
  angle: 'Make the angle 30 degrees',
  oral: 'Start oral defence',
  oralAnswer: 'Because friction equals mu times the normal force, so a bigger mu means more friction, and friction acts against the motion.',
  tamil:
    'நிறை m உள்ள ஒரு கட்டை ஓய்விலிருந்து தொடங்கி, கோணம் theta உள்ள சொரசொரப்பான சாய்தளத்தில் கீழே சறுக்குகிறது. ஈர்ப்பு விசை m g செங்குத்தாக கீழ்நோக்கி செயல்படுகிறது. உராய்வு விசை சாய்வில் மேல்நோக்கி செயல்படுகிறது, அது mu பெருக்கல் செங்குத்து விசைக்கு சமம். செங்குத்து விசை N சாய்தளத்திற்கு செங்குத்தானது, அது m g cos theta க்கு சமம். எனவே முடுக்கம் g அடைப்பு திற sin theta கழித்தல் mu cos theta அடைப்பு மூடு க்கு சமம். கோணம் 37 பாகை, mu 0.2, g 9.8.',
  tamilReadBack: 'read back in Tamil',
};

// ------------------------------------------------------------------ sentences
/** Split at . ? ! followed by space or end — so decimals such as 0.2 stay whole. */
export function splitPhysSentences(text: string): { s: string; start: number; end: number }[] {
  const out: { s: string; start: number; end: number }[] = [];
  let start = 0;
  for (let i = 0; i <= text.length; i++) {
    const boundary = i === text.length || ('.?!'.includes(text[i]) && (i + 1 >= text.length || /\s/.test(text[i + 1])));
    if (!boundary) continue;
    const raw = text.slice(start, i);
    const s = raw.trim();
    if (s) {
      const off = start + raw.indexOf(s);
      out.push({ s, start: off, end: off + s.length });
    }
    start = i + 1;
  }
  return out;
}

/** The lexer lower-cases single letters; physics needs N and F back. */
function restoreCase(n: MathNode, text: string): MathNode {
  const upper = new Set([...text.matchAll(/(?<![A-Za-z])([A-Z])(?![A-Za-z])/g)].map((m) => m[1]));
  const lower = new Set([...text.matchAll(/(?<![A-Za-z])([a-z])(?![A-Za-z])/g)].map((m) => m[1]));
  const walk = (m: MathNode): MathNode => {
    if (m.k === 'sym' && /^[a-z]$/.test(m.name) && upper.has(m.name.toUpperCase()) && !lower.has(m.name)) return { ...m, name: m.name.toUpperCase() };
    return mapChildren(m, walk);
  };
  return walk(n);
}
const parsePhys = (s: string): MathNode => restoreCase(stripIds(parseMath(s)), s);

// ------------------------------------------------------------------ claim extraction
export type Item =
  | { k: 'body'; label: string; mass?: string }
  | { k: 'motion'; dir: MotionDir }
  | { k: 'surface'; rough?: boolean; angleSym?: string }
  | { k: 'fromRest' }
  | { k: 'force'; kind: ForceKind; symbol?: string; dir?: ForceDir; at: 'centre' | 'contact'; atStated?: boolean; magnitude?: MathNode }
  | { k: 'equation'; quantity: string; expr: MathNode }
  | { k: 'param'; sym: string; value: number; unit: string }
  | { k: 'assumption'; text: string };

function forceDir(l: string): ForceDir | undefined {
  if (/\bup (?:the )?(?:slope|incline|plane|ramp)\b|\bup-slope\b/.test(l)) return 'up-slope';
  if (/\bdown (?:the )?(?:slope|incline|plane|ramp)\b|\bdown-slope\b/.test(l)) return 'down-slope';
  if (/\b(?:perpendicular|normal|at right angles) (?:to|from) (?:the )?(?:slope|incline|surface|plane)\b/.test(l)) return 'normal-out';
  if (/\b(?:vertically down(?:wards?)?|straight down|downwards?)\b/.test(l)) return 'down';
  if (/\b(?:vertically up(?:wards?)?|upwards?)\b/.test(l)) return 'up';
  return undefined;
}

/**
 * Rule-based claims of ONE English sentence. Throws ParseError if its maths
 * can't be read. `statedOnly` (exam modes) keeps only what the words state: no
 * modelling assumptions and no default force directions.
 */
export function extractClaims(sentence: string, statedOnly = false): Item[] {
  const items = extractAll(sentence, statedOnly);
  return statedOnly ? items.filter((i) => i.k !== 'assumption') : items;
}

function extractAll(sentence: string, statedOnly: boolean): Item[] {
  const s = sentence.replace(/θ/g, 'theta').replace(/μ/g, 'mu').replace(/[.?!]+$/, '').trim();
  const l = s.toLowerCase();
  const items: Item[] = [];
  let m: RegExpMatchArray | null;
  const forceWord = /\b(gravity|weight|gravitational force|friction|frictional force|normal (?:force|reaction)|applied force)\b/.test(l);
  const isForce = forceWord && /\b(acts?|acting|equals|is equal to|is perpendicular|pushes|pulls)\b/.test(l);

  if (!isForce) {
    if ((m = l.match(/\b(block|box|crate|object|body)\b(?:\s+of\s+mass\s+([a-z])\b)?/))) items.push({ k: 'body', label: m[1], mass: m[2] });
    if ((m = l.match(/\b(?:slides?|sliding|slid|moves?|moving|slips?|slipping|accelerates?|accelerating)\b(?:\s+\w+){0,2}?\s+(down|up)\b/))) {
      items.push({ k: 'motion', dir: m[1] === 'down' ? 'down-slope' : 'up-slope' });
      items.push({ k: 'assumption', text: 'The block is sliding, so the friction is kinetic: f = μN.' });
    } else if (/\b(at rest|stationary|does not move|doesn't move)\b/.test(l) && !/\bfrom rest\b/.test(l)) items.push({ k: 'motion', dir: 'rest' });
    if (/\bfrom rest\b|\breleased\b/.test(l)) {
      items.push({ k: 'fromRest' });
      items.push({ k: 'assumption', text: 'The block starts from rest: v = 0 at t = 0.' });
    }
    const rough = /\brough\b/.test(l) ? true : /\b(smooth|frictionless)\b/.test(l) ? false : undefined;
    const ang = l.match(/\bangle\s+(theta|alpha|phi|beta)\b/);
    if (rough !== undefined || (ang && /\b(incline|slope|ramp|plane)\b/.test(l))) {
      items.push({ k: 'surface', rough, angleSym: ang?.[1] });
      if (rough) items.push({ k: 'assumption', text: 'The surface is rough, so friction acts on the block.' });
      if (ang) items.push({ k: 'assumption', text: `The incline is a flat plane at a fixed angle ${pretty(ang[1])}.` });
    }
  } else {
    const stated = forceDir(l);
    const dir = stated;
    const orDefault = (d: ForceDir) => stated ?? (statedOnly ? undefined : d);
    const atStated = /\bat the (?:centre|center|contact)\b/.test(l) || undefined;
    const magText = s.match(/\b(?:equals|is equal to)\s+(.+)$/i)?.[1];
    const mag = (txt?: string) => (txt ? parsePhys(txt.replace(/\b(?:the )?normal (?:force|reaction)\b/gi, 'N')) : undefined);
    if (/\bfriction(?:al force)?\b/.test(l) && !/coefficient of friction/.test(l)) {
      const magnitude = mag(magText);
      items.push({ k: 'force', kind: 'friction', symbol: 'f', dir, at: 'contact', atStated, magnitude });
      if (magnitude) items.push({ k: 'equation', quantity: 'f', expr: eq(sym('f'), magnitude) });
    } else if ((m = s.match(/\bnormal (?:force|reaction)\b(?:\s+([A-Za-z])\b)?/i))) {
      const symbol = m[1] ? m[1].toUpperCase() : 'N';
      const magnitude = mag(magText);
      items.push({ k: 'force', kind: 'normal', symbol, dir: orDefault('normal-out'), at: 'contact', atStated, magnitude });
      if (magnitude) items.push({ k: 'equation', quantity: symbol, expr: eq(sym(symbol), magnitude) });
    } else if ((m = s.match(/\bapplied force\s+([A-Za-z])\b/i))) {
      items.push({ k: 'force', kind: 'applied', symbol: m[1].toUpperCase(), dir, at: /\bcontact\b/.test(l) ? 'contact' : 'centre', atStated, magnitude: mag(magText) });
    } else {
      const mm = s.match(/\b(?:gravity|weight|gravitational force)\s+(?:of\s+|is\s+)?(.+?)\s+acts?\b/i);
      const magnitude = mm ? parsePhys(mm[1]) : mag(magText);
      items.push({ k: 'force', kind: 'weight', dir: orDefault('down'), at: 'centre', atStated, magnitude });
    }
  }

  if ((m = s.match(/\bacceleration(?:\s+a)?\s+(?:is|equals|is equal to|=)\s+(.+)$/i)) || (m = s.match(/^(?:so |hence |thus |therefore )?a\s+(?:equals|=|is equal to)\s+(.+)$/))) {
    items.push({ k: 'equation', quantity: 'a', expr: eq(sym('a'), parsePhys(m[1])) });
  }

  const P = (re: RegExp, symName: string | ((mm: RegExpMatchArray) => string), unit: string, group = 1) => {
    const mm = s.match(re);
    if (mm) items.push({ k: 'param', sym: typeof symName === 'string' ? symName : symName(mm), value: parseFloat(mm[group]), unit });
  };
  P(/\bangle(?:\s+theta)?\s+(?:is|equals|=|of)\s+(\d+(?:\.\d+)?)\s*(?:degrees?|°)/i, '@angle', 'deg');
  P(/\b(?:mu|coefficient of (?:kinetic )?friction)\s+(?:is|equals|=)\s+(\d*\.?\d+)/i, 'mu', '');
  P(/\bg\s+(?:is|equals|=)\s+(\d+(?:\.\d+)?)/, 'g', !statedOnly || /\bmet(?:re|er)s? per second squared\b|m\/s(?:²|\^2)/i.test(s) ? 'm/s²' : '');
  P(/\b(?:m|mass)\s+(?:is|equals|=)\s+(\d+(?:\.\d+)?)\s*(?:kilograms?|kg)\b/, '@mass', 'kg');
  P(/\b([A-Z])\s+(?:is|equals|=)\s+(\d+(?:\.\d+)?)\s*(?:newtons?|N)\b/, (mm) => mm[1], 'N', 2);
  return items;
}

// ------------------------------------------------------------------ fold claims into the state
export function emptyState(): PhysState {
  return {
    setup: { kind: 'setup', body: { label: 'block', mass: 'm' }, surface: { angleSym: 'theta' }, assumptions: [] },
    forces: { kind: 'forces', forces: [] },
    params: { kind: 'params', params: [] },
    equations: { kind: 'equations', lines: [] },
  };
}

export type Located = Item & { n: number };
type Notes = Map<number, string[]>;
const addNote = (notes: Notes, n: number | undefined, text: string) => {
  if (n === undefined) return;
  const cur = notes.get(n) ?? [];
  if (!cur.includes(text)) cur.push(text);
  notes.set(n, cur);
};

/** Later sentences win; what they restate is noted on the earlier sentence (never deleted). */
export function fold(st: PhysState, items: Located[], notes: Notes = new Map()): PhysState {
  for (const it of items) {
    const n = it.n;
    switch (it.k) {
      case 'body':
        st.setup.body = { label: it.label, mass: it.mass ?? st.setup.body.mass, massStated: !!it.mass || st.setup.body.massStated, sentence: n };
        break;
      case 'motion':
        if (st.setup.motion?.sentence && st.setup.motion.sentence !== n && st.setup.motion.dir !== it.dir) addNote(notes, st.setup.motion.sentence, `Motion restated in sentence ${n}.`);
        st.setup.motion = { dir: it.dir, sentence: n };
        break;
      case 'surface':
        st.setup.surface = { rough: it.rough ?? st.setup.surface.rough, angleSym: it.angleSym ?? st.setup.surface.angleSym, angleStated: !!it.angleSym || st.setup.surface.angleStated, sentence: n };
        break;
      case 'fromRest':
        st.setup.fromRest = { sentence: n };
        break;
      case 'assumption':
        if (!st.setup.assumptions.some((a) => a.text === it.text)) st.setup.assumptions.push({ id: `as${st.setup.assumptions.length + 1}`, text: it.text, sentence: n });
        break;
      case 'force': {
        const ex = st.forces.forces.find((f) => f.kind === it.kind && (it.kind !== 'applied' || f.symbol === it.symbol));
        if (ex) {
          if (it.dir) {
            if (ex.sentence !== undefined && ex.sentence !== n) addNote(notes, ex.sentence, `${KIND_NAME[it.kind]} direction restated in sentence ${n}.`);
            ex.dir = it.dir;
            ex.sentence = n;
            delete ex.commandSeq;
          }
          if (it.magnitude) {
            if (ex.magSentence !== undefined && ex.magSentence !== n) addNote(notes, ex.magSentence, `${KIND_NAME[it.kind]} magnitude restated in sentence ${n}.`);
            ex.magnitude = it.magnitude;
            ex.magSentence = n;
          }
          if (it.symbol) ex.symbol = it.symbol;
          if (it.atStated) Object.assign(ex, { at: it.at, atStated: true });
        } else {
          const next = Math.max(0, ...st.forces.forces.map((f) => parseInt(f.id.slice(1), 10))) + 1;
          st.forces.forces.push({ id: `f${next}`, kind: it.kind, symbol: it.symbol, dir: it.dir, at: it.at, atStated: it.atStated, magnitude: it.magnitude, sentence: it.dir ? n : undefined, magSentence: it.magnitude ? n : undefined });
        }
        break;
      }
      case 'equation': {
        const ex = st.equations.lines.find((x) => x.quantity === it.quantity);
        if (ex) {
          if (ex.sentence !== undefined && ex.sentence !== n) addNote(notes, ex.sentence, `Equation for ${pretty(it.quantity)} restated in sentence ${n}.`);
          ex.expr = it.expr;
          ex.sentence = n;
        } else {
          const next = Math.max(0, ...st.equations.lines.map((x) => parseInt(x.id.slice(1), 10))) + 1;
          st.equations.lines.push({ id: `e${next}`, quantity: it.quantity, expr: it.expr, sentence: n });
        }
        break;
      }
      case 'param': {
        const symName = it.sym === '@angle' ? st.setup.surface.angleSym : it.sym === '@mass' ? st.setup.body.mass : it.sym;
        const ex = st.params.params.find((p) => p.sym === symName);
        if (ex) {
          if (ex.sentence !== undefined && ex.sentence !== n && ex.value !== it.value) addNote(notes, ex.sentence, `Value of ${pretty(symName)} restated in sentence ${n}.`);
          Object.assign(ex, { value: it.value, unit: it.unit, sentence: n });
          delete ex.commandSeq;
        } else st.params.params.push({ sym: symName, value: it.value, unit: it.unit, sentence: n });
        break;
      }
    }
  }
  return st;
}

/** Re-read sentences into items (used by compile and by the prose ↔ claims lift). */
export function liftSentence(s: Sentence): Located[] {
  const en = s.src ? tamilToEnglish(s.src)?.en ?? '' : s.text;
  if (!en) return [];
  try {
    return extractClaims(en).map((i) => ({ ...i, n: s.n }));
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------ the document in the store
export function docOf(store: AirStore): Doc | undefined {
  const all = store.all();
  const out: Partial<Doc> = {};
  for (const key of Object.keys(NAMES) as DocKey[]) {
    const n = all.find((x) => x.type === TYPES[key]);
    if (!n) return undefined;
    out[key] = n;
  }
  return out as Doc;
}

export function stateOf(doc: Doc): PhysState {
  return clone({
    setup: doc.setup.payload as SetupPayload,
    forces: doc.forces.payload as ForcesPayload,
    params: doc.params.payload as ParamsPayload,
    equations: doc.equations.payload as EquationsPayload,
  });
}

export function stateFromStore(store: AirStore): PhysState | undefined {
  const d = docOf(store);
  return d ? stateOf(d) : undefined;
}

export function openOral(store: AirStore): AirNode<OralPayload> | undefined {
  return store.all().find((n) => n.type === TYPES.oral && !(n.payload as OralPayload).answer) as AirNode<OralPayload> | undefined;
}

// ------------------------------------------------------------------ physics reasoning
export function frictionConflict(st: PhysState): { fr: PForce; motionSentence?: number; dir: 'down-slope' | 'up-slope' } | undefined {
  const fr = st.forces.forces.find((f) => f.kind === 'friction');
  const mo = st.setup.motion;
  if (!fr || !mo || mo.dir === 'rest' || !fr.dir) return undefined;
  if (fr.dir === mo.dir) return { fr, motionSentence: mo.sentence, dir: mo.dir };
  return undefined;
}

/** Substitutions the student stated: f → μN, N → m g cos θ, plus any other non-a equation. */
function substitutions(st: PhysState): Map<string, MathNode> {
  const subs = new Map<string, MathNode>();
  for (const f of st.forces.forces) if (f.symbol && f.magnitude) subs.set(f.symbol, f.magnitude);
  for (const l of st.equations.lines) if (l.quantity !== 'a' && l.expr.k === 'eq' && l.expr.lhs.k === 'sym') subs.set(l.expr.lhs.name, l.expr.rhs);
  return subs;
}
function substAll(n: MathNode, subs: Map<string, MathNode>): MathNode {
  const once = (m: MathNode): MathNode => (m.k === 'sym' && subs.has(m.name) ? subs.get(m.name)! : mapChildren(m, once));
  let cur = n;
  for (let i = 0; i < 4; i++) cur = once(cur);
  return cur;
}

const magOf = (f: PForce): MathNode => (f.symbol ? sym(f.symbol) : f.magnitude ?? sym('W'));

/** Components of each force along the motion and along the outward normal. */
function resolve(st: PhysState): { along: MathNode; perp: MathNode; n: number } {
  const th = sym(st.setup.surface.angleSym);
  const sgn = st.setup.motion?.dir === 'up-slope' ? -1 : 1;
  const along: MathNode[] = [];
  const perp: MathNode[] = [];
  const signed = (k: number, x: MathNode) => (k > 0 ? x : neg(x));
  for (const f of st.forces.forces) {
    const M = magOf(f);
    switch (f.dir) {
      case 'down-slope':
        along.push(signed(sgn, M));
        break;
      case 'up-slope':
        along.push(signed(-sgn, M));
        break;
      case 'down':
        along.push(signed(sgn, mul(M, fn('sin', th))));
        perp.push(neg(mul(M, fn('cos', th))));
        break;
      case 'up':
        along.push(signed(-sgn, mul(M, fn('sin', th))));
        perp.push(mul(M, fn('cos', th)));
        break;
      case 'normal-out':
        perp.push(M);
        break;
      case 'normal-in':
        perp.push(neg(M));
        break;
    }
  }
  const tidy = (xs: MathNode[]) => [...xs.filter((x) => x.k !== 'neg'), ...xs.filter((x) => x.k === 'neg')];
  return { along: along.length ? add(...tidy(along)) : num(0), perp: perp.length ? add(...tidy(perp)) : num(0), n: st.forces.forces.length };
}

const orderKey = (prose: ProsePayload | undefined, sentence?: number, cmd?: number) => {
  if (cmd !== undefined) return cmd;
  const s = prose?.sentences.find((x) => x.n === sentence);
  return s ? s.seq : 0;
};

export interface SigmaResult {
  verdict: Verdict;
  detail: string;
  where?: string[];
  question?: string;
  stale?: string; // symbol of a new force the equation lacks
}

/** FBD vector sum vs ΣF = ma, compared symbolically with the student's equation for a. */
export function sigmaCheck(st: PhysState, ids: { equations: string; fbd: string }, prose?: ProsePayload): SigmaResult {
  const lines = st.equations.lines;
  const ai = lines.findIndex((l) => l.quantity === 'a');
  if (ai < 0) return { verdict: 'unchecked', detail: 'There is no equation for the acceleration a yet, so ΣF = ma has nothing to compare with.' };
  const aLine = lines[ai];
  const fc = frictionConflict(st);
  if (fc) return { verdict: 'unchecked', detail: `Waiting for your answer about friction (sentence ${fc.fr.sentence}) before comparing the diagram with the equations.` };
  const mo = st.setup.motion?.dir;
  if (!mo || mo === 'rest') return { verdict: 'unchecked', detail: 'The direction of motion is not stated, so there is no axis for ΣF = ma.' };
  const undirected = st.forces.forces.find((f) => !f.dir);
  if (undirected) return { verdict: 'unchecked', detail: `${KIND_NAME[undirected.kind]} has no stated direction, so the forces cannot be resolved.` };
  if (aLine.expr.k !== 'eq') return { verdict: 'unchecked', detail: 'Equation for a is not an equation.' };
  const aRhs = aLine.expr.rhs;

  const subs = substitutions(st);
  const mass = sym(st.setup.body.mass);
  const { along, perp, n } = resolve(st);
  const predicted = div(substAll(along, subs), mass);
  const student = substAll(aRhs, subs);
  const idx = ai + 1;
  const where = [`${ids.equations}/${aLine.id}`, ids.fbd];
  const r = equivalent(predicted, student);
  if (r.verdict === 'unchecked') return { verdict: 'unchecked', detail: 'Unchecked (timeout).' };
  if (r.verdict === 'conflict') {
    // A force is missing from the equation when ΣF without it agrees with the student's a.
    const aKey = orderKey(prose, aLine.sentence);
    const missing = st.forces.forces.find((f) => {
      if (!f.symbol || freeSymbols(substAll(aRhs, subs)).has(f.symbol)) return false;
      const without: PhysState = { ...st, forces: { kind: 'forces', forces: st.forces.forces.filter((x) => x.id !== f.id) } };
      const alt = equivalent(div(substAll(resolve(without).along, subs), mass), student);
      return alt.verdict === 'verified' || alt.verdict === 'consistent';
    });
    if (missing?.symbol && orderKey(prose, missing.sentence, missing.commandSeq) > aKey) {
      return {
        verdict: 'conflict',
        stale: missing.symbol,
        detail: `Stale: equation ${idx} doesn't include the new force ${missing.symbol}, which the free-body diagram now shows. Dictate the corrected equation; SCRIBE will not change it for you.`,
        where,
      };
    }
    return {
      verdict: 'conflict',
      detail: `Resolving the ${n} forces of the free-body diagram along the slope gives a = ${toPlain(predicted)}, but equation ${idx} says a = ${toPlain(aRhs)}.`,
      where,
      question: `Which do you mean: should the forces or equation ${idx} change?`,
    };
  }
  // perpendicular balance (only when the student gave N's magnitude)
  const normal = st.forces.forces.find((f) => f.kind === 'normal');
  let perpText = '';
  if (normal?.magnitude) {
    const p = equivalent(substAll(perp, subs), num(0));
    if (p.verdict === 'conflict') {
      return { verdict: 'conflict', detail: `Perpendicular to the slope the forces do not balance: ${toPlain(perp)} is not zero when ${normal.symbol} = ${toPlain(normal.magnitude)}.`, where: [ids.fbd, `${ids.equations}`], question: 'Which do you mean?' };
    }
    const ni = lines.findIndex((l) => l.quantity === normal.symbol);
    perpText = ` Perpendicular to the slope: ${toPlain(perp)} = 0${ni >= 0 ? `, matching equation ${ni + 1}` : ''}.`;
  }
  const word = r.verdict === 'verified' ? 'which equals' : 'which matches at every probed point (numeric, not a proof)';
  return {
    verdict: r.verdict,
    detail: `Resolving the ${n} forces along the slope: ΣF = ${toPlain(along)} = m a, so a = ${toPlain(predicted)}, ${word} equation ${idx} (symbolic check).${perpText}`,
    where,
  };
}

export function unitEnv(st: PhysState): Record<string, Dim> {
  const env: Record<string, Dim> = { g: ACCEL, mu: DIMLESS, a: ACCEL, t: TIME, v: VELOCITY, pi: DIMLESS };
  env[st.setup.body.mass] = MASS;
  env[st.setup.surface.angleSym] = DIMLESS;
  for (const f of st.forces.forces) if (f.symbol) env[f.symbol] = FORCE;
  return env;
}

export function unitsCheck(st: PhysState): Check {
  const env = unitEnv(st);
  const lines = st.equations.lines;
  if (!lines.length) return { checker: 'units.dimensions@1', verdict: 'unchecked', detail: 'No equations to check yet.' };
  const parts: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const r = checkDimensions(lines[i].expr, env);
    if (!r.ok) {
      const unknown = /^No unit is known/.test(r.detail);
      return { checker: 'units.dimensions@1', verdict: unknown ? 'unchecked' : 'invalid', detail: `Equation ${i + 1}: ${r.detail}` };
    }
    parts.push(`${toPlain(lines[i].expr)} [${formatUnit(r.dim)}]`);
  }
  return {
    checker: 'units.dimensions@1',
    verdict: 'verified',
    detail: `Units balance in all ${lines.length} equations (M/L/T exponent vectors): ${parts.join('; ')}. sin and cos take the dimensionless angle.`,
  };
}

/** a evaluated from the student's equation with the numeric parameters. */
export function aValue(st: PhysState): { a?: number; reason?: string; idx: number; line?: EqLine; inputs: string; env: Record<string, number> } {
  const ai = st.equations.lines.findIndex((l) => l.quantity === 'a');
  const env: Record<string, number> = {};
  const angle = st.setup.surface.angleSym;
  const inputs: string[] = [];
  for (const p of st.params.params) {
    env[p.sym] = p.sym === angle && p.unit === 'deg' ? (p.value * Math.PI) / 180 : p.value;
    inputs.push(`${pretty(p.sym)} = ${p.value}${p.unit === 'deg' ? '°' : p.unit ? ` ${p.unit}` : ''}`);
  }
  if (ai < 0) return { reason: 'No equation for the acceleration a yet.', idx: 0, inputs: inputs.join(', '), env };
  const line = st.equations.lines[ai];
  if (line.expr.k !== 'eq') return { reason: 'Not an equation.', idx: ai + 1, inputs: inputs.join(', '), env };
  const rhs = substAll(line.expr.rhs, substitutions(st));
  const missing = [...freeSymbols(rhs)].filter((s) => !(s in env) && s !== 'e' && s !== 'pi');
  if (missing.length) return { reason: `Not plotted yet: equation ${ai + 1} needs a value for ${missing.map(pretty).join(' and ')}.`, idx: ai + 1, line, inputs: inputs.join(', '), env };
  const a = evaluate(rhs, env);
  if (!Number.isFinite(a)) return { reason: 'The acceleration could not be evaluated.', idx: ai + 1, line, inputs: inputs.join(', '), env };
  return { a, idx: ai + 1, line, inputs: inputs.join(', '), env };
}

// ------------------------------------------------------------------ derived projections
const isExam = (store: AirStore) => !can(store.mode, 'consistency_feedback');

/**
 * Exam modes draw only arrows whose direction the student stated, on a slope only
 * if one was mentioned. Where the arrow tails sit is layout, not a claim.
 */
export function deriveFbd(st: PhysState, exam = false): FbdScene {
  const drawn = st.forces.forces.filter((f): f is PForce & { dir: ForceDir } => !!f.dir) as ForceClaim[];
  if (!exam) return buildFbd({ bodyLabel: st.setup.body.label, angleSym: st.setup.surface.angleSym, forces: drawn });
  const su = st.setup;
  const slope = su.surface.sentence !== undefined || drawn.some((f) => /slope|normal/.test(f.dir));
  return buildFbd({ bodyLabel: su.body.sentence !== undefined ? su.body.label : 'body', angleSym: su.surface.angleStated ? su.surface.angleSym : '', forces: drawn, statedOnly: true, slope });
}

export const EXAM_GRAPH_REASON = 'Not derived in scribe and assessment modes: evaluating your equation and plotting it would be solving, not notation.';

export function deriveGraph(st: PhysState, exam = false): GraphPayload {
  if (exam) return { kind: 'graph', plotted: false, reason: EXAM_GRAPH_REASON, v0: 0, tMax: 5, points: [] };
  const r = aValue(st);
  const base = { kind: 'graph' as const, v0: 0, tMax: 5, assumedStart: !st.setup.fromRest };
  if (r.a === undefined) return { ...base, plotted: false, reason: r.reason, points: [] };
  return { ...base, plotted: true, a: r.a, points: sampleLine(r.a, 0, 5, 0.5), eqLine: r.line?.id, inputs: r.inputs };
}

const srcText = (sentence?: number, cmd?: number) => (cmd !== undefined ? `command (Layer A #${cmd})` : sentence !== undefined ? `sentence ${sentence}` : '—');

/** Exam modes list only the symbols and values the student stated: no units, dimensions or computed values. */
function statedTable(st: PhysState): TablePayload {
  const rows: TableRow[] = [];
  const left = new Map(st.params.params.map((p) => [p.sym, p]));
  const row = (symName: string, meaning: string, sentence?: number, cmd?: number) => {
    const p = left.get(symName);
    left.delete(symName);
    const value = p ? `${p.value}${p.unit === 'deg' ? '°' : p.unit ? ` ${p.unit}` : ''}` : undefined;
    const source = [srcText(sentence, cmd), p ? srcText(p.sentence, p.commandSeq) : '—'].filter((x, i, a) => x !== '—' && a.indexOf(x) === i).join('; ') || '—';
    rows.push({ sym: pretty(symName), meaning, unit: '—', dim: '—', value, source });
  };
  const su = st.setup;
  if (su.body.massStated) row(su.body.mass, `mass of the ${su.body.label}`, su.body.sentence);
  if (su.surface.angleStated) row(su.surface.angleSym, 'angle', su.surface.sentence);
  for (const f of st.forces.forces) row(forceLabel(f as ForceClaim), KIND_NAME[f.kind].toLowerCase(), f.sentence ?? f.magSentence, f.commandSeq);
  for (const l of st.equations.lines) if (l.quantity === 'a') row('a', 'acceleration', l.sentence);
  for (const p of [...left.values()]) row(p.sym, 'stated value', p.sentence, p.commandSeq);
  return { kind: 'table', rows };
}

export function deriveTable(st: PhysState, exam = false): TablePayload {
  if (exam) return statedTable(st);
  const rows: TableRow[] = [];
  const param = (s: string) => st.params.params.find((p) => p.sym === s);
  const val = (p?: Param) => (p ? `${p.value}${p.unit === 'deg' ? '°' : p.unit ? ` ${p.unit}` : ''}` : undefined);
  const from = (sentence?: number, p?: Param) => [srcText(sentence), p ? `value: ${srcText(p.sentence, p.commandSeq)}` : ''].filter((x) => x && x !== '—').join('; ') || '—';
  const unit = (d: Dim, named?: string) => (named ? `${named} (${formatUnit(d)})` : formatUnit(d));
  const m = st.setup.body.mass;
  rows.push({ sym: m, meaning: `mass of the ${st.setup.body.label}`, unit: 'kg', dim: formatDim(MASS), value: val(param(m)), source: from(st.setup.body.sentence, param(m)) });
  rows.push({ sym: 'g', meaning: 'acceleration due to gravity', unit: 'm/s²', dim: formatDim(ACCEL), value: val(param('g')), source: from(st.forces.forces.find((f) => f.kind === 'weight')?.sentence, param('g')) });
  const th = st.setup.surface.angleSym;
  rows.push({ sym: pretty(th), meaning: 'angle of the incline', unit: 'degrees (dimensionless)', dim: formatDim(DIMLESS), value: val(param(th)), source: from(st.setup.surface.sentence, param(th)) });
  const fr = st.forces.forces.find((f) => f.kind === 'friction');
  rows.push({ sym: 'μ', meaning: 'coefficient of kinetic friction', unit: 'none (dimensionless)', dim: formatDim(DIMLESS), value: val(param('mu')), source: from(fr?.magSentence, param('mu')) });
  for (const f of st.forces.forces) {
    const label = forceLabel(f as ForceClaim);
    rows.push({ sym: label, meaning: `${KIND_NAME[f.kind].toLowerCase()}${f.dir ? `, ${DIR_WORDS[f.dir]}` : ''}`, unit: unit(FORCE, 'N'), dim: formatDim(FORCE), value: f.symbol ? val(param(f.symbol)) : undefined, source: from(f.sentence ?? f.magSentence, f.symbol ? param(f.symbol) : undefined).replace(/^—$/, srcText(undefined, f.commandSeq)) });
  }
  const r = aValue(st);
  if (r.line) rows.push({ sym: 'a', meaning: `acceleration ${st.setup.motion?.dir === 'up-slope' ? 'up' : 'down'} the slope`, unit: 'm/s²', dim: formatDim(ACCEL), value: r.a !== undefined ? `${fmt2(r.a)} m/s² (computed from equation ${r.idx})` : undefined, source: srcText(r.line.sentence) });
  rows.push({ sym: 't', meaning: 'time (graph axis)', unit: 's', dim: formatDim(TIME), source: 'v–t graph' });
  rows.push({ sym: 'v', meaning: 'velocity along the slope (graph axis)', unit: 'm/s', dim: formatDim(VELOCITY), source: 'v–t graph' });
  return { kind: 'table', rows };
}

// ------------------------------------------------------------------ provenance
type TextOf = (seq: number) => string | undefined;
const storeText = (store: AirStore): TextOf => (seq) => store.ledger.get(seq)?.text;

function refs(prose: ProsePayload, textOf: TextOf, sentences: (number | undefined)[], cmds: (number | undefined)[]): SourceRef[] {
  const out: SourceRef[] = [];
  const seen = new Set<string>();
  const push = (r: SourceRef) => {
    const k = `${r.id}:${r.span.join('-')}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push(r);
    }
  };
  for (const n of sentences) {
    const s = prose.sentences.find((x) => x.n === n);
    if (s) push({ id: s.seq, span: [...s.span] as [number, number] });
  }
  for (const c of cmds) if (c !== undefined && textOf(c)) push({ id: c, span: [0, textOf(c)!.length] });
  if (!out.length) for (const s of prose.sentences) push({ id: s.seq, span: [...s.span] as [number, number] });
  return out;
}

function sourcesFor(st: PhysState, prose: ProsePayload, store: TextOf): Record<DocKey, SourceRef[]> {
  const su = st.setup;
  const setupS = [su.body.sentence, su.motion?.sentence, su.surface.sentence, su.fromRest?.sentence, ...su.assumptions.map((a) => a.sentence)];
  const setupC = [su.motion?.commandSeq];
  const forceS = st.forces.forces.flatMap((f) => [f.sentence, f.magSentence]);
  const forceC = [...st.forces.forces.map((f) => f.commandSeq), ...(st.forces.commands ?? [])];
  const paramS = st.params.params.map((p) => p.sentence);
  const paramC = [...st.params.params.map((p) => p.commandSeq), ...(st.params.commands ?? [])];
  const eqS = st.equations.lines.map((l) => l.sentence);
  return {
    prose: refs(prose, store, prose.sentences.map((s) => s.n), []),
    setup: refs(prose, store, setupS, setupC),
    forces: refs(prose, store, forceS, forceC),
    params: refs(prose, store, paramS, paramC),
    equations: refs(prose, store, eqS, []),
    fbd: refs(prose, store, [...forceS, ...setupS], [...forceC, ...setupC]),
    graph: refs(prose, store, [...eqS, ...paramS, ...setupS], [...paramC, ...setupC]),
    table: refs(prose, store, [...setupS, ...forceS, ...paramS, ...eqS], [...setupC, ...forceC, ...paramC]),
  };
}

const derive = (key: DocKey, st: PhysState, exam: boolean): unknown => (key === 'fbd' ? deriveFbd(st, exam) : key === 'graph' ? deriveGraph(st, exam) : deriveTable(st, exam));
const payloadFor = (key: DocKey, st: PhysState, prose: ProsePayload, exam: boolean): unknown =>
  key === 'prose' ? prose : key === 'setup' ? st.setup : key === 'forces' ? st.forces : key === 'params' ? st.params : key === 'equations' ? st.equations : derive(key, st, exam);

const DEPS: Record<DocKey, DocKey[]> = {
  prose: [],
  setup: ['prose'],
  forces: ['prose'],
  params: ['prose'],
  equations: ['prose', 'forces', 'setup'],
  fbd: ['forces', 'setup'],
  graph: ['equations', 'params', 'setup'],
  table: ['setup', 'forces', 'params', 'equations'],
};

const proseTransform = (p: ProsePayload) => (p.sentences.some((s) => s.src && s.text !== s.src) ? 'T1' : 'T0');

const roleOf = (key: DocKey) => (key === 'setup' || key === 'forces' || key === 'params' ? 'claims' : `projection.${key}`);
const proseLang = (p: ProsePayload) => (p.lang === 'ta' ? { source: 'ta', render: proseTransform(p) === 'T1' ? 'en' : 'ta' } : undefined);

/** First dictation: insert the whole linked document as one undo group. */
function planInsert(store: AirStore, prose: ProsePayload, st: PhysState): OpSpec[] {
  const ids = Object.fromEntries((Object.keys(NAMES) as DocKey[]).map((k) => [k, newId('n')])) as Record<DocKey, string>;
  const src = sourcesFor(st, prose, storeText(store));
  const order: DocKey[] = ['prose', 'equations', 'fbd', 'graph', 'table', 'setup', 'forces', 'params'];
  const specs: OpSpec[] = [];
  for (const key of order) {
    const derived = DERIVED.includes(key);
    const transform = key === 'prose' ? proseTransform(prose) : 'T1';
    const node = makeNode<unknown>(
      {
        id: ids[key],
        type: TYPES[key],
        role: roleOf(key),
        parent: key === 'setup' || key === 'forces' || key === 'params' ? ids.prose : null,
        payload: payloadFor(key, st, prose, isExam(store)),
        spoken_names: key === 'equations' ? eqNames(st.equations.lines.length) : [...NAMES[key]],
        derived_from: DEPS[key].map((d) => ids[d]),
        source: { utterances: src[key], transform },
        amber: key === 'prose' && prose.sentences.some((s) => s.unread) ? true : undefined,
      },
      store,
    );
    if (key === 'prose') node.lang = proseLang(prose);
    specs.push({ kind: 'insert', target: node.id, node, transform, actor: derived ? 'system' : 'student', label: derived ? `derive ${NAMES[key][0]}` : `dictate ${NAMES[key][0]}` });
  }
  return specs;
}

export interface Plan {
  specs: OpSpec[];
  changed: string[]; // authored/claim nodes whose content changed
  rederived: string[]; // derived nodes recomputed by an op
  affected: string[]; // every node downstream of `changed` (re-derived or re-checked)
}

/**
 * Edit of an existing document: ops for the authored/claim nodes that changed,
 * then re-derive ONLY the derived nodes downstream of them (dependency DAG).
 */
export function planUpdate(store: AirStore, doc: Doc, prose: ProsePayload, st: PhysState, actorTransform: 'T0' | 'T1' = 'T1'): Plan {
  const specs: OpSpec[] = [];
  const exam = isExam(store);
  const src = sourcesFor(st, prose, storeText(store));
  const changed: string[] = [];
  const authored: DocKey[] = ['prose', 'setup', 'forces', 'params', 'equations'];
  for (const key of authored) {
    const node = doc[key];
    const next = payloadFor(key, st, prose, exam);
    if (same(node.payload, next)) continue;
    changed.push(node.id);
    const transform = key === 'prose' ? proseTransform(prose) : actorTransform;
    specs.push({ kind: 'replace_subtree', target: node.id, after: next, transform, actor: 'student', label: `update ${NAMES[key][0]}` });
    if (!same(node.source.utterances, src[key])) specs.push({ kind: 'set_attr', target: node.id, attr: 'source', after: { utterances: src[key], transform }, transform, actor: 'student', label: `sources of ${NAMES[key][0]}` });
    if (key === 'prose') {
      const amber = prose.sentences.some((s) => s.unread) ? true : undefined;
      if (!same(proseLang(prose), node.lang)) specs.push({ kind: 'set_attr', target: node.id, attr: 'lang', after: proseLang(prose), transform: 'T0', actor: 'student', label: 'language of the prose' });
      if (amber !== node.amber) specs.push({ kind: 'set_attr', target: node.id, attr: 'amber', after: amber, transform: 'T0', actor: 'student', label: 'mark unread words' });
    }
    if (key === 'equations') {
      const names = eqNames(st.equations.lines.length);
      if (!same(node.spoken_names, names)) specs.push({ kind: 'set_attr', target: node.id, attr: 'spoken_names', after: names, transform: 'T0', actor: 'student', label: 'name equations' });
    }
  }
  const affected = store.downstream(changed);
  const rederived: string[] = [];
  for (const key of DERIVED) {
    const node = doc[key];
    if (!affected.includes(node.id)) continue;
    const next = derive(key, st, exam);
    if (!same(node.payload, next)) {
      specs.push({ kind: 'replace_subtree', target: node.id, after: next, transform: 'T1', actor: 'system', label: `re-derive ${NAMES[key][0]}` });
      rederived.push(node.id);
    }
    if (!same(node.source.utterances, src[key])) specs.push({ kind: 'set_attr', target: node.id, attr: 'source', after: { utterances: src[key], transform: 'T1' }, transform: 'T1', actor: 'system', label: `sources of ${NAMES[key][0]}` });
  }
  return { specs, changed, rederived, affected };
}

// ------------------------------------------------------------------ compile (dictation → ops)
export function compilePhysics(text: string, entry: LedgerEntry, store: AirStore): OpSpec[] {
  const oral = openOral(store);
  if (oral && can(store.mode, 'oral_defence')) {
    const feedback = assessAnswer(text);
    return [{ kind: 'replace_subtree', target: oral.id, after: { ...oral.payload, answer: text.trim(), answerSeq: entry.seq, feedback }, transform: 'T0', actor: 'student', label: 'oral defence answer' }];
  }
  const doc = docOf(store);
  const prose: ProsePayload = doc ? clone(doc.prose.payload as ProsePayload) : emptyProse();
  const st = doc ? stateOf(doc) : emptyState();
  addDictation(text, entry.seq, prose, st, store.mode);
  return doc ? planUpdate(store, doc, prose, st).specs : planInsert(store, prose, st);
}

const emptyProse = (): ProsePayload => ({ kind: 'prose', lang: 'en', sentences: [], glossary: [] });

/** Fold one dictation into the prose and the claims (mutates both). Deterministic, so grounding can replay it. */
function addDictation(text: string, seq: number, prose: ProsePayload, st: PhysState, mode: Mode) {
  const statedOnly = !can(mode, 'consistency_feedback');
  const translate = can(mode, 'translation');
  const located: Located[] = [];
  for (const { s, start, end } of splitPhysSentences(text)) {
    const n = prose.sentences.length + 1;
    const sent: Sentence = { n, text: s, seq, span: [start, end] };
    let en = s;
    if (isTamil(s)) {
      prose.lang = 'ta';
      sent.src = s;
      const t = tamilToEnglish(s);
      en = t?.en ?? '';
      if (t && translate) {
        sent.text = t.en;
        for (const h of t.hits) if (!prose.glossary.some((g) => g.ta === h.ta)) prose.glossary.push(h);
      } else if (t) sent.notes = [`Kept in Tamil as typed: translation is off in ${mode} mode.`];
    }
    try {
      const items = en ? extractClaims(en, statedOnly) : [];
      if (!items.length) sent.unread = true;
      located.push(...items.map((i) => ({ ...i, n })));
    } catch {
      sent.unread = true;
    }
    if (sent.unread) sent.notes = [...(sent.notes ?? []), 'Kept exactly as typed; no claim found. In the review queue.'];
    prose.sentences.push(sent);
  }
  const notes: Notes = new Map();
  fold(st, located, notes);
  for (const [n, ns] of notes) {
    const s = prose.sentences.find((x) => x.n === n);
    if (s) s.notes = [...new Set([...(s.notes ?? []), ...ns])];
  }
}

// ------------------------------------------------------------------ voice edits on the claims
export type ClaimEdit = { kind: 'force'; symbol: string; dir: 'up-slope' | 'down-slope'; at: 'centre' | 'contact' } | { kind: 'param'; sym: string; value: number };

/** Apply a physics voice edit to the claims (mutates `st`), or return undefined / a refusal. */
export function applyClaimCommand(t: string, seq: number, st: PhysState): ClaimEdit | { refuse: string } | undefined {
  const m = t.match(/^add (?:an? )?(?:applied |extra |new )?force(?: ([A-Za-z]))?\s+(up|down) the (?:slope|incline|plane)(?: at the (centre|center|contact(?: surface)?))?$/i);
  if (m) {
    const symbol = (m[1] ?? 'F').toUpperCase();
    if (st.forces.forces.some((f) => f.symbol === symbol)) return { refuse: `There is already a force called ${symbol}.` };
    const dir = m[2].toLowerCase() === 'up' ? 'up-slope' : 'down-slope';
    const at = m[3] && /contact/i.test(m[3]) ? 'contact' : 'centre';
    const id = `f${Math.max(0, ...st.forces.forces.map((f) => parseInt(f.id.slice(1), 10))) + 1}`;
    st.forces.forces.push({ id, kind: 'applied', symbol, dir, at, atStated: !!m[3] || undefined, commandSeq: seq });
    st.forces.commands = [...(st.forces.commands ?? []), seq];
    return { kind: 'force', symbol, dir, at };
  }
  const ang = t.match(/^(?:make|set|change) the angle(?: theta| θ)?(?: to)? (\d+(?:\.\d+)?) ?(?:degrees?|°)$/i);
  const mu = ang ? null : t.match(/^(?:make|set|change) (?:mu|μ|the coefficient of friction)(?: to)? (\d*\.?\d+)$/i);
  if (!ang && !mu) return undefined;
  const symName = ang ? st.setup.surface.angleSym : 'mu';
  const value = parseFloat((ang ?? mu)![1]);
  const p = st.params.params.find((x) => x.sym === symName);
  if (p?.value === value) return { refuse: `${pretty(symName)} is already ${value}.` };
  if (p) Object.assign(p, { value, commandSeq: seq });
  else st.params.params.push({ sym: symName, value, unit: ang ? 'deg' : '', commandSeq: seq });
  st.params.commands = [...(st.params.commands ?? []), seq];
  return { kind: 'param', sym: symName, value };
}

// ------------------------------------------------------------------ replay and grounding (exam modes)
/** Rebuild prose and claims from the dictations and commands they cite, in ledger order. */
function replayDoc(seqs: number[], entry: GroundingCtx['entry'], mode: Mode): { prose: ProsePayload; st: PhysState } | string {
  const prose = emptyProse();
  const st = emptyState();
  for (const seq of [...new Set(seqs)].sort((a, b) => a - b)) {
    const e = entry(seq);
    if (!e) return `it cites Layer A #${seq}, which does not exist`;
    if (e.kind === 'dictation') addDictation(e.text, seq, prose, st, mode);
    else if (e.kind === 'command') {
      const r = applyClaimCommand(normaliseCommand(e.text), seq, st);
      if (!r || 'refuse' in r) return `Layer A #${seq} is not a physics voice edit that applies here`;
    } else return `Layer A #${seq} is neither dictation nor a command`;
  }
  return { prose, st };
}

const eventSeqs = (prose: ProsePayload, st: PhysState) => [...prose.sentences.map((s) => s.seq), ...(st.forces.commands ?? []), ...(st.params.commands ?? [])];

/**
 * The one physics rule: replay the whole document from the words it cites, then
 * compare this node with the replay. FBD and table are the registered derived
 * transforms (recomputed from the replayed claims); the v–t graph is never
 * derived in exam modes.
 */
const groundPhysics =
  (key: DocKey): GroundingRule =>
  (node, ctx) => {
    const byType = (k: DocKey) => ctx.nodes().find((n) => n.type === TYPES[k]);
    const [prose, forces, params] = [byType('prose'), byType('forces'), byType('params')];
    if (!prose || !forces || !params) return 'the explanation it belongs to is incomplete';
    if (byType(key)?.id !== node.id) return 'it duplicates another object of the explanation';
    const seqs = eventSeqs(prose.payload as ProsePayload, { forces: forces.payload, params: params.payload } as PhysState);
    const r = replayDoc(seqs, ctx.entry, ctx.mode);
    if (typeof r === 'string') return r;
    const exam = !can(ctx.mode, 'consistency_feedback');
    const ids = new Map(ctx.nodes().map((n) => [n.id, n.type]));
    if (canonical(node.derived_from.map((d) => ids.get(d) ?? d)) !== canonical(DEPS[key].map((d) => TYPES[d]))) return 'its derived_from edges are not the registered ones';
    return {
      payload: payloadFor(key, r.st, r.prose, exam),
      spoken_names: key === 'equations' ? eqNames(r.st.equations.lines.length) : NAMES[key],
      role: roleOf(key),
      amber: key === 'prose' && r.prose.sentences.some((s) => s.unread),
      lang: key === 'prose' ? proseLang(r.prose) : undefined,
      utterances: sourcesFor(r.st, r.prose, (seq) => ctx.entry(seq)?.text)[key],
    };
  };

export const PHYSICS_GROUNDING: Record<string, GroundingRule> = Object.fromEntries((Object.keys(NAMES) as DocKey[]).map((k) => [TYPES[k], groundPhysics(k)]));

/** On a mode change the document is recompiled from its words under the new mode's rules. */
export function recompileForMode(store: AirStore): OpSpec[] {
  const doc = docOf(store);
  if (!doc) return [];
  const r = replayDoc(eventSeqs(doc.prose.payload as ProsePayload, stateOf(doc)), (seq) => store.ledger.get(seq), store.mode);
  if (typeof r === 'string') return [];
  const plan = planUpdate(store, doc, r.prose, r.st);
  // derived payloads depend on the mode even where no claim changed
  for (const key of DERIVED) {
    const next = derive(key, r.st, isExam(store));
    if (plan.specs.some((x) => x.target === doc[key].id && x.kind === 'replace_subtree') || same(doc[key].payload, next)) continue;
    plan.specs.push({ kind: 'replace_subtree', target: doc[key].id, after: next, transform: 'T1', actor: 'system', label: `re-derive ${NAMES[key][0]} for ${store.mode} mode` });
  }
  return plan.specs;
}

// ------------------------------------------------------------------ validators
const NOTATION_ONLY = (mode: string, what: string): Check => ({ checker: 'notation.wellformed@1', verdict: 'unchecked', detail: `${what} Content checks are off in ${mode} mode.` });

export function worst(checks: Check[]): Verdict {
  const rank: Verdict[] = ['invalid', 'conflict', 'unchecked', 'consistent', 'verified'];
  return checks.reduce<Verdict>((w, c) => (rank.indexOf(c.verdict) < rank.indexOf(w) ? c.verdict : w), 'verified');
}

function sentenceList(ns: number[], cmds: number): string {
  const s = [...new Set(ns)].sort((a, b) => a - b);
  const parts = s.length ? [`sentence${s.length > 1 ? 's' : ''} ${s.length > 1 ? `${s.slice(0, -1).join(', ')} and ${s[s.length - 1]}` : s[0]}`] : [];
  if (cmds) parts.push(cmds === 1 ? 'a command' : `${cmds} commands`);
  return parts.join(' and ');
}

function proseCheck(prose: ProsePayload, st: PhysState): Check[] {
  const checks: Check[] = [];
  const unread = prose.sentences.filter((s) => s.unread);
  if (unread.length) checks.push({ checker: 'parser@1', verdict: 'unchecked', detail: `Sentence ${unread.map((s) => s.n).join(', ')} kept exactly as typed: no claim was found. It is in the review queue.` });
  const lifted = fold(emptyState(), prose.sentences.flatMap(liftSentence));
  const diffs: string[] = [];
  const notes: string[] = [];
  const mo = st.setup.motion;
  if ((lifted.setup.motion?.dir ?? '') !== (mo?.dir ?? '')) (mo?.commandSeq ? notes : diffs).push('the motion');
  for (const f of st.forces.forces) {
    const lf = lifted.forces.forces.find((x) => x.kind === f.kind && (f.kind !== 'applied' || x.symbol === f.symbol));
    if (!lf) {
      if (f.commandSeq) notes.push(`The ${KIND_NAME[f.kind].toLowerCase()} ${f.symbol ?? ''} came from a command (Layer A #${f.commandSeq}), not a sentence.`.replace('  ', ' '));
      else diffs.push(KIND_NAME[f.kind].toLowerCase());
    } else if (lf.dir !== f.dir) (f.commandSeq ? notes : diffs).push(`the direction of ${KIND_NAME[f.kind].toLowerCase()}`);
  }
  for (const p of st.params.params) {
    const lp = lifted.params.params.find((x) => x.sym === p.sym);
    if (!lp || lp.value !== p.value) {
      if (p.commandSeq) notes.push(`${lp ? `Sentence ${lp.sentence} gave ${pretty(p.sym)} = ${lp.value}${p.unit === 'deg' ? '°' : ''}; you` : 'You'} set ${pretty(p.sym)} = ${p.value}${p.unit === 'deg' ? '°' : ''} by command (Layer A #${p.commandSeq}).`);
      else diffs.push(`the value of ${pretty(p.sym)}`);
    }
  }
  for (const l of st.equations.lines) {
    const ll = lifted.equations.lines.find((x) => x.quantity === l.quantity);
    if (!ll || !equalAst(ll.expr, l.expr)) diffs.push(`the equation for ${pretty(l.quantity)}`);
  }
  const read = prose.sentences.length - unread.length;
  if (diffs.length) {
    checks.push({ checker: 'prose.lift-vs-claims@1', verdict: 'unchecked', detail: `The sentences and the claim set differ on ${diffs.join(', ')}. Please re-read and confirm.` });
  } else {
    checks.push({
      checker: 'prose.lift-vs-claims@1',
      verdict: 'consistent',
      detail: `Each of your ${read} sentence${read === 1 ? '' : 's'} maps to the claim set, and each claim traces back to your words (rule-based lift: heuristic, so at most Consistent).${notes.length ? ` ${notes.join(' ')}` : ''}`,
    });
  }
  return checks;
}

function fbdChecks(scene: FbdScene, st: PhysState, proseId: string): Check[] {
  const checks: Check[] = [];
  const forces = st.forces.forces;
  const drawn = forces.filter((f) => f.dir);
  const ok = scene.arrows.length === drawn.length && drawn.every((f) => scene.arrows.some((a) => a.claim === f.id && a.dirDeg === dirDeg(f.dir!, scene.schematicDeg)));
  const list = sentenceList(drawn.flatMap((f) => (f.sentence !== undefined ? [f.sentence] : [])), drawn.filter((f) => f.commandSeq !== undefined).length);
  checks.push(
    ok
      ? { checker: 'fbd.derived-from-claims@1', verdict: 'verified', detail: `Derived from ${drawn.length} force claim${drawn.length === 1 ? '' : 's'} (${list}): one arrow per claim, each pointing the way you said.` }
      : { checker: 'fbd.derived-from-claims@1', verdict: 'invalid', detail: 'The diagram does not match the force claims.' },
  );
  for (const f of forces.filter((x) => !x.dir)) checks.push({ checker: 'fbd.derived-from-claims@1', verdict: 'unchecked', detail: `${KIND_NAME[f.kind]} (sentence ${f.magSentence ?? '?'}) has no stated direction, so it is not drawn.` });
  const fc = frictionConflict(st);
  if (fc) {
    const w = fc.dir === 'down-slope' ? 'down' : 'up';
    const where = [`${proseId}/s${fc.fr.sentence}`, `${proseId}/s${fc.motionSentence}`];
    checks.push({
      checker: 'physics.friction-opposes-motion@1',
      verdict: 'conflict',
      detail: `Sentence ${fc.fr.sentence} puts friction ${w} the slope, but the block moves ${w} the slope and kinetic friction opposes motion.`,
      question: 'Which do you mean?',
      where,
    });
  } else {
    const fr = forces.find((f) => f.kind === 'friction');
    const mo = st.setup.motion?.dir;
    if (fr?.dir && mo && mo !== 'rest' && (fr.dir === 'up-slope' || fr.dir === 'down-slope')) {
      checks.push({ checker: 'physics.friction-opposes-motion@1', verdict: 'verified', detail: `Friction points ${DIR_WORDS[fr.dir]}, opposite to the motion ${DIR_WORDS[mo]}: kinetic friction opposes motion.` });
    }
  }
  return checks;
}

function graphChecks(p: GraphPayload, st: PhysState, ids: { equations: string; fbd: string; graph: string }, prose: ProsePayload): Check[] {
  if (!p.plotted) return [{ checker: 'graph.slope=a@1', verdict: 'unchecked', detail: p.reason ?? 'Not plotted.' }];
  const checks: Check[] = [];
  const slope = fitSlope(p.points);
  const r = aValue(st);
  if (r.a === undefined) checks.push({ checker: 'graph.slope=a@1', verdict: 'unchecked', detail: r.reason ?? 'No value for a.' });
  else if (Math.abs(slope - r.a) <= 1e-9 * Math.max(1, Math.abs(r.a))) {
    checks.push({ checker: 'graph.slope=a@1', verdict: 'verified', detail: `Slope recomputed from the ${p.points.length} plotted points: ${fmt2(slope)} m/s². Equation ${r.idx} with ${r.inputs} gives a = ${fmt2(r.a)} m/s². They agree.` });
  } else {
    checks.push({ checker: 'graph.slope=a@1', verdict: 'conflict', detail: `The graph's slope is ${fmt2(slope)} m/s², but equation ${r.idx} gives a = ${fmt2(r.a)} m/s².`, where: [ids.graph, ids.equations], question: 'Which do you mean?' });
  }
  const sg = sigmaCheck(st, ids, prose);
  if (sg.stale) checks.push({ checker: 'dag.upstream-stale@1', verdict: 'unchecked', detail: `Plotted from equation ${r.idx}, which is stale: it doesn't include the new force ${sg.stale} yet.` });
  if (p.assumedStart) checks.push({ checker: 'graph.slope=a@1', verdict: 'unchecked', detail: 'The starting velocity was not stated; the line starts at v = 0.' });
  return checks;
}

export function validatePhysics(node: AirNode, store: AirStore): { status: Verdict; checks: Check[] } {
  if (node.type === TYPES.oral) {
    return { status: 'unchecked', checks: [{ checker: 'oral.rubric@1', verdict: 'unchecked', detail: 'Experimental: rule-based comparison with expected reasoning points. Not a grade and not a verdict.' }] };
  }
  const doc = docOf(store);
  if (!doc) return { status: 'unchecked', checks: [] };
  const st = stateOf(doc);
  const prose = doc.prose.payload as ProsePayload;
  const mode = store.mode;
  const content = can(mode, 'consistency_feedback');
  const ids = { equations: doc.equations.id, fbd: doc.fbd.id, graph: doc.graph.id };
  let checks: Check[] = [];
  switch (node.type) {
    case TYPES.prose: {
      const unread = prose.sentences.filter((s) => s.unread);
      if (!content) {
        checks = [NOTATION_ONLY(mode, `Your ${prose.sentences.length} sentences are kept as said.`)];
        if (unread.length) checks.push({ checker: 'parser@1', verdict: 'unchecked', detail: `Sentence ${unread.map((s) => s.n).join(', ')} kept exactly as typed. It is in the review queue.` });
      } else checks = proseCheck(prose, st);
      break;
    }
    case TYPES.equations: {
      const k = st.equations.lines.length;
      if (!content) checks = [NOTATION_ONLY(mode, `${k} equation${k === 1 ? '' : 's'}, notation well-formed.`)];
      else {
        const s = sigmaCheck(st, ids, prose);
        checks = [unitsCheck(st), { checker: 'fbd.vector-sum=ΣF@1', verdict: s.verdict, detail: s.detail, where: s.where, question: s.question }];
      }
      break;
    }
    case TYPES.fbd:
      checks = content ? fbdChecks(node.payload as FbdScene, st, doc.prose.id) : [NOTATION_ONLY(mode, 'Drawn only from the directions you stated. Arrow placement is schematic.')];
      break;
    case TYPES.graph:
      checks = content ? graphChecks(node.payload as GraphPayload, st, ids, prose) : [NOTATION_ONLY(mode, 'No graph is derived.')];
      break;
    case TYPES.table:
      checks = [{ checker: 'units.table@1', verdict: 'unchecked', detail: content ? 'Reference table derived from the claim set; SI units come from the physics ontology. No checker applies to the table itself.' : `Derived from your claims. Content checks are off in ${mode} mode.` }];
      break;
    default:
      checks = [{ checker: 'claims.extract@1', verdict: 'unchecked', detail: 'Claims extracted by rules from your sentences (semantic layer).' }];
  }
  return { status: checks.length ? worst(checks) : 'unchecked', checks };
}

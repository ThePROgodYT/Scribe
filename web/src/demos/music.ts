// Demo 3, Music (build-spec M6): Mayamalavagowla sarali varisai 1 in Adi tala.
//
// One typed event stream (the swara IR, blueprint §6 "music.*") with two derived
// projections: a swara grid with anga markers and a Western staff with Sa = C.
// Everything here is rule-based and offline. Nothing is a model guess.
//
// What is checked, and how it is labelled:
//  - Meter: exact rational sums of the student's durations against the tala
//    cycle. A deterministic checker, so Verified.
//  - Raga membership: the swaras used against the raga's scale. A rule table that
//    says nothing about phrases or gamakas, so Consistent at most. An anya swara
//    is reported (never auto-corrected) and the student decides.
//  - Staff: re-derived from the events and compared. Verified means "the drawing
//    matches the events", not "the music is right".
// In scribe and assessment modes none of the content checks run (notation only).

import { AirStore, makeNode, newId } from '../core/air/store';
import { can } from '../core/air/policy';
import { canonical } from '../core/air/canonical';
import { GroundingCtx, GroundingRule } from '../core/air/grounding';
import { LedgerEntry } from '../core/air/ledger';
import { AirNode, Check, OpSpec, SourceRef, Verdict } from '../core/air/types';
import { entryBody, normaliseCommand } from '../core/edit';

// ------------------------------------------------------------------ rationals (exact, integer arithmetic)
export type Rat = [number, number];
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));
export const rat = (n: number, d = 1): Rat => {
  const g = gcd(n, d) || 1;
  return [n / g, d / g];
};
export const ratAdd = (a: Rat, b: Rat): Rat => rat(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
export const ratSub = (a: Rat, b: Rat): Rat => rat(a[0] * b[1] - b[0] * a[1], a[1] * b[1]);
export const ratCmp = (a: Rat, b: Rat): number => a[0] * b[1] - b[0] * a[1];
export const ratNum = (a: Rat): number => a[0] / a[1];
export const ratStr = (a: Rat): string => {
  if (a[1] === 1) return String(a[0]);
  const whole = Math.floor(a[0] / a[1]);
  const rest = a[0] - whole * a[1];
  return whole ? `${whole} ${rest}/${a[1]}` : `${rest}/${a[1]}`;
};
const ratMin = (a: Rat, b: Rat): Rat => (ratCmp(a, b) <= 0 ? a : b);
const ratMax = (a: Rat, b: Rat): Rat => (ratCmp(a, b) >= 0 ? a : b);
const ZERO: Rat = [0, 1];
const ONE: Rat = [1, 1];

// ------------------------------------------------------------------ swaras, ragas, talas
export type SwaraId = 'S' | 'R1' | 'R2' | 'R3' | 'G1' | 'G2' | 'G3' | 'M1' | 'M2' | 'P' | 'D1' | 'D2' | 'D3' | 'N1' | 'N2' | 'N3';

/** Semitones above Sa. R2 = G1, R3 = G2, D2 = N1, D3 = N2 share a pitch. */
export const SEMITONE: Record<SwaraId, number> = {
  S: 0, R1: 1, R2: 2, R3: 3, G1: 2, G2: 3, G3: 4, M1: 5, M2: 6, P: 7, D1: 8, D2: 9, D3: 10, N1: 9, N2: 10, N3: 11,
};
const LONG_NAME: Record<SwaraId, string> = {
  S: 'Sa', R1: 'Ri1', R2: 'Ri2', R3: 'Ri3', G1: 'Ga1', G2: 'Ga2', G3: 'Ga3', M1: 'Ma1', M2: 'Ma2', P: 'Pa', D1: 'Da1', D2: 'Da2', D3: 'Da3', N1: 'Ni1', N2: 'Ni2', N3: 'Ni3',
};
const SWARA_OK = (letter: string, n?: string): SwaraId | undefined => {
  const L = letter.toUpperCase();
  if (L === 'S' || L === 'P') return n ? undefined : (L as SwaraId);
  const max = L === 'M' ? 2 : 3;
  if (!'RGMDN'.includes(L) || !n || +n < 1 || +n > max) return undefined;
  return `${L}${n}` as SwaraId;
};

/** Western spelling with Sa = C: flats for R1 and D1, sharp for M2 (the spec's C D♭ E F G A♭ B C). */
const SPELL: { letter: string; acc: '' | '#' | 'b' }[] = [
  { letter: 'C', acc: '' }, { letter: 'D', acc: 'b' }, { letter: 'D', acc: '' }, { letter: 'E', acc: 'b' }, { letter: 'E', acc: '' }, { letter: 'F', acc: '' },
  { letter: 'F', acc: '#' }, { letter: 'G', acc: '' }, { letter: 'A', acc: 'b' }, { letter: 'A', acc: '' }, { letter: 'B', acc: 'b' }, { letter: 'B', acc: '' },
];
/** The swara a spoken pitch name maps to, when the pitch has more than one swara name. */
const CANON: SwaraId[] = ['S', 'R1', 'R2', 'G2', 'G3', 'M1', 'M2', 'P', 'D1', 'D2', 'N2', 'N3'];
const ALIASES: Record<number, string> = { 2: 'G1', 3: 'R3', 9: 'N1', 10: 'D3' };
const ACC_SYMBOL = { '': '', '#': '♯', b: '♭' } as const;

export interface RagaDef {
  id: string;
  name: string;
  melakarta: number;
  scale: SwaraId[]; // the seven swaras of the arohana, S to N
  note: string;
}
export const RAGAS: Record<string, RagaDef> = {
  mayamalavagowla: {
    id: 'mayamalavagowla',
    name: 'Mayamalavagowla',
    melakarta: 15,
    scale: ['S', 'R1', 'G3', 'M1', 'P', 'D1', 'N3'],
    note: 'Melakarta 15: S R1 G3 M1 P D1 N3 S, the same going down.',
  },
};
const ragaPick = (raga: RagaDef, letter: string): SwaraId | undefined => raga.scale.find((s) => s[0] === letter);

export interface TalaDef {
  id: string;
  name: string;
  aksharas: number;
  angas: number[];
  angaNames: string[];
}
export const TALAS: Record<string, TalaDef> = {
  adi: { id: 'adi', name: 'Adi', aksharas: 8, angas: [4, 2, 2], angaNames: ['laghu', 'drutam', 'drutam'] },
};

// ------------------------------------------------------------------ document model
export type Oct = -1 | 0 | 1;
export interface Ev {
  id: string; // "e4": stays with the event, so a voice edit and a staff edit meet at the same id
  sw: SwaraId;
  oct: Oct;
  dur: Rat; // in aksharas
}
export interface PiecePayload {
  kind: 'piece';
  title: string;
  raga: string;
  tala: string;
  events: Ev[];
  keep: string[]; // event ids of anya swaras the student chose to keep
  focus?: string; // the event "it" refers to
}
export interface GridCell {
  labels: string[];
  ids: string[];
  cont: boolean; // a sustained note started earlier covers this akshara
  empty: boolean; // past the end of the passage
}
export interface GridPayload {
  kind: 'grid';
  tala: TalaDef;
  total: Rat;
  avartanas: { n: number; cells: GridCell[] }[];
}
export interface StaffNote {
  id: string;
  sw: SwaraId;
  label: string; // "D♭4"
  ascii: string; // "Db4"
  letter: string;
  acc: '' | '#' | 'b';
  octave: number;
  midi: number;
  dur: Rat;
  bar: number; // 1-based bar in which the note starts
  at: Rat; // offset into that bar, in quarter notes
  tiedOver: boolean; // runs past the bar line
}
export interface StaffPayload {
  kind: 'staff';
  clef: 'treble';
  time: [number, number];
  tonic: 'C';
  bars: number;
  notes: StaffNote[];
}
export interface RawPayload {
  kind: 'raw';
  text: string;
  reason: string;
}
export type MusicPayload = PiecePayload | GridPayload | StaffPayload | RawPayload;

export const TYPES = { piece: 'music.piece', grid: 'music.grid', staff: 'music.staff', raw: 'music.raw' } as const;
export const NAMES = {
  piece: ['the piece', 'the passage', 'the notation', 'the composition'],
  grid: ['the swara grid', 'the grid', 'swara grid'],
  staff: ['the staff', 'the western staff', 'the stave', 'staff'],
  raw: ['the unread text'],
};
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export const MUSIC_SCRIPT = {
  correct: 'Sarali varisai 1, Mayamalavagowla, Adi tala, first speed: Sa Ri Ga Ma Pa Da Ni Sa, then descending.',
  explicit: "Mayamalavagowla, Adi tala. S R G M P D N S', S' N D P M G R S.",
  short: 'Mayamalavagowla, Adi tala. Sa Ri Ga Ma Pa Da Ni.',
  anya: 'Change the fourth swara to Ma2',
  fSharp: 'Make the fourth note F sharp',
  keep: 'Keep it as an anya swara',
  exportXml: 'Export MusicXML',
  exportMidi: 'Export MIDI',
  play: 'Play the piece',
};

// ------------------------------------------------------------------ swara and pitch helpers
export const pitchOf = (e: Pick<Ev, 'sw' | 'oct'>): number => SEMITONE[e.sw] + 12 * e.oct; // semitones above Sa
export const swaraLabel = (e: Pick<Ev, 'sw' | 'oct'>): string => `${e.sw}${e.oct === 1 ? "'" : e.oct === -1 ? '.' : ''}`;
export const spokenSwara = (e: Pick<Ev, 'sw' | 'oct'>): string => `${e.oct === 1 ? 'upper ' : e.oct === -1 ? 'lower ' : ''}${LONG_NAME[e.sw]}`;
export const longName = (sw: SwaraId): string => LONG_NAME[sw];

/** Western name of a swara with Sa = C, in the event's octave. */
export function westernOf(e: Pick<Ev, 'sw' | 'oct'>): { letter: string; acc: '' | '#' | 'b'; octave: number; midi: number; label: string; ascii: string } {
  const semis = SEMITONE[e.sw];
  const sp = SPELL[semis];
  const octave = 4 + e.oct;
  return { ...sp, octave, midi: 60 + semis + 12 * e.oct, label: `${sp.letter}${ACC_SYMBOL[sp.acc]}${octave}`, ascii: `${sp.letter}${sp.acc}${octave}` };
}
export const westernName = (sw: SwaraId): string => {
  const sp = SPELL[SEMITONE[sw]];
  return `${sp.letter}${ACC_SYMBOL[sp.acc]}`;
};
export const freqOf = (e: Pick<Ev, 'sw' | 'oct'>): number => 261.6255653 * 2 ** (pitchOf(e) / 12);

const ragaOf = (p: Pick<PiecePayload, 'raga'>): RagaDef => RAGAS[p.raga];
const talaOf = (p: Pick<PiecePayload, 'tala'>): TalaDef => TALAS[p.tala];
const startsOf = (events: Ev[]): Rat[] => {
  let at = ZERO;
  return events.map((e) => {
    const s = at;
    at = ratAdd(at, e.dur);
    return s;
  });
};
export const totalOf = (events: Ev[]): Rat => events.reduce<Rat>((t, e) => ratAdd(t, e.dur), ZERO);
export const pieceNode = (store: AirStore): AirNode<PiecePayload> | undefined => store.all().find((n) => n.type === TYPES.piece) as AirNode<PiecePayload> | undefined;

// ------------------------------------------------------------------ dictation parser
const FILLER = new Set(['then', 'and', 'next', 'first', 'speed', 'kalam', 'line', 'the', 'notes', 'swaras']);
const ASC = new Set(['ascending', 'arohanam', 'arohana']);
const DESC = new Set(['descending', 'avarohanam', 'avarohana']);
const SWARA_TOKEN = /^(sa|ri|ga|ma|pa|da|ni|s|r|g|m|p|d|n)([123])?(['^\u0307])?$/;

interface Tok {
  sw: SwaraId;
  mark?: 'upper';
  oct?: Oct; // explicit (from ascending/descending)
}
interface Parsed {
  title?: string;
  raga?: string;
  tala?: string;
  toks: (Tok | 'ext')[];
}

/** Pure parse of one dictation. A string result is why it could not be read: the words are then kept raw. */
export function parseDictation(text: string, ragaCtx?: string): Parsed | string {
  let s = text.normalize('NFD').toLowerCase().replace(/[’`]/g, "'");
  const out: Parsed = { toks: [] };
  const title = s.match(/sarali\s+varisai(?:\s+(?:number\s+)?(1|one))?/);
  if (title) {
    out.title = `Sarali varisai ${title[1] ? 1 : ''}`.trim();
    s = s.replace(title[0], ' | ');
  }
  const ragaWord = s.match(/\b(?:in\s+)?(?:raga\s+)?(mayamala?vag(?:ow|au)lai?)\b/);
  if (ragaWord) {
    out.raga = 'mayamalavagowla';
    s = s.replace(ragaWord[0], ' | ');
  } else {
    const other = s.match(/\braga\s+([a-z]+)/);
    if (other) return `The raga "${other[1]}" is not in the rule table yet (only Mayamalavagowla)`;
  }
  const tala = s.match(/\b(?:in\s+)?([a-z]+)\s+tal(?:a|am)\b/);
  if (tala) {
    if (/^a?adi$/.test(tala[1])) out.tala = 'adi';
    else return `The tala "${tala[1]}" is not in the rule table yet (only Adi tala)`;
    s = s.replace(tala[0], ' | ');
  }
  s = s.replace(/[,\s]*\|[,\s]*/g, ' | '); // punctuation around the header words is not a hold mark
  const raga = RAGAS[out.raga ?? ragaCtx ?? ''];
  if (!raga) return 'Name the raga first, for example "Mayamalavagowla, Adi tala"';
  // a lone "," or "-" holds the previous swara one more akshara; a comma stuck to a word is just punctuation
  const words = s.replace(/[.:;!?()]/g, ' ').split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const raw = words[i];
    if (raw === ',' || raw === '-' || raw === '–') {
      if (!out.toks.length) return 'A hold mark came before any swara';
      out.toks.push('ext');
      continue;
    }
    const w = raw.replace(/^[,|]+|[,|]+$/g, '');
    if (!w || FILLER.has(w)) continue;
    if (ASC.has(w) || DESC.has(w)) {
      const up: Tok[] = [...raga.scale.map((sw) => ({ sw, oct: 0 as Oct })), { sw: 'S' as SwaraId, oct: 1 as Oct }];
      out.toks.push(...(ASC.has(w) ? up : [...up].reverse()));
      continue;
    }
    const m = w.match(SWARA_TOKEN);
    if (!m) return `I could not read "${w}" as a swara`;
    let digit = m[2];
    if (!digit && /^[123]$/.test(words[i + 1] ?? '') && 'rgmdn'.includes(m[1][0])) digit = words[++i]; // "ma 2"
    const sw = digit ? SWARA_OK(m[1][0], digit) : 'sp'.includes(m[1][0]) ? (m[1][0].toUpperCase() as SwaraId) : ragaPick(raga, m[1][0].toUpperCase());
    if (!sw) return `"${w}${digit && !m[2] ? ` ${digit}` : ''}" is not a swara`;
    out.toks.push({ sw, mark: m[3] ? 'upper' : undefined });
  }
  if (!out.toks.some((t) => t !== 'ext')) return 'No swaras were found';
  return out;
}

/** An unmarked swara goes to the nearest octave to the one before it (a rule, not a guess about the music). */
function placeOctave(sw: SwaraId, prev: number | undefined): Oct {
  if (prev === undefined) return 0;
  let best: Oct = 0;
  for (const o of [0, 1, -1] as Oct[]) if (Math.abs(SEMITONE[sw] + 12 * o - prev) < Math.abs(SEMITONE[sw] + 12 * best - prev)) best = o;
  return best;
}

const emptyPiece = (raga: string, tala: string, title: string): PiecePayload => ({ kind: 'piece', title, raga, tala, events: [], keep: [] });

/** Fold one dictation into the piece. A string is the reason it cannot be applied (kept raw instead). */
export function addDictation(piece: PiecePayload | undefined, text: string): PiecePayload | string {
  const p = parseDictation(text, piece?.raga);
  if (typeof p === 'string') return p;
  if (piece) {
    if ((p.raga && p.raga !== piece.raga) || (p.tala && p.tala !== piece.tala)) return 'The raga or tala is already set for this piece. Start a new document to change it';
  } else if (!p.tala) return 'Name the tala first, for example "Mayamalavagowla, Adi tala"';
  const next: PiecePayload = piece ? clone(piece) : emptyPiece(p.raga!, p.tala!, p.title ?? `${RAGAS[p.raga!].name}, ${TALAS[p.tala!].name} tala`);
  for (const t of p.toks) {
    const last = next.events[next.events.length - 1];
    if (t === 'ext') {
      last.dur = ratAdd(last.dur, ONE);
      continue;
    }
    const oct: Oct = t.oct !== undefined ? t.oct : t.mark === 'upper' ? 1 : placeOctave(t.sw, last ? pitchOf(last) : undefined);
    next.events.push({ id: `e${next.events.length + 1}`, sw: t.sw, oct, dur: ONE });
  }
  next.focus = undefined;
  return next;
}

// ------------------------------------------------------------------ voice edits (pure: the engine and the grounding replay share them)
const ORDINALS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12,
  thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16,
};
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
function indexOfRef(w: string | undefined, n: number): number | undefined {
  const x = (w ?? '').toLowerCase();
  if (x === 'last') return n;
  const v = ORDINALS[x] ?? NUMBER_WORDS[x] ?? (/^\d+(st|nd|rd|th)?$/.test(x) ? parseInt(x, 10) : undefined);
  return v;
}

function swaraValue(s: string, raga: RagaDef): SwaraId | undefined {
  const t = s.trim().toLowerCase().replace(/^(?:the\s+)?(?:swara\s+)?/, '');
  if (/^prati\s+madhyamam?$/.test(t)) return 'M2';
  if (/^(?:shuddha\s+)?madhyamam?$/.test(t)) return 'M1';
  const m = t.match(/^(sa|ri|ga|ma|pa|da|ni|s|r|g|m|p|d|n)\s*([123])?$/);
  if (!m) return undefined;
  if (m[2]) return SWARA_OK(m[1][0], m[2]);
  return 'sp'.includes(m[1][0]) ? (m[1][0].toUpperCase() as SwaraId) : ragaPick(raga, m[1][0].toUpperCase());
}
/** "F sharp", "A flat", "B", "d#": the pitch class, 0 to 11, or undefined. */
function westernValue(s: string): number | undefined {
  const m = s.trim().toLowerCase().replace(/^(?:the\s+)?(?:note\s+)?/, '').match(/^([a-g])\s*(sharp|flat|natural|#|♯|♭|b)?$/);
  if (!m) return undefined;
  const base = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1] as 'c'];
  const acc = !m[2] || m[2] === 'natural' ? 0 : m[2] === 'sharp' || m[2] === '#' || m[2] === '♯' ? 1 : -1;
  return (base + acc + 12) % 12;
}

export type MusicEdit =
  | { kind: 'swara'; piece: PiecePayload; index: number; from: SwaraId; to: SwaraId; via: 'swara' | 'pitch'; heard: string; alias?: string }
  | { kind: 'keep'; piece: PiecePayload; index: number }
  | { refuse: string; code?: 'ambiguous_reference' };

/** "Change the fourth swara to Ma2" and "make the fourth note F sharp" both land here and edit the same event. */
export function applyMusicCommand(t: string, piece: PiecePayload | undefined): MusicEdit | undefined {
  const edit = t.match(/^(?:change|set|make|turn|put)\s+(?:the\s+)?(?:(\w+)\s+(swara|note)|(swara|note)\s+(\w+))\s+(?:to\s+|into\s+|as\s+)?(.+)$/i);
  const keep = t.match(/^keep\s+(?:(it|that)|(?:the\s+)?(\w+)\s+(?:swara|note)|(?:swara|note)\s+(\w+))\s+(?:as\s+)?(?:an?\s+)?anya(?:\s+swara)?$/i);
  if (!edit && !keep) return undefined;
  if (!piece) return { refuse: 'Dictate the piece first.' };
  const n = piece.events.length;
  if (keep) {
    let idx = piece.focus ? piece.events.findIndex((e) => e.id === piece.focus) + 1 : 0;
    if (!keep[1]) idx = indexOfRef(keep[2] ?? keep[3], n) ?? 0;
    if (!idx) return { refuse: keep[1] ? `Which swara do you mean, 1 to ${n}? Say, for example, "keep the fourth swara as anya".` : 'There is no such swara.', code: 'ambiguous_reference' };
    if (idx > n) return { refuse: `There are only ${n} swaras.` };
    const e = piece.events[idx - 1];
    if (ragaOf(piece).scale.includes(e.sw)) return { refuse: `Swara ${idx} is ${e.sw}, which is in ${ragaOf(piece).name}. Nothing to keep.` };
    if (piece.keep.includes(e.id)) return { refuse: `Swara ${idx} is already kept as an anya swara.` };
    const next = clone(piece);
    next.keep.push(e.id);
    next.focus = e.id;
    return { kind: 'keep', piece: next, index: idx };
  }
  const m = edit!;
  const noun = (m[2] ?? m[3]).toLowerCase();
  const idx = indexOfRef(m[1] ?? m[4], n);
  if (!idx) return { refuse: `I could not tell which ${noun} you mean. Say, for example, "the fourth ${noun}".`, code: 'ambiguous_reference' };
  if (idx > n || idx < 1) return { refuse: `There are only ${n} swaras.` };
  const value = m[5].replace(/[.?!]+$/, '');
  const raga = ragaOf(piece);
  const asSwara = swaraValue(value, raga);
  const pc = westernValue(value);
  const useSwara = noun === 'swara' ? asSwara : undefined;
  const to = useSwara ?? (pc !== undefined ? CANON[pc] : asSwara);
  const via: 'swara' | 'pitch' = useSwara || (pc === undefined && asSwara) ? 'swara' : 'pitch';
  if (!to) return { refuse: `I could not read "${value}" as a swara or a note name.` };
  const e = piece.events[idx - 1];
  if (e.sw === to) return { refuse: `Swara ${idx} is already ${to}.` };
  const next = clone(piece);
  next.events[idx - 1].sw = to;
  next.keep = next.keep.filter((k) => k !== e.id); // a kept anya swara is only kept for the swara it was kept as
  next.focus = e.id;
  return { kind: 'swara', piece: next, index: idx, from: e.sw, to, via, heard: value, alias: via === 'pitch' ? ALIASES[SEMITONE[to]] : undefined };
}

// ------------------------------------------------------------------ derived projections
const cellOf = (): GridCell => ({ labels: [], ids: [], cont: false, empty: false });

export function deriveGrid(piece: PiecePayload): GridPayload {
  const tala = talaOf(piece);
  const total = totalOf(piece.events);
  const starts = startsOf(piece.events);
  const per = tala.aksharas;
  const count = Math.max(1, Math.ceil(ratNum(total) / per));
  const avartanas = Array.from({ length: count }, (_, a) => ({
    n: a + 1,
    cells: Array.from({ length: per }, (_, j) => {
      const at = a * per + j;
      const c = cellOf();
      piece.events.forEach((e, i) => {
        const s = ratNum(starts[i]);
        const end = ratNum(ratAdd(starts[i], e.dur));
        if (s >= at && s < at + 1) {
          c.labels.push(swaraLabel(e));
          c.ids.push(e.id);
        } else if (s < at && end > at) c.cont = true;
      });
      if (c.labels.length) c.cont = false;
      c.empty = !c.labels.length && !c.cont;
      return c;
    }),
  }));
  return { kind: 'grid', tala, total, avartanas };
}

const BAR = 4; // quarter notes per bar (4/4: one akshara is one quarter note)
export function deriveStaff(piece: PiecePayload): StaffPayload {
  const starts = startsOf(piece.events);
  const notes: StaffNote[] = piece.events.map((e, i) => {
    const w = westernOf(e);
    const barIdx = Math.floor(ratNum(starts[i]) / BAR);
    const at = ratSub(starts[i], rat(barIdx * BAR));
    return { id: e.id, sw: e.sw, label: w.label, ascii: w.ascii, letter: w.letter, acc: w.acc, octave: w.octave, midi: w.midi, dur: e.dur, bar: barIdx + 1, at, tiedOver: ratCmp(ratAdd(at, e.dur), rat(BAR)) > 0 };
  });
  return { kind: 'staff', clef: 'treble', time: [4, 4], tonic: 'C', bars: Math.max(1, Math.ceil(ratNum(totalOf(piece.events)) / BAR)), notes };
}

/** Note-value name for a duration in quarter notes. */
export function durName(d: Rat): string {
  const k = ratStr(d);
  return ({ '4': 'whole note', '3': 'dotted half note', '2': 'half note', '1': 'quarter note', '1/2': 'eighth note', '1/4': 'sixteenth note', '1 1/2': 'dotted quarter note' } as Record<string, string>)[k] ?? `${k}-quarter note`;
}

/** The structural text description of the staff, generated from the same scene the SVG draws. */
export function describeStaff(p: StaffPayload, level: 'brief' | 'detailed' | 'structural' = 'brief'): string {
  const head = `Western staff, treble clef, no key signature, ${p.time[0]}/${p.time[1]} time, with Sa as C. One quarter note is one akshara.`;
  const lead = `${p.notes.length} note${p.notes.length === 1 ? '' : 's'} in ${p.bars} bar${p.bars === 1 ? '' : 's'}.`;
  if (level === 'structural') return `${head} ${lead}`;
  const bars = Array.from({ length: p.bars }, (_, b) => {
    const ns = p.notes.filter((n) => n.bar === b + 1);
    const body = ns.map((n) => `${n.label.replace('♯', ' sharp').replace('♭', ' flat')} (${n.sw})${level === 'detailed' || ratCmp(n.dur, ONE) !== 0 ? `, ${durName(n.dur)}${n.tiedOver ? ', tied over the bar line' : ''}` : ''}`).join('; ');
    return `Bar ${b + 1}: ${body || 'empty'}.`;
  });
  return `${head} ${lead} ${bars.join(' ')}`;
}

export function describeGrid(p: GridPayload, level: 'brief' | 'detailed' | 'structural' = 'brief'): string {
  const t = p.tala;
  const head = `${t.name} tala: ${t.aksharas} aksharas, divided ${t.angas.join(' plus ')}.`;
  const lead = `${p.avartanas.length} avartana${p.avartanas.length === 1 ? '' : 's'}.`;
  if (level === 'structural') return `${head} ${lead}`;
  const rows = p.avartanas.map((a) => {
    let at = 0;
    const parts = t.angas.map((len, i) => {
      const cells = a.cells.slice(at, at + len);
      at += len;
      const words = cells.map((c) => (c.labels.length ? c.labels.join(' ') : c.cont ? 'hold' : 'empty'));
      return `${t.angaNames[i]} ${words.join(', ')}`;
    });
    return `Avartana ${a.n}: ${parts.join('; ')}.`;
  });
  return `${head} ${lead} ${rows.join(' ')}`;
}

// ------------------------------------------------------------------ validators
const rank: Verdict[] = ['invalid', 'conflict', 'unchecked', 'consistent', 'verified'];
const worst = (checks: Check[]): Verdict => checks.reduce<Verdict>((w, c) => (rank.indexOf(c.verdict) < rank.indexOf(w) ? c.verdict : w), 'verified');
const NOTATION_ONLY = (mode: string, what: string): Check => ({ checker: 'notation.wellformed@1', verdict: 'unchecked', detail: `${what} Content checks are off in ${mode} mode.` });

export function meterCheck(piece: PiecePayload, gridId: string): Check {
  const tala = talaOf(piece);
  const per = rat(tala.aksharas);
  const total = totalOf(piece.events);
  const checker = 'music.meter-rational-sum@1';
  if (!piece.events.length) return { checker, verdict: 'unchecked', detail: 'There are no swaras to measure.' };
  const starts = startsOf(piece.events);
  const count = Math.ceil(ratNum(total) / tala.aksharas);
  const sums: Rat[] = Array.from({ length: count }, (_, a) => {
    const lo = rat(a * tala.aksharas);
    const hi = rat((a + 1) * tala.aksharas);
    return piece.events.reduce<Rat>((acc, e, i) => {
      const s = ratMax(starts[i], lo);
      const f = ratMin(ratAdd(starts[i], e.dur), hi);
      return ratCmp(f, s) > 0 ? ratAdd(acc, ratSub(f, s)) : acc;
    }, ZERO);
  });
  const bad = sums.findIndex((x) => ratCmp(x, per) !== 0);
  const shape = tala.angas.join(' + ');
  if (bad < 0) {
    return { checker, verdict: 'verified', detail: `Meter checked with exact rational sums: ${count} avartana${count === 1 ? '' : 's'}, each ${tala.aksharas} aksharas (${shape}).` };
  }
  const missing = ratSub(per, sums[bad]);
  return {
    checker,
    verdict: 'conflict',
    detail: `Avartana ${bad + 1} has ${ratStr(sums[bad])} of ${tala.aksharas} aksharas in ${tala.name} tala (${shape}); it is ${ratStr(missing)} short.`,
    where: [`${gridId}/avartana${bad + 1}`, `${gridId}/tala`],
    question: `Which do you mean: add the missing ${ratStr(missing)} akshara${ratCmp(missing, ONE) === 0 ? '' : 's'}, or is this passage meant to end early? Nothing was changed.`,
  };
}

export function ragaCheck(piece: PiecePayload, pieceId: string): Check {
  const raga = ragaOf(piece);
  const checker = 'music.raga-membership@1';
  const anya = piece.events.map((e, i) => ({ e, i })).filter(({ e }) => !raga.scale.includes(e.sw));
  const open = anya.filter(({ e }) => !piece.keep.includes(e.id));
  const scope = 'This is membership against the scale only. Phrases and gamakas are not checked, so it is Consistent, not Verified.';
  if (open.length) {
    const { e, i } = open[0];
    const here = raga.scale.find((s) => s[0] === e.sw[0]);
    const more = open.length > 1 ? ` (${open.length} anya swaras in all)` : '';
    return {
      checker,
      verdict: 'conflict',
      detail: `Anya swara warning: swara ${i + 1} is ${e.sw} (${longName(e.sw)}, ${westernOf(e).label}), which is not in ${raga.name}${more}. ${raga.name} has ${here ?? 'no such swara'}${here ? ` (${westernName(here)})` : ''} there.`,
      where: [`${pieceId}/${e.id}`, `${pieceId}/raga`],
      question: `Keep it as an anya swara${here ? `, or did you mean ${here}` : ''}? Nothing was changed.`,
    };
  }
  const kept = anya.length ? ` ${anya.length} anya swara${anya.length === 1 ? ' is' : 's are'} kept on your say-so (${anya.map(({ i }) => `swara ${i + 1}`).join(', ')}).` : '';
  return { checker, verdict: 'consistent', detail: `Every swara used is in ${raga.name} (${raga.scale.join(' ')}).${kept} ${scope}` };
}

export function staffCheck(staff: StaffPayload, piece: PiecePayload): Check {
  const checker = 'music.staff-matches-events@1';
  const again = deriveStaff(piece);
  const sum = (s: StaffPayload) => s.notes.reduce<Rat>((t, n) => ratAdd(t, n.dur), ZERO);
  if (same(again, staff) && ratCmp(sum(staff), totalOf(piece.events)) === 0) {
    return { checker, verdict: 'verified', detail: `The staff matches the events: ${staff.notes.length} pitches from the swara-to-pitch table with Sa = C, and the durations add up to ${ratStr(sum(staff))} quarter notes. This checks the drawing against the events, not the music.` };
  }
  return { checker, verdict: 'conflict', detail: 'The staff no longer matches the events it is derived from.', question: 'Re-derive the staff from the swaras?' };
}

export function validateMusic(node: AirNode, store: AirStore): { status: Verdict; checks: Check[] } {
  const mode = store.mode;
  const content = can(mode, 'consistency_feedback');
  const piece = pieceNode(store)?.payload;
  let checks: Check[] = [];
  switch (node.type) {
    case TYPES.raw:
      checks = [{ checker: 'parser@1', verdict: 'unchecked', detail: `Kept exactly as typed: ${(node.payload as RawPayload).reason}. It is in the review queue.` }];
      break;
    case TYPES.piece: {
      const p = node.payload as PiecePayload;
      checks = content ? [ragaCheck(p, node.id)] : [NOTATION_ONLY(mode, `${p.events.length} swaras kept as said.`)];
      break;
    }
    case TYPES.grid:
      checks = content && piece ? [meterCheck(piece, node.id)] : [NOTATION_ONLY(mode, 'The grid is laid out from the swaras you said.')];
      break;
    case TYPES.staff:
      checks = content && piece ? [staffCheck(node.payload as StaffPayload, piece)] : [NOTATION_ONLY(mode, 'The staff is drawn from the swaras you said, with Sa = C.')];
      break;
  }
  return { status: checks.length ? worst(checks) : 'unchecked', checks };
}

// ------------------------------------------------------------------ playback (pure: the UI feeds it to WebAudio)
export const PLAYBACK_LABEL = 'plain tones, without gamakas';
export interface Tone {
  id: string;
  freq: number;
  start: number; // seconds
  dur: number;
  label: string;
}
export function toneSchedule(piece: PiecePayload, bpm = 80): Tone[] {
  const beat = 60 / bpm;
  const starts = startsOf(piece.events);
  return piece.events.map((e, i) => ({ id: e.id, freq: freqOf(e), start: ratNum(starts[i]) * beat, dur: ratNum(e.dur) * beat, label: swaraLabel(e) }));
}

// ------------------------------------------------------------------ compile and ops
const refOf = (e: LedgerEntry): SourceRef => ({ id: e.seq, span: [0, e.text.length] });
const TRANSFORM = 'T1' as const; // swara notation is normalised (octaves placed, ascending/descending expanded)

interface Doc {
  piece: AirNode<PiecePayload>;
  grid: AirNode<GridPayload>;
  staff: AirNode<StaffPayload>;
}
export function docOf(store: AirStore): Doc | undefined {
  const all = store.all();
  const piece = all.find((n) => n.type === TYPES.piece) as AirNode<PiecePayload> | undefined;
  const grid = all.find((n) => n.type === TYPES.grid) as AirNode<GridPayload> | undefined;
  const staff = all.find((n) => n.type === TYPES.staff) as AirNode<StaffPayload> | undefined;
  return piece && grid && staff ? { piece, grid, staff } : undefined;
}

function planInsert(store: AirStore, piece: PiecePayload, ref: SourceRef): OpSpec[] {
  const ids = { piece: newId('n'), grid: newId('n'), staff: newId('n') };
  const mk = (key: 'piece' | 'grid' | 'staff', payload: MusicPayload) =>
    makeNode<MusicPayload>(
      {
        id: ids[key],
        type: TYPES[key],
        role: key === 'piece' ? 'claims' : `projection.${key}`,
        payload,
        spoken_names: [...NAMES[key]],
        derived_from: key === 'piece' ? [] : [ids.piece],
        source: { utterances: [ref], transform: TRANSFORM },
      },
      store,
    );
  const nodes = [mk('piece', piece), mk('grid', deriveGrid(piece)), mk('staff', deriveStaff(piece))];
  return nodes.map((node, i) => ({
    kind: 'insert' as const,
    target: node.id,
    node,
    transform: TRANSFORM,
    actor: i === 0 ? ('student' as const) : ('system' as const),
    label: i === 0 ? 'dictate the piece' : `derive ${NAMES[i === 1 ? 'grid' : 'staff'][0]}`,
  }));
}

/** An edit of the piece: replace its payload, then re-derive both projections, one undo group. */
export function planUpdate(doc: Doc, next: PiecePayload, ref: SourceRef, label: string, transform: 'T0' | 'T1' = TRANSFORM): { specs: OpSpec[]; changed: string[]; rederived: string[] } {
  const src = { utterances: [...doc.piece.source.utterances, ref], transform: TRANSFORM };
  const specs: OpSpec[] = [
    { kind: 'replace_subtree', target: doc.piece.id, after: next, transform, actor: 'student', label },
    { kind: 'set_attr', target: doc.piece.id, attr: 'source', after: src, transform, actor: 'student', label: 'record words as source' },
  ];
  const rederived: string[] = [];
  for (const [n, payload, name] of [[doc.grid, deriveGrid(next), 'swara grid'], [doc.staff, deriveStaff(next), 'staff']] as const) {
    if (!same(n.payload, payload)) {
      specs.push({ kind: 'replace_subtree', target: n.id, after: payload, transform: TRANSFORM, actor: 'system', label: `re-derive the ${name}` });
      rederived.push(n.id);
    }
    specs.push({ kind: 'set_attr', target: n.id, attr: 'source', after: src, transform: TRANSFORM, actor: 'system', label: `sources of the ${name}` });
  }
  return { specs, changed: [doc.piece.id], rederived };
}

export function compileMusic(text: string, entry: LedgerEntry, store: AirStore): OpSpec[] {
  const doc = docOf(store);
  const r = addDictation(doc?.piece.payload, text);
  if (typeof r === 'string') {
    // never lose words: keep the text as typed, amber, in the review queue
    const node = makeNode<RawPayload>(
      { type: TYPES.raw, role: 'raw', payload: { kind: 'raw', text, reason: r }, spoken_names: [...NAMES.raw], source: { utterances: [refOf(entry)], transform: 'T0' }, amber: true, confidence: { parse: 0 } },
      store,
    );
    return [{ kind: 'insert', target: node.id, node, transform: 'T0', actor: 'student', label: 'keep unread words' }];
  }
  return doc ? planUpdate(doc, r, refOf(entry), 'add swaras').specs : planInsert(store, r, refOf(entry));
}

// ------------------------------------------------------------------ grounding (exam modes)
/** Replay the cited words, in order, and return the piece they produce (or why they do not). */
function replay(refs: SourceRef[], ctx: GroundingCtx): PiecePayload | string {
  let piece: PiecePayload | undefined;
  let last = 0;
  for (const ref of refs) {
    const e = ctx.entry(ref.id);
    if (!e || ref.id <= last || ref.span[0] !== 0 || ref.span[1] !== e.text.length) return 'its sources are not cited whole and in order';
    last = ref.id;
    if (e.kind === 'dictation') {
      const r = addDictation(piece, e.text);
      if (typeof r === 'string') return `Layer A #${e.seq} does not compile (${r})`;
      piece = r;
    } else if (e.kind === 'command') {
      const r = applyMusicCommand(normaliseCommand(entryBody(e)), piece);
      if (!r || 'refuse' in r) return `Layer A #${e.seq} is not a music edit that applies here`;
      piece = r.piece;
    } else return `Layer A #${e.seq} is neither dictation nor a command`;
  }
  return piece ?? 'it cites no words';
}

const groundPiece: GroundingRule = (node, ctx) => {
  const p = replay(node.source.utterances, ctx);
  if (typeof p === 'string') return p;
  return { payload: p, spoken_names: NAMES.piece, role: 'claims' };
};
const groundDerived =
  (key: 'grid' | 'staff'): GroundingRule =>
  (node, ctx) => {
    const piece = ctx.nodes().find((n) => n.type === TYPES.piece);
    if (!piece) return 'the piece it is drawn from is missing';
    if (canonical(node.derived_from) !== canonical([piece.id])) return 'its derived_from edge is not the piece';
    if (canonical(node.source.utterances) !== canonical(piece.source.utterances)) return 'its sources are not the sources of the piece';
    const p = replay(piece.source.utterances, ctx);
    if (typeof p === 'string') return p;
    return { payload: key === 'grid' ? deriveGrid(p) : deriveStaff(p), spoken_names: NAMES[key], role: `projection.${key}` };
  };
const groundRaw: GroundingRule = (node, ctx) => {
  const p = node.payload as RawPayload;
  const e = ctx.entry(node.source.utterances[0]?.id ?? -1);
  if (!e || e.kind !== 'dictation' || e.text !== p.text) return 'its text is not the words it cites';
  const piece = ctx.nodes().find((n) => n.type === TYPES.piece)?.payload as PiecePayload | undefined;
  const why = [undefined, piece].map((c) => addDictation(c, e.text)).find((r) => typeof r === 'string' && r === p.reason);
  if (!why) return 'those words do compile, so they would not be kept raw';
  return { payload: p, spoken_names: NAMES.raw, role: 'raw', amber: true, confidence: { parse: 0 } };
};

export const MUSIC_GROUNDING: Record<string, GroundingRule> = {
  [TYPES.piece]: groundPiece,
  [TYPES.grid]: groundDerived('grid'),
  [TYPES.staff]: groundDerived('staff'),
  [TYPES.raw]: groundRaw,
};

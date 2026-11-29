// MusicXML 4.0 and Standard MIDI File exports for the music demo (build-spec M6).
// Both are written by hand from the event stream. They have been checked here for
// structure only (see music.test.ts); they have not been opened in a notation app.

import { Ev, PiecePayload, Rat, RAGAS, TALAS, ratCmp, ratStr, rat, westernOf, totalOf, ratSub } from './music';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const lcm = (a: number, b: number): number => {
  const g = (x: number, y: number): number => (y ? g(y, x % y) : x);
  return (a / g(a, b)) * b;
};

// note values a single MusicXML note can carry, in quarter notes
const VALUES: { d: Rat; type: string; dots: number }[] = [
  { d: rat(4), type: 'whole', dots: 0 },
  { d: rat(3), type: 'half', dots: 1 },
  { d: rat(2), type: 'half', dots: 0 },
  { d: rat(3, 2), type: 'quarter', dots: 1 },
  { d: rat(1), type: 'quarter', dots: 0 },
  { d: rat(3, 4), type: 'eighth', dots: 1 },
  { d: rat(1, 2), type: 'eighth', dots: 0 },
  { d: rat(1, 4), type: '16th', dots: 0 },
];
const ZERO: Rat = rat(0);
const BAR: Rat = rat(4); // 4/4: one akshara is one quarter note

interface Piece {
  ev: Ev;
  dur: Rat;
  type: string;
  dots: number;
  tie: 'start' | 'stop' | 'both' | undefined;
}

/** Split events at bar lines, then into writable note values, joined by ties. */
function engrave(events: Ev[]): Piece[][] {
  const bars: Piece[][] = [[]];
  let room = BAR;
  for (const ev of events) {
    let left = ev.dur;
    const mine: Piece[] = [];
    while (ratCmp(left, ZERO) > 0) {
      if (ratCmp(room, ZERO) === 0) {
        bars.push([]);
        room = BAR;
      }
      let chunk = ratCmp(left, room) < 0 ? left : room;
      left = ratSub(left, chunk);
      room = ratSub(room, chunk);
      while (ratCmp(chunk, ZERO) > 0) {
        const v = VALUES.find((x) => ratCmp(x.d, chunk) <= 0);
        if (!v) throw new Error(`A duration of ${ratStr(chunk)} quarter notes cannot be written as a note value.`);
        const p: Piece = { ev, dur: v.d, type: v.type, dots: v.dots, tie: undefined };
        bars[bars.length - 1].push(p);
        mine.push(p);
        chunk = ratSub(chunk, v.d);
      }
    }
    mine.forEach((p, i) => {
      p.tie = mine.length === 1 ? undefined : i === 0 ? 'start' : i === mine.length - 1 ? 'stop' : 'both';
    });
  }
  return bars.filter((b) => b.length);
}

export function toMusicXML(piece: PiecePayload): string {
  const raga = RAGAS[piece.raga];
  const tala = TALAS[piece.tala];
  const bars = engrave(piece.events);
  const divisions = bars.flat().reduce((d, p) => lcm(d, p.dur[1]), 1);
  const dur = (d: Rat) => (d[0] * divisions) / d[1];
  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">');
  lines.push('<score-partwise version="4.0">');
  lines.push(`  <work><work-title>${esc(piece.title)}</work-title></work>`);
  lines.push(`  <identification><encoding><software>SCRIBE prototype</software></encoding><miscellaneous>`);
  lines.push(`    <miscellaneous-field name="raga">${esc(raga.name)}</miscellaneous-field>`);
  lines.push(`    <miscellaneous-field name="tala">${esc(`${tala.name} (${tala.aksharas} aksharas, ${tala.angas.join('+')})`)}</miscellaneous-field>`);
  lines.push('    <miscellaneous-field name="tonic">Sa = C (assumed)</miscellaneous-field>');
  lines.push('    <miscellaneous-field name="gamakas">not notated</miscellaneous-field>');
  lines.push('  </miscellaneous></identification>');
  lines.push('  <part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>');
  lines.push('  <part id="P1">');
  bars.forEach((bar, bi) => {
    lines.push(`    <measure number="${bi + 1}">`);
    if (bi === 0) {
      lines.push(`      <attributes><divisions>${divisions}</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`);
      lines.push(`      <direction placement="above"><direction-type><words>Sa = C. ${esc(tala.name)} tala, ${tala.angas.join(' + ')}. One akshara = one quarter note.</words></direction-type></direction>`);
    }
    for (const p of bar) {
      const w = westernOf(p.ev);
      const first = p.tie === undefined || p.tie === 'start';
      const alter = w.acc === '#' ? '<alter>1</alter>' : w.acc === 'b' ? '<alter>-1</alter>' : '';
      const ties = p.tie === 'start' ? '<tie type="start"/>' : p.tie === 'stop' ? '<tie type="stop"/>' : p.tie === 'both' ? '<tie type="stop"/><tie type="start"/>' : '';
      const tied = p.tie === 'start' ? '<tied type="start"/>' : p.tie === 'stop' ? '<tied type="stop"/>' : p.tie === 'both' ? '<tied type="stop"/><tied type="start"/>' : '';
      const acc = w.acc === '#' ? '<accidental>sharp</accidental>' : w.acc === 'b' ? '<accidental>flat</accidental>' : '';
      const lyric = first ? `<lyric><syllabic>single</syllabic><text>${esc(p.ev.sw)}</text></lyric>` : '';
      lines.push(
        `      <note><pitch><step>${w.letter}</step>${alter}<octave>${w.octave}</octave></pitch><duration>${dur(p.dur)}</duration>${ties}<type>${p.type}</type>${'<dot/>'.repeat(p.dots)}${acc}${tied ? `<notations>${tied}</notations>` : ''}${lyric}</note>`,
      );
    }
    if (bi === bars.length - 1) lines.push('      <barline location="right"><bar-style>light-heavy</bar-style></barline>');
    lines.push('    </measure>');
  });
  lines.push('  </part>');
  lines.push('</score-partwise>');
  return lines.join('\n') + '\n';
}

// ------------------------------------------------------------------ MIDI
const TPQ = 480;
const vlq = (n: number): number[] => {
  const out = [n & 0x7f];
  while ((n >>= 7) > 0) out.unshift((n & 0x7f) | 0x80);
  return out;
};
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const text = (s: string) => Array.from(new TextEncoder().encode(s));

/** A format-0 Standard MIDI File: one track, plain notes (no gamakas), Sa = middle C. */
export function toMidi(piece: PiecePayload, bpm = 80): Uint8Array {
  const trk: number[] = [];
  const meta = (type: number, data: number[]) => trk.push(0, 0xff, type, ...vlq(data.length), ...data);
  const us = Math.round(60_000_000 / bpm);
  meta(0x03, text(piece.title));
  meta(0x51, [(us >> 16) & 255, (us >> 8) & 255, us & 255]);
  meta(0x58, [4, 2, 24, 8]); // 4/4
  meta(0x59, [0, 0]); // C major / no key signature
  trk.push(0, 0xc0, 0); // program 0
  let wait = 0;
  for (const e of piece.events) {
    const ticks = (e.dur[0] * TPQ) / e.dur[1];
    if (!Number.isInteger(ticks)) throw new Error('A duration does not fall on a whole MIDI tick.');
    const key = westernOf(e).midi;
    trk.push(...vlq(wait), 0x90, key, 80);
    trk.push(...vlq(ticks), 0x80, key, 0);
    wait = 0;
  }
  trk.push(0, 0xff, 0x2f, 0);
  const head = [...text('MThd'), ...u32(6), 0, 0, 0, 1, (TPQ >> 8) & 255, TPQ & 255];
  return Uint8Array.from([...head, ...text('MTrk'), ...u32(trk.length), ...trk]);
}

export function exportSummary(piece: PiecePayload): { notes: number; bars: number; quarters: string } {
  return { notes: piece.events.length, bars: engrave(piece.events).length, quarters: ratStr(totalOf(piece.events)) };
}

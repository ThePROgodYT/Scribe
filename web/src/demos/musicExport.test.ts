// @vitest-environment jsdom
import { Engine } from '../core/engine';
import { musicModule } from './musicModule';
import { MUSIC_SCRIPT, docOf } from './music';
import { toMidi, toMusicXML } from './musicExport';

function piece(...inputs: { text: string; command?: boolean }[]) {
  const e = new Engine();
  e.setSubject(musicModule);
  for (const i of inputs) e.handle(i.text, { asCommand: i.command });
  return docOf(e.store)!.piece.payload;
}
const xmlDoc = (s: string) => new DOMParser().parseFromString(s, 'application/xml');

/** Minimal SMF reader: enough to check the structure and every note. */
function readMidi(b: Uint8Array) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (o: number) => String.fromCharCode(...b.slice(o, o + 4));
  const head = { tag: tag(0), len: dv.getUint32(4), format: dv.getUint16(8), tracks: dv.getUint16(10), tpq: dv.getUint16(12) };
  const trk = { tag: tag(14), len: dv.getUint32(18) };
  let o = 22;
  const end = o + trk.len;
  let t = 0;
  const notes: { key: number; on: number; off?: number }[] = [];
  const meta: Record<number, number[]> = {};
  const vlq = () => {
    let v = 0;
    for (;;) {
      const c = b[o++];
      v = (v << 7) | (c & 0x7f);
      if (!(c & 0x80)) return v;
    }
  };
  while (o < end) {
    t += vlq();
    const st = b[o++];
    if (st === 0xff) {
      const type = b[o++];
      const len = vlq();
      meta[type] = Array.from(b.slice(o, o + len));
      o += len;
    } else if ((st & 0xf0) === 0x90) {
      notes.push({ key: b[o], on: t });
      o += 2;
    } else if ((st & 0xf0) === 0x80) {
      notes.find((n) => n.key === b[o] && n.off === undefined)!.off = t;
      o += 2;
    } else if ((st & 0xf0) === 0xc0) o += 1;
    else throw new Error(`unexpected status ${st}`);
  }
  return { head, trk, end, notes, meta };
}

describe('MusicXML export', () => {
  const p = piece({ text: MUSIC_SCRIPT.correct });
  const xml = toMusicXML(p);
  const doc = xmlDoc(xml);

  it('is well-formed MusicXML 4.0 (partwise) with the title, raga and tala', () => {
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<!DOCTYPE score-partwise PUBLIC "-\/\/Recordare\/\/DTD MusicXML 4\.0 Partwise\/\/EN"/);
    expect(doc.documentElement.tagName).toBe('score-partwise');
    expect(doc.documentElement.getAttribute('version')).toBe('4.0');
    expect(doc.querySelector('work-title')!.textContent).toBe('Sarali varisai 1');
    expect(doc.querySelector('miscellaneous-field[name="raga"]')!.textContent).toBe('Mayamalavagowla');
    expect(doc.querySelector('miscellaneous-field[name="tala"]')!.textContent).toBe('Adi (8 aksharas, 4+2+2)');
    expect(doc.querySelector('miscellaneous-field[name="gamakas"]')!.textContent).toBe('not notated');
  });

  it('has 4 measures in 4/4, treble clef, 16 quarter notes with C Db E F G Ab B C', () => {
    expect(doc.querySelectorAll('measure')).toHaveLength(4);
    expect(doc.querySelector('time beats')!.textContent).toBe('4');
    expect(doc.querySelector('time beat-type')!.textContent).toBe('4');
    expect(doc.querySelector('clef sign')!.textContent).toBe('G');
    expect(doc.querySelector('divisions')!.textContent).toBe('1');
    const notes = [...doc.querySelectorAll('note')];
    expect(notes).toHaveLength(16);
    const spelled = notes.slice(0, 8).map((n) => `${n.querySelector('step')!.textContent}${n.querySelector('alter')?.textContent ?? ''}${n.querySelector('octave')!.textContent}`);
    expect(spelled).toEqual(['C4', 'D-14', 'E4', 'F4', 'G4', 'A-14', 'B4', 'C5']);
    expect(notes.every((n) => n.querySelector('duration')!.textContent === '1' && n.querySelector('type')!.textContent === 'quarter')).toBe(true);
    expect(notes[1].querySelector('accidental')!.textContent).toBe('flat');
    expect(notes[1].querySelector('lyric text')!.textContent).toBe('R1');
    expect(doc.querySelector('measure:last-of-type barline bar-style')!.textContent).toBe('light-heavy');
  });

  it('exports the edited event: the fourth note F sharp is Ma2 with alter +1', () => {
    const q = piece({ text: MUSIC_SCRIPT.correct }, { text: MUSIC_SCRIPT.fSharp, command: true });
    const n = xmlDoc(toMusicXML(q)).querySelectorAll('note')[3];
    expect(n.querySelector('step')!.textContent).toBe('F');
    expect(n.querySelector('alter')!.textContent).toBe('1');
    expect(n.querySelector('accidental')!.textContent).toBe('sharp');
    expect(n.querySelector('lyric text')!.textContent).toBe('M2');
  });

  it('a held note that crosses a bar line is split and tied', () => {
    const q = piece({ text: 'Mayamalavagowla, Adi tala. Sa Ri Ga Ma - - Pa Da' });
    const d = xmlDoc(toMusicXML(q));
    expect(d.querySelector('parsererror')).toBeNull();
    expect(d.querySelectorAll('measure')).toHaveLength(2);
    const held = [...d.querySelectorAll('note')].filter((n) => n.querySelector('step')!.textContent === 'F');
    expect(held.map((n) => n.querySelector('duration')!.textContent)).toEqual(['1', '2']);
    expect(held.map((n) => n.querySelector('type')!.textContent + (n.querySelector('dot') ? '.' : ''))).toEqual(['quarter', 'half']);
    expect(held[0].querySelector('tie')!.getAttribute('type')).toBe('start');
    expect(held[1].querySelector('tie')!.getAttribute('type')).toBe('stop');
    expect(held[1].querySelector('lyric')).toBeNull(); // the syllable is sung once
  });
});

describe('MIDI export', () => {
  it('is a valid format-0 Standard MIDI File with one track and a correct length', () => {
    const b = toMidi(piece({ text: MUSIC_SCRIPT.correct }));
    const m = readMidi(b);
    expect(m.head).toEqual({ tag: 'MThd', len: 6, format: 0, tracks: 1, tpq: 480 });
    expect(m.trk.tag).toBe('MTrk');
    expect(m.end).toBe(b.length); // the declared track length is exactly the rest of the file
    expect(Array.from(b.slice(-3))).toEqual([0xff, 0x2f, 0x00]);
  });

  it('plays Sa as middle C: 16 notes, one beat each, back to back', () => {
    const m = readMidi(toMidi(piece({ text: MUSIC_SCRIPT.correct })));
    expect(m.notes.map((n) => n.key)).toEqual([60, 61, 64, 65, 67, 68, 71, 72, 72, 71, 68, 67, 65, 64, 61, 60]);
    expect(m.notes.map((n) => n.on)).toEqual(Array.from({ length: 16 }, (_, i) => i * 480));
    expect(m.notes.every((n) => n.off! - n.on === 480)).toBe(true);
  });

  it('writes tempo and 4/4 time, and follows the edit (F sharp is key 66)', () => {
    const b = toMidi(piece({ text: MUSIC_SCRIPT.correct }, { text: MUSIC_SCRIPT.anya, command: true }), 120);
    const m = readMidi(b);
    expect(m.meta[0x51]).toEqual([0x07, 0xa1, 0x20]); // 500000 microseconds per quarter note
    expect(m.meta[0x58].slice(0, 2)).toEqual([4, 2]);
    expect(m.notes[3].key).toBe(66);
  });

  it('a held note is one long MIDI note', () => {
    const m = readMidi(toMidi(piece({ text: 'Mayamalavagowla, Adi tala. Sa Ri Ga Ma - - Pa Da' })));
    expect(m.notes).toHaveLength(6);
    expect(m.notes[3].off! - m.notes[3].on).toBe(3 * 480);
  });
});

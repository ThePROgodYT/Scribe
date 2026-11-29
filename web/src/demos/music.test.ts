import { Engine } from '../core/engine';
import { Mode } from '../core/air/types';
import { musicModule } from './musicModule';
import {
  GridPayload, MUSIC_SCRIPT, PiecePayload, StaffPayload, TYPES, deriveGrid, deriveStaff, describeStaff, docOf, meterCheck, parseDictation, rat, ragaCheck, toneSchedule, westernOf,
} from './music';

function fresh(mode: Mode = 'practice') {
  const e = new Engine();
  e.setSubject(musicModule);
  e.setMode(mode);
  return e;
}
const piece = (e: Engine) => docOf(e.store)!.piece;
const swaras = (e: Engine) => piece(e).payload.events.map((x) => x.sw);
const lastLedger = (e: Engine) => e.store.ledger.all().at(-1)!;

describe('Demo 3, music: dictation → swara grid + Western staff (practice mode)', () => {
  it('compiles the sarali varisai into one piece with two derived projections', () => {
    const e = fresh();
    const r = e.handle(MUSIC_SCRIPT.correct);
    expect(r.ok).toBe(true);
    expect(e.store.all().map((n) => n.type)).toEqual([TYPES.piece, TYPES.grid, TYPES.staff]);
    expect(swaras(e)).toEqual(['S', 'R1', 'G3', 'M1', 'P', 'D1', 'N3', 'S', 'S', 'N3', 'D1', 'P', 'M1', 'G3', 'R1', 'S']);
    const doc = docOf(e.store)!;
    expect(doc.grid.derived_from).toEqual([doc.piece.id]);
    expect(doc.staff.derived_from).toEqual([doc.piece.id]);
    expect(doc.piece.payload.title).toBe('Sarali varisai 1');
    // the final Sa of the ascent is the upper Sa, and the line then comes back down
    expect(doc.piece.payload.events.map((x) => x.oct)).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('explicit upper-Sa marks give the same piece as the spoken form', () => {
    const a = fresh();
    const b = fresh();
    a.handle(MUSIC_SCRIPT.correct);
    b.handle(MUSIC_SCRIPT.explicit);
    expect(piece(b).payload.events).toEqual(piece(a).payload.events);
  });

  it('the staff is S = C: C D♭ E F G A♭ B C', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    const staff = docOf(e.store)!.staff.payload as StaffPayload;
    expect(staff.notes.slice(0, 8).map((n) => n.label)).toEqual(['C4', 'D♭4', 'E4', 'F4', 'G4', 'A♭4', 'B4', 'C5']);
    expect(staff.notes.slice(0, 8).map((n) => n.midi)).toEqual([60, 61, 64, 65, 67, 68, 71, 72]);
    expect(staff.bars).toBe(4);
    expect(staff.notes.map((n) => n.bar)).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4]);
  });

  it('the swara grid has 8 aksharas per avartana, 4+2+2, with the swaras in place', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    const grid = docOf(e.store)!.grid.payload as GridPayload;
    expect(grid.tala).toMatchObject({ name: 'Adi', aksharas: 8, angas: [4, 2, 2] });
    expect(grid.avartanas).toHaveLength(2);
    expect(grid.avartanas[0].cells.map((c) => c.labels[0])).toEqual(['S', 'R1', 'G3', 'M1', 'P', 'D1', 'N3', "S'"]);
    expect(grid.avartanas[1].cells.map((c) => c.labels[0])).toEqual(["S'", 'N3', 'D1', 'P', 'M1', 'G3', 'R1', 'S']);
  });

  it('structural text description of the staff is generated from the scene', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    const text = describeStaff(docOf(e.store)!.staff.payload as StaffPayload);
    expect(text).toMatch(/Western staff, treble clef, no key signature, 4\/4 time, with Sa as C\./);
    expect(text).toMatch(/16 notes in 4 bars\./);
    expect(text).toMatch(/Bar 1: C4 \(S\); D flat4 \(R1\); E4 \(G3\); F4 \(M1\)\./);
    expect(e.describe(docOf(e.store)!.staff, 'structural', false)).toMatch(/^The staff\. Western staff/);
  });

  it('plain-tone playback schedule: Sa = C4, upper Sa an octave up, no gamakas', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    const tones = toneSchedule(piece(e).payload, 60);
    expect(tones).toHaveLength(16);
    expect(tones[0].freq).toBeCloseTo(261.63, 1);
    expect(tones[7].freq).toBeCloseTo(523.25, 1);
    expect(tones[15].start).toBe(15);
    expect(tones.every((t) => t.dur === 1)).toBe(true);
  });
});

describe('meter check: rational sums, Verified', () => {
  it('each avartana sums to 8 aksharas: Verified, by a deterministic checker', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    const grid = docOf(e.store)!.grid;
    expect(grid.validation.status).toBe('verified');
    const c = grid.validation.checks[0];
    expect(c.checker).toBe('music.meter-rational-sum@1');
    expect(c.detail).toBe('Meter checked with exact rational sums: 2 avartanas, each 8 aksharas (4 + 2 + 2).');
  });

  it('a held note (a lone hyphen or comma) lasts longer, and the sum stays exact', () => {
    const e = fresh();
    e.handle('Mayamalavagowla, Adi tala. Sa Ri Ga Ma - , Pa Da');
    const p = piece(e).payload;
    expect(p.events.map((x) => x.dur[0])).toEqual([1, 1, 1, 3, 1, 1]);
    expect(docOf(e.store)!.grid.validation.status).toBe('verified');
    const row = docOf(e.store)!.grid.payload.avartanas[0].cells;
    expect(row.map((c) => (c.cont ? ',' : c.labels.join(' ')))).toEqual(['S', 'R1', 'G3', 'M1', ',', ',', 'P', 'D1']);
    expect((docOf(e.store)!.staff.payload as StaffPayload).notes[3].tiedOver).toBe(true); // Ma held across the bar line
  });

  it('seven swaras: the avartana is one akshara short, reported with both locations, nothing auto-fixed', () => {
    const e = fresh();
    const r = e.handle(MUSIC_SCRIPT.short);
    const grid = docOf(e.store)!.grid;
    expect(grid.validation.status).toBe('conflict');
    const c = grid.validation.checks[0];
    expect(c.detail).toBe('Avartana 1 has 7 of 8 aksharas in Adi tala (4 + 2 + 2); it is 1 short.');
    expect(c.where).toEqual([`${grid.id}/avartana1`, `${grid.id}/tala`]);
    expect(c.question).toMatch(/Which do you mean: add the missing 1 akshara, or is this passage meant to end early\?/);
    expect(swaras(e)).toHaveLength(7); // not completed for the student
    expect(r.politeness).toBe('assertive');
    expect(r.say).toMatch(/1 short/);
    expect(e.reviewQueue().map((n) => n.type)).toContain(TYPES.grid);
  });

  it('fractional durations add exactly: 14 halves + 1 = 8 is Verified; 13 halves + 1 is 1/2 short', () => {
    const mk = (halves: number): PiecePayload => ({
      kind: 'piece', title: 't', raga: 'mayamalavagowla', tala: 'adi', keep: [],
      events: [
        ...Array.from({ length: halves }, (_, i) => ({ id: `e${i + 1}`, sw: 'S' as const, oct: 0 as const, dur: rat(1, 2) })),
        { id: `e${halves + 1}`, sw: 'R1' as const, oct: 0 as const, dur: rat(1) },
      ],
    });
    expect(meterCheck(mk(14), 'g_1').verdict).toBe('verified'); // 7 + 1
    const c = meterCheck(mk(13), 'g_1'); // 6 1/2 + 1 = 7 1/2
    expect(c.verdict).toBe('conflict');
    expect(c.detail).toBe('Avartana 1 has 7 1/2 of 8 aksharas in Adi tala (4 + 2 + 2); it is 1/2 short.');
  });
});

describe('raga membership check: Consistent, never Verified', () => {
  it('every swara is in Mayamalavagowla: Consistent, and says what it does not check', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    const p = piece(e);
    expect(p.validation.status).toBe('consistent');
    const c = p.validation.checks[0];
    expect(c.checker).toBe('music.raga-membership@1');
    expect(c.detail).toMatch(/Every swara used is in Mayamalavagowla \(S R1 G3 M1 P D1 N3\)\./);
    expect(c.detail).toMatch(/Phrases and gamakas are not checked, so it is Consistent, not Verified\./);
  });

  it('only the deterministic checks are Verified (meter, staff drawing); the raga is not', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    expect(e.store.all().map((n) => n.validation.status)).toEqual(['consistent', 'verified', 'verified']);
    expect(e.handle('check my answer', { asCommand: true }).say).toBe('No conflicts found. 2 objects are verified by a deterministic checker.');
  });

  it('a bare Ri/Ga/Ma/Da/Ni resolves to the raga’s own variant; explicit variants are kept as said', () => {
    const p = parseDictation('Mayamalavagowla, Adi tala. R G M D N R2 ma 2', undefined) as Exclude<ReturnType<typeof parseDictation>, string>;
    expect(p.toks.map((t) => (t === 'ext' ? '-' : t.sw))).toEqual(['R1', 'G3', 'M1', 'D1', 'N3', 'R2', 'M2']);
  });

  it('ragaCheck on a clean piece reports consistent directly', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    expect(ragaCheck(piece(e).payload, piece(e).id).verdict).toBe('consistent');
  });
});

describe('anya swara: "Change the fourth swara to Ma2"', () => {
  it('applies the edit, warns, names both places, and changes nothing else', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    const r = e.handle(MUSIC_SCRIPT.anya, { asCommand: true });
    expect(r.ok).toBe(true);
    expect(r.politeness).toBe('assertive');
    expect(r.kind).toBe('question');
    expect(swaras(e)).toEqual(['S', 'R1', 'G3', 'M2', 'P', 'D1', 'N3', 'S', 'S', 'N3', 'D1', 'P', 'M1', 'G3', 'R1', 'S']);
    expect(r.say).toMatch(/Swara 4 was M1 \(Ma1, F4\) and is now M2 \(Ma2, F♯4\)\./);
    expect(r.say).toMatch(/Anya swara warning: swara 4 is M2 \(Ma2, F♯4\), which is not in Mayamalavagowla\. Mayamalavagowla has M1 \(F\) there\./);
    expect(r.say).toMatch(/Keep it as an anya swara, or did you mean M1\?/);
    const p = piece(e);
    expect(p.validation.status).toBe('conflict');
    expect(p.validation.checks[0].where).toEqual([`${p.id}/e4`, `${p.id}/raga`]);
    // both projections follow the same event
    expect(docOf(e.store)!.grid.payload.avartanas[0].cells[3].labels).toEqual(['M2']);
    expect((docOf(e.store)!.staff.payload as StaffPayload).notes[3].label).toBe('F♯4');
    // meter is unaffected and stays Verified
    expect(docOf(e.store)!.grid.validation.status).toBe('verified');
    expect(e.reviewQueue().map((n) => n.type)).toEqual([TYPES.piece]);
  });

  it('undo restores the exact earlier document (op then inverse is identity)', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    const before = JSON.stringify(e.store.snapshot().map((n) => [n.payload, n.source, n.validation]));
    e.handle(MUSIC_SCRIPT.anya, { asCommand: true });
    expect(e.handle('undo', { asCommand: true }).ok).toBe(true);
    expect(JSON.stringify(e.store.snapshot().map((n) => [n.payload, n.source, n.validation]))).toBe(before);
    expect(piece(e).validation.status).toBe('consistent');
    expect(e.store.verifyLog()).toBe(true);
  });

  it('"keep it as an anya swara" is the student’s decision: the warning clears, but it is not called a member', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    e.handle(MUSIC_SCRIPT.anya, { asCommand: true });
    const r = e.handle(MUSIC_SCRIPT.keep, { asCommand: true });
    expect(r.ok).toBe(true);
    expect(r.say).toMatch(/that is your decision, not a finding that M2 belongs to Mayamalavagowla/);
    const c = piece(e).validation.checks[0];
    expect(c.verdict).toBe('consistent');
    expect(c.detail).toMatch(/1 anya swara is kept on your say-so \(swara 4\)/);
    // changing the swara again drops the keep
    e.handle('Change the fourth swara to Ma1', { asCommand: true });
    expect(piece(e).payload.keep).toEqual([]);
    expect(e.handle('keep the fourth swara as anya', { asCommand: true }).say).toMatch(/is in Mayamalavagowla\. Nothing to keep/);
  });

  it('refuses what it cannot read, without changing anything', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    const n = e.store.ops().length;
    expect(e.handle('Change the fourth swara to banana', { asCommand: true })).toMatchObject({ ok: false });
    expect(e.handle('Change the twentieth swara to Ma2', { asCommand: true }).ok).toBe(false);
    expect(e.handle('Change the fourth swara to Ma1', { asCommand: true }).say).toBe('Swara 4 is already M1.');
    expect(e.store.ops().length).toBe(n);
  });
});

describe('"make the fourth note F sharp" maps to the same event', () => {
  it('gives the same piece, grid, staff and warning as "change the fourth swara to Ma2"', () => {
    const a = fresh();
    const b = fresh();
    a.handle(MUSIC_SCRIPT.correct);
    b.handle(MUSIC_SCRIPT.correct);
    const ra = a.handle(MUSIC_SCRIPT.anya, { asCommand: true });
    const rb = b.handle(MUSIC_SCRIPT.fSharp, { asCommand: true });
    expect(rb.ok).toBe(true);
    expect(piece(b).payload.events).toEqual(piece(a).payload.events);
    expect(piece(b).payload.events[3]).toMatchObject({ id: 'e4', sw: 'M2' });
    expect(docOf(b.store)!.grid.payload).toEqual(docOf(a.store)!.grid.payload);
    expect(docOf(b.store)!.staff.payload).toEqual(docOf(a.store)!.staff.payload);
    expect(piece(b).validation.checks[0].detail).toBe(piece(a).validation.checks[0].detail);
    expect(rb.say).toMatch(/"F sharp" is M2 with Sa as C\./);
    expect(rb.say).toMatch(/Anya swara warning: swara 4 is M2/);
    expect(ra.politeness).toBe(rb.politeness);
  });

  it('other spellings of the same pitch land on the same event', () => {
    for (const phrase of ['Make the fourth note F#', 'change the fourth note to F sharp', 'set the 4th note F sharp']) {
      const e = fresh();
      e.handle(MUSIC_SCRIPT.correct);
      expect(e.handle(phrase, { asCommand: true }).ok).toBe(true);
      expect(piece(e).payload.events[3]).toMatchObject({ id: 'e4', sw: 'M2' });
    }
  });

  it('a note name that is in the raga (F) maps to M1 with no warning; an enharmonic names its alias', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    e.handle(MUSIC_SCRIPT.fSharp, { asCommand: true });
    const r = e.handle('make the fourth note F', { asCommand: true });
    expect(piece(e).payload.events[3].sw).toBe('M1');
    expect(r.say).not.toMatch(/Anya/);
    expect(r.say).toMatch(/Raga membership: Consistent\. Meter: Verified\./);
    const d = e.handle('make the fourth note D', { asCommand: true });
    expect(d.say).toMatch(/is R2 with Sa as C\. The same pitch is also written G1\./);
  });

  it('keeps the octave of the event', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    e.handle('make the eighth note F sharp', { asCommand: true });
    expect(westernOf(piece(e).payload.events[7]).label).toBe('F♯5');
  });
});

describe('never lose words', () => {
  it('unreadable text is kept raw (amber) in the review queue, and the document is untouched', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    const r = e.handle('Sa Ri Ga banana Pa');
    expect(r.say).toMatch(/I could not read that: I could not read "banana" as a swara\./);
    const raw = e.store.all().find((n) => n.type === TYPES.raw)!;
    expect(raw.amber).toBe(true);
    expect(raw.payload).toMatchObject({ kind: 'raw', text: 'Sa Ri Ga banana Pa' });
    expect(e.reviewQueue().map((n) => n.id)).toContain(raw.id);
    expect(swaras(e)).toHaveLength(16);
  });

  it('a first dictation with no raga or an unknown tala is kept raw, never guessed', () => {
    const a = fresh();
    a.handle('Sa Ri Ga Ma');
    expect(a.store.all()[0].type).toBe(TYPES.raw);
    const b = fresh();
    b.handle('Mayamalavagowla, Rupaka tala. Sa Ri Ga');
    expect((b.store.all()[0].payload as { reason: string }).reason).toMatch(/only Adi tala/);
    const c = fresh();
    c.handle('Raga Mohanam, Adi tala. Sa Ri Ga');
    expect((c.store.all()[0].payload as { reason: string }).reason).toMatch(/only Mayamalavagowla/);
  });

  it('commands with no piece say so', () => {
    const e = fresh();
    expect(e.handle('Change the fourth swara to Ma2', { asCommand: true }).say).toBe('Dictate the piece first.');
  });

  it('the piece, grid and staff are linked: they are not deleted one at a time', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    const r = e.handle('delete the staff', { asCommand: true });
    expect(r.ok).toBe(false);
    expect(r.say).toMatch(/linked to the rest of the piece/);
    expect(e.store.all()).toHaveLength(3);
  });
});

describe('read-back', () => {
  it('reads the grid, the staff and the piece at three levels', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    expect(e.handle('read the swara grid', { asCommand: true }).say).toMatch(/Adi tala: 8 aksharas, divided 4 plus 2 plus 2\. 2 avartanas\. Avartana 1: laghu S, R1, G3, M1; drutam P, D1; drutam N3, S'\./);
    expect(e.handle('read the staff in detail', { asCommand: true }).say).toMatch(/Bar 1: C4 \(S\), quarter note; D flat4 \(R1\), quarter note/);
    expect(e.handle('read the piece structurally', { asCommand: true }).say).toMatch(/16 swaras in 2 avartanas\./);
    expect(e.handle('read the piece', { asCommand: true }).say).toMatch(/Sa, Ri1, Ga3, Ma1, Pa, Da1, Ni3, upper Sa, upper Sa, Ni3/);
  });
});

describe('modes: scribe and assessment are notation-only', () => {
  it.each(['scribe', 'assessment'] as const)('%s mode: notation compiles, no content checks, no hints, nothing withheld', (mode) => {
    const e = fresh(mode);
    const r = e.handle(MUSIC_SCRIPT.correct);
    expect(r.ok).toBe(true);
    expect(r.say).toMatch(new RegExp(`Notation checks only in ${mode} mode: no feedback\\.`));
    expect(e.store.all().map((n) => n.validation.status)).toEqual(['unchecked', 'unchecked', 'unchecked']);
    expect(e.store.all().every((n) => !e.store.withheld(n.id))).toBe(true);
    const edit = e.handle(MUSIC_SCRIPT.anya, { asCommand: true });
    expect(edit.ok).toBe(true);
    expect(edit.say).toMatch(/Notation checks only/);
    expect(edit.say).not.toMatch(/Anya/);
    expect(e.handle('check my answer', { asCommand: true })).toMatchObject({ ok: false, code: 'policy_forbidden' });
    const west = e.handle('make the fourth note F', { asCommand: true });
    expect(west.ok).toBe(true);
    expect(e.store.all().every((n) => !e.store.withheld(n.id))).toBe(true);
  });

  it('switching mode re-checks without changing the document', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    e.handle(MUSIC_SCRIPT.anya, { asCommand: true });
    e.setMode('scribe');
    expect(piece(e).validation.status).toBe('unchecked');
    expect(piece(e).validation.checks[0].detail).toMatch(/Content checks are off in scribe mode/);
    e.setMode('practice');
    expect(piece(e).validation.status).toBe('conflict');
  });

  it('exam-mode grounding refuses a forged derived node (a staff that is not what the words compile to)', () => {
    const e = fresh('scribe');
    e.handle(MUSIC_SCRIPT.correct);
    const doc = docOf(e.store)!;
    const bad = deriveStaff({ ...doc.piece.payload, events: doc.piece.payload.events.slice(0, 4) });
    const r = e.store.apply.bind(e.store);
    expect(() =>
      r([{ kind: 'replace_subtree', target: doc.staff.id, after: bad, transform: 'T1', actor: 'system', label: 'forged' }], 'forged'),
    ).toThrow(/grounding check/);
  });

  it('T3/T4 ops are refused in scribe mode, as everywhere', () => {
    const e = fresh('scribe');
    e.handle(MUSIC_SCRIPT.correct);
    const doc = docOf(e.store)!;
    expect(() => e.store.apply([{ kind: 'replace_subtree', target: doc.piece.id, after: doc.piece.payload, transform: 'T4', actor: 'ai_proposal', label: 'x' }], 'x')).toThrow(/never allowed in scribe mode/);
  });
});

describe('Demo 3 scripted flow, end to end (the "Play next step" script)', () => {
  it('runs every step of the music script with the expected results', async () => {
    const { DEMOS } = await import('../ui/demos');
    const demo = DEMOS.find((d) => d.id === 'music')!;
    expect(demo.ready).toBe(true);
    const e = new Engine();
    e.setSubject(demo.module!);
    const said: string[] = [];
    for (const step of demo.steps) {
      if (step.reset) e.store.reset();
      if (step.mode && step.mode !== e.mode) e.setMode(step.mode);
      if (step.input) {
        const r = e.handle(step.input, { asCommand: step.command ?? false, source: 'demo script' });
        said.push(r.say);
        expect(r.ok, `${step.label} -> ${r.say}`).toBe(true);
      }
    }
    const all = said.join('\n');
    expect(all).toMatch(/Saved 16 swaras in Mayamalavagowla, Adi tala \(8 aksharas, 4 \+ 2 \+ 2\)/);
    expect(all).toMatch(/Checks: meter Verified; raga membership Consistent \(membership only, no gamakas\); staff Verified\./);
    expect(all).toMatch(/Playing 16 notes as plain tones, without gamakas/);
    expect(all).toMatch(/Anya swara warning: swara 4 is M2/);
    expect(all).toMatch(/1 short/);
    expect(all).toMatch(/MusicXML 4\.0 is ready: 16 notes in 4 bars/);
    expect(all).toMatch(/MIDI is ready: 16 notes/);
    expect(e.mode).toBe('practice');
    expect(e.store.verifyLog()).toBe(true);
    expect(e.store.ledger.verify()).toBe(true);
  });
});

describe('derivations are deterministic', () => {
  it('grid and staff payloads equal a fresh derivation from the piece', () => {
    const e = fresh();
    e.handle(MUSIC_SCRIPT.correct);
    e.handle(MUSIC_SCRIPT.fSharp, { asCommand: true });
    const d = docOf(e.store)!;
    expect(d.grid.payload).toEqual(JSON.parse(JSON.stringify(deriveGrid(d.piece.payload))));
    expect(d.staff.payload).toEqual(JSON.parse(JSON.stringify(deriveStaff(d.piece.payload))));
    expect(lastLedger(e).text).toBe('Make the fourth note F sharp');
  });
});

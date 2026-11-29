// @vitest-environment jsdom
import { render, screen, fireEvent, within, cleanup, waitFor } from '@testing-library/react';
import { App } from './App';
import { DEMOS } from './demos';
import { stopTones } from './musicActions';

afterEach(() => {
  stopTones();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function play(times = 1) {
  const btn = screen.getByRole('button', { name: /play next step/i });
  for (let i = 0; i < times; i++) fireEvent.click(btn);
}
const doc = () => screen.getByRole('region', { name: 'Document' });
const log = () => screen.getByRole('region', { name: 'Conversation log' }).textContent ?? '';
const lastScribe = () => {
  const items = within(screen.getByRole('region', { name: 'Conversation log' })).getAllByRole('listitem');
  return items[items.length - 1].textContent ?? '';
};

/** A stand-in for WebAudio that records what would have been played. */
function stubAudio() {
  const started: number[] = [];
  class Ctx {
    currentTime = 0;
    destination = {};
    createOscillator() {
      const o = { type: '', frequency: { value: 0 }, connect: (x: unknown) => x, start: () => started.push(o.frequency.value), stop: () => {} };
      return o;
    }
    createGain() {
      return { gain: { setValueAtTime: () => {}, linearRampToValueAtTime: () => {} }, connect: (x: unknown) => x };
    }
    close() {
      return Promise.resolve();
    }
  }
  vi.stubGlobal('AudioContext', Ctx);
  Object.assign(window, { AudioContext: Ctx });
  return started;
}

describe('App: music demo click-through', () => {
  it('runs the whole scripted music story without errors', async () => {
    const started = stubAudio();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Music: Mayamalavagowla/ }));
    const music = DEMOS.find((d) => d.id === 'music')!;
    expect(music.ready).toBe(true);
    expect(music.steps).toHaveLength(16);
    expect(screen.queryAllByText('Not built yet')).toHaveLength(0); // all five demos are built now (writing is M8)

    // 1 dictate: piece, swara grid, staff
    play();
    const articles = within(doc()).getAllByRole('article');
    expect(articles.map((a) => a.querySelector('h3')!.textContent)).toEqual(['The piece music.piece', 'The swara grid music.grid', 'The staff music.staff']);
    expect(doc().textContent).toMatch(/Meter checked with exact rational sums: 2 avartanas, each 8 aksharas \(4 \+ 2 \+ 2\)\./);
    expect(within(articles[0]).getAllByText('Consistent').length).toBeGreaterThanOrEqual(1);
    expect(within(articles[1]).getAllByText('Verified').length).toBeGreaterThanOrEqual(1);
    expect(doc().textContent).toMatch(/Consistent, not Verified/);

    // honest tags
    expect(within(articles[0]).getByText('Experimental')).toBeTruthy();
    expect(within(articles[1]).getByText('Proposed')).toBeTruthy();
    expect(within(articles[2]).getByText('Proposed')).toBeTruthy();

    // the swara grid is a real table with anga markers
    const grid = screen.getByRole('table', { name: /Swara grid, Adi tala: 8 aksharas per avartana, divided 4 plus 2 plus 2/ });
    expect(within(grid).getByRole('columnheader', { name: 'laghu (4)' })).toBeTruthy();
    expect(within(grid).getAllByRole('columnheader', { name: 'drutam (2)' })).toHaveLength(2);
    expect(within(grid).getByRole('rowheader', { name: 'Avartana 2' })).toBeTruthy();

    // the staff is an SVG image with a name and a structural text description
    const staff = screen.getByRole('img', { name: /Western staff, Sa = C/ });
    expect(staff.tagName.toLowerCase()).toBe('svg');
    expect(staff.querySelector('desc')!.textContent).toMatch(/treble clef, no key signature, 4\/4 time, with Sa as C\. One quarter note is one akshara\. 16 notes in 4 bars\./);
    expect(articles[2].querySelector('figcaption')!.textContent).toMatch(/Text description: Western staff/);
    expect(staff.querySelectorAll('.staff-note')).toHaveLength(16);

    // playback is labelled, and the keyboard path is a real button
    const playBtn = within(articles[0]).getByRole('button', { name: /Play the piece, plain tones, without gamakas/ });
    expect(articles[0].textContent).toMatch(/plain tones, without gamakas/);
    fireEvent.click(playBtn);
    expect(started).toHaveLength(16);
    expect(started[0]).toBeCloseTo(261.63, 1);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Playing 16 notes as plain tones, without gamakas/));
    fireEvent.click(within(articles[0]).getByRole('button', { name: 'Stop playback' }));
    expect(within(articles[0]).getByRole('button', { name: /^Play the piece/ })).toBeTruthy();

    // 2 check my answer: two things are verified, and the raga is not one of them
    play();
    expect(lastScribe()).toMatch(/No conflicts found\. 2 objects are verified/);

    // 3-4 read the grid and the staff
    play();
    expect(lastScribe()).toMatch(/Avartana 1: laghu S, R1, G3, M1; drutam P, D1; drutam N3, S'\./);
    play();
    expect(lastScribe()).toMatch(/Bar 1: C4 \(S\); D flat4 \(R1\); E4 \(G3\); F4 \(M1\)\./);

    // 5 play by voice
    started.length = 0;
    play();
    expect(lastScribe()).toMatch(/Playing 16 notes as plain tones, without gamakas/);
    expect(started).toHaveLength(16);
    stopTones();

    // 6 anya swara: the warning is an assertive announcement, flagged in both views and in the review queue
    play();
    expect(lastScribe()).toMatch(/Anya swara warning: swara 4 is M2 \(Ma2, F♯4\), which is not in Mayamalavagowla\./);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Anya swara warning/));
    expect(within(grid).getByText('M2').closest('td')!.className).toMatch(/flag/);
    expect(staff.querySelectorAll('.staff-note.flag')).toHaveLength(1);
    fireEvent.click(screen.getByRole('tab', { name: /Review \(1\)/ }));
    expect(screen.getByRole('tabpanel').textContent).toMatch(/the piece.*Conflict.*Anya swara warning/i);

    // 7 undo, 8 the staff-side edit lands on the same event with the same warning
    play(2);
    expect(log()).toMatch(/"F sharp" is M2 with Sa as C\./);
    expect(doc().textContent).toMatch(/F♯4/);
    expect(staff.querySelectorAll('.staff-note.flag')).toHaveLength(1);

    // 9-10 keep it, then undo both
    play(2);
    expect(log()).toMatch(/that is your decision, not a finding that M2 belongs to Mayamalavagowla/);
    expect(within(doc()).queryByText('F♯4')).toBeNull();

    // 11-12 exports: the engine answers, the browser saves
    const created: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => (created.push(b), 'blob:x'), revokeObjectURL: () => {} }));
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    play();
    expect(lastScribe()).toMatch(/MusicXML 4\.0 is ready: 16 notes in 4 bars/);
    play();
    expect(lastScribe()).toMatch(/MIDI is ready: 16 notes/);
    expect(created.map((b) => b.type)).toEqual(['application/vnd.recordare.musicxml+xml', 'audio/midi']);
    fireEvent.click(screen.getByRole('button', { name: 'Export MusicXML' }));
    expect(created).toHaveLength(3);
    expect(saved).toEqual(['sarali-varisai-1.musicxml', 'sarali-varisai-1.mid', 'sarali-varisai-1.musicxml']);

    // 13 seven swaras: the meter check fails, nothing is completed for the student
    play();
    expect(doc().textContent).toMatch(/Avartana 1 has 7 of 8 aksharas in Adi tala \(4 \+ 2 \+ 2\); it is 1 short\./);
    expect(within(doc()).getAllByText('Conflict', { selector: '.verdict' }).length).toBeGreaterThanOrEqual(1);

    // 14-15 scribe mode: notation only, no hint
    play();
    expect(doc().textContent).toMatch(/Content checks are off in scribe mode/);
    expect(doc().textContent).not.toMatch(/Anya swara warning/);
    play();
    expect(lastScribe()).toMatch(/Notation checks only in scribe mode: no feedback\./);
    expect(lastScribe()).not.toMatch(/Anya/);

    // 16 back to practice: the same notation is checked again
    play();
    expect(doc().textContent).toMatch(/Anya swara warning/);
    expect((screen.getByRole('button', { name: /play next step/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('every control is a labelled button and the dictation box takes music commands from the keyboard', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Music: Mayamalavagowla/ }));
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: "Mayamalavagowla, Adi tala. S R G M P D N S', S' N D P M G R S" } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(within(doc()).getAllByRole('article')).toHaveLength(3);
    fireEvent.click(screen.getByRole('radio', { name: 'Command' }));
    fireEvent.change(box, { target: { value: 'make the fourth note F sharp' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run command' }));
    expect(lastScribe()).toMatch(/Swara 4 was M1 .* and is now M2/);
    for (const name of ['Export MusicXML', 'Export MIDI']) expect(screen.getByRole('button', { name })).toBeTruthy();
    // no WebAudio here: it says so instead of failing silently
    fireEvent.click(screen.getByRole('button', { name: /Play the piece/ }));
    return waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/no WebAudio/));
  });
});

// @vitest-environment jsdom
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import { App } from './App';
import { DEMOS } from './demos';

afterEach(cleanup);

const CONFLICT_MSG = 'Sentence 3 puts friction down the slope, but the block moves down the slope and kinetic friction opposes motion. Which do you mean?';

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

describe('App — physics hero demo click-through', () => {
  it('runs the whole scripted physics story without errors', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Physics: rough incline/ }));
    const physics = DEMOS.find((d) => d.id === 'physics')!;
    expect(physics.ready).toBe(true);
    expect(physics.steps).toHaveLength(16);

    // 1 dictate: five projections + the claim set
    play();
    const articles = within(doc()).getAllByRole('article');
    expect(articles).toHaveLength(8);
    const headings = articles.map((a) => a.querySelector('h3')!.textContent);
    expect(headings.slice(0, 5)).toEqual([
      'The prose text.prose',
      'The equations physics.equations',
      'The free-body diagram diagram.fbd',
      'The v–t graph data.graph',
      'The variables table data.table',
    ]);
    const fbd = screen.getByRole('img', { name: /Free-body diagram: block on a slope at angle theta, 3 forces/ });
    expect(fbd.tagName.toLowerCase()).toBe('svg');
    expect(screen.getByRole('img', { name: /v–t graph/ })).toBeTruthy();
    expect(screen.getByRole('table', { name: 'v–t graph data' })).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Variables and units' })).toBeTruthy();
    expect(within(doc()).getAllByText('Verified').length).toBeGreaterThanOrEqual(3);
    expect(within(doc()).getAllByText('Consistent').length).toBeGreaterThanOrEqual(1);
    expect(doc().textContent).toMatch(/Units balance in all 3 equations/);
    expect(doc().textContent).toMatch(/Slope recomputed from the 11 plotted points/);
    expect(within(doc()).getAllByText('Proposed').length).toBeGreaterThanOrEqual(4);

    // 2 check my answer
    play();
    expect(lastScribe()).toMatch(/No conflicts found\. 3 objects are verified/);

    // 3 read the FBD description
    play();
    expect(lastScribe()).toMatch(/Free-body diagram: block on a slope at angle theta, 3 forces\. Weight m g, vertically downward, at the centre\./);

    // 4 conflict variant
    play();
    expect(log()).toContain(CONFLICT_MSG);
    expect(doc().textContent).toContain('named in a conflict');
    expect(within(doc()).getAllByText('Conflict').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('img', { name: /Friction f, equal to mu N, down the slope/ })).toBeTruthy();

    // 5 the student resolves it
    play();
    expect(lastScribe()).toMatch(/Sentence 7 restates the friction direction from sentence 3/);
    expect(doc().textContent).not.toContain('named in a conflict');
    expect(screen.getByRole('img', { name: /Friction f, equal to mu N, up the slope/ })).toBeTruthy();

    // 6 cascade: applied force
    play();
    expect(screen.getByRole('img', { name: /4 forces.*Applied force F, up the slope, at the centre/ })).toBeTruthy();
    expect(doc().textContent).toContain("doesn't include the new force F");

    // 7 the student fixes the equation
    play();
    expect(doc().textContent).not.toContain("doesn't include the new force F");
    expect(lastScribe()).toMatch(/diagram vs ΣF = ma Verified/);

    // 8 angle change: only the affected nodes refresh
    play();
    expect(lastScribe()).toContain('Refreshed 2 objects that depend on it: the v–t graph and the variables table. Not affected: the prose, the equations and the free-body diagram.');

    // 9 undo
    play();
    expect(lastScribe()).toMatch(/^SCRIBE Undone\./);

    // 10 oral defence
    play();
    expect(lastScribe()).toContain('Why does a larger μ reduce the acceleration?');
    expect(within(doc()).getAllByText('Experimental').length).toBeGreaterThanOrEqual(1);

    // 11 the student answers; feedback quotes them
    play();
    expect(doc().textContent).toContain('In your words: “friction acts against the motion”.');
    expect(doc().textContent).toMatch(/Missing:/);
    expect(doc().textContent).toMatch(/There is no score/);

    // 12 Tamil variant
    play();
    expect(doc().textContent).toContain('needs teacher review');
    expect(doc().textContent).toContain('Friction acts up the slope and equals mu times the normal force.');
    expect(doc().textContent).toContain('உராய்வு விசை');

    // 13 Tamil read-back: the TTS language selector switches to Tamil
    play();
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('ta-IN');
    expect(lastScribe()).toMatch(/முடுக்கம்/);

    // 14 scribe mode contrast
    play();
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('en-IN');
    expect((screen.getByRole('radio', { name: 'Scribe' }) as HTMLInputElement).checked).toBe(true);
    expect(doc().textContent).not.toContain('kinetic friction opposes motion');
    expect(within(doc()).queryAllByText('Conflict')).toHaveLength(0);
    expect(within(doc()).queryAllByText('Verified')).toHaveLength(0);
    expect(doc().textContent).toMatch(/Content checks are off in scribe mode/);
    expect(screen.getByRole('img', { name: /Friction f, equal to mu N, down the slope/ })).toBeTruthy();

    // 15 oral defence refused
    play();
    expect(lastScribe()).toContain('Oral defence is not available in scribe mode.');

    // 16 back to practice
    play();
    expect((screen.getByRole('radio', { name: 'Practice' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('button', { name: /play next step/i }) as HTMLButtonElement).disabled).toBe(true);

    // both hash chains stay intact through the whole story
    fireEvent.click(screen.getByRole('tab', { name: /Layer A/ }));
    expect(screen.getByRole('tabpanel').textContent).toMatch(/Chain check: intact/);
    fireEvent.click(screen.getByRole('tab', { name: /Layer B/ }));
    expect(screen.getByRole('tabpanel').textContent).toMatch(/Op-log chain: intact/);
  });

  it('typed physics dictation and voice commands work from the text box (keyboard path)', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Physics: rough incline/ }));
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: DEMOS[1].examples[0] } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(within(doc()).getAllByRole('article')).toHaveLength(8);
    fireEvent.change(box, { target: { value: 'Scribe, make the angle 30 degrees' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(lastScribe()).toMatch(/Refreshed 2 objects/);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(lastScribe()).toMatch(/Undone/);
  });
});

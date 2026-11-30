// @vitest-environment jsdom
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import { App } from './App';
import { DEMOS } from './demos';

afterEach(cleanup);

function play(times: number) {
  const btn = screen.getByRole('button', { name: /play next step/i });
  for (let i = 0; i < times; i++) fireEvent.click(btn);
}

describe('App — maths demo click-through', () => {
  it('runs the whole scripted demo without errors and shows the right states', () => {
    render(<App />);
    const doc = () => screen.getByRole('region', { name: 'Document' });

    play(1); // dictate correct solution
    expect(within(doc()).getAllByRole('article')).toHaveLength(4);
    expect(within(doc()).getAllByText('Verified').length).toBeGreaterThanOrEqual(3);

    play(2); // read step 2; take e^x common
    expect(screen.getByRole('region', { name: 'Conversation log' }).textContent).toMatch(/Verified equivalent/);

    play(2); // read what changed; undo
    play(1); // wrong variant
    expect(doc().textContent).toContain('The derivative of this result is x e^x + 2e^x, not x e^x.');

    play(1); // check my answer
    play(1); // ambiguous
    expect(screen.getByRole('group', { name: 'Clarification question' }).textContent).toMatch(/Divided by the whole of x minus one/);

    play(2); // answer first; change denominator
    expect(screen.queryByRole('group', { name: 'Clarification question' })).toBeNull();

    play(1); // scribe mode + wrong answer
    expect(doc().textContent).not.toContain('The derivative of this result is');
    expect(doc().textContent).toMatch(/Content checks are off in scribe mode/);

    play(1); // algebra refused
    expect(screen.getByRole('region', { name: 'Conversation log' }).textContent).toMatch(/not available in scribe mode/);

    play(1); // back to practice
    expect((screen.getByRole('button', { name: /play next step/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(DEMOS[0].steps).toHaveLength(13);
  });

  it('Layer A tab shows an intact hash chain', () => {
    render(<App />);
    play(1);
    fireEvent.click(screen.getByRole('tab', { name: /Layer A/ }));
    expect(screen.getByRole('tabpanel').textContent).toMatch(/Chain check: intact/);
    fireEvent.click(screen.getByRole('tab', { name: /Layer B/ }));
    expect(screen.getByRole('tabpanel').textContent).toMatch(/Op-log chain: intact/);
  });

  it('Layer A shows exactly what was typed', () => {
    render(<App />);
    const add = (value: string) => {
      fireEvent.change(screen.getByRole('textbox'), { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    };
    const typed = ['  y equals x squared ', '  SCRIBE,undo ', 'Scribe,', ' Scribe: redo!\t'];
    typed.forEach(add);
    fireEvent.click(screen.getByRole('tab', { name: /Layer A/ }));
    expect([...document.querySelectorAll('.ledger-text')].map((x) => x.textContent)).toEqual(typed);
    expect([...document.querySelectorAll('.ledger-meta')].map((x) => x.textContent!.split(' · ')[1])).toEqual(['dictation', 'command', 'command', 'command']);
  });

  it('typed dictation and a "Scribe," command work from the text box', () => {
    render(<App />);
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'y equals x squared plus 2 x plus 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    fireEvent.change(box, { target: { value: 'Scribe, read equation 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('region', { name: 'Conversation log' }).textContent).toMatch(/y equals x squared plus two x plus one/);
  });
});

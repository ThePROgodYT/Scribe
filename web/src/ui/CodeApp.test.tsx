// @vitest-environment jsdom
import { render, screen, fireEvent, within, cleanup, waitFor, act } from '@testing-library/react';
import { App } from './App';
import { DEMOS } from './demos';

afterEach(() => {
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
const articles = () => within(doc()).getAllByRole('article');
const article = (title: RegExp) => articles().find((a) => title.test(a.querySelector('h3')!.textContent ?? ''))!;
const listOf = (name: RegExp) => within(doc()).getByRole('list', { name });
const readBlob = async (b: Blob) => {
  let text = '';
  await act(async () => {
    text = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsText(b); });
    await new Promise((r) => setTimeout(r, 60)); // let the 30 ms live-region announcement land inside act
  });
  return text;
};
const FORBIDDEN = /Test failed|tests? passed|suspicious|Ochiai|AI test|heuristic|Test results|linear search|Which do you mean/i;

function openCode() {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /Code: binary search/ }));
}

describe('App: code demo click-through (all three modes)', () => {
  it('runs the whole scripted code story without errors', async () => {
    const created: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => (created.push(b), 'blob:x'), revokeObjectURL: () => {} }));
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    openCode();
    const code = DEMOS.find((d) => d.id === 'code')!;
    expect(code.ready).toBe(true);
    expect(code.steps).toHaveLength(16);
    expect(screen.queryAllByText('Not built yet')).toHaveLength(0); // all five demos are built now (writing is M8)

    // 1 dictate: the algorithm and three derived views
    play();
    expect(articles().map((a) => a.querySelector('h3')!.textContent)).toEqual(['The algorithm code.algorithm', 'The pseudocode code.pseudocode', 'The python code.python', 'The flowchart code.flowchart']);
    const [algA, psA, pyA, fcA] = articles();
    // honest tags
    expect(within(algA).getByText('Experimental')).toBeTruthy();
    expect(within(psA).getByText('Proposed')).toBeTruthy();
    // the structure check is Verified, the algorithm itself is not (a test fails)
    expect(within(psA).getAllByText('Verified').length).toBeGreaterThanOrEqual(1);
    expect(within(pyA).getAllByText('Verified').length).toBeGreaterThanOrEqual(1);
    expect(within(fcA).getAllByText('Verified').length).toBeGreaterThanOrEqual(1);
    expect(within(algA).getAllByText('Conflict', { selector: '.verdict' }).length).toBeGreaterThanOrEqual(1);
    expect(doc().textContent).toMatch(/This says the three views agree with each other\. It does not say the algorithm is right\./);
    // code is a semantic, numbered list that a screen reader can walk line by line
    const ps = listOf(/pseudocode, 12 lines/i);
    const py = listOf(/Python, 12 lines/);
    expect(within(ps).getAllByRole('listitem')).toHaveLength(12);
    expect(within(py).getAllByRole('listitem')[3].textContent).toMatch(/^4\s*while low < high:/);
    expect(within(ps).getAllByRole('listitem')[3].textContent).toMatch(/^4\s*WHILE low < high DO/);
    expect(py.getAttribute('aria-label')).toBe('Python, 12 lines');
    // the flowchart is an image with a name and a text description generated from the same scene
    const svg = screen.getByRole('img', { name: /^Flowchart/ });
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg.querySelector('desc')!.textContent).toMatch(/^Flowchart with 11 boxes and 12 arrows, 3 decisions\. Box 1, start/);
    expect(fcA.querySelector('figcaption')!.textContent).toMatch(/^Text description: Flowchart with 11 boxes/);
    expect(svg.querySelectorAll('.fc-node')).toHaveLength(11);
    // the AI tests fail: a table with words and icons, labelled AI, and the honesty note
    const failing = within(doc()).getByRole('table', { name: 'Failing tests' });
    expect(within(failing).getAllByText('AI').length).toBe(6);
    expect(within(failing).getAllByText('Failed', { exact: false }).length).toBe(6);
    expect(within(algA).getByText(/Passing tests do not prove the algorithm is correct\./)).toBeTruthy();
    expect(algA.textContent).toMatch(/not CPython and not Pyodide/);
    expect(algA.textContent).toMatch(/never exported/);
    // the suspicious lines are marked with a flag, a rank and a WORD, not by colour alone
    const sus = within(py).getAllByRole('listitem').filter((li) => li.classList.contains('sus'));
    expect(sus.length).toBeGreaterThanOrEqual(1);
    expect(sus.some((li) => /most suspicious/.test(li.textContent ?? ''))).toBe(true);
    expect(sus.every((li) => /suspicious/.test(li.textContent ?? ''))).toBe(true); // every flagged line carries the word
    expect(within(algA).getByRole('group', { name: /Most suspicious steps \(heuristic\)/ }).textContent).toMatch(/heuristic, not the bug itself|Heuristic, not a verdict/);
    expect(svg.querySelectorAll('.fc-node.flag').length).toBeGreaterThanOrEqual(1);
    expect(fcA.textContent).toMatch(/Marked boxes \(most suspicious, heuristic\)/);

    // 2 run the tests (voice path)
    play();
    expect(lastScribe()).toMatch(/Ran the tests in the in-browser interpreter, which runs a Python subset and is not CPython\./);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Test failed/));

    // 3 the student's own test: labelled student
    play();
    expect(within(within(doc()).getByRole('table', { name: 'Failing tests' })).getAllByText('student')).toHaveLength(1);
    expect(within(article(/algorithm/)).getByRole('list', { name: 'Your tests' }).textContent).toMatch(/Test: in 1 3 5 7 find 7 expect 3/);
    expect(lastScribe()).toMatch(/Added 0 steps and 1 test/);

    // 4 the voice edit: all three views change, the tests pass, Consistent never Verified
    play();
    expect(lastScribe()).toMatch(/Pseudocode line 4 was "WHILE low < high DO" and is now "WHILE low ≤ high DO"\. Python line 4 was "while low < high:" and is now "while low <= high:"\./);
    expect(within(listOf(/pseudocode, 12 lines/i)).getAllByRole('listitem')[3].textContent).toMatch(/WHILE low ≤ high DO/);
    expect(within(listOf(/Python, 12 lines/)).getAllByRole('listitem')[3].textContent).toMatch(/while low <= high:/);
    expect(screen.getByRole('img', { name: /^Flowchart/ }).textContent).toContain('low ≤ high ?');
    expect(within(article(/algorithm/)).queryByRole('table', { name: 'Failing tests' })).toBeNull();
    expect(within(article(/algorithm/)).getAllByText('Consistent', { selector: '.verdict' }).length).toBeGreaterThanOrEqual(1);
    expect(article(/algorithm/).textContent).toMatch(/27 passed, 0 failed of 27/);
    expect(article(/algorithm/).querySelector('.node-badges .verdict')!.textContent).toMatch(/Consistent/); // the algorithm itself is never Verified
    expect(doc().querySelectorAll('.sus')).toHaveLength(0);

    // 5-7 read line, undo, redo
    play();
    expect(lastScribe()).toMatch(/Pseudocode line 4: while low is at most high\. In Python that is line 4, and in the flowchart it is box 4\. You said “low less than or equal to high”\./);
    play();
    expect(lastScribe()).toMatch(/Undone\. Pseudocode line 4 was "WHILE low ≤ high DO" and is now "WHILE low < high DO"\./);
    expect(within(doc()).getByRole('table', { name: 'Failing tests' })).toBeTruthy();
    play();
    expect(lastScribe()).toMatch(/Redone\./);
    expect(within(doc()).queryByRole('table', { name: 'Failing tests' })).toBeNull();

    // 8-9 exports: the engine answers, the browser saves
    play();
    expect(lastScribe()).toMatch(/The Python file is ready: 12 lines, exactly the Python shown, in binary_search\.py/);
    play();
    expect(lastScribe()).toMatch(/The print page is ready: pseudocode, Python and the flowchart/);
    expect(created.map((b) => b.type)).toEqual(['text/x-python', 'text/html']);
    expect(saved).toEqual(['binary_search.py', 'binary_search.html']);
    const pyFile = await readBlob(created[0]);
    expect(pyFile).toBe(['def binary_search(items, target):', '    low = 0', '    high = len(items) - 1', '    while low <= high:', '        mid = (low + high) // 2', '        if items[mid] == target:', '            return mid', '        elif items[mid] < target:', '            low = mid + 1', '        else:', '            high = mid - 1', '    return -1', ''].join('\n'));
    const htmlFile = await readBlob(created[1]);
    expect(htmlFile).toMatch(/<h2>Pseudocode<\/h2>.*<h2>Python<\/h2>.*<h2>Flowchart<\/h2>/s);
    expect(htmlFile).toMatch(/Text description of the flowchart/);
    expect(htmlFile).not.toMatch(/Test failed|tests? passed|suspicious|Ochiai|AI test|heuristic|linear search|Which do you mean|student test|expected/i);
    expect(htmlFile).toMatch(/holds the answer only: no test results, no checks/);
    // the buttons are real, labelled and have the same effect
    fireEvent.click(screen.getByRole('button', { name: 'Export Python (.py)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export HTML (all three views)' }));
    expect(saved).toEqual(['binary_search.py', 'binary_search.html', 'binary_search.py', 'binary_search.html']);

    // 10 the bug variant: localised in pseudocode, Python and flowchart, with the student's words, and the mid question
    play();
    const pyBug = listOf(/Python, 12 lines/);
    const susLines = within(pyBug).getAllByRole('listitem').filter((li) => li.classList.contains('sus'));
    expect(susLines[0].textContent).toMatch(/^9\s*high = mid - 1\s*⚑ most suspicious/);
    const psBug = within(listOf(/pseudocode, 12 lines/i)).getAllByRole('listitem').filter((li) => li.classList.contains('sus'));
    expect(psBug[0].textContent).toMatch(/^9\s*high ← mid - 1/);
    expect(screen.getByRole('img', { name: /^Flowchart/ }).querySelector('.fc-node.flag')!.textContent).toContain('high ← mid - 1');
    expect(lastScribe()).toMatch(/Most suspicious: pseudocode line 9 "high ← mid - 1", Python line 9 "high = mid - 1", flowchart box 9 "high ← mid - 1"\. You said “set high to mid minus one”\./);
    expect(lastScribe()).toMatch(/where you said “if mid is less than the target”/);
    expect(lastScribe()).toMatch(/I kept it as the variable mid \(the position\), not as the item at mid\. Which did you mean\?/);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Which did you mean/));
    fireEvent.click(screen.getByRole('tab', { name: /Review \(\d+\)/ }));
    expect(screen.getByRole('tabpanel').textContent).toMatch(/the algorithm.*Conflict/i);

    // 11-12 edit a condition by line number, then undo
    play();
    expect(lastScribe()).toMatch(/Python line 8 was "elif mid < target:" and is now "elif items\[mid\] < target:"/);
    play(1);
    expect(lastScribe()).toMatch(/Python line 8 was "elif items\[mid\] < target:" and is now "elif mid < target:"/);

    // 13 an unreadable sentence: amber, incomplete, no tests
    play();
    expect(within(article(/algorithm/)).getByText('Incomplete')).toBeTruthy();
    expect(article(/algorithm/).textContent).toMatch(/2 sentences could not be read and are kept exactly as typed\. Nothing was guessed and no step was added for you\./);
    expect(article(/algorithm/).textContent).toMatch(/Kept as typed/);
    expect(within(listOf(/Python, 5 lines/)).getAllByRole('listitem')[2].textContent).toMatch(/# UNREAD: Then wibble the flarp sideways/);
    expect(within(doc()).queryByText('Test results')).toBeNull();
    expect(lastScribe()).toMatch(/INCOMPLETE: nothing was guessed/);
    fireEvent.click(screen.getByRole('tab', { name: /Review \(\d+\)/ }));
    expect(screen.getByRole('tabpanel').textContent).toMatch(/the algorithm/i);

    // 14-15 scribe mode: notation only, nothing is run, "run the tests" is refused
    play();
    expect(lastScribe()).toMatch(/Notation checks only in scribe mode: no tests, no feedback\./);
    expect(doc().textContent).toMatch(/Content checks are off in scribe mode/);
    expect(doc().textContent).not.toMatch(FORBIDDEN);
    expect(within(doc()).queryByRole('table')).toBeNull();
    expect(doc().querySelectorAll('.sus, .fc-node.flag')).toHaveLength(0);
    expect(within(doc()).queryByRole('group', { name: 'Test results' })).toBeNull();
    // the Python and the flowchart are still shown, with no flag on any line
    expect(within(listOf(/Python, 12 lines/)).getAllByRole('listitem')).toHaveLength(12);
    play();
    expect(lastScribe()).toMatch(/Running the tests is not available in scribe mode\./);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/not available in scribe mode/));
    // the Run the tests BUTTON is the same action and is refused the same way
    fireEvent.click(screen.getByRole('button', { name: 'Run the tests' }));
    expect(lastScribe()).toMatch(/Running the tests is not available in scribe mode\./);
    expect(doc().textContent).not.toMatch(FORBIDDEN);

    // 16 back to practice: the same algorithm is checked again
    play();
    expect(within(doc()).getByRole('group', { name: 'Test results' })).toBeTruthy();
    expect(doc().querySelectorAll('.sus').length).toBeGreaterThan(0);
    expect((screen.getByRole('button', { name: /play next step/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(log()).toMatch(/Practice mode\. Checking and questions are on\./);
  });

  it('practice -> scribe -> practice by the mode radio: results do not carry over, and come back', () => {
    openCode();
    play(); // natural variant, failing
    expect(within(doc()).getByRole('group', { name: 'Test results' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Scribe' }));
    expect(within(doc()).queryByRole('group', { name: 'Test results' })).toBeNull();
    expect(doc().textContent).not.toMatch(FORBIDDEN);
    expect(doc().querySelectorAll('.sus, .fc-node.flag')).toHaveLength(0);
    fireEvent.click(screen.getByRole('tab', { name: /Review \(0\)/ }));
    expect(screen.getByRole('tabpanel').textContent).toBe('Nothing to review.Conflicts name both places and ask which you meant. SCRIBE never auto-corrects content.');
    fireEvent.click(screen.getByRole('radio', { name: 'Assessment' }));
    expect(doc().textContent).not.toMatch(FORBIDDEN);
    // "read the algorithm" by voice in an exam mode carries no feedback either
    fireEvent.click(screen.getByRole('radio', { name: 'Command' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'read the algorithm' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run command' }));
    expect(lastScribe()).not.toMatch(FORBIDDEN);
    fireEvent.click(screen.getByRole('radio', { name: 'Practice' }));
    expect(within(doc()).getByRole('group', { name: 'Test results' })).toBeTruthy();
    expect(doc().querySelectorAll('.sus').length).toBeGreaterThan(0);
  });

  it('keyboard path: dictate, command toggle, labelled buttons; tests can be added and edits made from the box', () => {
    openCode();
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'Binary search. Inputs are items and target. Low is zero. High is length of items minus one. Till low is less than or equal to high, set mid to floor of low plus high by two. If the item at mid equals the target, return mid. Otherwise if the item at mid is less than the target, set low to mid plus one. Otherwise set high to mid minus one. After the loop, return minus one.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(articles()).toHaveLength(4);
    expect(article(/algorithm/).textContent).toMatch(/26 passed, 0 failed of 26/);
    fireEvent.click(screen.getByRole('radio', { name: 'Command' }));
    fireEvent.change(box, { target: { value: 'test: in 1 3 5 7 find 5 expect 2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run command' }));
    expect(lastScribe()).toMatch(/Saved your test \(a student test\): list \[1, 3, 5, 7\], find 5, expect 2\./);
    expect(article(/algorithm/).textContent).toMatch(/27 passed, 0 failed of 27/);
    fireEvent.change(box, { target: { value: 'change line 4 to low less than high' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run command' }));
    expect(article(/algorithm/).textContent).toMatch(/failed of 27/);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(article(/algorithm/).textContent).toMatch(/27 passed, 0 failed of 27/);
    for (const name of ['Run the tests', 'Export Python (.py)', 'Export HTML (all three views)']) expect(screen.getByRole('button', { name })).toBeTruthy();
    // with no file support it says so instead of failing silently
    (URL as unknown as { createObjectURL?: unknown }).createObjectURL = undefined;
    fireEvent.click(screen.getByRole('button', { name: 'Export Python (.py)' }));
    expect(lastScribe()).toMatch(/This browser cannot save files from here\./);
  });

  it('assessment mode dictation: no tests, no feedback, refused commands, review queue only for unread words', () => {
    openCode();
    fireEvent.click(screen.getByRole('radio', { name: 'Assessment' }));
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'Binary search. Inputs are items and target. Low is zero. Then wibble the flarp. Return minus one.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(doc().textContent).not.toMatch(FORBIDDEN);
    expect(within(article(/algorithm/)).getByText('Incomplete')).toBeTruthy(); // notation integrity: the unread sentence is flagged, nothing about the content
    expect(lastScribe()).toMatch(/INCOMPLETE/);
    expect(lastScribe()).toMatch(/Notation checks only in assessment mode: no tests, no feedback\./);
    fireEvent.click(screen.getByRole('radio', { name: 'Command' }));
    fireEvent.change(box, { target: { value: 'run the tests' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run command' }));
    expect(lastScribe()).toBe('SCRIBE Running the tests is not available in assessment mode.');
  });

  it('the demo list: code is ready, with its examples', () => {
    openCode();
    const code = DEMOS.find((d) => d.id === 'code')!;
    expect(code.examples).toHaveLength(3);
    expect(screen.getByRole('button', { name: /Code: binary search/ }).getAttribute('aria-current')).toBe('true');
  });
});

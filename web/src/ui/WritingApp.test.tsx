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
const heading = (a: HTMLElement) => a.querySelector('h3')!.textContent ?? '';
const article = (title: RegExp) => articles().find((a) => title.test(heading(a)))!;
const readBlob = async (b: Blob) => {
  let text = '';
  await act(async () => {
    text = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsText(b); });
    await new Promise((r) => setTimeout(r, 60)); // let the 30 ms live-region announcement land inside act
  });
  return text;
};
const btn = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(btn(name));
/** what only practice mode may show */
const PRACTICE_ONLY = /Simulated polish \(T2\)|Held change|Held \(T3\)|Cut \d|claim diff|writing\.proposal|writing\.cutplan|AI-touched/;
/** the answer and its checks, without the toolbar (which is always there, and says what is refused) */
const answerText = () => articles().map((a) => a.textContent ?? '').join(' ');

function openWriting() {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /Writing: Green Revolution/ }));
}
const asCommand = (text: string) => {
  fireEvent.click(screen.getByRole('radio', { name: 'Command' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Run command' }));
};

describe('App: writing demo click-through (all three modes)', () => {
  it('runs the whole scripted writing story without errors', async () => {
    const created: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => (created.push(b), 'blob:x'), revokeObjectURL: () => {} }));
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    openWriting();
    const w = DEMOS.find((d) => d.id === 'writing')!;
    expect(w.ready).toBe(true);
    expect(w.steps).toHaveLength(25);
    expect(screen.queryAllByText('Not built yet')).toHaveLength(0);
    expect(screen.getByRole('button', { name: /Writing: Green Revolution/ }).getAttribute('aria-current')).toBe('true');

    // 1 dictation: headings, paragraphs and the list, only from the words said
    play();
    expect(articles().map(heading)).toEqual([
      'Heading 1 writing.heading', 'Paragraph 1 writing.paragraph', 'Heading 2 writing.heading', 'The list writing.list', 'Paragraph 2 writing.paragraph', 'Heading 3 writing.heading', 'Paragraph 3 writing.paragraph',
    ]);
    expect(within(article(/Paragraph 1/)).getByText('Proposed')).toBeTruthy();
    // the self-correction: only the later wording is in the text; the struck words are in provenance with Layer A spans
    const s2 = within(article(/Paragraph 1/)).getAllByRole('listitem')[1];
    expect(s2.querySelector('.w-text')!.textContent).toBe('It began in the late 1960s, and it was first seen in Punjab, Haryana and western Uttar Pradesh.');
    expect(s2.textContent).toMatch(/Self-correction\. You said (struck words: )?in the 1970s, then “no wait”, and corrected it\. Layer A #1, characters 206 to 219\./);
    expect(s2.querySelector('del')!.textContent).toBe('struck words: in the 1970s');
    expect(s2.textContent).toMatch(/Your words \(T0\)/);
    // the list: numbered, with the registered-notation note
    const list = within(article(/The list/)).getByRole('list', { name: 'List, 3 items' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(within(list).getAllByRole('listitem')[0].textContent).toMatch(/Registered notation \(T1\)/);
    expect(article(/The list/).textContent).toMatch(/The numbers 1, 2, 3 are registered notation for your spoken “first”, “second”, “third”\./);
    // facts are never checked, shown as a word plus an icon; nothing is Verified
    for (const a of articles()) {
      expect(within(a).getAllByText('Not checked', { selector: '.verdict' }).length).toBeGreaterThanOrEqual(1);
      expect(a.textContent).toMatch(/SCRIBE does not check historical facts\./);
    }
    expect(within(doc()).queryAllByText('Verified')).toHaveLength(0);
    expect(doc().querySelector('.verdict-unchecked [aria-hidden="true"]')!.textContent).toBe('○');
    // the answer tools: exact count, the simulated label, DOCX/PDF honesty
    const tools = within(doc()).getByRole('region', { name: 'Answer tools' });
    expect(tools.textContent).toMatch(/252 words in the answer \(an exact count\)/);
    expect(tools.textContent).toMatch(/Simulated polish \(fixed rules, no AI model\): it has no AI model\./);
    expect(tools.textContent).toMatch(/LaTeX, Word and PDF are in the Export panel; Word and PDF need the export service\./);
    expect(lastScribe()).toMatch(/Applied your self-correction \(“no wait”\)/);

    // 2-3 check, read
    play();
    expect(lastScribe()).toMatch(/SCRIBE does not check historical facts\..*0 added claims, 0 dropped, 0 changed/);
    play();
    expect(lastScribe()).toMatch(/^SCRIBE Paragraph 1, 5 sentences\./);

    // 4 polish: labelled simulated; T2 shown as diffs in words as well as marks; the unsafe rewrite is held as T3
    play();
    expect(lastScribe()).toMatch(/^SCRIBE Simulated polish \(fixed rules, no AI model\)\. Applied 4 safe changes/);
    expect(lastScribe()).toMatch(/'Many' became 'Most': a stronger quantity claim\./);
    const p2 = article(/Paragraph 2/);
    expect(within(p2).getAllByText('Simulated polish (T2)', { selector: '.w-class' })).toHaveLength(1);
    const diff = within(p2).getByRole('group', { name: 'Changes to sentence 7' });
    expect(diff.querySelectorAll("del")).toHaveLength(3); // "Um", "," and "recieved"
    expect(diff.querySelector('ins')!.textContent).toBe('added: received');
    expect(diff.querySelector('del')!.textContent).toMatch(/^removed: Um/);
    expect(p2.textContent).toMatch(/removed “Um ,”; “recieved” changed to “received”/);
    // the held change: the sentence keeps the student's words, the change waits
    expect(p2.querySelector('.w-text')!.textContent).toMatch(/^Many farmers/);
    expect(within(p2).getByText('Held change 1')).toBeTruthy();
    const held = article(/Change 1/);
    expect(held.textContent).toMatch(/Held change 1 to sentence 7 · Held \(T3\)/);
    expect(held.textContent).toMatch(/From Simulated polish \(fixed rules, no AI model\)\./);
    expect(held.textContent).toMatch(/'Many' became 'Most': a stronger quantity claim\./);
    expect(within(held).getAllByText('Conflict', { selector: '.verdict' }).length).toBeGreaterThanOrEqual(1);
    expect(within(held).getByText('AI-touched')).toBeTruthy();
    for (const n of ['Approve change 1', 'Reject change 1', 'Read change 1']) expect(within(held).getByRole('button', { name: n })).toBeTruthy();
    // review queue names it
    fireEvent.click(screen.getByRole('tab', { name: /Review \(\d+\)/ }));
    expect(screen.getByRole('tabpanel').textContent).toMatch(/change 1/);

    // 5-7 read, reject, undo
    play();
    expect(lastScribe()).toMatch(/Why it is held: 'Many' became 'Most'/);
    play();
    expect(article(/Change 1/).textContent).toMatch(/Rejected by you/);
    expect(within(article(/Change 1/)).queryByRole('button', { name: 'Approve change 1' })).toBeNull();
    play();
    expect(lastScribe()).toMatch(/Undone\..*change 1 is held/);
    expect(article(/Change 1/).textContent).toMatch(/Held \(T3\)/);

    // 8 the 150-word answer: a suggestion that lists each claim; nothing removed
    play();
    expect(lastScribe()).toMatch(/This is a suggestion, not a rewrite\./);
    const plan = article(/The cut plan/);
    expect(plan.textContent).toMatch(/249 words now/);
    expect(plan.textContent).toMatch(/Suggestion rule \(not a judgement of what matters\)/);
    expect(plan.textContent).toMatch(/There is no “approve all”/);
    const cuts = within(plan).getByRole('list', { name: 'Proposed cuts' });
    expect(within(cuts).getAllByRole('listitem')).toHaveLength(8);
    expect(within(cuts).getAllByRole('listitem')[0].querySelector('blockquote')!.textContent).toBe('Farmers in those regions became more dependent on fertiliser, irrigation and credit.');
    expect(plan.textContent).toMatch(/Heading “Criticism” would be left with nothing under it\./);
    expect(plan.textContent).toMatch(/Question: the lead-in says “three effects” but 1 item would remain\./);
    expect(plan.textContent).not.toMatch(/Warning/); // no warning until the student keeps a sentence that a cut would leave dangling
    expect(within(plan).getAllByText('Conflict', { selector: '.verdict' }).length).toBeGreaterThanOrEqual(1); // the limit is NOT met yet: it is not Verified
    expect(within(plan).getAllByRole('button', { name: /^Approve cut/ })).toHaveLength(8);
    // the answer is untouched: the cut sentence is still in the list
    expect(article(/The list/).textContent).toMatch(/Farmers in those regions became more dependent/);

    // 9-11 read, keep two
    play(3);
    expect(lastScribe()).toMatch(/Kept: cut 7 is not made/);
    expect(within(article(/The cut plan/)).getAllByText(/Kept: protected/)).toHaveLength(2);
    // keeping "It also changed…" means cutting the sentence before it would leave "It" dangling: a warning, not an action
    expect(article(/The cut plan/).textContent).toMatch(/Warning After cut 6, sentence 12 would start with “It” and may have lost what it refers to\./);

    // 12-16 approve five cuts: exact count after each, limit not met
    play(5);
    expect(lastScribe()).toMatch(/192 words remain \(an exact count\) and the limit of 150 is not met: 42 too many\./);
    expect(article(/The list/).textContent).not.toMatch(/Farmers in those regions became more dependent/);
    expect(article(/The list/).textContent).not.toMatch(/List item 2/);
    expect(within(article(/The cut plan/)).getAllByText(/Approved: removed/)).toHaveLength(5);
    expect(article(/The cut plan/).textContent).toMatch(/192 words now/);
    // 17 re-plan with the kept sentences protected
    play();
    expect(lastScribe()).toMatch(/I propose 3 cuts/);
    expect(article(/The cut plan/).textContent).not.toMatch(/This helped to build up|It also changed which crops/); // the kept sentences are protected

    // 18 an ambiguous self-correction: every word kept, amber, in the review queue
    play();
    const amberNode = articles().find((a) => a.classList.contains('amber'))!;
    expect(amberNode.textContent).toMatch(/The scheme reached villages in Punjab in 1966, no wait in Haryana\./);
    expect(within(amberNode).getByText('Kept as typed')).toBeTruthy();
    expect(lastScribe()).toMatch(/kept exactly as typed \(amber, in the review queue\)/);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Nothing was guessed/));

    // 19-20 exports: the answer only
    play(2);
    expect(created.map((b) => b.type)).toEqual(['text/markdown', 'text/html']);
    expect(saved).toEqual(['answer.md', 'answer.html']);
    expect(lastScribe()).toMatch(/LaTeX, Word and PDF are in the Export panel/);
    const md = await readBlob(created[0]);
    const html = await readBlob(created[1]);
    for (const f of [md, html]) {
      expect(f).toMatch(/Many farmers in Punjab and Haryana received higher incomes/);
      expect(f).toMatch(/The scheme reached villages in Punjab in 1966, no wait in Haryana\./);
      expect(f).toMatch(/An overall assessment must therefore weigh/);
      expect(f).not.toMatch(/Most farmers|Simulated polish|held change|Cut \d|cut plan|claim diff|Not checked|Consistent|Farmers in those regions became more dependent|in the 1970s/);
    }
    expect(md).toMatch(/^## The Green Revolution in India\n\n/);
    expect(md).toMatch(/There were three effects\.\n\n1\. Wheat and rice yields rose[^\n]*\n\n/); // the other two items were cut by the student
    expect(html).toMatch(/<h2>Effects<\/h2>/);

    // 21 scribe mode, same words: the self-correction is applied, nothing else is added
    play();
    expect(lastScribe()).toMatch(/Applied your self-correction \(“no wait”\)/);
    expect(lastScribe()).toMatch(/Notation checks only in scribe mode: no feedback\./);
    expect(articles().map(heading)).toHaveLength(7);
    expect(answerText()).not.toMatch(PRACTICE_ONLY);
    expect(doc().textContent).toMatch(/Content checks are off in scribe mode/);
    expect(doc().textContent).toMatch(/Um, many farmers in Punjab and Haryana recieved/); // fillers and typos stay: that is what was said
    expect(doc().textContent).not.toMatch(/SCRIBE does not check historical facts\./); // no content feedback at all
    expect(doc().querySelectorAll('.diff, ins, .w-ai')).toHaveLength(0);
    fireEvent.click(screen.getByRole('tab', { name: /Review \(0\)/ }));
    expect(screen.getByRole('tabpanel').textContent).toMatch(/Nothing to review\./);
    // 22-23 refused
    play();
    expect(lastScribe()).toMatch(/Polishing your answer is not available in scribe mode\./);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/not available in scribe mode/));
    play();
    expect(lastScribe()).toMatch(/Shortening your answer is not available in scribe mode\./);
    // the same refusals from the buttons
    click(/Polish my answer/);
    expect(lastScribe()).toMatch(/Polishing your answer is not available in scribe mode\./);
    click(/Make it a 150-word exam answer/);
    expect(lastScribe()).toMatch(/Shortening your answer is not available in scribe mode\./);
    expect(answerText()).not.toMatch(PRACTICE_ONLY);
    expect(doc().textContent).toMatch(/refused in scribe mode/);
    // 24 a voice edit still works
    play();
    expect(lastScribe()).toMatch(/Done\. Sentence 1 now reads/);
    expect(doc().textContent).toMatch(/together with fertilizer and irrigation/);
    expect(doc().textContent).toMatch(/You changed “fertiliser” to “fertilizer” by voice \(Layer A #\d+\)/);
    // 25 back to practice
    play();
    expect(log()).toMatch(/Practice mode\. Checking and questions are on\./);
    expect(doc().textContent).toMatch(/SCRIBE does not check historical facts\./);
    expect(doc().textContent).not.toMatch(/Simulated polish \(T2\)|Held change/); // never carried into the exam mode
    expect((btn(/play next step/i) as HTMLButtonElement).disabled).toBe(true);
    // exports in scribe mode were answer-only too (the files are made from the same blocks)
    expect(created).toHaveLength(2);
  });

  it('the buttons do what the voice commands do: polish, approve, restore, shorten, decide each cut', () => {
    openWriting();
    play(); // dictate
    click('Polish my answer (simulated)');
    expect(lastScribe()).toMatch(/Simulated polish \(fixed rules, no AI model\)/);
    click('Approve change 1');
    expect(lastScribe()).toMatch(/Approved change 1\. This is a content change \(T3\) that you decided/);
    expect(article(/Paragraph 2/).textContent).toMatch(/Approved content change \(T3\)/);
    expect(article(/Paragraph 2/).querySelector('.w-text')!.textContent).toMatch(/^Most farmers/);
    expect(article(/Change 1/).textContent).toMatch(/Approved by you \(T3\)/);
    // restore original per sentence
    click('Restore original of sentence 7');
    expect(lastScribe()).toMatch(/^SCRIBE Restored\./);
    expect(article(/Paragraph 2/).querySelector('.w-text')!.textContent).toMatch(/^Um, many farmers in Punjab and Haryana recieved/);
    click('Undo');
    expect(article(/Paragraph 2/).querySelector('.w-text')!.textContent).toMatch(/^Most farmers/);
    // read buttons
    click('Read sentence 2');
    expect(screen.getByRole('status').textContent).toBeDefined();
    // the word limit box and the button
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Word limit' }), { target: { value: '200' } });
    click('Make it a 200-word exam answer');
    expect(lastScribe()).toMatch(/limit is 200/);
    click('Approve cut 1');
    expect(lastScribe()).toMatch(/Approved cut 1/);
    click('Keep cut 2');
    expect(lastScribe()).toMatch(/Kept: cut 2/);
    click('Read cut 3');
    expect(lastScribe()).toMatch(/^SCRIBE Cut 3, proposed/);
    // undo through the button
    click('Undo');
    click('Undo');
    expect(within(article(/The cut plan/)).getAllByRole('button', { name: /^Approve cut/ }).length).toBeGreaterThanOrEqual(2);
  });

  it('switching mode by the radio: practice-only objects disappear, the student’s own words stay, and come back as words only', () => {
    openWriting();
    play(4); // dictate, check, read, polish
    expect(doc().textContent).toMatch(/Held change 1/);
    click('Approve change 1');
    click(/Make it a 150-word exam answer/);
    expect(within(doc()).getByRole('list', { name: 'Proposed cuts' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Assessment' }));
    expect(within(doc()).queryByRole('list', { name: 'Proposed cuts' })).toBeNull();
    expect(answerText()).not.toMatch(PRACTICE_ONLY);
    expect(articles()).toHaveLength(7);
    expect(doc().textContent).toMatch(/Um, many farmers in Punjab and Haryana recieved/);
    expect(doc().textContent).not.toMatch(/Most farmers/);
    expect(log()).toMatch(/Assessment mode\. Notation checks only/);
    click(/Polish my answer/);
    expect(lastScribe()).toMatch(/Polishing your answer is not available in assessment mode\./);
    click('Undo');
    fireEvent.click(screen.getByRole('radio', { name: 'Practice' }));
    expect(answerText()).not.toMatch(PRACTICE_ONLY);
    expect(doc().textContent).toMatch(/Um, many farmers/);
    click(/Polish my answer/);
    expect(doc().textContent).toMatch(/Held change 1/); // the same answer polishes again
  });

  it('assessment mode, typed: the self-correction is applied, voice edits work, no feedback appears, everything else is refused', () => {
    openWriting();
    fireEvent.click(screen.getByRole('radio', { name: 'Assessment' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Heading: Causes. Seeds spread in the 1970s, no wait, in the late 1960s. There was no wait for seeds.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(articles().map(heading)).toEqual(['Heading 1 writing.heading', 'Paragraph 1 writing.paragraph']);
    expect(doc().textContent).toMatch(/Seeds spread in the late 1960s\./);
    expect(doc().textContent).toMatch(/There was no wait for seeds\./);
    expect(answerText()).not.toMatch(PRACTICE_ONLY);
    expect(lastScribe()).toMatch(/Notation checks only in assessment mode: no feedback\./);
    // the "no wait for seeds" sentence is prose that was flagged, so the notation-integrity review is non-empty
    fireEvent.click(screen.getByRole('tab', { name: /Review \(1\)/ }));
    asCommand('change seeds to crops in sentence 1');
    expect(lastScribe()).toMatch(/Ambiguous|appears 1 times|Done\./);
    asCommand('approve change 1');
    expect(lastScribe()).toMatch(/not available in assessment mode\./);
    asCommand('check my answer');
    expect(lastScribe()).toMatch(/Checking your answer is not available in assessment mode\./);
  });

  it('"show only AI-touched" narrows the answer to the polished sentences and the held change', () => {
    openWriting();
    play(4);
    fireEvent.click(screen.getByRole('checkbox', { name: /Show only AI-touched/ }));
    const titles = articles().map(heading);
    expect(titles).toContain('Paragraph 2 writing.paragraph');
    expect(titles).toContain('Change 1 writing.proposal');
    expect(titles).not.toContain('Heading 1 writing.heading');
    const lis = article(/Paragraph 2/).querySelectorAll(".w-sentences li");
    expect(lis).toHaveLength(1); // only the polished sentence, not "This helped to build up…"
    fireEvent.click(screen.getByRole('checkbox', { name: /Show only AI-touched/ }));
    expect(article(/Paragraph 2/).querySelectorAll(".w-sentences li")).toHaveLength(2);
  });

  it('keyboard path: typed dictation, the Command toggle, and a clear message for DOCX', async () => {
    openWriting();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Heading: Plain. One two three. Four five six.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(articles()).toHaveLength(2);
    asCommand('read sentence 2');
    expect(lastScribe()).toMatch(/Sentence 2: Four five six\./);
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    asCommand('export as DOCX');
    await waitFor(() => expect(lastScribe()).toMatch(/not reachable.*Everything else works offline/));
    // with no file support the export button says so
    (URL as unknown as { createObjectURL?: unknown }).createObjectURL = undefined;
    click('Export Markdown (.md)');
    expect(lastScribe()).toMatch(/There is nothing to export, or this browser cannot save files from here\./);
  });

  it('the demo list: writing is ready, with its examples and honest tags', () => {
    openWriting();
    const w = DEMOS.find((d) => d.id === 'writing')!;
    expect(w.examples).toHaveLength(3);
    expect(screen.getByRole('navigation', { name: 'Demos and mode' }).textContent).toMatch(/Simulated polish \(fixed rules, no AI model\)/);
    expect(screen.getByRole('navigation', { name: 'Demos and mode' }).textContent).toMatch(/Facts are never checked/);
  });
});

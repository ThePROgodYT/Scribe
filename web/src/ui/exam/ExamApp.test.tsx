// @vitest-environment jsdom
// The exam area, clicked through as both roles, in scribe and in assessment mode.
import { render, screen, fireEvent, within, cleanup, act, waitFor } from '@testing-library/react';
import { App } from '../App';
import { ExamApp, unfinishedRecord } from './ExamApp';
import { ExamSession, verifyAir, verifyBundle } from '../../core/exam';
import { DEMO_STEPS, FastClock, newDemoSession } from './examDemo';
import { EXAM_MODULES, samplePaper } from './paper';
import { MATHS_SCRIPT } from '../../demos/maths';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const btn = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(btn(name));
const queryBtn = (name: string | RegExp) => screen.queryByRole('button', { name });
const type = (text: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
const conversation = () => within(screen.getByRole('region', { name: 'Conversation' })).queryAllByRole('listitem').map((l) => l.textContent ?? '');
const lastLine = () => conversation().slice(-1)[0] ?? '';
const noop = () => {};
const begin = (s: ExamSession) => act(() => {
  s.questions().forEach((q) => s.approveQuestion(q.question.id, 'Ms Rao'));
  s.start('Ms Rao');
});

function openExam() {
  render(<App />);
  click(/Exam: examiner console and candidate view/);
}
function setName(n = 'Ms Rao') {
  fireEvent.change(screen.getByLabelText(/Examiner's name/), { target: { value: n } });
}
function approveAll(n = 5) {
  for (let i = 1; i <= n; i++) click(`Approve question ${i}`);
}
function toCandidate() {
  click('Hand over to the candidate');
  click('I am the candidate: open my view');
}
function toExaminer() {
  click(/Call the examiner/);
  click('I am the examiner: open the console');
}

/** a real session on a clock the test moves, shown by ExamApp itself */
function withClock(over = {}) {
  const clock = new FastClock();
  const s = new ExamSession({ ...samplePaper(), ...over }, { modules: EXAM_MODULES, clock });
  const announced: string[] = [];
  const holder = { current: s as ExamSession | undefined };
  const view = render(<ExamApp holder={holder} announce={(r) => announced.push(`${r.politeness}: ${r.say}`)} lang="en-IN" onState={noop} onClose={noop} />);
  return { clock, s, announced, holder, view };
}

it('the candidate view hands over exactly what was typed, accepted or refused', () => {
  const { s } = withClock();
  begin(s);
  click('Hand over to the candidate');
  click('I am the candidate: open my view');
  const send = (text: string) => {
    type(text);
    fireEvent.submit(document.querySelector('form.dictation')!);
  };
  const typed = [`  ${MATHS_SCRIPT.ambiguous} `, ' SCRIBE,first ', '\tScribe: change the denominator to x plus one ', '  scribe undo  '];
  typed.forEach(send);
  expect(s.engine().store.ledger.all().map((e) => [e.kind, e.text])).toEqual([['dictation', typed[0]], ['answer', typed[1]], ['command', typed[2]], ['command', typed[3]]]);
  act(() => s.pause('drill', 'Ms Rao'));
  send('  Scribe, undo ');
  expect(s.log.all().filter((e) => e.kind === 'late_attempt').map((e) => e.data.text)).toEqual(['  Scribe, undo ']);
});

describe.each(['scribe', 'assessment'] as const)('both roles, click-through, %s mode', (mode) => {
  it('examiner prepares, candidate answers and hands in, examiner signs off and downloads', async () => {
    openExam();
    expect(screen.getByRole('heading', { name: /Examiner console \(stub: no login, names are not authenticated\)/ })).toBeTruthy();
    setName();
    // the paper: mode, time and the rule shown
    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: mode } });
    click('Save paper settings');
    expect(document.getElementById('ex-time')!.textContent).toMatch(/60 minutes base \+ 20 compensatory = 1 hour 20 minutes/);
    expect(document.getElementById('ex-time')!.textContent).toMatch(/20 minutes for every hour of the paper: 60 minutes gives 20 extra minutes \(rounded up\)/);
    // starting before every question is approved is not offered
    expect(queryBtn('Start the exam')).toBeNull();
    expect(screen.getByText(/Approve every question to be able to start/)).toBeTruthy();
    // edit, add and remove questions
    click('Remove question 5');
    fireEvent.change(screen.getAllByLabelText('Question text').slice(-1)[0], { target: { value: 'Add the numbers one and two.' } });
    click('Add question');
    expect(screen.getByText(/Add the numbers one and two\./)).toBeTruthy;
    expect(screen.getAllByText(/Not approved/).length).toBeGreaterThanOrEqual(5);
    approveAll(4);
    click('Approve question 5');
    expect(screen.getAllByText(/Approved/).length).toBeGreaterThanOrEqual(5);
    click('Start the exam');
    expect(screen.getAllByText('In progress').length).toBeGreaterThan(0);
    // live: the examiner pauses (reason needed), resumes, and gives extra time with a reason
    expect((btn('Pause the exam') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Reason for pausing/), { target: { value: 'fire drill' } });
    click('Pause the exam');
    expect(screen.getAllByText('Paused').length).toBeGreaterThan(0);
    click('Resume the exam');
    fireEvent.change(screen.getByLabelText(/Reason \(required\)/), { target: { value: 'power cut' } });
    click('Give extra time');
    expect(document.getElementById('ex-time')!.textContent).toMatch(/\+ 10 extra = 1 hour 30 minutes/);

    // hand-over is explicit, in both directions
    click('Hand over to the candidate');
    expect(screen.getByRole('heading', { name: /Hand-over: examiner to candidate/ })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Your answer to this question' })).toBeNull();
    click('I am the candidate: open my view');
    expect(screen.getByRole('heading', { name: /Candidate view/ })).toBeTruthy();

    // candidate: question text, next and previous, read aloud, time left
    expect(screen.getByText(/Find the integral of x e\^x/)).toBeTruthy();
    click('Next question');
    expect(screen.getByRole('heading', { name: /^Question 2/ })).toBeTruthy();
    click('Previous question');
    click('Read the question aloud');
    expect(lastLine()).toMatch(/Question 1, 4 marks\. Find the integral/);
    click('Time left');
    expect(lastLine()).toMatch(/left\./);
    // dictate, with no verdicts and no hints anywhere
    type(MATHS_SCRIPT.correct);
    click('Add to my answer');
    const doc = screen.getByRole('region', { name: 'Your answer to this question' });
    expect(doc.querySelectorAll('.tex').length).toBeGreaterThan(2);
    expect(document.body.textContent).not.toMatch(/Verified|Consistent|Conflict|Invalid|Not checked/);
    // a hint is refused, in words
    fireEvent.click(screen.getByRole('radio', { name: 'Command' }));
    type('check my answer');
    click('Run command');
    expect(lastLine()).toMatch(/not available|not allowed|forbidden|exam|scribe|assessment/i);
    // read-back still works
    click('Read my answer back');
    expect(lastLine()).toMatch(/problem|step/i);
    // submit is two steps, and nothing submits by itself
    click('Submit my answers');
    const confirm = screen.getByRole('alertdialog', { name: /Hand in your answers/ });
    expect(document.activeElement).toBe(confirm);
    click('Cancel: keep writing');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getAllByText('In progress').length).toBeGreaterThan(0);
    click('Submit my answers');
    click('Confirm: hand in');
    expect(screen.getByText(/Your answers are handed in/)).toBeTruthy();

    toExaminer();
    expect(screen.getByRole('heading', { name: /Examiner console/ })).toBeTruthy();
    // after submission: verification, sign-off, downloads
    expect(screen.getByText(/Every chain verifies and the answer script matches the records/)).toBeTruthy();
    expect(screen.getByText(/Withheld, unanswered, late/)).toBeTruthy();
    const created: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => (created.push(b), 'blob:x'), revokeObjectURL: noop }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(noop);
    click('Sign off');
    expect(screen.getByText(/Signed off. Every chain verified/)).toBeTruthy();
    expect(screen.getAllByText(/not signed/).length).toBeGreaterThan(0);
    // the three documents, each in html
    click('Answer script as HTML');
    await waitFor(() => expect(created.length).toBe(1));
    await waitFor(() => expect((btn('Original-intent transcript as Markdown') as HTMLButtonElement).disabled).toBe(false));
    click('Original-intent transcript as Markdown');
    await waitFor(() => expect(created.length).toBe(2));
    const text = async (b: Blob) => await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsText(b); });
    const html = await text(created[0]);
    expect(html).toMatch(/Answer script/);
    expect(html).toMatch(/Verification hash/);
    expect(html).toMatch(/Find the integral of x e\^x/);
    expect(html).toMatch(/No QR code is printed/);
    const md = await text(created[1]);
    expect(md).toMatch(/Original-intent transcript/);
    expect(md).toMatch(/Integrate x e to the x dx/);
    // the bundle itself, and the verifier on it
    click('Download the bundle (JSON)');
    await waitFor(() => expect(created.length).toBe(3));
    const bundleText = await text(created[2]);
    expect(verifyBundle(bundleText).ok).toBe(true);
    const file = new File([bundleText], 'bundle.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => bundleText });
    fireEvent.change(screen.getByLabelText('Bundle file'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText(/bundle\.json verifies/)).toBeTruthy());
    // a tampered copy is refused, with the reason named
    const bad = JSON.parse(bundleText);
    bad.questions[0].transcript[0].text += ' tampered';
    const badFile = new File([JSON.stringify(bad)], 'bad.json');
    Object.defineProperty(badFile, 'text', { value: async () => JSON.stringify(bad) });
    fireEvent.change(screen.getByLabelText('Bundle file'), { target: { files: [badFile] } });
    await waitFor(() => expect(screen.getByText(/bad\.json does NOT verify/)).toBeTruthy());
    expect(screen.getByText(/Layer A transcript does not verify/)).toBeTruthy();
  }, 40000);
});

describe('during a live sitting nothing of practice is reachable', () => {
  function startSitting() {
    openExam();
    setName();
    approveAll();
    click('Start the exam');
  }
  it('no demos, no mode switch, no runner, no examples, no checking, and the shortcuts do nothing', () => {
    // before the sitting the practice rail is reachable
    render(<App />);
    expect(queryBtn(/Maths: integration by parts/)).not.toBeNull();
    expect(screen.queryByRole('radio', { name: /Scribe/ })).not.toBeNull();
    cleanup();

    startSitting();
    expect(queryBtn(/Maths: integration by parts/)).toBeNull();
    expect(queryBtn(/Physics: rough incline/)).toBeNull();
    expect(queryBtn(/Writing: Green Revolution/)).toBeNull();
    expect(queryBtn(/Play next step/)).toBeNull();
    expect(queryBtn(/Back to the practice demos/)).toBeNull();
    expect(queryBtn(/Scripted demo/)).toBeNull();
    expect(screen.queryByRole('radio', { name: /Practice|Scribe|Assessment$/ })).toBeNull();
    expect(screen.queryByText(/Example dictations/)).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByLabelText('Checks and provenance')).toBeNull();
    expect(screen.getByText(/A sitting is in progress/)).toBeTruthy();
    // keyboard shortcuts of the practice view: nothing happens, and nothing is added anywhere
    const before = document.body.innerHTML;
    fireEvent.keyDown(window, { key: 'Enter', altKey: true });
    fireEvent.keyDown(window, { key: 'm', ctrlKey: true });
    expect(document.body.innerHTML).toBe(before);
    toCandidate();
    // in the candidate view: no check button, no verdicts
    expect(queryBtn(/check/i)).toBeNull();
    // a spoken request for a check is refused and a practice-mode switch is for the examiner
    fireEvent.click(screen.getByRole('radio', { name: 'Command' }));
    type('check my answer');
    click('Run command');
    expect(lastLine()).not.toMatch(/Verified|Consistent|Conflict/);
    type('switch to practice mode');
    click('Run command');
    expect(lastLine()).toMatch(/Changing the mode is for the examiner/);
    // exports are not available to the candidate, by voice
    type('export as Word');
    click('Run command');
    expect(lastLine()).toMatch(/Nothing can be exported during the exam/);
  });

  it('leaving needs the examiner, says what it ends, and ends nothing silently', () => {
    startSitting();
    click('Leave the exam (examiner only)');
    const dlg = screen.getByRole('dialog', { name: /Leave the exam/ });
    expect(dlg.textContent).toMatch(/ends it/);
    expect(dlg.textContent).toMatch(/nothing is submitted/);
    expect((within(dlg).getByRole('button', { name: 'End the sitting and leave' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(dlg).getByRole('button', { name: 'Stay in the exam' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getAllByText('In progress').length).toBeGreaterThan(0);
    click('Leave the exam (examiner only)');
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(/Examiner's name/), { target: { value: 'Ms Rao' } });
    fireEvent.click(screen.getByRole('button', { name: 'End the sitting and leave' }));
    expect(screen.getByText(/The sitting was ended by Ms Rao .* Nothing was submitted/)).toBeTruthy();
    click('Back to the practice demos');
    expect(queryBtn(/Maths: integration by parts/)).not.toBeNull();
  });

  it('the file offered before leaving holds every word said, for every question', () => {
    const { s } = withClock();
    begin(s);
    s.handle('y equals x squared plus 2 x plus 1');
    s.goTo('4');
    s.handle('Wheat and rice were the main crops.');
    click('Leave the exam (examiner only)');
    expect(btn('Save the words and the session log first')).toBeTruthy();
    const rec = JSON.parse(JSON.stringify(unfinishedRecord(s)));
    const said = rec.questions.flatMap((q: { air: { ledger: { text: string }[] } }) => q.air.ledger.map((e) => e.text));
    expect(said).toContain('y equals x squared plus 2 x plus 1');
    expect(said).toContain('Wheat and rice were the main crops.');
    for (const q of rec.questions) expect(verifyAir(q.air)).toEqual({ ok: true, problems: [] });
    expect(rec.sessionLog.entries.length).toBeGreaterThan(0);
  });

  it('navigating away warns, since there is no persistence', () => {
    openExam();
    const calm = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(calm);
    expect(calm.defaultPrevented).toBe(false); // nothing to lose yet
    setName();
    approveAll();
    const warned = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(warned);
    expect(warned.defaultPrevented).toBe(true);
  });
});

describe('the clock, time up, late attempts and submission', () => {
  it('time up is clear, words are refused but kept, read-back works, and nothing submits itself', async () => {
    const { clock, s, announced } = withClock();
    begin(s);
    // the examiner console is showing: hand over
    act(() => {});
    click('Hand over to the candidate');
    click('I am the candidate: open my view');
    expect(document.getElementById('timer-text')!.textContent).toMatch(/Time left: 1 hour 20 minutes/);
    // the timer region is not a live region (nothing is announced each second)
    expect(document.getElementById('timer-text')!.closest('[aria-live]')).toBeNull();
    type(MATHS_SCRIPT.correct);
    click('Add to my answer');
    // 10 minutes left: a polite warning from the session, once
    act(() => {
      clock.advanceMinutes(70);
      s.tick();
    });
    expect(announced.filter((a) => /10 minutes left/.test(a))).toHaveLength(1);
    expect(announced.every((a) => a.startsWith('polite') || /Submit|submit/.test(a))).toBe(true);
    // hide the timer: the warnings still come, the visible text goes
    fireEvent.click(screen.getByLabelText('Show the timer'));
    expect(document.getElementById('timer-text')!.textContent).toMatch(/timer is hidden/);
    fireEvent.click(screen.getByLabelText('Show the timer'));
    // time is up
    act(() => {
      clock.advanceMinutes(11);
      s.tick();
    });
    expect(s.state).toBe('time_up');
    expect(screen.getAllByText('Time is up').length).toBeGreaterThan(0);
    expect(screen.getByText(/Input is closed\. Anything you add now is refused and kept as a late attempt/)).toBeTruthy();
    type('and plus c and more');
    click('Add to my answer');
    expect(lastLine()).toMatch(/Time is up|closed/);
    expect(lastLine()).toMatch(/refused attempt|late attempt|kept in the session record/);
    expect(s.log.all().filter((e) => e.kind === 'late_attempt')).toHaveLength(1);
    expect(JSON.stringify(s.engine().store.ledger.all())).not.toMatch(/and plus c and more/);
    // read-back still works
    click('Read my answer back');
    expect(lastLine()).toMatch(/problem|step/i);
    // nothing was submitted by the clock
    expect(s.state).toBe('time_up');
    // two-step submit, by button
    click('Submit my answers');
    expect(s.awaitingSubmitConfirm).toBe(true);
    expect(s.state).toBe('time_up');
    click('Confirm: hand in');
    expect(s.state).toBe('submitted');
    // the examiner sees the late attempt, and it is not in the answer
    toExaminer();
    expect(document.querySelector('.late-list')!.textContent).toMatch(/and plus c and more/);
    expect(s.bundle().questions[0].answer.some((n) => JSON.stringify(n).includes('and more'))).toBe(false);
  });

  it('submit and confirm by voice, and a bare "yes" means nothing unless a confirmation is open', () => {
    const { s } = withClock();
    begin(s);
    click('Hand over to the candidate');
    click('I am the candidate: open my view');
    fireEvent.click(screen.getByRole('radio', { name: 'Command' }));
    type('yes');
    click('Run command');
    expect(s.state).toBe('live');
    type('submit');
    click('Run command');
    expect(s.awaitingSubmitConfirm).toBe(true);
    expect(s.state).toBe('live');
    type('confirm submit');
    click('Run command');
    expect(s.state).toBe('submitted');
  });

  it('where am I, which question, next and previous by voice', () => {
    const { s } = withClock();
    begin(s);
    click('Hand over to the candidate');
    click('I am the candidate: open my view');
    fireEvent.click(screen.getByRole('radio', { name: 'Command' }));
    type('next question');
    click('Run command');
    expect(s.currentQuestion!.number).toBe('2');
    type('question 4');
    click('Run command');
    expect(s.currentQuestion!.number).toBe('4');
    type('where am I');
    click('Run command');
    expect(lastLine()).toMatch(/Question 4, 4 of 5/);
  });
});

describe('integrity events from the browser', () => {
  it('one switch away is one event: blur with hidden is one lost, focus with visible is one regained', () => {
    const { s } = withClock();
    begin(s);
    let visible = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visible });
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event('blur'));
      visible = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(s.log.all().filter((e) => e.kind === 'focus_lost')).toHaveLength(1);
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event('focus'));
      visible = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(s.log.all().filter((e) => e.kind === 'focus_regained')).toHaveLength(1);
    act(() => {
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
    });
    expect(s.log.all().filter((e) => e.kind === 'offline')).toHaveLength(1);
    expect(s.log.all().filter((e) => e.kind === 'online')).toHaveLength(1);
    // the examiner sees them
    click('Hand over to the candidate');
    click('I am the candidate: open my view');
    toExaminer();
    expect(screen.getByText(/Window lost focus/)).toBeTruthy();
    expect(screen.getByText(/Network lost/)).toBeTruthy();
    // a change of input source is logged by the session when the words arrive
    s.handle('hello', { layer: 'L2', source: 'in-app speech (Web Speech API)' });
    expect(s.log.all().some((e) => e.kind === 'input_source_changed')).toBe(true);
    // after the sitting ends the listeners are gone
    act(() => {
      s.requestSubmit();
      s.confirmSubmit();
    });
    const n = s.log.all().length;
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(s.log.all().length).toBe(n);
  });
});

describe('the scripted demo is a presenter tool, apart from any real sitting', () => {
  it('runs the whole flow, ends with a tampered bundle detected, and never touches the real session', async () => {
    render(<App />);
    click(/Exam: examiner console and candidate view/);
    fireEvent.click(screen.getByRole('radio', { name: 'Scripted demo' }));
    expect(screen.getByRole('note').textContent).toMatch(/SCRIPTED DEMO SESSION/);
    expect(screen.getByRole('note').textContent).toMatch(/fake clock/);
    for (let i = 0; i < DEMO_STEPS.length; i++) click('Play next step');
    const log = screen.getByRole('list', { name: 'What the demo did' }).textContent ?? '';
    expect(log).toMatch(/refused/i);
    expect(log).toMatch(/Examiner tries to start early: refused/);
    expect(log).toMatch(/check my answer.*SCRIBE \(policy_forbidden\)/);
    expect(log).toMatch(/Changing the mode is for the examiner/);
    expect(log).toMatch(/50 minutes left/);
    expect(log).toMatch(/Examiner adds 10 minutes/);
    expect(log).toMatch(/State: time up/);
    expect(log).toMatch(/session_closed/);
    expect(log).toMatch(/About to hand in|about to hand in/);
    expect(log).toMatch(/Signed off\./);
    expect(log).toMatch(/the file verifies/);
    expect(log).toMatch(/Tampered copy rejected/);
    expect(btn('Play next step')).toBeTruthy();
    expect((btn('Play next step') as HTMLButtonElement).disabled).toBe(true);
    // the real sitting is still a draft: the demo's clock and state never reached it
    fireEvent.click(screen.getByRole('radio', { name: 'Real sitting' }));
    expect(screen.getAllByText('Being prepared').length).toBeGreaterThan(0);
  });

  it('the same script, run on its own: every refusal is a refusal, the tamper is named', () => {
    const { session, ctx } = newDemoSession();
    const out = DEMO_STEPS.flatMap((s) => s.run(session, ctx));
    expect(session.state).toBe('signed_off');
    expect(ctx.bundle && verifyBundle(JSON.parse(JSON.stringify(ctx.bundle))).ok).toBe(true);
    expect(out.join('\n')).toMatch(/Tampered copy rejected\. It says: .*(does not match|does not verify)/);
  });
});

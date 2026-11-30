// @vitest-environment jsdom
// The signed sitting, clicked through as both roles, against the stand-in server; and the unsigned one, which asks nobody.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MATHS_SCRIPT } from '../../demos/maths';
import { SECRET, TestServer } from '../../core/exam/signed/testServer';
import { App } from '../App';
import { ExamApp, unfinishedRecord } from './ExamApp';
import type { ExamSession } from '../../core/exam';

const noop = () => {};
const btn = (name: string | RegExp) => screen.getByRole('button', { name });
const queryBtn = (name: string | RegExp) => screen.queryByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(btn(name));
/** presses a button whose action goes to the server, and waits for what it should bring */
const ask = async (name: string | RegExp, then: () => void) => {
  click(name);
  await waitFor(then, { timeout: 4000 });
};
const type = (text: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
const radio = (name: string | RegExp) => fireEvent.click(screen.getByRole('radio', { name }));
const secretField = () => screen.getByLabelText('Examiner’s secret') as HTMLInputElement;
const giveSecret = (s = SECRET) => {
  secretField().value = s; // uncontrolled: React never holds it
};
const lastLine = () => within(screen.getByRole('region', { name: 'Conversation' })).queryAllByRole('listitem').slice(-1)[0]?.textContent ?? '';

const fetches = vi.fn();
let server: TestServer;
beforeEach(async () => {
  server = await TestServer.start();
  fetches.mockReset();
  fetches.mockImplementation(server.fetch as never);
  vi.stubGlobal('fetch', fetches);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function open() {
  const announced: string[] = [];
  const holder = { current: undefined as ExamSession | undefined };
  render(<ExamApp holder={holder} announce={(r) => announced.push(`${r.politeness}: ${r.say}`)} lang="en-IN" onState={noop} onClose={noop} />);
  return { announced, holder };
}
const pageHolds = (what: string) => document.documentElement.outerHTML.includes(what) || [...document.querySelectorAll('input')].some((i) => i.value.includes(what)) || JSON.stringify({ ...localStorage, ...sessionStorage }).includes(what);

async function makeSigned(pin?: string) {
  const o = open();
  radio('Signed (server)');
  if (pin) fireEvent.change(screen.getByLabelText(/public key, if you have it/), { target: { value: pin } });
  fireEvent.change(screen.getByLabelText(/Candidate’s name or number/), { target: { value: 'cand-7' } });
  giveSecret();
  await ask('Make this a signed sitting', () => expect(screen.getByRole('heading', { name: /Examiner console \(signed sitting/ })).toBeTruthy());
  fireEvent.change(screen.getByLabelText(/Examiner's name/), { target: { value: 'Ms Rao' } });
  return o;
}
async function startSigned(pin?: string) {
  const o = await makeSigned(pin);
  for (let i = 1; i <= 5; i++) await ask(`Approve question ${i}`, () => expect((btn(`Approve question ${i}`) as HTMLButtonElement).disabled).toBe(true));
  await waitFor(() => btn('Start the exam'));
  await ask('Start the exam', () => expect(screen.getAllByText('In progress').length).toBeGreaterThan(0));
  return o;
}
async function toCandidate() {
  click('Hand over to the candidate');
  if (queryBtn(/Issue the candidate’s token/)) {
    giveSecret();
    await ask(/Issue the candidate’s token/, () => btn('I am the candidate: open my view'));
  }
  click('I am the candidate: open my view');
}

describe('unsigned: the default, and no server', () => {
  it('a whole unsigned sitting makes no request, and says it is not signed', async () => {
    const { holder } = open();
    expect(screen.getByRole('radio', { name: 'Unsigned (offline)' }).getAttribute('aria-checked')).toBe('true');
    expect(queryBtn('Make this a signed sitting')).toBeNull();
    fireEvent.change(screen.getByLabelText(/Examiner's name/), { target: { value: 'Ms Rao' } });
    for (let i = 1; i <= 5; i++) click(`Approve question ${i}`);
    click('Start the exam');
    expect(screen.queryByRole('radio', { name: 'Signed (server)' })).toBeNull(); // chosen before the start
    await toCandidate();
    type(MATHS_SCRIPT.correct);
    click('Add to my answer');
    expect(screen.queryByLabelText('Signed record')).toBeNull();
    click('Submit my answers');
    click('Confirm: hand in');
    click(/Call the examiner/);
    click('I am the examiner: open the console');
    click('Sign off');
    expect(screen.getByText(/Signed off. Every chain verified/)).toBeTruthy();
    expect(screen.getByText(/Hash-chained, not signed\.\)/)).toBeTruthy();
    expect(screen.queryByText(/The server’s signed record/)).toBeNull();
    expect(unfinishedRecord(holder.current!)).not.toHaveProperty('signing');
    expect(fetches).not.toHaveBeenCalled();
  });
  it('the scripted demo stays unsigned and asks nobody', () => {
    render(<App />);
    click(/Exam: examiner console and candidate view/);
    radio('Scripted demo');
    click('Play next step');
    expect(screen.queryByRole('radio', { name: 'Signed (server)' })).toBeNull();
    expect(fetches).not.toHaveBeenCalled();
  });
});

describe('making a signed sitting', () => {
  it('checks the server first, shows its key with an honest label, and keeps the secret nowhere', async () => {
    const { announced, holder } = open();
    radio('Signed (server)');
    expect(fetches).not.toHaveBeenCalled(); // choosing asks nobody
    await ask('Check the server', () => expect(screen.getByText(/can sign\. Key [0-9a-f]{16}.*proves little/)).toBeTruthy());
    expect(server.sent.map((s) => s.path)).toEqual(['/health', '/keys']);
    click('Make this a signed sitting');
    expect(screen.getByText(/Type the examiner’s secret first/)).toBeTruthy();
    giveSecret('a wrong secret here');
    await ask('Make this a signed sitting', () => expect(screen.getByText(/needs the examiner’s authority.*No signed sitting was made/)).toBeTruthy());
    expect(secretField().value).toBe('');
    expect(pageHolds('a wrong secret here')).toBe(false);
    expect(announced.join()).toMatch(/assertive: .*authority/);
    expect(document.activeElement).toBe(secretField());
    giveSecret();
    await ask('Make this a signed sitting', () => expect(screen.getByText(/Signed, up to date/)).toBeTruthy());
    expect(pageHolds(SECRET)).toBe(false);
    for (const t of server.tokens.keys()) expect(pageHolds(t)).toBe(false);
    expect(announced.join()).not.toContain(SECRET);
    expect(JSON.stringify(holder.current)).not.toContain(SECRET);
    expect(screen.getByText(/fetched from the same server, which proves little/)).toBeTruthy();
    expect((screen.getByLabelText('Mode') as HTMLSelectElement).disabled).toBe(true);
    click(/Discard this session/);
    expect(screen.getByRole('radio', { name: 'Unsigned (offline)' }).getAttribute('aria-checked')).toBe('true');
  });
  it('another program at the address: nothing is sent to it', async () => {
    server.health = { hello: 'world' };
    open();
    radio('Signed (server)');
    giveSecret();
    await ask('Make this a signed sitting', () => expect(screen.getByText(/not the SCRIBE server\. Nothing is sent to it/)).toBeTruthy());
    expect(server.sent.map((s) => s.path)).toEqual(['/health']);
  });
  it('a refusal by the server changes nothing on the page', async () => {
    await makeSigned();
    fireEvent.change(screen.getByLabelText(/Examiner's name/), { target: { value: '' } });
    await ask('Approve question 1', () => expect(screen.getByRole('alert').textContent).toMatch(/Refused: The server refused/));
    expect(screen.getAllByText('Not approved')).toHaveLength(5);
  });
});

describe('a signed sitting, both roles', () => {
  it('prepare, hand over, dictate, hand in, sign off, compare the signed record, export truthfully', async () => {
    const { holder } = await startSigned(server.publicKey);
    expect(screen.getByText(/pinned by the examiner/)).toBeTruthy();
    // the hand-over issues the candidate's token and drops the examiner's
    click('Hand over to the candidate');
    expect(screen.getByRole('heading', { name: /Before handing over/ })).toBeTruthy();
    expect(screen.getByText(/The one it issued before for this role stops working/)).toBeTruthy();
    giveSecret();
    await ask(/Issue the candidate’s token/, () => btn('I am the candidate: open my view'));
    expect(screen.getByText(/no longer holds the examiner’s token/)).toBeTruthy();
    click('I am the candidate: open my view');
    expect(pageHolds(SECRET)).toBe(false);

    const n = server.sent.length;
    type(MATHS_SCRIPT.correct);
    click('Add to my answer');
    await waitFor(() => expect(server.words(1)).toEqual([MATHS_SCRIPT.correct]));
    await waitFor(() => expect(screen.getByLabelText('Signed record').textContent).toMatch(/everything so far is in the server’s record/));
    click('Undo');
    await waitFor(() => expect(server.doc(1).ops.length).toBe(holder.current!.engine('q1').store.ops().length));
    expect(server.sent.slice(n).every((s) => !s.headers['X-Scribe-Examiner'])).toBe(true);
    const used = new Set(server.sent.slice(n).map((s) => server.tokens.get(s.headers['X-Scribe-Policy'])?.role));
    expect([...used]).toEqual(['candidate']);
    // no verdicts for the candidate, and the state of the record by voice
    expect(document.body.textContent).not.toMatch(/Verified|Consistent|Conflict|Invalid|Not checked/);
    radio('Command');
    type('server status');
    click('Run command');
    expect(lastLine()).toMatch(/everything so far is in the server’s record/);

    // the console is locked until the secret is shown again
    click(/Call the examiner/);
    click('I am the examiner: open the console');
    expect(screen.getByRole('heading', { name: 'The examiner console is locked' })).toBeTruthy();
    expect(queryBtn('Pause the exam')).toBeNull();
    giveSecret();
    await ask('Open the console', () => btn('Pause the exam'));
    fireEvent.change(screen.getByLabelText(/Reason \(required\)/), { target: { value: 'power cut' } });
    await ask('Give extra time', () => expect(document.getElementById('ex-time')!.textContent).toMatch(/\+ 10 extra/));
    expect(server.extra).toHaveLength(1);
    await toCandidate(); // the candidate's token is still good: no secret needed

    await ask('Submit my answers', () => expect(screen.getByRole('alertdialog', { name: /Hand in your answers/ })).toBeTruthy());
    expect(server.state).toBe('live');
    await ask('Confirm: hand in', () => expect(screen.getByText(/Your answers are handed in/)).toBeTruthy());
    expect(server.state).toBe('submitted');
    click(/Call the examiner/);
    click('I am the examiner: open the console');
    giveSecret();
    await ask('Open the console', () => btn('Sign off'));
    expect(screen.getByText(/The record is downloaded and checked at sign-off/)).toBeTruthy();
    await ask('Sign off', () => expect(screen.getByText(/The signed record is genuine and holds the same words and changes/)).toBeTruthy());
    expect(screen.getByText(/The signature is valid\..*given by the examiner/)).toBeTruthy();
    expect(screen.getAllByText(/Not determined by the server/).length).toBeGreaterThan(0);
    expect(screen.getByText(/worked out on this device:/)).toBeTruthy();
    expect(screen.getAllByText(/Not compared: the session logs/).length).toBeGreaterThan(0);

    // files: the record and the receipt are the signed ones; the documents say what they are
    const created: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => (created.push(b), 'blob:x'), revokeObjectURL: noop }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(noop);
    const text = async (b: Blob) => await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsText(b); });
    click('Save the signed record (JSON)');
    click('Save the sign-off receipt (JSON)');
    expect(JSON.parse(await text(created[0])).record.format).toBe('scribe-server-record@1');
    expect(JSON.parse(await text(created[1])).record.format).toBe('scribe-sign-off-receipt@1');
    await ask('Answer script as HTML', () => expect(created.length).toBe(3));
    const html = await text(created[2]);
    expect(html).toMatch(/Signing: .*This file was made on the candidate’s device from the local copy, and is not itself signed/s);
    await waitFor(() => expect((btn('Download the bundle (JSON)') as HTMLButtonElement).disabled).toBe(false));
    click('Download the bundle (JSON)');
    for (const b of created) expect(await text(b)).not.toContain(SECRET);
    expect(pageHolds(SECRET)).toBe(false);
  }, 40000);

  it('the network goes: said to the candidate, input stays open, and everything arrives when it is back', async () => {
    const { announced, holder } = await startSigned();
    await toCandidate();
    server.fault = () => 'network';
    type('y equals x squared');
    click('Add to my answer');
    await waitFor(() => expect(screen.getByLabelText('Signed record').textContent).toMatch(/does not answer\. You can go on\./));
    expect(announced.join()).toMatch(/polite: .*does not answer/);
    type('z equals 2');
    click('Add to my answer');
    await ask('Submit my answers', () => expect(lastLine()).toMatch(/cannot be handed in until it is back.*“y equals x squared”.*“z equals 2”/));
    expect(JSON.stringify(unfinishedRecord(holder.current!))).toMatch(/"signing":"This file was made on the candidate’s device.*Not in the server’s record/);
    server.fault = () => undefined;
    await ask('Try the server now', () => expect(server.words(1)).toEqual(['y equals x squared', 'z equals 2']));
    await waitFor(() => expect(screen.getByLabelText('Signed record').textContent).toMatch(/Signed, up to date/));
  }, 20000);

  it('a question that is out of step is marked in words, its words stay, and handing in lists exactly what is missing', async () => {
    const { announced } = await startSigned();
    await toCandidate();
    server.tamper = (s, b) => (s.path === '/documents/d_q1/utterances' ? { ...b, hash: 'a'.repeat(64) } : b);
    type('y equals x squared');
    click('Add to my answer');
    await waitFor(() => expect(screen.getByLabelText('Signed record').textContent).toMatch(/Not all of it is signed.*Question 1 is out of step with the signed record/));
    expect(announced.join()).toMatch(/assertive: .*Question 1 is out of step/);
    await ask('Submit my answers', () => expect(screen.getByRole('alertdialog', { name: /Not everything has reached the signed record/ })).toBeTruthy());
    const box = screen.getByRole('alertdialog');
    expect(document.activeElement).toBe(box);
    expect(box.textContent).toMatch(/“y equals x squared”/);
    expect(server.pending).toBe(false);
    click('Go back and wait');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // the choice by voice
    radio('Command');
    type('submit without them');
    await ask('Run command', () => expect(screen.getByRole('alertdialog', { name: /Hand in your answers/ })).toBeTruthy());
    expect(screen.getByRole('alertdialog').textContent).toMatch(/will not be in the signed answer:.*“y equals x squared”/);
    type('confirm submit');
    await ask('Run command', () => expect(server.state).toBe('submitted'));
  }, 20000);

  it('the server closes: input closes here, and words are refused and kept outside the answer', async () => {
    await startSigned();
    await toCandidate();
    act(() => server.pause('elsewhere', 'Mr Das'));
    await waitFor(() => expect(screen.getAllByText(/Paused by the examiner/).length).toBe(1), { timeout: 5000 });
    type('late words');
    click('Add to my answer');
    expect(lastLine()).toMatch(/refused attempt/);
    await waitFor(() => expect(server.late.map((l) => l.text)).toEqual(['late words']));
    expect(server.words(1)).toEqual([]);
  }, 20000);

  it('another key: no longer signed, in words; the candidate can still write and the words can be saved', async () => {
    await startSigned();
    await toCandidate();
    server.fault = () => 'network';
    type('y equals 1');
    click('Add to my answer');
    await waitFor(() => btn('Try the server now'));
    await server.newKey();
    server.fault = () => undefined;
    await ask('Try the server now', () => expect(screen.getByLabelText('Signed record').textContent).toMatch(/No longer signed\..*another signing key.*kept on this device, and is not signed/));
    type('z equals 2');
    click('Add to my answer');
    expect(lastLine()).not.toMatch(/refused/);
    click(/Call the examiner/);
    click('I am the examiner: open the console');
    expect(screen.getByRole('heading', { name: 'This sitting is no longer signed' })).toBeTruthy();
    expect(screen.queryByLabelText('Examiner’s secret')).toBeNull(); // the secret is not asked for, to send it there
    click(/Leave the exam/);
    expect(screen.getByRole('dialog').textContent).toMatch(/server’s session is not ended by this/);
  }, 20000);
});

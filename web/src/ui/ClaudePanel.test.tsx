// @vitest-environment jsdom
// "Ask Claude to read this" on the page: when anything is fetched, what is sent, and what the student sees and hears.

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { App } from './App';
import { askClaude, serviceName } from './claudeReading';

const BASE = 'http://127.0.0.1:8000';
const RAW = 'ex over why minus the zorble';
const s = (name: string) => ({ k: 'sym', name });
const n = (v: number) => ({ k: 'num', v });
const WIDE = { k: 'div', num: s('x'), den: { k: 'add', args: [s('y'), { k: 'neg', arg: n(1) }] } };
const TIGHT = { k: 'add', args: [{ k: 'div', num: s('x'), den: s('y') }, { k: 'neg', arg: n(1) }] };
const HEALTH = { status: 'ok', pandoc: { version: '3.0', api_version: [1, 23] }, typst: { version: '0.15' } };
const STATUS = { service: 'scribe-parse', available: true, reason: null, detail: null, model: 'claude-opus-5-5' };
const ANSWER = { candidates: [{ ast: WIDE }, { ast: TIGHT }], dropped: {}, model: 'claude-opus-5-5', transform: 'T4', actor: 'ai_proposal', verdict: 'unchecked' };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Route = () => Response | Promise<Response>;
let calls: { url: string; init: RequestInit }[];
let routes: { health: Route; status: Route; parse: Route };

beforeEach(() => {
  calls = [];
  routes = { health: () => json(HEALTH), status: () => json(STATUS), parse: () => json(ANSWER) };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    return url.endsWith('/v1/health') ? routes.health() : init.method === 'POST' ? routes.parse() : routes.status();
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
const say = (text: string, asCommand = false) => {
  fireEvent.click(screen.getByRole('radio', { name: asCommand ? 'Command' : 'Dictate' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: asCommand ? 'Run command' : 'Add' }));
};
const btn = (name: string | RegExp) => screen.getByRole('button', { name });
const ask = () => btn('Ask Claude to read this');
const log = () => screen.getByRole('region', { name: 'Conversation log' }).textContent ?? '';
const doc = () => screen.getByRole('region', { name: 'Document' });
const posts = () => calls.filter((c) => c.init.method === 'POST');
const mode = (name: string) => fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${name}`) }));
const unread = () => {
  render(<App />);
  say(RAW);
};
const choose = async () => {
  unread();
  fireEvent.click(ask());
  fireEvent.click(btn('Yes, send these words'));
  await settle();
};

describe('nothing is sent unless the student says so', () => {
  it('dictating, waiting, reading and checking unread words fetch nothing', async () => {
    unread();
    for (const c of ['read everything', 'check my answer', 'where am I', 'ask Claude to solve this']) say(c, true);
    await settle();
    expect(calls).toEqual([]);
  });

  it('the button says where the words would go, and asks first; “no” sends nothing', async () => {
    unread();
    expect(ask().getAttribute('aria-describedby')).toBeTruthy();
    expect(document.getElementById(ask().getAttribute('aria-describedby')!)!.textContent).toMatch(/practice only.*this computer \(http:\/\/127\.0\.0\.1:8000\).*Anthropic/);
    ask().focus();
    fireEvent.click(ask());
    const panel = screen.getByRole('group', { name: 'Reading by Claude, an AI' });
    expect(panel.textContent).toContain(`“${RAW}”`);
    expect(document.activeElement).toBe(panel); // the pressed button is gone; the keyboard is at the question
    await settle();
    expect(screen.getByRole('alert').textContent).toMatch(/Say yes to send, or no/);
    expect(calls).toEqual([]);
    fireEvent.click(btn('No, send nothing'));
    await settle();
    expect(calls).toEqual([]);
    expect(log()).toMatch(/Nothing was sent to Claude/);
    expect(ask()).toBeTruthy();
  });

  it('the voice command does the same as the button', async () => {
    unread();
    say('Scribe, ask Claude to read this');
    expect(calls).toEqual([]);
    say('yes');
    await settle();
    expect(posts()).toHaveLength(1);
    expect(btn(/^first/)).toBeTruthy();
  });

  it('what is sent is the mode, the words and the language: no credential, no document', async () => {
    await choose();
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([`GET ${BASE}/v1/health`, `GET ${BASE}/v1/parse`, `POST ${BASE}/v1/parse`]);
    expect(calls[0].init.body ?? calls[1].init.body).toBeUndefined();
    expect(JSON.parse(String(posts()[0].init.body))).toEqual({ mode: 'practice', text: RAW, lang: 'en-IN' });
    for (const c of calls) {
      expect(c.init).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' });
      expect(Object.keys(c.init.headers ?? {}).filter((h) => h.toLowerCase() !== 'content-type')).toEqual([]);
    }
  });

  it.each(['Scribe', 'Assessment'])('%s mode: no button, the command is refused, nothing is fetched', async (m) => {
    unread();
    mode(m);
    expect(screen.queryByRole('button', { name: /Ask Claude/ })).toBeNull();
    say('ask Claude to read this', true);
    say('yes', true);
    await settle();
    expect(log()).toMatch(/Asking Claude to read your words is not available in/);
    expect(calls).toEqual([]);
  });

  it('the mode changed at the question: yes sends nothing', async () => {
    unread();
    fireEvent.click(ask());
    mode('Scribe');
    expect(screen.queryByRole('button', { name: 'Yes, send these words' })).toBeNull();
    say('yes', true);
    await settle();
    expect(calls).toEqual([]);
  });

  it('other demos have no such button', async () => {
    render(<App />);
    fireEvent.click(btn(/^Physics/));
    say('wibble the flarp sideways');
    expect(screen.queryByRole('button', { name: /Ask Claude/ })).toBeNull();
    say('ask Claude to read this', true);
    await settle();
    expect(calls).toEqual([]);
  });

  it('is marked Experimental', () => {
    unread();
    expect(within(screen.getByRole('group', { name: 'Reading by Claude, an AI' })).getByText('Experimental')).toBeTruthy();
  });
});

describe('the readings', () => {
  it('are shown as maths and in words, heard assertively, and none is used until picked', async () => {
    await choose();
    // spoken, the two would differ only by a pause, so each is read in detail
    expect(btn(/^first/).getAttribute('aria-label')).toMatch(/^first: .*end fraction$/i);
    expect(btn(/^second/).getAttribute('aria-label')).not.toBe(btn(/^first/).getAttribute('aria-label')!.replace('first', 'second'));
    expect(btn(/^first/).querySelector('math')).toBeTruthy();
    expect(btn(/^second/)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/Claude, an AI, suggests 2 readings/);
    expect(doc().textContent).toContain('Kept as typed');
    expect(within(doc()).getAllByRole('article')).toHaveLength(1);
  });

  it('a single reading is not used by itself', async () => {
    routes.parse = () => json({ ...ANSWER, candidates: [{ ast: WIDE }] });
    await choose();
    expect(doc().textContent).toContain('Kept as typed');
    expect(btn(/^first/)).toBeTruthy();
  });

  it('a picked one is marked AI everywhere, “show only AI-touched” finds it, and undo brings the words back', async () => {
    await choose();
    fireEvent.click(btn(/^second/));
    const a = within(doc()).getByRole('article');
    expect(a.textContent).toMatch(/AI-touched/);
    expect(a.textContent).toMatch(/AI reading by Claude/);
    expect(a.textContent).toContain(RAW);
    expect(a.textContent).toMatch(/Experimental/);
    expect(a.textContent).toMatch(/· T4/);
    expect(a.textContent).not.toMatch(/Verified|Consistent/);
    expect(within(a).queryByRole('button', { name: 'Restore original' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show only AI-touched' }));
    expect(within(doc()).getAllByRole('article')).toHaveLength(1);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show only AI-touched' }));
    fireEvent.click(screen.getByRole('tab', { name: /Layer B/ }));
    expect(screen.getByRole('tabpanel').textContent).toMatch(/T4 insert AI reading 2 of 2 by Claude, picked by the student.*ai_proposal/);
    fireEvent.click(btn('Undo'));
    expect(doc().textContent).toContain('Kept as typed');
    expect(doc().textContent).toContain(RAW);
    await settle();
    expect(posts()).toHaveLength(1);
  });

  it('by voice, and “none” keeps the words', async () => {
    await choose();
    say('none of these');
    expect(log()).toMatch(/None was used/);
    expect(doc().textContent).toContain('Kept as typed');
    cleanup();
    await choose();
    say('the first one');
    expect(doc().textContent).toMatch(/AI reading by Claude/);
  });

  it('switching to an exam mode withholds it', async () => {
    await choose();
    fireEvent.click(btn(/^first/));
    mode('Assessment');
    expect(within(doc()).getByRole('article').textContent).toMatch(/Withheld in this mode/);
    expect(doc().textContent).not.toMatch(/Claude|zorble/);
  });
});

describe('a result nobody is waiting for', () => {
  const slow = () => {
    let release!: (r: Response) => void;
    let signal: AbortSignal | undefined;
    routes.parse = () => new Promise<Response>((res, rej) => {
      release = res;
      signal = posts()[0].init.signal ?? undefined;
      signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
    });
    return { arrive: async () => { release(json(ANSWER)); await settle(); }, aborted: () => !!signal?.aborted };
  };

  it('an edit while waiting: thrown away and said aloud', async () => {
    const w = slow();
    await choose();
    expect(screen.getByText('Waiting for Claude.')).toBeTruthy();
    say('y equals x squared');
    await w.arrive();
    expect(log()).toMatch(/changed since you asked, so what Claude read was thrown away/);
    expect(screen.getByRole('alert').textContent).toMatch(/thrown away/);
    expect(screen.queryByRole('button', { name: /^first/ })).toBeNull();
  });

  it.each(['Scribe', 'Assessment'])('%s mode while waiting: the call is stopped, said aloud, and nothing comes of it', async (m) => {
    const w = slow();
    await choose();
    mode(m);
    await settle();
    expect(w.aborted()).toBe(true);
    expect(screen.getByRole('alert').textContent).toMatch(/will be thrown away/);
    await w.arrive();
    mode('Practice');
    expect(screen.queryByRole('button', { name: /^first/ })).toBeNull();
    expect(doc().textContent).toContain('Kept as typed');
  });

  it.each([
    ['opening the exam area', () => fireEvent.click(btn(/^Exam:/))],
    ['another demo', () => fireEvent.click(btn(/^Music/))],
    ['restarting', () => fireEvent.click(btn('Restart'))],
    ['cancel', () => fireEvent.click(btn('Cancel'))],
  ])('%s while waiting stops the call and says so', async (_, go) => {
    const w = slow();
    await choose();
    go();
    await settle();
    expect(w.aborted()).toBe(true);
    expect(screen.getAllByRole('alert').concat(screen.getAllByRole('status')).map((x) => x.textContent).join(' ')).toMatch(/thrown away/);
    await w.arrive();
    expect(screen.queryByRole('button', { name: /^first/ })).toBeNull();
  });

  it('readings on offer do not survive the exam area', async () => {
    await choose();
    fireEvent.click(btn(/^Exam:/));
    await settle();
    expect(document.body.textContent).not.toMatch(/Which did you say/);
  });
});

describe('no service, no key, another program', () => {
  it.each<[string, () => void, RegExp, number]>([
    ['nothing there', () => { routes.health = () => { throw new TypeError('failed'); }; }, /not reachable at http:\/\/127\.0\.0\.1:8000, so Claude was not asked and nothing was sent/, 0],
    ['another program', () => { routes.health = () => json({ status: 'ok' }); }, /not SCRIBE’s service, so nothing was sent/, 0],
    ['an older service', () => { routes.status = () => json({ code: 'not_found' }, 404); }, /cannot ask Claude, so nothing was sent/, 0],
    ['no key', () => { routes.status = () => json({ ...STATUS, available: false, reason: 'no_api_key', detail: 'This service has no ANTHROPIC_API_KEY.' }); }, /no ANTHROPIC_API_KEY\. Nothing was sent/, 0],
    ['refused by the model', () => { routes.parse = () => json({ code: 'unparseable', reason: 'refusal', detail: 'Claude declined to read these words.' }, 422); }, /Claude declined to read these words/, 1],
    ['too slow', () => { routes.parse = () => json({ code: 'ai_unavailable', reason: 'timeout', detail: 'Claude did not answer within 30 seconds.' }, 504); }, /did not answer within 30 seconds/, 1],
    ['gone half way', () => { routes.parse = () => { throw new TypeError('reset'); }; }, /did not answer\. The words may have been sent/, 1],
    ['a page instead of JSON', () => { routes.parse = () => new Response('<html>', { status: 200 }); }, /in a way this page does not understand/, 1],
    ['an answer that does not call itself AI', () => { routes.parse = () => json({ ...ANSWER, actor: 'student', transform: 'T1' }); }, /does not understand/, 1],
  ])('%s: one plain message, the words stay', async (_, set, message, sent) => {
    set();
    await choose();
    expect(log()).toMatch(message);
    expect(log()).toMatch(/Your words are kept as typed/);
    expect(posts()).toHaveLength(sent);
    expect(doc().textContent).toContain('Kept as typed');
    expect(ask()).toBeTruthy();
    say('y equals x'); // everything else works
    expect(within(doc()).getAllByRole('article')).toHaveLength(2);
  });

  it('an abort before the words are sent means they are not', async () => {
    const ctl = new AbortController();
    routes.status = () => { ctl.abort(); return json(STATUS); };
    expect(await askClaude('x', { signal: ctl.signal })).toEqual({ ok: false, message: 'Nothing was sent.' });
    expect(posts()).toEqual([]);
  });

  it('a service that is not on this computer is named as it is', () => {
    expect(serviceName('http://127.0.0.1:9')).toMatch(/on this computer/);
    expect(serviceName('http://127.0.0.1.evil.example')).not.toMatch(/on this computer/);
    expect(serviceName('https://scribe.school.example')).toBe('the SCRIBE service at https://scribe.school.example');
  });
});

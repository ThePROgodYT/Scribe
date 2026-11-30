// @vitest-environment node
// Layer A is exactly what the student typed or said (build-spec, "Non-negotiable principles"): the prefix, the case, the
// space around it and the punctuation are kept. What an entry SAYS is read from it by entryBody, and nothing else changes.

import { CODE_SCRIPT } from '../demos/code';
import { MATHS_SCRIPT } from '../demos/maths';
import { MUSIC_SCRIPT } from '../demos/music';
import { PHYSICS_SCRIPT } from '../demos/physics';
import { WRITING_SCRIPT } from '../demos/writing';
import { EXAM_MODULES } from '../ui/exam/paper';
import { reportDoc, transcriptDoc } from '../ui/exam/answerScript';
import { AnswerBundle, ExamSession, exportAir, verifyAir, verifyBundle } from './exam';
import oldBundle from './exam/fixtures/bundle-before-prefix.json?raw';
import { specOf } from './exam/signed/verify';
import { groundingFault } from './air/grounding';
import { LedgerEntry, ledgerFault } from './air/ledger';
import { AirNode, Mode, Op } from './air/types';
import { entryBody, stripPrefix } from './edit';
import { Engine, Result } from './engine';

type Line = [string, ('command' | 'answer')?];
const D = (t: string): Line => [t];
const C = (t: string): Line => [t, 'command'];
const A = (t: string): Line => [t, 'answer'];

/** Voice edits, undo, redo, a command that is not understood, confirmations and answers, for every demo subject. */
const SCRIPTS: Record<string, Line[]> = {
  maths: [
    D(MATHS_SCRIPT.correct), D(MATHS_SCRIPT.ambiguous), A('first'), C('change the denominator to x plus one'), C('undo'), C('redo'),
    C('in step 1, change the exponent to 2 x'), D('open bracket y plus two close bracket squared divided by y minus one'), A('the second one'), C('read what changed'),
    C('undo the last two'), C('redo'),
    C('delete equation 1'), C('undo'), C('delete everything'), A('no'), C('delete everything'), A('yes'), C('undo'), C('flibble'),
  ],
  physics: [
    D(PHYSICS_SCRIPT.correct), C(PHYSICS_SCRIPT.addForce), D(PHYSICS_SCRIPT.fixEquation), C(PHYSICS_SCRIPT.angle), C('undo'), C('redo'), C('set mu to 0.3'),
    C('undo the last two'), C('redo'), C('delete everything'), A('no'), C('flibble'),
  ],
  code: [
    D(CODE_SCRIPT.natural), D(CODE_SCRIPT.studentTest), C(CODE_SCRIPT.fixLoop), C('undo'), C('redo'), C('change line 2 to low is one'), C('add set count to zero after line 3'),
    C('undo the last two'), C('delete line 4'), A('yes'), C('undo'), C('delete everything'), A('no'), C('flibble'),
  ],
  writing: [
    D(WRITING_SCRIPT.dictation), C(WRITING_SCRIPT.scribeEdit), C('undo'), C('redo'), C('change wheat to கோதுமை 😀 in sentence 1'), C('delete sentence 4'),
    C('delete paragraph 2'), A('yes'), C('undo the last two'), C('redo'), C('restore sentence 1'), C('delete everything'), A('no'), C('flibble'),
  ],
  music: [
    D(MUSIC_SCRIPT.correct), C(MUSIC_SCRIPT.anya), C('undo'), C('redo'), C('change the second swara to Ri2'), C(MUSIC_SCRIPT.fSharp), C('undo the last two'), C('redo'),
    C('delete everything'), A('no'), C('flibble'),
  ],
};
const SUBJECTS = Object.keys(SCRIPTS);
const EXAMS = ['scribe', 'assessment'] as const;

/** What the student typed for one command or answer, and whether the toggle was on Command. */
type Wrap = (t: string, kind: 'command' | 'answer') => [string, boolean];
const TOGGLE: Wrap = (t, k) => [t, k === 'command'];
const WRAPS: Record<string, Wrap> = {
  'Scribe, with the toggle on Dictate': (t) => [`Scribe, ${t}`, false],
  'Scribe, with the toggle on Command': (t) => [`Scribe, ${t}`, true],
  'odd case, spaces around, none after the comma': (t) => [`  SCRIBE,${t} `, false],
  'other punctuation, tabs, lines and a wide space': (t) => [`\t\nsCrIbE : ${t}. \n`, false],
  'the toggle, with space around the words': (t, k) => [`   ${t}\t `, k === 'command'],
  'the toggle, with punctuation': (t, k) => [` ${t}!`, k === 'command'],
};

function engineFor(id: string, mode: Mode): Engine {
  const e = new Engine();
  e.setSubject(EXAM_MODULES[id]);
  if (mode !== 'practice') e.setMode(mode);
  return e;
}
const last = (e: Engine) => e.store.ledger.all().at(-1)!;

/** The document with ids named by position, without the spans (they point into what was typed, which differs). */
function shape(nodes: readonly AirNode[]): string {
  const text = JSON.stringify(nodes.map(({ id, type, payload, spoken_names, role, amber, aiTouched, confidence, derived_from, parent, order, lang, source }) => ({
    id, type, payload, spoken_names, role, amber, aiTouched, confidence, derived_from, parent, order, lang, cites: source.utterances.map((u) => u.id),
  })));
  return nodes.reduce((t, n, i) => t.split(n.id).join(`@${i}`), text);
}
function spansPoint(nodes: readonly AirNode[], entries: readonly LedgerEntry[]) {
  for (const n of nodes) {
    for (const u of n.source.utterances) {
      const e = entries[u.id - 1];
      expect(u.span[0]).toBeGreaterThanOrEqual(0);
      expect(u.span[1]).toBeLessThanOrEqual(e.text.length);
      if (e.kind !== 'dictation') expect(u.span, `#${e.seq}`).toEqual([0, e.text.length]); // UTF-16, over the stored words
    }
  }
}

function play(id: string, mode: Mode, wrap: Wrap) {
  const e = engineFor(id, mode);
  const steps: { say: string; ok: boolean; code?: string; kind: string; doc: string }[] = [];
  for (const [t, kind] of SCRIPTS[id]) {
    const [text, asCommand] = kind ? wrap(t, kind) : [t, false];
    const before = e.store.ledger.all().length;
    const r: Result = e.handle(text, { asCommand });
    expect(e.store.ledger.all().length, text).toBe(before + 1);
    expect(last(e).text).toBe(text);
    expect(last(e).kind, `${text} -> ${r.say}`).toBe(kind ?? 'dictation');
    if (mode !== 'practice') for (const n of e.store.all()) expect(e.store.withheld(n.id), text).toBeUndefined();
    spansPoint(e.store.all(), e.store.ledger.all());
    steps.push({ say: r.say, ok: r.ok, code: r.code, kind: r.kind, doc: shape(e.store.all()) });
  }
  return { e, steps };
}

describe('entryBody, the one reading of a command or an answer', () => {
  it('a command or an answer is read without the prefix and the space around it; a dictation loses nothing', () => {
    for (const kind of ['command', 'answer'] as const) {
      for (const text of ['undo', ' undo ', 'Scribe, undo', '  SCRIBE,undo ', 'scribe undo\n', '\tScribe:  undo']) expect(entryBody({ kind, text }), text).toBe('undo');
      expect(entryBody({ kind, text: 'Scribe,' })).toBe('');
      expect(entryBody({ kind, text: 'Scribes undo' })).toBe('Scribes undo');
      expect(entryBody({ kind, text: 'Scribe, change a to 😀 அ ' })).toBe('change a to 😀 அ');
      expect(entryBody({ kind, text: 'Scribe, Scribe, undo' })).toBe('Scribe, undo'); // once
    }
    for (const text of ['Scribe, undo', '  SCRIBE,undo ', ' undo ', 'Scribe,']) expect(entryBody({ kind: 'dictation', text })).toBe(text);
  });
  it('an entry from before the prefix was kept (the body alone) reads the same', () => {
    for (const lines of Object.values(SCRIPTS)) for (const [t, kind] of lines) if (kind) expect(entryBody({ kind, text: t })).toBe(stripPrefix(`Scribe, ${t}`).body);
  });
});

describe.each(SUBJECTS)('%s', (id) => {
  it.each(['practice', ...EXAMS] as Mode[])('%s: with and without the prefix, however it is typed, the words differ and the document does not', (mode) => {
    const want = play(id, mode, TOGGLE);
    expect(want.steps.filter((s) => s.kind === 'command' && s.ok).length).toBeGreaterThan(4);
    for (const [name, wrap] of Object.entries(WRAPS)) {
      const got = play(id, mode, wrap);
      expect(got.steps.map((s) => s.doc), name).toEqual(want.steps.map((s) => s.doc));
      expect(got.steps.map((s) => [s.ok, s.code, s.kind]), name).toEqual(want.steps.map((s) => [s.ok, s.code, s.kind]));
      if (/^Scribe,|^odd case|space around/.test(name)) expect(got.steps.map((s) => s.say), name).toEqual(want.steps.map((s) => s.say));
      expect(got.e.store.ledger.verify() && got.e.store.verifyLog()).toBe(true);
      if (mode !== 'practice') expect(verifyAir(exportAir(got.e.store))).toEqual({ ok: true, problems: [] });
    }
  });

  it.each(EXAMS)('%s: a whole sitting verifies, and its transcript and report hold what was typed', (mode) => {
    const sit = (wrap: Wrap) => {
      let t = 0;
      const s = new ExamSession({ title: 'P', examiningBody: 'S', mode, baseMinutes: 60, questions: [{ text: 'One', module: id }] }, { modules: EXAM_MODULES, clock: { mono: () => t, wall: () => 1_800_000_000_000 + t } });
      s.approveQuestion(s.questions()[0].question.id, 'Ms Rao');
      s.start('Ms Rao');
      const typed: string[] = [];
      for (const [x, kind] of SCRIPTS[id]) {
        const [text, asCommand] = kind ? wrap(x, kind) : [x, false];
        typed.push(text);
        t += 1000;
        s.handle(text, { asCommand });
      }
      // other scripts and astral characters on either side change no offset
      for (const text of [' அது 😀 ', '  Scribe, change 😀 to அ ', '😀 first ']) {
        typed.push(text);
        s.handle(text);
      }
      s.handle('  SCRIBE,submit ');
      s.handle('\tScribe: confirm submit ');
      expect(s.signOff('Ms Rao').problems).toEqual([]);
      return { s, typed, b: s.bundle() };
    };
    const plain = sit(TOGGLE);
    for (const [name, wrap] of Object.entries(WRAPS).slice(1, 5)) { // the slow part is verifying, not the wording
      const { s, typed, b } = sit(wrap);
      const q = b.questions[0];
      expect(q.transcript.map((e) => e.text), name).toEqual(typed);
      expect(verifyBundle(b), name).toEqual({ ok: true, problems: [] });
      expect(verifyBundle(JSON.stringify(b))).toEqual({ ok: true, problems: [] });
      expect(shape(q.answer as AirNode[]), name).toBe(shape(plain.b.questions[0].answer as AirNode[]));
      expect(q.withheld.count).toBe(0);
      spansPoint(q.answer as AirNode[], q.transcript);
      const cited = q.report.flatMap((r) => r.sources);
      for (const x of cited) expect(x.text).toBe(typed[x.seq - 1]);
      for (const r of q.report) if (r.clarification) expect(r.clarification.text).toBe(typed[r.clarification.seq - 1]);
      expect(cited.some((x) => x.kind === 'command')).toBe(true);
      const cells = JSON.stringify(transcriptDoc(b).blocks);
      for (const x of typed) expect(cells).toContain(JSON.stringify(x));
      const report = JSON.stringify(reportDoc(b).blocks);
      for (const x of cited) expect(report).toContain(JSON.stringify(`"${x.text}"`).slice(1, -1));
      // submission is recorded in the session log, as typed
      expect(s.log.all().filter((e) => e.kind === 'command').map((e) => e.data.text)).toEqual(['  SCRIBE,submit ', '\tScribe: confirm submit ']);
      // the space around the words is under the hash like the rest
      const forged = JSON.parse(JSON.stringify(b)) as AnswerBundle;
      (forged.questions[0].transcript.find((e) => e.kind === 'command') as { text: string }).text += ' ';
      expect(verifyBundle(forged).ok).toBe(false);
    }
  });

  it.each(['practice', ...EXAMS] as Mode[])('%s: dictation keeps the space around it, and its spans point to the words', (mode) => {
    const said = SCRIPTS[id][0][0];
    const text = ` \t\n ${said} \n`;
    const plain = engineFor(id, mode);
    plain.handle(said);
    const e = engineFor(id, mode);
    e.handle(text);
    expect(last(e)).toMatchObject({ kind: 'dictation', text });
    const isSpan = (k: string) => k === 'span' || k === 'markerSpan';
    const noSpans = (x: unknown) => JSON.stringify(x, (k, v) => (isSpan(k) ? undefined : v));
    expect(e.store.all().map((n) => [n.type, noSpans(n.payload), n.spoken_names])).toEqual(plain.store.all().map((n) => [n.type, noSpans(n.payload), n.spoken_names]));
    const cited = (x: Engine) => x.store.all().flatMap((n) => n.source.utterances.map((u) => last(x).text.slice(...u.span).trim()));
    expect(cited(e)).toEqual(cited(plain));
    const inner = (x: Engine) => {
      const out: string[] = [];
      JSON.stringify(x.store.all().map((n) => n.payload), (k, v) => {
        if (isSpan(k)) out.push(last(x).text.slice(v[0], v[1]));
        return v;
      });
      return out;
    };
    expect(inner(e)).toEqual(inner(plain));
    if (mode !== 'practice') for (const n of e.store.all()) expect(e.store.withheld(n.id)).toBeUndefined();
  });

  it.each(EXAMS)('%s: a dictation that begins with “Scribe,” is never read as a command', (mode) => {
    const e = engineFor(id, mode);
    e.handle(SCRIPTS[id][0][0]);
    const n = e.store.all().length;
    e.dictate('Scribe, undo');
    expect(last(e)).toMatchObject({ kind: 'dictation', text: 'Scribe, undo' });
    expect(e.store.ops().some((o) => o.label?.startsWith('undo'))).toBe(false);
    expect(e.store.all().length).toBeGreaterThanOrEqual(n);
    for (const x of e.store.all()) expect(e.store.withheld(x.id)).toBeUndefined();
  });

  // ---- entry.kind decides, and the prefix does not
  const EDIT: Record<string, string> = { maths: 'in step 1, change the exponent to 2 x', physics: PHYSICS_SCRIPT.angle, code: CODE_SCRIPT.fixLoop, writing: WRITING_SCRIPT.scribeEdit, music: MUSIC_SCRIPT.anya };
  const COMMAND = `  Scribe,${EDIT[id]} `;
  /** The ops of one real dictation and one real edit, offered to a store whose ledger differs. */
  function offer(mode: Mode, change: (e: LedgerEntry) => { kind?: LedgerEntry['kind']; text?: string }): string[] {
    const real = engineFor(id, mode);
    real.handle(SCRIPTS[id][0][0]);
    real.handle(COMMAND);
    const e = engineFor(id, mode);
    for (const x of real.store.ledger.all()) {
      const { kind = x.kind, text = x.text } = change(x);
      e.store.ledger.append(text, { kind });
    }
    const groups = new Map<number, Op[]>();
    for (const o of real.store.ops()) groups.set(o.group, [...(groups.get(o.group) ?? []), o]);
    expect(groups.size).toBe(2);
    return [...groups.values()].map((g) => {
      try {
        e.store.apply(g.map(specOf), 'x');
        return 'ok';
      } catch (err) {
        return (err as { code?: string }).code ?? String(err);
      }
    });
  }
  describe.each(EXAMS)('%s: forgeries', (mode) => {
    it('control: the same words under the same kinds are accepted', () => expect(offer(mode, () => ({}))).toEqual(['ok', 'ok']));
    it('a command recorded as a dictation or an answer, prefix and all, is not replayed as a command', () => {
      for (const kind of ['dictation', 'answer'] as const) expect(offer(mode, (x) => (x.seq === 2 ? { kind } : {})), kind).toEqual(['ok', 'ungrounded']);
    });
    it('a dictation recorded as a command or an answer, with or without a prefix, is not replayed as a dictation', () => {
      for (const kind of ['command', 'answer'] as const) {
        expect(offer(mode, (x) => (x.seq === 1 ? { kind } : {}))[0], kind).toBe('ungrounded');
        expect(offer(mode, (x) => (x.seq === 1 ? { kind, text: `Scribe, ${x.text}` } : {}))[0], kind).toBe('ungrounded');
      }
    });
    it('other words, of the same length as the edit, are not the edit', () => {
      for (const w of ['Scribe, undo', 'undo', 'Scribe,', `x${EDIT[id]}`]) expect(offer(mode, (x) => (x.seq === 2 ? { text: w.padEnd(COMMAND.length) } : {}))[1], w).toBe('ungrounded');
    });
    it('a second prefix is not stripped', () => {
      expect(offer(mode, (x) => (x.seq === 2 ? { text: `Scribe,Scribe,${EDIT[id]}` } : {}))[1]).toBe('ungrounded');
      const e = engineFor(id, mode);
      e.handle(SCRIPTS[id][0][0]);
      const doc = shape(e.store.all());
      expect(e.handle(`Scribe, Scribe, ${EDIT[id]}`).ok).toBe(false);
      expect(shape(e.store.all())).toBe(doc);
    });
    it('a citation of less than the stored command, or past its end, is refused', () => {
      for (const text of [`${COMMAND} `, COMMAND.slice(0, -1), EDIT[id]]) expect(offer(mode, (x) => (x.seq === 2 ? { text } : {}))[1], text).toBe('ungrounded');
    });
  });
});

describe('around the answer', () => {
  it('a bare prefix, and a command that was not understood, are kept as received', () => {
    const e = engineFor('maths', 'scribe');
    for (const t of ['Scribe,', '  SCRIBE ', ' Scribe: flibble ', '\tScribe, yes ']) {
      e.handle(t);
      expect(last(e)).toMatchObject({ kind: 'command', text: t });
    }
    e.handle('  undo?  ', { asCommand: true });
    expect(last(e).text).toBe('  undo?  ');
    const n = e.store.ledger.all().length;
    e.handle('  \n ');
    expect(e.store.ledger.all().length).toBe(n); // nothing was said
  });

  it('“Scribe, undo” and the toggle differ only in the words', () => {
    const run = (text: string, asCommand: boolean) => {
      const e = engineFor('maths', 'scribe');
      e.handle(MATHS_SCRIPT.correct);
      e.handle(text, { asCommand });
      return e;
    };
    const [a, b] = [run('  SCRIBE,undo ', false), run('undo', true)];
    expect(shape(a.store.all())).toBe(shape(b.store.all()));
    expect(a.store.ops().map((o) => [o.kind, o.label])).toEqual(b.store.ops().map((o) => [o.kind, o.label]));
    expect([last(a), last(b)].map((x) => [x.kind, x.text])).toEqual([['command', '  SCRIBE,undo '], ['command', 'undo']]);
  });

  it('refused words (early, paused, late) and commands in the session log are kept as received', () => {
    let t = 0;
    const s = new ExamSession({ title: 'P', examiningBody: 'S', mode: 'scribe', baseMinutes: 60, questions: [{ text: 'One', module: 'maths' }] }, { modules: EXAM_MODULES, clock: { mono: () => t, wall: () => 1_800_000_000_000 + t } });
    s.handle('  Scribe, undo ');
    s.approveQuestion(s.questions()[0].question.id, 'R');
    s.start('R');
    s.handle(MATHS_SCRIPT.ambiguous);
    s.handle(' \tScribe: read the question ');
    s.pause('alarm', 'R');
    s.handle('  SCRIBE,first \n');
    s.handle('  words 😀 ');
    s.handle(' Scribe, read my answer ');
    s.resume('R');
    t += 100 * 60000;
    s.handle(' too late ');
    const of = (k: string) => s.log.all().filter((e) => e.kind === k).map((e) => e.data.text);
    expect(of('early_attempt')).toEqual(['  Scribe, undo ']);
    expect(of('late_attempt')).toEqual(['  SCRIBE,first \n', '  words 😀 ', ' too late ']);
    expect(of('command')).toEqual([' \tScribe: read the question ', ' Scribe, read my answer ']);
    expect(s.engine().store.ledger.all().map((e) => e.text)).toEqual([MATHS_SCRIPT.ambiguous]);
  });

  it('a reading by Claude picked with the prefix cites the whole answer (practice)', () => {
    const e = engineFor('maths', 'practice');
    e.handle('  flarp wibble of x ');
    expect((e.store.all()[0].payload as { text: string }).text).toBe('flarp wibble of x');
    e.handle('  Scribe, ask Claude to read this ');
    const sent = e.handle(' SCRIBE,yes ').askClaude!;
    expect(sent.text).toBe('flarp wibble of x'); // the words sent are the words of the object, as before
    e.finishReading(sent.id, { ok: true, candidates: [{ ast: { k: 'sym', name: 'x' } }, { ast: { k: 'sym', name: 'y' } }] } as never);
    e.handle('  Scribe, first ');
    expect(e.store.ledger.all().map((x) => [x.kind, x.text])).toEqual([
      ['dictation', '  flarp wibble of x '], ['command', '  Scribe, ask Claude to read this '], ['answer', ' SCRIBE,yes '], ['answer', '  Scribe, first '],
    ]);
    expect(e.store.all()[0]).toMatchObject({ aiTouched: true });
    expect(e.store.all()[0].source.utterances.at(-1)).toEqual({ id: 4, span: [0, '  Scribe, first '.length] });
  });

  it('a question answered after a prefixed edit cites both whole, and is replayed (exam)', () => {
    const e = engineFor('maths', 'scribe');
    e.handle('y equals 1 over x plus 1 over z');
    while (e.pendingQuestionNode()) e.handle('  SCRIBE,first ');
    const said = e.handle(' Scribe: change the denominator to 7 ');
    expect(said.code, said.say).toBe('ambiguous_reference');
    expect(e.handle('  Scribe, the second ').ok).toBe(true);
    const n = e.store.all()[0];
    expect(n.source.utterances.slice(-2).map((u) => u.span)).toEqual([[0, ' Scribe: change the denominator to 7 '.length], [0, '  Scribe, the second '.length]]);
    expect(e.store.withheld(n.id)).toBeUndefined();
  });

  it('a skipped voice edit is quoted as what it said, without the prefix', () => {
    const e = engineFor('writing', 'practice');
    e.handle('Alpha grew fast. Um, beta beta rose in the plains. Gamma fell down there. Delta stayed the same. Epsilon rose too.');
    for (const t of ['make it a 12-word exam answer', 'approve cut 1', 'approve cut 2']) expect(e.handle(t, { asCommand: true }).ok).toBe(true);
    expect(e.handle('  SCRIBE,delete sentence 2 ').ok).toBe(true);
    e.setMode('scribe');
    const r = e.handle('Scribe, what was skipped');
    expect(r.say).toMatch(/Your voice edit “delete sentence 2” \(Layer A #5\) was NOT replayed/);
  });
});

describe('records made before the prefix was kept', () => {
  const OLD = JSON.parse(oldBundle) as AnswerBundle;
  it('a bundle whose prefixed commands and answers were recorded as bodies still verifies, and its answer is still grounded', () => {
    expect(verifyBundle(OLD)).toEqual({ ok: true, problems: [] });
    expect(OLD.questions.map((q) => q.module)).toEqual(SUBJECTS);
    for (const q of OLD.questions) {
      expect(ledgerFault(q.transcript)).toBeUndefined();
      const spoken = q.transcript.filter((e) => e.kind !== 'dictation');
      expect(spoken.length).toBeGreaterThan(1);
      for (const e of spoken) expect(entryBody(e)).toBe(e.text); // typed with “Scribe,” and recorded without it
      const nodes = q.answer as AirNode[];
      expect(nodes.flatMap((n) => n.source.utterances).map((u) => q.transcript[u.id - 1].kind)).toContain('command');
      const rules = new Map(Object.entries(EXAM_MODULES[q.module].grounding!));
      const ctx = { entry: (n: number) => q.transcript[n - 1], entries: () => q.transcript, nodes: () => nodes, mode: OLD.paper.mode as Mode };
      for (const n of nodes) expect(groundingFault(n, rules, ctx), `${q.module} ${n.type}`).toBeUndefined();
    }
  });
});

// Speak-to-Edit (build-spec M3, blueprint §4.5 and §8): a matrix of demo subject × mode × command class, driven through the
// real engine with each demo's own script. Every cell checks what is SAID as well as what is done.

import { describe, expect, it } from 'vitest';
import { Engine, Result } from '../core/engine';
import { Mode } from '../core/air/types';
import { DEMOS } from '../ui/demos';
import { MATHS_SCRIPT } from './maths';
import { PHYSICS_SCRIPT } from './physics';
import { MUSIC_SCRIPT } from './music';
import { CODE_SCRIPT } from './code';
import { WRITING_SCRIPT } from './writing';
import { ExamSession } from '../core/exam';

const MATHS_SETUP = [MATHS_SCRIPT.correct, MATHS_SCRIPT.ambiguous, 'first'];

interface Subject {
  setup: string[]; // dictations (and clarification answers) of the demo script
  /** three voice edits, and what their read-back must say */
  edits: [string, RegExp][];
  /** something each undone edit must name, when all three are undone together */
  undone: RegExp[];
  /** words that did not change: "only what changed" must not read them */
  untouched: RegExp;
  /** names of two objects, and how each reading begins */
  a: [string, RegExp];
  b: [string, RegExp];
  /** a part of the answer reached by number */
  part: [string, RegExp];
  /** an edit that refreshes derived objects, and the names that must be said */
  cascade: [string, RegExp[]];
}

const SUBJECTS: Record<string, Subject> = {
  maths: {
    setup: MATHS_SETUP,
    edits: [
      ['change the denominator to x plus one', /^Equation 1: denominator is now x plus one/],
      ['change the denominator of equation 1 to x plus two', /denominator is now x plus two/],
      ['in step 1, change the exponent to 2 x', /^Step 1: exponent is now 2 x|^Step 1: exponent is now two x/i],
    ],
    undone: [/equation 1/i, /equation 1/i, /step 1/i],
    untouched: /by parts/i,
    a: ['step 2', /^Step 2, by parts/],
    b: ['step 4', /^Step 4: equals/],
    part: ['the denominator of equation 1', /x minus one/],
    cascade: ['in step 1, change the exponent to 2 x', [/step 2/, /step 3/, /step 4/]],
  },
  physics: {
    setup: [PHYSICS_SCRIPT.correct],
    edits: [
      [PHYSICS_SCRIPT.angle, /^Angle θ is now 30 degrees/],
      [PHYSICS_SCRIPT.addForce, /^Added applied force F/],
      ['set mu to 0.3', /^μ is now 0.3/],
    ],
    undone: [/θ|angle/i, /force F|applied F/i, /μ|mu/],
    untouched: /Gravity m g acts vertically/,
    a: ['the free-body diagram', /^The free-body diagram|free-body/i],
    b: ['the variables table', /^The variables table/],
    part: ['equation 1', /^The equations/],
    cascade: [PHYSICS_SCRIPT.angle, [/variables table/]],
  },
  music: {
    setup: [MUSIC_SCRIPT.correct],
    edits: [
      [MUSIC_SCRIPT.anya, /^Swara 4 was M1 .* and is now M2/],
      ['change the second swara to Ri2', /^Swara 2 was R1 .* and is now R2/],
      ['make the third note E flat', /^Swara 3 was G3 .* and is now G2/],
    ],
    undone: [/swara 4/i, /swara 2/i, /swara 3/i],
    untouched: /swara 7|nishadam/i,
    a: ['the swara grid', /^The swara grid/],
    b: ['the staff', /^The staff/],
    part: ['the piece', /^The piece/],
    cascade: [MUSIC_SCRIPT.anya, [/swara grid/, /staff/]],
  },
  code: {
    setup: [CODE_SCRIPT.natural],
    edits: [
      [CODE_SCRIPT.fixLoop, /Pseudocode line 4 was .* and is now/],
      ['change line 2 to low is one', /Pseudocode line 2 was .* and is now/],
      ['add set count to zero after line 3', /Pseudocode line 4 is new/],
    ],
    undone: [/Pseudocode line [45] .*WHILE/, /Pseudocode line 2/, /count/],
    untouched: /RETURN mid/,
    a: ['the flowchart', /^The flowchart/],
    b: ['the python', /^The Python/],
    part: ['line 4', /^Pseudocode line 4/],
    cascade: [CODE_SCRIPT.fixLoop, [/Pseudocode/, /Python/, /Flowchart/]],
  },
  writing: {
    setup: [WRITING_SCRIPT.dictation],
    edits: [
      [WRITING_SCRIPT.scribeEdit, /Sentence 1 now reads/],
      ['delete sentence 4', /^Deleted 1 sentence\..* is gone/],
      ['change wheat to paddy in sentence 1', /Sentence 1 now reads/],
    ],
    undone: [/Sentence 1 now reads/, /Sentence 4 is new|Sentence 4 is back|is gone/, /Sentence 1 now reads/],
    untouched: /Sentence 2 now|Sentence 3 now|Sentence 5 now|Heading/,
    a: ['paragraph 1', /^Paragraph 1/],
    b: ['heading 2', /^Heading 2/],
    part: ['sentence 2', /^Sentence 2/],
    cascade: [WRITING_SCRIPT.scribeEdit, [/Sentence 1/]],
  },
};

const MODES: Mode[] = ['practice', 'scribe', 'assessment'];
const LEAK = /\b(verified|consistent|conflict|invalid|wrong|incorrect|suspicious|anya|disagree|no conflicts|tests? (?:pass|fail))\b/i;

interface Ctx {
  id: string;
  s: Subject;
  mode: Mode;
  e: Engine;
  cmd: (t: string) => Result;
  say: (t: string) => Result;
  heard: Result[];
}

function start(id: string, mode: Mode, dictate = true): Ctx {
  const e = new Engine();
  e.setSubject(DEMOS.find((d) => d.id === id)!.module!);
  if (mode !== 'practice') e.setMode(mode);
  const heard: Result[] = [];
  const keep = (r: Result) => {
    heard.push(r);
    return r;
  };
  const c: Ctx = { id, s: SUBJECTS[id], mode, e, heard, cmd: (t) => keep(e.handle(t, { asCommand: true })), say: (t) => keep(e.handle(t)) };
  if (dictate) for (const t of c.s.setup) expect(c.say(t).ok, t).toBe(true);
  return c;
}

const payloads = (e: Engine) => JSON.stringify(e.store.all().map((n) => [n.id, n.payload]));
const words = (e: Engine) => e.store.ledger.all().map((x) => `${x.kind}:${x.text}`);
const ok = (r: Result, what?: string) => {
  expect(r.ok, `${what ?? ''} -> ${r.say}`).toBe(true);
  return r;
};
/** An unclear reference: asked, through the assertive live region. */
const asks = (r: Result) => {
  expect(r.ok, r.say).toBe(false);
  expect(r.code, r.say).toBe('ambiguous_reference');
  expect(r.politeness, r.say).toBe('assertive');
  return r;
};
const firstName = (e: Engine) => e.store.all().find((n) => n.parent === null)!.spoken_names[0];
/** nothing withheld: every object is reproducible from the student's own words */
const sound = (c: Ctx) => {
  expect(c.e.store.verifyLog()).toBe(true);
  expect(c.e.store.ledger.verify()).toBe(true);
  if (c.mode !== 'practice') {
    expect(c.e.store.all().filter((n) => c.e.store.withheld(n.id)).map((n) => n.type)).toEqual([]);
    for (const r of c.heard) expect(r.say).not.toMatch(LEAK);
  }
};

const CLASSES: Record<string, (c: Ctx) => void> = {
  'read: whole answer at three levels': (c) => {
    const all = ['read my answer', 'read everything in detail', 'read everything structurally'].map((t) => ok(c.cmd(t), t).say);
    expect(all[0].length).toBeGreaterThan(20);
    for (const t of ['read', 'read briefly', 'read in detail', 'read structurally', 'read slowly']) ok(c.cmd(t), t);
    expect(c.cmd('read structurally').say).toBe(all[2]);
  },
  'read: one object at three levels': (c) => {
    for (const t of [c.s.a[0], c.s.b[0], c.s.part[0]]) for (const l of ['', ' in detail', ' structurally', ' slowly', ' briefly']) ok(c.cmd(`read ${t}${l}`), `read ${t}${l}`);
    expect(c.cmd(`read ${c.s.a[0]}`).say).toMatch(c.s.a[1]);
    expect(c.cmd(`read ${c.s.part[0]}`).say).toMatch(c.s.part[1]);
  },
  'read what changed: only what changed': (c) => {
    ok(c.cmd(c.s.edits[0][0]));
    for (const t of ['read what changed', 'read back what changed', 'what changed']) {
      const r = ok(c.cmd(t), t);
      expect(r.say).toMatch(c.s.undone[0]);
      expect(r.say).not.toMatch(c.s.untouched);
    }
  },
  'read what changed: after undo, and nothing yet': (c) => {
    expect(start(c.id, c.mode, false).cmd('read what changed').say).toMatch(/Nothing has changed yet/);
    ok(c.cmd(c.s.edits[0][0]));
    ok(c.cmd('undo'));
    const r = ok(c.cmd('read what changed'));
    expect(r.say).toMatch(c.s.undone[0]);
    expect(r.say).not.toMatch(c.s.untouched);
  },
  'read what changed: nothing is carried into another mode': (c) => {
    ok(c.cmd(c.s.edits[0][0]));
    c.e.setMode(c.mode === 'practice' ? 'scribe' : 'practice');
    expect(c.e.handle('read what changed', { asCommand: true }).say).toMatch(/Nothing has changed yet/);
  },
  'navigate: go to an object, next, previous': (c) => {
    expect(ok(c.cmd(`go to ${c.s.a[0]}`)).say).toMatch(c.s.a[1]);
    const a = c.e.store.lastTouched;
    ok(c.cmd('previous'));
    expect(c.e.store.lastTouched).not.toBe(a);
    ok(c.cmd('next'));
    expect(c.e.store.lastTouched).toBe(a);
    expect(ok(c.cmd(`go to ${c.s.part[0]}`)).say).toMatch(c.s.part[1]);
  },
  'navigate: first, last, and the ends': (c) => {
    ok(c.cmd('go to the start'));
    const first = c.e.store.lastTouched;
    expect(c.cmd('previous').say).toMatch(/first/);
    ok(c.cmd('go to the end'));
    expect(c.e.store.lastTouched).not.toBe(first);
    expect(c.cmd('next').say).toMatch(/last/);
  },
  'edit: applied, read back, reproducible': (c) => {
    for (const [t, re] of c.s.edits) {
      const r = ok(c.cmd(t), t);
      expect(r.say).toMatch(re);
      expect(r.change?.nodes.length, r.say).toBeGreaterThan(0);
    }
  },
  'edit: refreshed downstream objects are named': (c) => {
    const r = ok(c.cmd(c.s.cascade[0]));
    for (const re of c.s.cascade[1]) expect(r.say).toMatch(re);
  },
  'undo: one, read back only what changed': (c) => {
    const before = payloads(c.e);
    ok(c.cmd(c.s.edits[0][0]));
    const r = ok(c.cmd('undo'));
    expect(payloads(c.e)).toBe(before);
    expect(r.say).toMatch(/^Undone/);
    expect(r.say).toMatch(c.s.undone[0]);
    expect(r.say).not.toMatch(c.s.untouched);
  },
  'undo: refreshed downstream objects are named': (c) => {
    ok(c.cmd(c.s.cascade[0]));
    const r = ok(c.cmd('undo'));
    for (const re of c.s.cascade[1]) expect(r.say).toMatch(re);
  },
  'undo the last three: every one is named': (c) => {
    const before = payloads(c.e);
    for (const [t] of c.s.edits) ok(c.cmd(t), t);
    const after = payloads(c.e);
    const r = ok(c.cmd('undo the last three'));
    expect(payloads(c.e)).toBe(before);
    for (const re of c.s.undone) expect(r.say).toMatch(re);
    expect(r.say).not.toMatch(c.s.untouched);
    const again = ok(c.cmd('redo the last three'));
    expect(payloads(c.e)).toBe(after);
    for (const re of c.s.undone) expect(again.say).toMatch(re);
  },
  'undo: spoken forms mean the same': (c) => {
    const before = payloads(c.e);
    for (const t of ['undo that', 'undo it', 'undo the last change', 'undo the last one', 'undo last']) {
      ok(c.cmd(c.s.edits[0][0]), t);
      ok(c.cmd(t), t);
      expect(payloads(c.e), t).toBe(before);
    }
    for (const t of ['undo two', 'undo the last 2 changes', 'undo the last two edits']) {
      ok(c.cmd(c.s.edits[0][0]));
      ok(c.cmd(c.s.edits[1][0]));
      ok(c.cmd(t), t);
      expect(payloads(c.e), t).toBe(before);
    }
  },
  'undo: a number that was not heard is not guessed': (c) => {
    ok(c.cmd(c.s.edits[0][0]));
    const now = payloads(c.e);
    for (const t of ['undo the last flibble', 'undo the last zero', 'undo the last 0', 'redo the last banana', 'undo step 2']) {
      const r = c.cmd(t);
      expect(r.ok, t).toBe(false);
      expect(r.say).not.toMatch(/Cannot read|undefined/);
      expect(payloads(c.e), t).toBe(now);
    }
  },
  'undo: more than there is says how many were undone': (c) => {
    ok(c.cmd(c.s.edits[0][0]));
    const n = new Set(c.e.store.ops().map((o) => o.group)).size;
    const r = ok(c.cmd('undo the last fifteen'));
    expect(c.e.store.all()).toEqual([]);
    expect(r.say).toContain(`all ${n} `);
    expect(c.cmd('undo')).toMatchObject({ ok: false, say: 'Nothing to undo.' });
  },
  'redo: one, and cleared by a new edit': (c) => {
    expect(c.cmd('redo')).toMatchObject({ ok: false, say: 'Nothing to redo.' });
    ok(c.cmd(c.s.edits[0][0]));
    const after = payloads(c.e);
    ok(c.cmd('undo'));
    const r = ok(c.cmd('redo'));
    expect(r.say).toMatch(/^Redone/);
    expect(r.say).toMatch(c.s.undone[0]);
    expect(r.say).not.toMatch(c.s.untouched);
    expect(payloads(c.e)).toBe(after);
    ok(c.cmd('undo'));
    ok(c.cmd(c.s.edits[1][0]));
    expect(c.cmd('redo').ok).toBe(false);
  },
  'status and where am I': (c) => {
    for (const t of ['status', "what's left to review", 'what is left to review?']) expect(ok(c.cmd(t), t).say).toMatch(/review/i);
    ok(c.cmd(`read ${c.s.a[0]}`));
    const w = ok(c.cmd('where am I?'));
    expect(w.say.toLowerCase()).toContain(`${c.mode} mode. you are on ${c.s.a[0]}`);
    expect(start(c.id, c.mode, false).cmd('where am I').say).toMatch(/The document is empty/);
  },
  'where am I: with no last object, a full document is not called empty': (c) => {
    c.e.store.lastTouched = undefined;
    expect(c.cmd('where am I').say).not.toMatch(/empty/);
  },
  'check and explain: practice only, refused without a hint': (c) => {
    const forms = ['check my answer', 'check', 'why is this flagged', 'explain', 'check it', `check ${c.s.a[0]}`, `explain ${c.s.b[0]}`, 'is this right', 'is my answer correct', 'is it correct?', `why is ${c.s.a[0]} flagged`, 'ask me about this'];
    for (const t of forms) {
      const before = payloads(c.e);
      const r = c.cmd(t);
      expect(r.say, t).not.toMatch(/didn't understand/);
      if (c.mode === 'practice') {
        expect(r.code, `${t} -> ${r.say}`).not.toBe('policy_forbidden');
        continue;
      }
      expect(payloads(c.e), t).toBe(before);
      expect(r, t).toMatchObject({ ok: false, code: 'policy_forbidden' });
      expect(r.say, t).not.toMatch(LEAK);
    }
  },
  '"it" is the last touched object': (c) => {
    ok(c.cmd(`read ${c.s.a[0]}`));
    expect(ok(c.cmd('read it')).say).toMatch(c.s.a[1]);
    ok(c.cmd(`read ${c.s.b[0]}`));
    for (const t of ['read it', 'read that', 'read it in detail', 'read this structurally']) expect(ok(c.cmd(t), t).say).toMatch(c.s.b[1]);
  },
  '"it" after an edit and its undo is what was edited': (c) => {
    const named = { maths: /^Equation 1/, physics: /^The parameters/, music: /^The piece/, code: /^The algorithm/, writing: /^Paragraph 1/ }[c.id]!;
    ok(c.cmd(c.s.edits[0][0]));
    expect(ok(c.cmd('read it')).say).toMatch(named);
    ok(c.cmd(`read ${c.s.b[0]}`));
    ok(c.cmd('undo'));
    expect(ok(c.cmd('read it')).say).toMatch(named);
  },
  '"it" after the object was deleted is asked, with candidates, never guessed': (c) => {
    c.cmd('delete everything');
    ok(c.say('yes'));
    for (const t of ['read it', 'delete it', 'change the denominator of it to x']) {
      const r = c.cmd(t);
      expect(r.ok, t).toBe(false);
      expect(c.e.store.all()).toEqual([]);
    }
    ok(c.cmd('undo'));
    const before = payloads(c.e);
    c.e.store.lastTouched = undefined; // what a delete leaves behind
    for (const t of ['read it', 'delete that']) {
      const r = asks(c.cmd(t));
      expect(r.say).toContain(firstName(c.e));
      expect(payloads(c.e)).toBe(before);
    }
  },
  '"delete it" never breaks the document': (c) => {
    const n = c.e.store.all().length;
    ok(c.cmd(`read ${c.s.b[0]}`));
    const r = c.cmd('delete it');
    expect(r.say).not.toMatch(/can't find/);
    if (c.id === 'maths') expect(r.say).toMatch(/step 4/);
    else expect(c.e.store.all()).toHaveLength(n); // a part of a linked document is not deleted alone
    sound(c);
    ok(c.say(c.s.setup[0])); // the document still works
  },
  'an unknown object is asked about, with candidates': (c) => {
    for (const t of ['read the flux capacitor', 'delete the flux capacitor', 'read step 99']) {
      const before = payloads(c.e);
      const r = asks(c.cmd(t));
      expect(r.say).toContain(firstName(c.e));
      expect(payloads(c.e)).toBe(before);
    }
  },
  'delete more than one: asked, assertive, then yes': (c) => {
    const before = payloads(c.e);
    const r = c.cmd('delete everything');
    expect(r).toMatchObject({ kind: 'confirm', politeness: 'assertive' });
    expect(payloads(c.e)).toBe(before);
    const y = ok(c.say('Yes.'));
    expect(c.e.store.all()).toEqual([]);
    expect(y.say).toMatch(/Deleted/);
    ok(c.cmd('undo'));
    expect(payloads(c.e)).toBe(before);
  },
  'delete more than one: no cancels, and the word is kept': (c) => {
    const before = payloads(c.e);
    c.cmd('delete everything');
    expect(c.say('no').say).toMatch(/Cancelled/);
    expect(payloads(c.e)).toBe(before);
    expect(words(c.e).at(-1)).toBe('answer:no');
  },
  'delete more than one: any other input cancels it': (c) => {
    for (const t of ['where am I', 'read it', 'flibble']) {
      const before = payloads(c.e);
      c.cmd('delete everything');
      expect(c.cmd(t).say, t).toMatch(/^Delete cancelled\. /);
      expect(c.cmd('yes').ok, t).toBe(false); // nothing to confirm any more
      expect(payloads(c.e), t).toBe(before);
    }
  },
  'delete more than one: words that merely begin with yes or no are dictation': (c) => {
    const n = c.e.store.all().length;
    for (const t of ['okay so the answer is on the next line', 'no friction acts on the block', 'yes it is']) {
      c.cmd('delete everything');
      c.say(t);
      expect(words(c.e).at(-1)).toBe(`dictation:${t}`);
      expect(c.e.store.all().length).toBeGreaterThanOrEqual(n);
    }
  },
  'delete more than one: a mode change cancels it': (c) => {
    const n = c.e.store.all().length;
    c.cmd('delete everything');
    c.e.setMode(c.mode === 'practice' ? 'scribe' : 'practice');
    expect(c.e.handle('yes', { asCommand: true }).ok).toBe(false);
    expect(c.e.store.all().length).toBe(n);
  },
  'a command that is not understood is kept, and changes nothing': (c) => {
    const before = payloads(c.e);
    const ops = c.e.store.headSeq();
    for (const t of ['flibble the wibble', 'make the sky green', 'the integral is x squared', 'Sa Ri Ga Ma', 'low is zero']) {
      const r = c.cmd(t);
      expect(r.ok, t).toBe(false);
      expect(r.kind).toBe('error');
      expect(r.say).toContain(t);
      expect(r.say).toMatch(/kept/);
      expect(words(c.e).at(-1)).toBe(`command:${t}`);
    }
    expect(payloads(c.e)).toBe(before);
    expect(c.e.store.headSeq()).toBe(ops);
  },
  'the prefix and the toggle are the same': (c) => {
    const script = [c.s.edits[0][0], 'read what changed', 'undo', 'redo', 'where am I', `read ${c.s.a[0]} in detail`, 'delete everything', 'no', 'flibble'];
    const run = (wrap: (t: string) => [string, boolean]) => {
      const x = start(c.id, c.mode);
      return script.map((t) => {
        const [text, asCommand] = wrap(t);
        const { say, ok: o, kind, politeness, code } = x.e.handle(text, { asCommand });
        // Layer A keeps exactly what was typed, under the same kind
        const kept = words(x.e).at(-1)!;
        expect(kept).toBe(`${kept.split(':')[0]}:${text}`);
        return { say, o, kind, politeness, code, kept: kept.split(':')[0] };
      });
    };
    const want = run((t) => [t, true]);
    for (const p of ['Scribe, ', 'scribe ', 'SCRIBE: ', 'Scribe,', 'Scribe. ', 'Scribe! ', '  Scribe,  ']) expect(run((t) => [`${p}${t}`, false]), p).toEqual(want);
  },
  'the prefix alone, or inside a word, is not dictation and not a command': (c) => {
    const before = payloads(c.e);
    const r = c.say('Scribe,');
    expect(r.ok).toBe(false);
    expect(payloads(c.e)).toBe(before);
    expect(words(c.e).at(-1)).toMatch(/^command:/);
    c.say('Scribes wrote the records');
    expect(words(c.e).at(-1)).toBe('dictation:Scribes wrote the records');
  },
  'a bare yes or okay as a command, with nothing asked, changes nothing': (c) => {
    const before = payloads(c.e);
    for (const t of ['yes', 'no', 'okay', 'cancel']) {
      expect(c.cmd(t).say).not.toMatch(/didn't understand/);
      expect(payloads(c.e)).toBe(before);
    }
  },
};

for (const id of Object.keys(SUBJECTS)) {
  for (const mode of MODES) {
    describe(`${id}, ${mode}`, () => {
      for (const [name, run] of Object.entries(CLASSES)) {
        it(name, () => {
          const c = start(id, mode);
          run(c);
          if (c.e.mode === mode) sound(c);
        });
      }
    });
  }
}

// ------------------------------------------------------------------ what is particular to a subject, or to a sitting
describe.each(MODES)('maths details, %s', (mode) => {
  const maths = () => start('maths', mode, false);
  it('two objects of one name: asked with both, and the answer picks one; nothing becomes content', () => {
    const c = maths();
    c.say('banana split is nice');
    c.say('cherry pie is nice');
    const r = asks(c.cmd('delete the unread text'));
    expect(r.say).toMatch(/banana split.*cherry pie/);
    ok(c.say('the second one'));
    expect(words(c.e).at(-1)).toBe('answer:the second one');
    expect(c.e.store.all().map((n) => (n.payload as { text: string }).text)).toEqual(['banana split is nice']);
    ok(c.cmd('undo'));
    ok(c.cmd('delete the first unread text'));
    expect(c.e.store.all().map((n) => (n.payload as { text: string }).text)).toEqual(['cherry pie is nice']);
    sound(c);
  });
  it('"which do you mean" is answered by a name, dropped by "no", and cancelled by anything else', () => {
    const c = maths();
    for (const t of MATHS_SETUP) c.say(t);
    c.e.store.lastTouched = undefined;
    asks(c.cmd('read it'));
    expect(ok(c.say('step 2')).say).toMatch(/^Step 2/);
    c.e.store.lastTouched = undefined;
    asks(c.cmd('delete it'));
    const before = payloads(c.e);
    expect(c.say('no').say).toMatch(/Nothing was changed/);
    asks(c.cmd('delete the flux capacitor'));
    c.e.store.lastTouched = undefined;
    asks(c.cmd('delete it'));
    c.cmd('where am I');
    c.say('first'); // no longer an answer to anything: kept as the student's words, and nothing is deleted
    expect(c.e.store.all().length).toBe(JSON.parse(before).length + 1);
    sound(c);
  });
  it('several denominators: asked, never the first one; the answer is replayable; ordinals work', () => {
    const c = maths();
    c.say('x over y over z plus a over b');
    const before = payloads(c.e);
    const r = asks(c.cmd('change the denominator to 5'));
    expect(r.say).toMatch(/the first denominator is z; the second denominator is y; the third denominator is b/);
    expect(payloads(c.e)).toBe(before);
    expect(ok(c.say('the third denominator')).say).toMatch(/^Equation 1: the third denominator is now five/);
    sound(c);
    ok(c.cmd('change the first denominator of equation 1 to 7'));
    asks(c.cmd('change the ninth denominator to 7'));
    expect(ok(c.say('second')).say).toMatch(/the second denominator is now seven/);
    sound(c);
    ok(c.cmd('undo the last three'));
    expect(payloads(c.e)).toBe(before);
    asks(c.cmd('go into the denominator'));
    expect(ok(c.say('three')).say).toBe('Equation 1, the denominator: b.');
    sound(c);
  });
  it('an ambiguous edit without its answer, or with a forged one, is not grounded', () => {
    if (mode === 'practice') return;
    const c = maths();
    c.say('x over y plus a over b');
    c.cmd('change the denominator to 5');
    c.say('second');
    const n = c.e.store.all()[0];
    const u = n.source.utterances;
    expect(u).toHaveLength(3);
    const set = (after: unknown) => () => c.e.store.apply([{ kind: 'set_attr', target: n.id, attr: 'source', after, transform: 'T0', actor: 'student' }], 'forge');
    expect(set({ ...n.source, utterances: u.slice(0, 2) })).toThrow(/grounding/);
    expect(set({ ...n.source, utterances: [u[0], u[2]] })).toThrow(/grounding/);
    sound(c);
  });
  it('names do not repeat after a delete', () => {
    const c = maths();
    c.say('x over y');
    c.say('a over b');
    ok(c.cmd('delete equation 1'));
    c.say('p over q');
    expect(c.e.store.all().map((n) => n.spoken_names[0])).toEqual(['equation 2', 'equation 3']);
    expect(ok(c.cmd('read the second equation')).say).toMatch(/a over b/);
    sound(c);
  });
  it('a derivation dictated sentence by sentence has one final answer: the last', () => {
    const c = maths();
    for (const t of MATHS_SETUP[0].split('. ')) ok(c.say(t));
    c.say('which is x e to the x minus e to the x plus 2');
    expect(c.cmd('read the final answer').say).toMatch(/plus two/);
    expect(c.e.store.all().filter((n) => n.spoken_names.includes('the final answer')).length).toBeGreaterThan(1);
  });
  it('words that begin like an answer to a question are dictation, and the question stays open', () => {
    const c = maths();
    expect(c.say(MATHS_SCRIPT.ambiguous).kind).toBe('question');
    for (const t of ['one over x equals y', 'second half of x', 'two x plus three']) {
      const r = c.say(t);
      expect(words(c.e).at(-1)).toBe(`dictation:${t}`);
      expect(r.say).toMatch(/^Saved\..*Still waiting for your answer about equation 1: Divided by the whole of/);
      expect(r.politeness).toBe('assertive');
    }
    expect(c.cmd('where am I').say).toMatch(/waiting for your answer/);
    expect(ok(c.say('The first one, please.')).kind).toBe('answer');
    sound(c);
  });
  it('two open questions are asked one after the other', () => {
    const c = maths();
    c.say(MATHS_SCRIPT.ambiguous);
    c.say('open bracket a plus two close bracket squared divided by a minus one');
    const r = c.say('first');
    expect(r).toMatchObject({ kind: 'question', politeness: 'assertive' });
    expect(r.say).toMatch(/Next question, about equation 2: Divided by the whole of a minus one/);
    expect(c.say('second').kind).toBe('answer');
    expect(c.e.pendingQuestionNode()).toBeUndefined();
    sound(c);
  });
  it('deleting what a verdict was about takes the verdict away, and says what was refreshed', () => {
    const c = maths();
    c.say(MATHS_SETUP[0]);
    const r = ok(c.cmd('delete step 1'));
    expect(r.say).toMatch(/Refreshed: step 2, step 3 and step 4/);
    expect(c.e.store.all().slice(1).map((n) => n.validation.status)).toEqual(['unchecked', 'unchecked']);
    ok(c.cmd('undo'));
    expect(c.e.store.all().slice(2).map((n) => n.validation.status)).toEqual(mode === 'practice' ? ['verified', 'verified'] : ['unchecked', 'unchecked']);
    sound(c);
  });
});

describe('details of the other subjects', () => {
  it('a confirmed delete is refused when the document changed after the question', () => {
    const c = start('maths', 'practice');
    c.cmd('delete everything');
    const n = c.e.store.all()[0];
    c.e.store.apply([{ kind: 'delete', target: n.id, transform: 'T0', actor: 'student' }], 'from a button');
    expect(c.say('yes')).toMatchObject({ ok: false, code: 'stale_base', politeness: 'assertive' });
    expect(c.e.store.all().length).toBeGreaterThan(0);
  });
  it.each(['scribe', 'assessment'] as const)('music, %s: "keep as anya" does not tell a candidate which swaras are in the raga', (mode) => {
    const c = start('music', mode);
    const replies = new Set(['first', 'second', 'third', 'fourth'].map((k) => JSON.stringify(c.cmd(`keep the ${k} swara as anya`))));
    c.cmd(MUSIC_SCRIPT.anya);
    replies.add(JSON.stringify(c.cmd('keep it as an anya swara')));
    expect(replies.size).toBe(1);
    expect([...replies][0]).toMatch(/policy_forbidden/);
  });
  it.each(MODES)('music, %s: an unclear swara is asked about, assertively', (mode) => {
    const c = start('music', mode);
    asks(c.cmd('change the flibble swara to Ma2'));
    if (mode === 'practice') asks(c.cmd('keep it as anya'));
  });
  it.each(MODES)('code, %s: undoing a test says which test; deleting a compound step asks first', (mode) => {
    const c = start('code', mode);
    ok(c.say(CODE_SCRIPT.studentTest));
    expect(ok(c.cmd('undo')).say).toMatch(/Your test “Test: in 1 3 5 7 find 7 expect 3” is gone/);
    expect(c.cmd('delete line 6')).toMatchObject({ kind: 'confirm', politeness: 'assertive' });
    expect(c.cmd('read line 4').say).toMatch(/^Delete cancelled\. Pseudocode line 4/);
    c.cmd('delete line 6');
    ok(c.say('yes'));
    expect(c.cmd('read what changed').say).toMatch(/line 6 .* is gone/);
    sound(c);
  });
  it.each(MODES)('writing, %s: "it" follows the sentence that was read or changed; "delete it" names it instead of guessing', (mode) => {
    const c = start('writing', mode);
    ok(c.cmd('read sentence 7'));
    const p = ok(c.cmd('read it')).say;
    expect(p).toMatch(/Sentence 7/);
    const before = payloads(c.e);
    expect(asks(c.cmd('delete it')).say).toMatch(/say “delete (paragraph|the list|heading)/);
    expect(payloads(c.e)).toBe(before);
    ok(c.cmd('delete heading 1'));
    asks(c.cmd('read it'));
    expect(asks(c.cmd('change the to a')).say).toMatch(/in sentence 1 and/);
    sound(c);
  });
  it('writing: what was read back about a polish is not repeated in scribe mode', () => {
    const c = start('writing', 'practice');
    ok(c.cmd('polish my answer'));
    c.e.setMode('scribe');
    expect(c.e.handle('read what changed', { asCommand: true }).say).toBe('Nothing has changed yet.');
  });
});

describe('in a sitting', () => {
  it('an exam command cancels a pending delete, in the exam’s own words', () => {
    const paper = { title: 'T', examiningBody: 'Internal', mode: 'scribe' as const, baseMinutes: 60, questions: [{ number: '1', text: 'One.', module: 'maths' }, { number: '2', text: 'Two.', module: 'maths' }] };
    const s = new ExamSession(paper, { modules: { maths: DEMOS.find((d) => d.id === 'maths')!.module! }, clock: { mono: () => 1000, wall: () => 1_800_000_000_000 } });
    for (const { question } of s.questions()) s.approveQuestion(question.id, 'Ms Rao');
    s.start('Ms Rao');
    const cmd = (t: string) => s.handle(`Scribe, ${t}`);
    s.handle('y equals x');
    s.handle('z equals 2');
    cmd('delete everything');
    expect(cmd('time left').say).toMatch(/^Delete cancelled\. /);
    expect(cmd('yes').ok).toBe(false);
    cmd('delete everything');
    expect(cmd('next question').say).toMatch(/^Delete cancelled\. /);
    cmd('question 1');
    expect(s.engine().store.all()).toHaveLength(2);
    expect(s.handle('Scribe,next question').say).toMatch(/Two/); // the prefix needs no space after its comma
  });
});

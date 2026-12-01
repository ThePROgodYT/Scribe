// The words of a document, given again to the unchanged engine, in practice mode. The same words give the same document.

import { Engine, Result, SubjectModule } from '../../web/src/core/engine';
import type { AirNode, Op } from '../../web/src/core/air/types';
import { entryBody, isChoiceAnswer, isNo, isYes, normaliseCommand, parseUndo, stripPrefix } from '../../web/src/core/edit';
import { distinctReadings } from '../../web/src/core/reading';
import { mathsModule } from '../../web/src/demos/mathsModule';
import { physicsModule } from '../../web/src/demos/physicsModule';
import { codeModule } from '../../web/src/demos/codeModule';
import { musicModule } from '../../web/src/demos/musicModule';
import { writingModule } from '../../web/src/demos/writingModule';
import { docOf, planPolishOps, sentenceNo } from '../../web/src/demos/writing';
import { planPolish, safePolish, unsafeRewrite } from '../../web/src/demos/writingPolish';
import { SIMULATED_LABEL, unitsOf } from '../../web/src/demos/writingTypes';
import { keysOf } from './nodes';

export interface Word {
  seq: number;
  text: string;
  kind: 'dictation' | 'command' | 'answer';
  /** an undone command or answer stays in the record, and is not carried out */
  use: boolean;
  /** "object|KEY": what a command is given to. "answer|KEY": the question answered. "polish|accept|SID". "reading|ID|N" */
  about?: string | null;
  /** the Semantic Lock when the words were given */
  locked?: boolean | null;
}
export interface ReadingIn {
  id: string;
  key: string;
  candidates: unknown;
  model?: string | null;
}
export interface Input {
  subject: string;
  words: Word[];
  readings?: ReadingIn[];
  /** how many of the last words are only being tried */
  tail?: number;
}

export interface WordOut {
  seq: number;
  read_as: 'dictation' | 'command' | 'answer';
  state: 'read' | 'unread' | 'refused' | 'set-aside';
  say: string;
  code?: string;
  confirm?: boolean;
  changed?: boolean;
}
export type Aside = Omit<WordOut, 'seq' | 'read_as'>;

export const MODULES: Record<string, SubjectModule> = {
  mathematics: mathsModule,
  physics: physicsModule,
  'computer-science': codeModule,
  music: musicModule,
  humanities: writingModule,
};
/** Their objects are views of one thing, so a change of it shows in all of them. */
const ONE_THING = new Set(['physics', 'computer-science', 'music']);
export const FAILED = 'SCRIBE could not work through these words. They are kept exactly as given.';
const POLISH = /^(?:polish|proofread|tidy up|clean up)(?: (?:my|the|this) (?:answer|text|writing|essay|work)| it)?$/i;

export interface Held {
  sid: string;
  before: string;
  after: string;
  rejected: boolean;
}
export interface Run {
  engine: Engine;
  subject: string;
  words: WordOut[];
  held: Held[];
  /** the object of a command that still waits for a yes */
  target?: string;
}

class Restart extends Error {
  constructor(
    readonly seq: number,
    readonly out: Aside,
  ) {
    super();
  }
}

const refuse = (say: string, code = 'command_refused'): Result => ({ ok: false, say, politeness: 'assertive', kind: 'error', code });
const did = (say: string, change?: Result['change'], kind: Result['kind'] = 'command'): Result => ({ ok: true, say, politeness: 'polite', kind, change });

/** An input that breaks a rule, or the engine, is set aside and the document made again without it. */
export function replay(input: Input, aside: Map<number, Aside>): Run {
  for (;;) {
    try {
      return once(input, aside);
    } catch (e) {
      if (!(e instanceof Restart) || aside.has(e.seq)) throw e;
      aside.set(e.seq, e.out);
    }
  }
}

function once(input: Input, aside: Map<number, Aside>): Run {
  const engine = new Engine();
  const module = Object.prototype.hasOwnProperty.call(MODULES, input.subject) ? MODULES[input.subject] : undefined;
  if (module) engine.setSubject(module);
  const run: Run = { engine, subject: input.subject, words: [], held: [] };
  const { ledger } = engine.store;
  for (const w of input.words) {
    const off = aside.get(w.seq);
    if (off || !w.use || !module) {
      ledger.append(w.text, { kind: w.kind });
      const out: Aside =
        off ??
        (!w.use
          ? { state: 'set-aside', say: 'You undid this, so it is not carried out. Your words are kept.' }
          : w.kind === 'dictation'
            ? { state: 'unread', say: 'SCRIBE has no reader for this subject yet.', code: 'no_reader' }
            : { state: 'refused', say: 'SCRIBE has no reader for this subject yet, so nothing was carried out.', code: 'no_reader' });
      const { prefixed, body } = stripPrefix(w.text);
      const read_as = w.kind !== 'dictation' || !module ? w.kind : prefixed ? 'command' : !w.use && isChoiceAnswer(body) ? 'answer' : 'dictation';
      run.words.push({ seq: w.seq, read_as, ...out });
      continue;
    }
    const head = engine.store.headSeq();
    let r: Result;
    try {
      r = give(run, input, w);
    } catch (e) {
      if (e instanceof Restart) throw e;
      throw new Restart(w.seq, { state: w.kind === 'dictation' ? 'unread' : 'refused', say: FAILED, code: 'failed' });
    }
    if (ledger.all().length < w.seq) ledger.append(w.text, { kind: w.kind }); // a blank is refused before it is recorded
    const read_as = ledger.get(w.seq)!.kind;
    const changed = engine.store.headSeq() !== head;
    run.words.push({
      seq: w.seq,
      read_as,
      // a dictation without a letter or a digit says nothing, whatever an empty object was made of it
      state: read_as === 'dictation' ? (changed && /[\p{L}\p{N}]/u.test(w.text) ? 'read' : 'unread') : r.ok ? 'read' : 'refused',
      say: r.say.slice(0, 4000),
      ...(r.code ? { code: r.code } : {}),
      ...(r.kind === 'confirm' ? { confirm: true } : {}),
      changed,
    });
  }
  return run;
}

function give(run: Run, input: Input, w: Word): Result {
  const { engine } = run;
  const about = w.about ?? '';
  const [what, ...rest] = about.split('|');
  const body = stripPrefix(w.text).body;
  if (w.kind === 'answer') {
    const record = () => engine.store.ledger.append(w.text, { kind: 'answer' });
    if (what === 'reading') return useReading(run, input, rest[0], Number(rest[1]), record());
    if (what === 'answer') {
      const entry = record();
      const node = find(engine, rest.join('|'));
      if (!node) return refuse('That question is no longer there.', 'ambiguous_reference');
      if (!isChoiceAnswer(body)) return refuse('That is not one of the answers to this question.', 'ambiguous_reference');
      return engine.answer(node, entryBody(entry), entry.seq);
    }
    if (engine.pendingConfirm && (isYes(body) || isNo(body))) return guard(run, w, undefined, () => engine.handle(w.text));
    if (engine.pendingQuestionNode() && isChoiceAnswer(body)) return engine.handle(w.text);
    record(); // an answer that answers nothing is recorded, and is never taken for dictation
    return refuse('Nothing was waiting for this answer.', 'ambiguous_reference');
  }
  run.target = undefined;
  if (w.kind === 'command' && run.subject === 'humanities') {
    if (what === 'polish') return decidePolish(run, w, rest[0], rest[1]);
    if (w.locked && POLISH.test(normaliseCommand(body))) return holdPolish(run, w);
  }
  if (w.kind === 'command' && what === 'object') return guard(run, w, rest.join('|'), () => engine.handle(w.text, { asCommand: true }));
  if (w.kind === 'dictation' && w.locked && run.subject === 'humanities' && stripPrefix(w.text).prefixed && POLISH.test(normaliseCommand(body))) return holdPolish(run, { ...w, kind: 'command' });
  return engine.handle(w.text, { asCommand: w.kind === 'command' });
}

export function find(engine: Engine, key: string): AirNode | undefined {
  const nodes = engine.store.all();
  const keys = keysOf(nodes);
  return nodes.find((n) => keys.get(n.id) === key);
}

/** A command given to one object may change that object and what is derived from it, and nothing else. */
function guard(run: Run, w: Word, key: string | undefined, act: () => Result): Result {
  const { engine } = run;
  const { store } = engine;
  const mine = key ?? run.target;
  run.target = undefined;
  if (mine === undefined) return act();
  const before = store.all();
  const keys = keysOf(before);
  const node = find(engine, mine);
  const recorded = (out: Result) => {
    store.ledger.append(w.text, { kind: w.kind });
    return out;
  };
  if (!node) return recorded(refuse('That object is no longer in the document.', 'ambiguous_reference'));
  if (key !== undefined) {
    if (parseUndo(normaliseCommand(stripPrefix(w.text).body))) return recorded(refuse('Undo and redo are for the whole document, not for one object.'));
    store.lastTouched = node.id; // what "it" means
  }
  const name = engine.handleOf(node);
  const from = store.headSeq();
  const r = act();
  if (r.kind === 'confirm') run.target = mine;
  const all = new Map([...before, ...store.all()].map((n) => [n.id, n]));
  const top = (id: string): string => {
    let n = all.get(id);
    while (n?.parent && all.has(n.parent)) n = all.get(n.parent);
    return (n && keys.get(n.id)) || '(new)';
  };
  const authored = store.ops().slice(from).filter((o: Op) => o.kind !== 'set_attr' && o.actor !== 'system');
  const touched = [...new Set(authored.map((o) => top(o.target)))];
  const one = ONE_THING.has(run.subject);
  const outside = one ? touched.some((k) => k === '(new)' || (k.includes('.raw|') && k !== mine)) || (authored.some((o) => o.kind === 'delete') && authored.length > 1) : touched.some((k) => k !== mine);
  if (outside) throw new Restart(w.seq, { state: 'refused', say: `This would change more than ${name}, so nothing was changed. Give the command to the object it is about.`, code: 'more_than_one' });
  return r;
}

// --- the Semantic Lock: with it on, not even a change that keeps the meaning is made before the student accepts it

function holdPolish(run: Run, w: Word): Result {
  const { store } = run.engine;
  store.ledger.append(w.text, { kind: w.kind });
  const doc = docOf(store);
  if (!doc.blocks.length) return refuse('Dictate the answer first.');
  const safe = planPolish(doc, (t) => [safePolish(t)]).items.filter((i) => i.applied);
  run.held = run.held.filter((h) => !safe.some((i) => i.sid === h.sid));
  for (const i of safe) run.held.push({ sid: i.sid, before: i.applied!.before, after: i.applied!.text, rejected: false });
  const t3 = planPolishOps(store, (t) => [unsafeRewrite(t)]);
  const change = t3.specs.length ? store.apply(t3.specs, 'hold changes of meaning') : undefined;
  const n = safe.length + t3.held.length;
  return did(`${SIMULATED_LABEL}. The Semantic Lock is on, so nothing was changed. ${n} change${n === 1 ? ' is' : 's are'} held for your decision.`, change);
}

function decidePolish(run: Run, w: Word, decision: string, sid: string): Result {
  const { store } = run.engine;
  store.ledger.append(w.text, { kind: w.kind });
  const h = run.held.find((x) => x.sid === sid);
  if (!h || h.rejected) return refuse('That change is not waiting for a decision.', 'ambiguous_reference');
  if (decision === 'reject') {
    h.rejected = true;
    return did('Rejected. Your wording stays.');
  }
  const stale = 'That sentence was changed since, so the held change no longer fits it. Nothing was changed.';
  if (unitsOf(docOf(store)).find((x) => x.s.id === sid)?.s.text !== h.before) return refuse(stale, 'stale_base');
  const plan = planPolishOps(store, (t) => (t === h.before ? [h.after] : []));
  // a sentence with the same words elsewhere is not the one that was accepted
  if (plan.applied.length !== 1 || plan.applied[0].sid !== sid || plan.held.length) return refuse('That change could not be made in this sentence alone. Nothing was changed.');
  const change = store.apply(plan.specs, 'accept a held change (T2)');
  return did(`Accepted: ${sentenceNo(docOf(store), sid)} has the new wording (T2).`, change);
}

// --- an AI's reading that the student picked: the engine's own rules make it T4, by the AI proposal actor, unchecked

function useReading(run: Run, input: Input, id: string, n: number, answer: ReturnType<Engine['store']['ledger']['append']>): Result {
  const { engine } = run;
  const reader = MODULES[input.subject].reading;
  const r = input.readings?.find((x) => x.id === id);
  const node = r && find(engine, r.key);
  if (!reader || !r || !node || reader.words(node) === undefined) return refuse('The words this reading was about are no longer there.', 'stale_base');
  const { readings } = distinctReadings(r.candidates);
  if (!readings[n - 1]) return refuse('There is no such reading.', 'ambiguous_reference');
  const specs = reader.ops(node, readings[n - 1], { answer, index: n, of: readings.length, model: r.model ?? undefined }, engine.store);
  const change = engine.store.apply(specs, 'use an AI reading');
  return did('The AI reading was put in. It is marked as AI, and not checked.', change, 'answer');
}


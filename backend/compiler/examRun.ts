// An engine as an exam has it, and what is shown of it: no verdict, no check, no state of one.

import { Engine, SubjectModule } from '../../web/src/core/engine';
import type { StoreLock } from '../../web/src/core/air/lock';
import { mathsModule } from '../../web/src/demos/mathsModule';
import { physicsModule } from '../../web/src/demos/physicsModule';
import { codeModule } from '../../web/src/demos/codeModule';
import { musicModule } from '../../web/src/demos/musicModule';
import { writingModule } from '../../web/src/demos/writingModule';
import { result } from './objects';
import type { Run, WordOut } from './replay';

export interface Word {
  seq: number;
  text: string;
  kind: 'dictation' | 'command' | 'answer';
  layer: 'L1' | 'L2' | 'L3' | 'L4';
  source: string;
  /** false: it was kept, and the engine is not given it */
  worked: boolean;
}

export const EXAM_MODULES: Record<string, SubjectModule> = { maths: mathsModule, physics: physicsModule, music: musicModule, code: codeModule, writing: writingModule };
export const SUBJECT: Record<string, string> = { maths: 'mathematics', physics: 'physics', music: 'music', code: 'computer-science', writing: 'humanities' };

export function lockedEngine(module: SubjectModule, mode: 'scribe' | 'assessment', lock: StoreLock): Engine {
  const e = new Engine();
  e.setSubject(module);
  e.setMode(mode);
  e.lock(lock);
  return e;
}

export function shown(engine: Engine, subject: string, words: readonly { seq: number; text: string }[]) {
  const { store } = engine;
  const run: Run = { engine, subject, words: [] as WordOut[], held: [] };
  const input = { subject, words: words.map((w) => ({ seq: w.seq, text: w.text, kind: 'dictation' as const, use: true })) };
  const held = new Set(store.all().filter((n) => store.withheld(n.id)).map((n) => n.id));
  let objects: unknown[] | undefined;
  if (!held.size) {
    try {
      objects = result(input, run).objects.map((o) => ({
        key: o.key, kind: o.kind, title: o.title, description: o.description, payload: o.payload, spoken_names: o.spoken_names, source: o.source, transform: o.transform, actor: o.actor,
        // notation only: whether its words were read, and whether a question about them is open
        unread: o.checks.some((c) => c.checker.startsWith('parser@')), question: o.checks.find((c) => c.question && c.checker.startsWith('ambiguity'))?.question ?? null,
        speech: o.air.speech,
      }));
    } catch {
      objects = undefined;
    }
  }
  // what cannot be shown as an object is still read back, as the engine reads it
  objects ??= store.all().filter((n) => n.parent === null && !held.has(n.id)).map((n) => ({
    key: n.id, kind: 'paragraph', title: '', description: '', payload: { text: engine.describe(n, 'detailed', false) }, spoken_names: n.spoken_names, source: n.source.utterances,
    transform: n.source.transform, actor: 'student', unread: false, question: null, speech: {},
  }));
  const q = engine.pendingQuestionNode();
  return {
    objects,
    withheld: held.size,
    expects: engine.pendingConfirm ? { kind: 'confirm', say: engine.pendingConfirm.say } : q ? { kind: 'question', say: q.validation.checks.find((c) => c.question)?.question ?? '' } : null,
    can_undo: store.canUndo(),
    can_redo: store.canRedo(),
  };
}

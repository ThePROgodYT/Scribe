// Mode capability profiles (blueprint §10 capability matrix). In the prototype
// the client enforces them offline; the backend enforces the same table with a
// signed Ed25519 session policy on every exam call.

import { Mode, OpSpec, PolicyError, Transform } from './types';

export type Capability =
  | 'dictation'
  | 'notation'
  | 'polish' // T2
  | 'content_proposals' // T3/T4 as proposals
  | 'notation_checks'
  | 'consistency_feedback'
  | 'content_questions'
  | 'notation_questions'
  | 'oral_defence'
  | 'tutoring'
  | 'translation'
  | 'knowledge_graph'
  | 'read_questions'
  | 'timer'
  | 'algebra_rewrite' // machine algebra on the student's own expression ("take e^x common")
  | 'auto_submit';

const MATRIX: Record<Mode, Capability[]> = {
  practice: [
    'dictation', 'notation', 'polish', 'content_proposals', 'notation_checks', 'consistency_feedback',
    'content_questions', 'notation_questions', 'oral_defence', 'tutoring', 'translation',
    'knowledge_graph', 'read_questions', 'timer', 'algebra_rewrite',
  ],
  scribe: ['dictation', 'notation', 'notation_checks', 'notation_questions', 'read_questions', 'timer'],
  assessment: ['dictation', 'notation', 'notation_checks', 'notation_questions', 'read_questions', 'timer'],
};
// 'auto_submit' is in no mode: SCRIBE never submits automatically.

export function can(mode: Mode, cap: Capability): boolean {
  return MATRIX[mode].includes(cap);
}

export function requireCap(mode: Mode, cap: Capability, what: string): void {
  if (!can(mode, cap)) {
    throw new PolicyError('policy_forbidden', `${what} is not available in ${mode} mode.`);
  }
}

const EXAM_ALLOWED: Transform[] = ['T0', 'T1'];

/** The only attributes an exam-mode op may set; the result is then content-checked. */
export const EXAM_SETTABLE: readonly string[] = ['source', 'amber', 'spoken_names', 'lang'];

/**
 * Op validator. Runs on EVERY op, whatever produced it (student, rules or a
 * model). Exam modes reject T3/T4 outright, and content-bearing ops need
 * citations. This is the first gate only: the transform label and the citation
 * are the caller's claims, so the store then recomputes the resulting nodes from
 * the cited words (grounding.ts) before committing anything.
 */
export function validateOp(op: OpSpec, mode: Mode, groundedInLedger: (seq: number) => boolean): void {
  if (mode !== 'practice') {
    if (op.transform === 'T3' || op.transform === 'T4') {
      throw new PolicyError('policy_forbidden', `${op.transform} changes are never allowed in ${mode} mode.`);
    }
    if (!EXAM_ALLOWED.includes(op.transform)) {
      throw new PolicyError('policy_forbidden', `Language polish (T2) is off in ${mode} mode.`);
    }
    if (op.actor === 'ai_proposal') {
      throw new PolicyError('policy_forbidden', `AI proposals are not allowed in ${mode} mode.`);
    }
    if (op.kind === 'set_attr' && !EXAM_SETTABLE.includes(op.attr ?? '')) {
      throw new PolicyError('ungrounded', `"${op.attr}" cannot be set directly in ${mode} mode (grounding check).`);
    }
    if (op.kind === 'insert' && op.node) {
      const refs = op.node.source.utterances;
      if (!refs.length || !refs.every((r) => groundedInLedger(r.id))) {
        throw new PolicyError('ungrounded', 'Every output must map to the student’s own words (grounding check).');
      }
    }
  }
}

// Exam paper, states and clock (build-spec M9, blueprint §10).

import type { SessionEntry } from './log';

export type ExamMode = 'scribe' | 'assessment';
export type ExamState = 'draft' | 'questions_approved' | 'live' | 'paused' | 'time_up' | 'submitted' | 'signed_off';

/** Injected time. `mono` times the exam; `wall` only labels the records, so a clock change cannot add or remove time. */
export interface ExamClock {
  wall(): number; // ms since 1970
  mono(): number; // ms, never runs backwards
}

export const systemClock: ExamClock = {
  wall: () => Date.now(),
  mono: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
};

export interface Question {
  readonly id: string;
  readonly number: string; // as printed: "1", "2a"
  readonly text: string;
  readonly marks?: number;
  readonly module: string; // subject module id
}

export interface QuestionInput {
  id?: string;
  number?: string;
  text: string;
  marks?: number;
  module: string;
}

export interface PaperInput {
  title: string;
  examiningBody: string;
  mode: ExamMode;
  baseMinutes: number;
  compensatoryMinutes?: number; // left out: the default rule
  questions: QuestionInput[];
}

/** The paper exactly as it was started. Stored in the session log. */
export interface PaperRecord {
  title: string;
  examiningBody: string;
  mode: ExamMode;
  baseMinutes: number;
  compensatoryMinutes: number;
  compensatoryRule: string;
  questions: Question[];
}

export const COMPENSATORY_PER_HOUR = 20;

/** 20 minutes for each hour, in proportion, rounded up to a whole minute (in the candidate's favour). */
export const defaultCompensatory = (baseMinutes: number): number => Math.ceil((baseMinutes * COMPENSATORY_PER_HOUR) / 60 - 1e-9);

export function compensatoryRule(baseMinutes: number, override?: number): string {
  return override === undefined
    ? `${COMPENSATORY_PER_HOUR} minutes for every hour of the paper: ${baseMinutes} minutes gives ${defaultCompensatory(baseMinutes)} extra minutes (rounded up).`
    : `Set by the examiner: ${override} minutes. (The default rule of ${COMPENSATORY_PER_HOUR} minutes an hour would give ${defaultCompensatory(baseMinutes)}.)`;
}

export interface ExamEvent {
  type: 'time_warning' | 'time_up' | 'state' | 'log';
  /** what to announce; empty for events that are not announced */
  say: string;
  politeness: 'polite';
  state: ExamState;
  remainingMs: number;
  entry?: SessionEntry;
}

export interface Timing {
  baseMinutes: number;
  compensatoryMinutes: number;
  rule: string;
  extra: { minutes: number; reason: string; by: string }[];
  totalMs: number;
  usedMs: number;
  remainingMs: number;
  running: boolean;
}

export interface QuestionHeads {
  id: string;
  ledgerCount: number;
  ledgerHead: string;
  opCount: number;
  opHead: string;
}

export interface SignOffResult {
  ok: boolean;
  problems: string[];
  /** answer objects left out of the script because they do not map to the candidate's words, per question */
  withheld: { id: string; number: string; count: number }[];
}

/** "1 hour 12 minutes", "45 seconds". Never overstates. */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const unit = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return m ? `${unit(h, 'hour')} ${unit(m, 'minute')}` : unit(h, 'hour');
  if (m >= 2) return unit(m, 'minute');
  if (m === 1) return s % 60 ? `1 minute ${unit(s % 60, 'second')}` : '1 minute';
  return unit(s, 'second');
}

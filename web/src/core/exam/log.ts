// The exam session log: append-only, SHA-256 hash-chained, like the Layer A ledger.
// It holds what happened around the answers (approvals, timing, navigation,
// integrity events, refused words, submission, sign-off), never answer content.

import { canonical, clone, deepFreeze } from '../air/canonical';
import { sha256 } from '../air/sha256';
import { GENESIS } from '../air/ledger';

export type ExamActor = 'candidate' | 'examiner' | 'system';

export type SessionKind =
  | 'created' | 'paper_edited' | 'question_added' | 'question_edited' | 'question_removed' | 'question_approved' | 'all_approved'
  | 'start' | 'navigate' | 'command' | 'pause' | 'resume' | 'extra_time' | 'time_warning' | 'time_up'
  | 'focus_lost' | 'focus_regained' | 'offline' | 'online' | 'input_source_changed' | 'clock_drift'
  | 'early_attempt' | 'late_attempt' | 'refused'
  | 'submit_requested' | 'submit_cancelled' | 'submit' | 'sign_off' | 'sign_off_refused';

export interface SessionEntry {
  readonly seq: number;
  readonly ts: number; // wall clock, for people; it may jump
  readonly elapsed: number; // ms since the session was created, monotonic
  readonly actor: ExamActor;
  readonly by?: string; // the examiner's name, as entered (not authenticated)
  readonly kind: SessionKind;
  readonly data: Readonly<Record<string, unknown>>;
  readonly prevHash: string;
  readonly hash: string;
}

function entryHash(e: Omit<SessionEntry, 'hash'>): string {
  const { hash: _drop, ...rest } = e as SessionEntry;
  return sha256(canonical(rest)); // prevHash is one of the hashed fields
}

/** What is wrong with a session log (recomputed from the entries alone), or undefined. */
export function sessionLogFault(entries: readonly SessionEntry[], head?: string): string | undefined {
  let prev = GENESIS;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.seq !== i + 1) return `entry ${i + 1} is numbered ${e.seq}`;
    if (e.prevHash !== prev) return `entry ${i + 1} does not follow the entry before it`;
    if (entryHash(e) !== e.hash) return `entry ${i + 1} was altered`;
    prev = e.hash;
  }
  return head !== undefined && head !== prev ? 'it does not end at the recorded head' : undefined;
}

export class SessionLog {
  private entries: SessionEntry[] = [];
  private headHash = GENESIS;

  append(body: Omit<SessionEntry, 'seq' | 'prevHash' | 'hash'>): SessionEntry {
    const e = clone({ ...body, seq: this.entries.length + 1, prevHash: this.headHash });
    const entry = deepFreeze({ ...e, hash: entryHash(e) });
    this.entries.push(entry);
    this.headHash = entry.hash;
    return entry;
  }
  all(): readonly SessionEntry[] {
    return [...this.entries];
  }
  head(): string {
    return this.headHash;
  }
  verify(): boolean {
    return sessionLogFault(this.entries, this.headHash) === undefined;
  }
}

/** The read-only face the session exposes. */
export interface SessionLogView {
  all(): readonly SessionEntry[];
  head(): string;
  verify(): boolean;
}

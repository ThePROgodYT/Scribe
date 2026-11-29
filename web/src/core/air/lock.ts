// The exam lock (blueprint §10, build-spec M9). An exam session attaches one to
// each question's engine, store and ledger. Without one nothing here runs.
//
// Once attached it cannot be replaced or removed, and:
//  - mode, validators, grounding rules, the subject and reset are refused always;
//  - every state change (ledger append, apply, undo, redo) is refused while
//    `closed()` gives a reason, and refused words are handed to `late()`.
//
// This is client-side enforcement: it stops every path through the API. It cannot
// stop someone who edits the program in memory. That needs the signed backend.

import type { InputLayer } from './ledger';

export interface RefusedInput {
  text: string; // verbatim
  channel: 'dictation' | 'command' | 'answer';
  layer?: InputLayer;
  source?: string;
}

export interface StoreLock {
  /** Why input is closed right now, or undefined while it is open. */
  readonly closed: () => string | undefined;
  /** Words refused because input is closed. They must be kept, outside the answer. */
  readonly late: (input: RefusedInput) => void;
  /** An attempt to change something the lock forbids. */
  readonly refused: (what: string) => void;
}

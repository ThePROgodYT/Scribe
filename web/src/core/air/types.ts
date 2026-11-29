// AIR node envelope and op types (blueprint §6, build-spec "Non-negotiable principles").

export type Mode = 'practice' | 'scribe' | 'assessment';
export type Transform = 'T0' | 'T1' | 'T2' | 'T3' | 'T4';
export type Verdict = 'verified' | 'consistent' | 'unchecked' | 'conflict' | 'invalid';
export type Actor = 'student' | 'system' | 'ai_proposal' | 'examiner';
export type Status = 'proven' | 'proposed' | 'experimental';

export interface Check {
  checker: string; // e.g. "cas.derivative-equals-integrand@1"
  verdict: Verdict;
  detail: string;
  /** location(s) involved — for conflicts, both places */
  where?: string[];
  question?: string;
}

export interface SourceRef {
  id: number; // Layer A ledger seq
  span: [number, number];
}

export interface AirNode<P = unknown> {
  id: string;
  type: string; // "math.derivation.step", "diagram.fbd", …
  parent: string | null;
  order: string;
  role?: string;
  spoken_names: string[];
  payload: P;
  claims: string[];
  derived_from: string[];
  source: { utterances: SourceRef[]; transform: Transform };
  validation: { status: Verdict; checks: Check[] };
  confidence: { parse: number; alternatives?: unknown[] };
  version: number;
  amber?: boolean; // kept raw text that did not parse (never lose words)
  original?: P; // payload as first compiled — "restore original"
  aiTouched?: boolean;
  lang?: { source: string; render: string }; // blueprint §6 envelope: source language vs rendered language
}

export type OpKind = 'insert' | 'delete' | 'replace_subtree' | 'set_attr' | 'move';

export interface OpSpec {
  kind: OpKind;
  target: string; // node id
  node?: AirNode; // insert
  path?: string; // sub-node id within payload, for replace_subtree (read-back / provenance)
  attr?: string; // set_attr
  after?: unknown;
  transform: Transform;
  actor: Actor;
  label?: string;
}

export interface Op extends OpSpec {
  seq: number;
  group: number;
  before: unknown;
  inverse: OpSpec;
  ts: number;
  prevHash: string;
  hash: string;
}

export class PolicyError extends Error {
  constructor(public code: 'policy_forbidden' | 'ungrounded' | 'stale_base' | 'ambiguous_reference' | 'session_closed', message: string) {
    super(message);
  }
}

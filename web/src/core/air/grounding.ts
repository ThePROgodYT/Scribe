// Content grounding for exam modes (blueprint §10.4, build-spec M2): output must
// map to Layer A source spans or be a registered notation transform.
//
// A citation alone proves nothing, and neither does the caller's T0/T1 label.
// Each subject module therefore registers, per node type, a rule that RECOMPUTES
// the node from the ledger entries it cites. The store compares the result with
// the node itself. No rule for a type: refused (fail closed).
//
// What this does not prove (see README, "What grounding guarantees"):
//  - that the ledger holds what was really spoken: whoever can append to the
//    ledger is trusted (the client; the signed backend is not built yet);
//  - that "it" / "that" in a voice edit meant this node;
//  - anything about op labels, which are hashed audit metadata, not answer text.

import { canonical } from './canonical';
import type { LedgerEntry } from './ledger';
import type { AirNode, Mode, SourceRef } from './types';

export interface GroundingCtx {
  entry: (seq: number) => LedgerEntry | undefined;
  entries: () => readonly LedgerEntry[];
  nodes: () => AirNode[]; // the resulting document
  mode: Mode;
}

/** The node as recomputed from the student's words. Compared field by field. */
export interface Expected {
  payload: unknown;
  spoken_names: string[] | RegExp[]; // names are read aloud, so they are output too
  role?: string;
  confidence?: AirNode['confidence'];
  amber?: boolean;
  lang?: AirNode['lang'];
  utterances?: SourceRef[]; // exact sources, when the rule knows them
}

/** Returns the expected node, or a string saying why it cannot be reproduced. */
export type GroundingRule = (node: AirNode, ctx: GroundingCtx) => Expected | string;

const KEYS = new Set([
  'id', 'type', 'parent', 'order', 'role', 'spoken_names', 'payload', 'claims', 'derived_from', 'source',
  'validation', 'confidence', 'version', 'amber', 'original', 'aiTouched', 'lang',
]);
const ID = /^[a-z]_[a-z0-9]+$/;
const same = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);

/** Why this node is not grounded, or undefined when it is. */
export function groundingFault(node: AirNode, rules: ReadonlyMap<string, GroundingRule>, ctx: GroundingCtx): string | undefined {
  const refs = node.source?.utterances;
  if (!Array.isArray(refs) || !refs.length) return 'it cites no words';
  for (const r of refs) {
    const e = ctx.entry(r.id);
    if (!e) return `it cites Layer A #${r.id}, which does not exist`;
    const [a, b] = Array.isArray(r.span) ? r.span : [NaN, NaN];
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b <= a || b > e.text.length) return `it cites a span outside Layer A #${r.id}`;
  }
  if (Object.keys(node.source).some((k) => k !== 'utterances' && k !== 'transform')) return 'its source record has unknown fields';
  if (node.source.transform !== 'T0' && node.source.transform !== 'T1') return `its source is classed ${node.source.transform}`;
  if (node.aiTouched) return 'it is AI-touched';
  const extra = Object.keys(node).find((k) => !KEYS.has(k));
  if (extra) return `it has an unknown field "${extra}"`;
  if (!ID.test(node.id) || (node.parent !== null && !ID.test(node.parent)) || !/^a\d+$/.test(node.order)) return 'its id, parent or order is malformed';
  if (!Array.isArray(node.claims) || node.claims.length) return 'it carries claims outside its payload';
  if (!node.derived_from.every((d) => ID.test(d))) return 'its derived_from edges are malformed';

  const rule = rules.get(node.type);
  if (!rule) return `no grounding rule is registered for "${node.type}"`;
  let want: Expected | string;
  try {
    want = rule(node, ctx);
  } catch (e) {
    return `its words could not be recompiled (${(e as Error).message})`;
  }
  if (typeof want === 'string') return want;
  if (!same(node.payload, want.payload)) return 'its content is not what the cited words compile to';
  const names = want.spoken_names;
  const namesOk =
    names.length && names[0] instanceof RegExp
      ? node.spoken_names.length > 0 && node.spoken_names.every((n) => (names as RegExp[]).some((re) => re.test(n)))
      : same(node.spoken_names, names);
  if (!namesOk) return 'its spoken names are not registered names';
  if (!same(node.role, want.role)) return 'its role is not the registered role';
  if (!same(node.confidence, want.confidence ?? { parse: 1 })) return 'its confidence record was not produced by the parser';
  if (!!node.amber !== !!want.amber) return 'its amber flag does not match';
  if (!same(node.lang, want.lang)) return 'its language record does not match';
  if (want.utterances && !same(refs, want.utterances)) return 'its sources are not the words it was compiled from';
  return undefined;
}

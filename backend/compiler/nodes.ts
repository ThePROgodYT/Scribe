// Names for AIR nodes that stay the same however often the words are replayed (the engine's own ids do not), and the form in
// which nodes leave the worker. The golden file and the worker use the same form, so that they can be compared.

import type { AirNode, Check } from '../../web/src/core/air/types';
import type { AirStore } from '../../web/src/core/air/store';

/** One document has one of each of these. */
const SINGLE = /^(?:text\.prose|physics\.|diagram\.fbd|data\.|music\.(?:piece|grid|staff)|code\.(?:algorithm|pseudocode|python|flowchart)|writing\.cutplan)/;

function baseKey(n: AirNode): string {
  const p = n.payload as { key?: string; n?: number };
  if (SINGLE.test(n.type)) return n.type;
  if (n.type.startsWith('writing.')) return `${n.type}|${n.type === 'writing.proposal' ? p.n : p.key}`;
  const first = n.source.utterances[0];
  return `${n.type}|${first ? `${first.id}:${first.span[0]}` : ''}`;
}

/** engine id -> key */
export function keysOf(nodes: AirNode[]): Map<string, string> {
  const out = new Map<string, string>();
  const seen = new Map<string, number>();
  for (const n of nodes) {
    const b = baseKey(n);
    const k = (seen.get(b) ?? 0) + 1;
    seen.set(b, k);
    out.set(n.id, k === 1 ? b : `${b}#${k}`);
  }
  return out;
}

export interface Where {
  key?: string;
  part?: string;
  text?: string;
}
export interface OutCheck {
  checker: string;
  verdict: string;
  detail: string;
  question?: string;
  where?: Where[];
}
export interface OutNode {
  key: string;
  type: string;
  parent: string | null;
  role?: string;
  spoken_names: string[];
  payload: unknown;
  claims: string[];
  derived_from: string[];
  source: AirNode['source'];
  validation: { status: string; checks: OutCheck[] };
  amber?: boolean;
  aiTouched?: boolean;
  lang?: AirNode['lang'];
  confidence: AirNode['confidence'];
}

function where(w: string, keys: Map<string, string>): Where {
  const at = w.indexOf('/');
  const key = keys.get(at < 0 ? w : w.slice(0, at));
  return key ? { key, ...(at < 0 ? {} : { part: w.slice(at + 1) }) } : { text: w };
}

export const outCheck = (c: Check, keys: Map<string, string>): OutCheck => ({
  checker: c.checker,
  verdict: c.verdict,
  detail: c.detail,
  ...(c.question ? { question: c.question } : {}),
  ...(c.where ? { where: c.where.map((w) => where(w, keys)) } : {}),
});

export function outNodes(store: AirStore): OutNode[] {
  const nodes = store.all();
  const keys = keysOf(nodes);
  const ref = (id: string) => keys.get(id) ?? '(gone)';
  return nodes.map(
    (n) =>
      JSON.parse(
        JSON.stringify({
          key: ref(n.id),
          type: n.type,
          parent: n.parent === null ? null : ref(n.parent),
          role: n.role,
          spoken_names: n.spoken_names,
          payload: n.payload,
          claims: n.claims,
          derived_from: n.derived_from.map(ref),
          source: n.source,
          validation: { status: n.validation.status, checks: n.validation.checks.map((c) => outCheck(c, keys)) },
          amber: n.amber || undefined,
          aiTouched: n.aiTouched || undefined,
          lang: n.lang,
          confidence: n.confidence,
        }),
      ) as OutNode,
  );
}

// What the student's document shows of the engine's nodes: one object for each top-level node, of the kinds /api/v1 has.
// This is a presentation of what the engine made. Nothing is computed, checked or corrected here.

import type { Engine } from '../../web/src/core/engine';
import type { AirNode, Check } from '../../web/src/core/air/types';
import { evaluate } from '../../web/src/core/math/cas';
import { MathNode, freeSymbols } from '../../web/src/core/math/ast';
import { speak, toLatex, toPlain } from '../../web/src/core/math/print';
import { FbdScene, ForceClaim, describeFbd } from '../../web/src/core/physics/fbd';
import type { MathPayload } from '../../web/src/demos/maths';
import { EquationsPayload, ForcesPayload, GraphPayload, ProsePayload, TYPES as PT, TablePayload } from '../../web/src/demos/physics';
import { graphText } from '../../web/src/demos/physicsModule';
import type { OralPayload } from '../../web/src/demos/oral';
import { GridPayload, PiecePayload, StaffPayload, RAGAS, TALAS, TYPES as MT, describeGrid, describeStaff, swaraLabel } from '../../web/src/demos/music';
import { AlgorithmPayload, FlowPayload, TextPayload, TYPES as CT } from '../../web/src/demos/codeTypes';
import { allStmts, describeScene } from '../../web/src/demos/codeRender';
import { docOf } from '../../web/src/demos/writing';
import { Block, CutPlanPayload, ProposalPayload, SIMULATED_LABEL, TYPES as WT, countWords, unitsOf } from '../../web/src/demos/writingTypes';
import { cutNotes } from '../../web/src/demos/writingCut';
import { OutCheck, keysOf, outCheck, outNodes } from './nodes';
import type { Input, Run } from './replay';

export interface OutObject {
  key: string;
  kind: string;
  title: string;
  description: string;
  payload: Record<string, unknown>;
  spoken_names: string[];
  source: { id: number; span: [number, number] }[];
  transform: string;
  actor: string;
  state: string;
  verdict: string;
  checks: OutCheck[];
  air: Record<string, unknown>;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const line = (s: string) => s.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim();
/** Cut between characters, and shown as cut. The whole text is in the object's speech. */
function cut(s: string, n: number): string {
  if (s.length <= n) return s;
  const end = /[\uD800-\uDBFF]/.test(s[n - 2]) ? n - 2 : n - 1;
  return `${s.slice(0, end)}…`;
}

type Shown = Pick<OutObject, 'kind' | 'payload'> & { title?: string; description?: string };
const paragraph = (text: string): Shown => ({ kind: 'paragraph', payload: { text } });
const list = (items: string[], ordered: boolean, more: Partial<Shown> = {}): Shown =>
  items.length <= 200 && items.every((i) => i.length <= 2000) ? { kind: 'list', payload: { ordered, items }, ...more } : { ...paragraph(items.join('\n')), ...more };
const equation = (latex: string, plain: string, variables?: unknown[]): Shown =>
  latex.length <= 5000 ? { kind: 'equation', payload: { latex, ...(variables?.length ? { variables } : {}) } } : paragraph(plain);
const diagram = (labels: string[], description: string): Shown => ({ kind: 'diagram', payload: { labels: labels.slice(0, 100).map((x) => cut(line(x), 300)) }, description });
const tiny = (x: number) => (Math.abs(x) < 1e-12 ? 0 : x);

function mathsShown(p: MathPayload): Shown {
  switch (p.kind) {
    case 'raw':
      return paragraph(p.text);
    case 'problem':
    case 'equation':
      return equation(toLatex(p.expr), toPlain(p.expr));
    case 'step':
      return p.lhs ? equation(`${toLatex(p.lhs)} = ${toLatex(p.rhs)}`, `${toPlain(p.lhs)} = ${toPlain(p.rhs)}`) : equation(`= ${toLatex(p.rhs)}`, `= ${toPlain(p.rhs)}`);
    case 'parts': {
      const du = p.du && (p.du.k === 'num' && p.du.v === 1 ? '' : toLatex(p.du));
      return equation(
        `u = ${toLatex(p.u)}, \\quad dv = ${toLatex(p.dv)}\\,dx${p.du && p.v ? ` \\quad\\quad du = ${du}\\,dx, \\quad v = ${toLatex(p.v)}` : ''}`,
        `u = ${toPlain(p.u)}, dv = ${toPlain(p.dv)} dx${p.du && p.v ? `, du = ${toPlain(p.du)} dx, v = ${toPlain(p.v)}` : ''}`,
      );
    }
  }
}

function show(n: AirNode, all: AirNode[], words: Input['words']): Shown {
  const p = n.payload as { kind: string; text: string; pending?: unknown };
  // an open question: the student's own words, and no reading shown as if it had been chosen
  if (p.pending) return paragraph(n.source.utterances.map((r) => words.find((w) => w.seq === r.id)!.text.slice(...r.span)).join(' '));
  const of = (type: string) => all.find((x) => x.type === type)?.payload;
  switch (n.type) {
    case PT.prose:
      return list((n.payload as ProsePayload).sentences.map((s) => (s.src && s.src !== s.text ? `${s.text} (${s.src})` : s.text)), true);
    case PT.equations: {
      const lines = (n.payload as EquationsPayload).lines.map((l) => l.expr);
      const rows = ((of(PT.table) as TablePayload | undefined)?.rows ?? []).slice(0, 50);
      const short = (s: string) => cut(line(s), 300);
      if (!lines.length) return paragraph('');
      return equation(
        lines.length === 1 ? toLatex(lines[0]) : `\\begin{aligned} ${lines.map((e) => (e.k === 'eq' ? `${toLatex(e.lhs)} &= ${toLatex(e.rhs)}` : toLatex(e))).join(' \\\\ ')} \\end{aligned}`,
        lines.map(toPlain).join('\n'),
        rows.map((r) => ({ symbol: short(r.sym), meaning: short(r.meaning), unit: short(r.unit) })),
      );
    }
    case PT.fbd: {
      const scene = n.payload as FbdScene;
      return diagram(scene.arrows.map((a) => a.label), describeFbd(scene, ((of(PT.forces) as ForcesPayload | undefined)?.forces ?? []) as ForceClaim[]));
    }
    case PT.graph: {
      const g = n.payload as GraphPayload;
      return { kind: 'graph', payload: { x_label: 't (s)', y_label: 'v (m/s)', points: g.points.slice(0, 1000).map((q) => ({ x: tiny(q.t), y: tiny(q.v) })) }, description: graphText(g) };
    }
    case PT.table:
      return list((n.payload as TablePayload).rows.map((r) => `${r.sym}: ${r.meaning}; unit ${r.unit}; dimension ${r.dim}${r.value ? `; value ${r.value}` : ''}; from ${r.source}`), false);
    case PT.oral: {
      const o = n.payload as OralPayload;
      return paragraph([`Oral defence (Experimental): ${o.question}`, ...(o.answer ? [o.answer] : [])].join('\n'));
    }
    case MT.piece: {
      const m = n.payload as PiecePayload;
      return { kind: 'music', payload: { notation: 'sargam', text: m.events.map(swaraLabel).join(' ') }, title: m.title, description: `Raga: ${RAGAS[m.raga]?.name ?? m.raga}. Tala: ${TALAS[m.tala]?.name ?? m.tala}.` };
    }
    case MT.grid:
      return { kind: 'music', payload: { notation: 'swara grid', text: describeGrid(n.payload as GridPayload, 'detailed') } };
    case MT.staff:
      return { kind: 'music', payload: { notation: 'western staff', text: describeStaff(n.payload as StaffPayload, 'detailed') } };
    case CT.algorithm: {
      const a = n.payload as AlgorithmPayload;
      const said = [a.headerWords, ...allStmts(a.body).map((s) => (s.k === 'raw' ? s.text : s.words)), ...a.tests.map((t) => t.words)];
      return list(said.filter((x) => x.trim()), true, { title: cap(a.title) });
    }
    case CT.pseudocode:
      return { kind: 'code', payload: { language: 'pseudocode', code: (n.payload as TextPayload).lines.map((l) => l.text).join('\n') } };
    case CT.python:
      return { kind: 'code', payload: { language: 'python', code: (n.payload as TextPayload).lines.map((l) => l.text).join('\n') } };
    case CT.flowchart: {
      const { scene } = n.payload as FlowPayload;
      return diagram(scene.nodes.map((x) => x.text), describeScene(scene, 'detailed'));
    }
  }
  if (n.type.startsWith('writing.')) {
    const b = n.payload as Block;
    if (b.kind === 'heading') return b.s.text.length <= 300 ? { kind: 'heading', payload: { text: b.s.text, level: 2 } } : paragraph(b.s.text);
    if (b.kind === 'paragraph') return paragraph(b.sentences.map((s) => s.text).join(' '));
    const items = b.items.map((i) => i.text);
    const lead = line(b.lead.text);
    return lead.length <= 200 ? list(items, true, { title: lead }) : paragraph([b.lead.text, ...items].join('\n'));
  }
  if (p.kind === 'raw') return paragraph(p.text);
  return mathsShown(n.payload as MathPayload);
}

/** What docs/m12-plan.md maps the verdicts to. A conflict is never softened by a question; unread words and open questions need a look. */
export function stateOf(status: string, checks: Pick<Check, 'checker' | 'question' | 'verdict'>[], amber?: boolean): string {
  if (status === 'conflict' || status === 'invalid') return 'inconsistent';
  if (amber || checks.some((c) => c.question || c.checker.startsWith('dag.') || (c.checker === 'parser@1' && c.verdict === 'unchecked'))) return 'needs-review';
  return status === 'verified' || status === 'consistent' ? 'consistent' : 'not-validated';
}

/** An object that cannot be shown. The words it came from are set aside as unread. */
export class Fault extends Error {
  constructor(readonly from: number[]) {
    super();
  }
}
function finite(x: unknown): boolean {
  if (typeof x === 'number') return Number.isFinite(x);
  return !x || typeof x !== 'object' || Object.values(x).every(finite);
}

/** Held changes and the cut plan are decisions to make, not part of the answer. */
const isObject = (n: AirNode) => n.parent === null && n.type !== WT.proposal && n.type !== WT.cutplan;
const LEVELS = ['brief', 'detailed', 'structural'] as const;

export function result(input: Input, run: Run) {
  const { engine } = run;
  const { store } = engine;
  const nodes = store.all();
  const keys = keysOf(nodes);
  const out = new Map(outNodes(store).map((n) => [n.key, n]));
  const makers = new Map<string, string>();
  for (const o of store.ops()) if (o.kind === 'insert') makers.set(o.target, o.actor);
  const top = (id: string): string => {
    let n = store.get(id);
    while (n?.parent) n = store.get(n.parent);
    return n ? keys.get(n.id)! : '(gone)';
  };
  // every object above this one in the derivation: if one of them changes by hand, a verdict here is about something else
  const above = (n: AirNode): string[] => {
    const seen = new Set<string>();
    const queue = [n, ...nodes.filter((c) => c.parent === n.id)].flatMap((x) => x.derived_from);
    while (queue.length) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id);
      queue.push(...(store.get(id)?.derived_from ?? []));
    }
    return [...new Set([...seen].map(top).filter((k) => k !== keys.get(n.id)))];
  };
  const shown = nodes.filter(isObject);
  const objects = shown.map((n): OutObject => {
    try {
      if (!finite(n.payload)) throw new Error('not a number that can be stored');
      return object(n);
    } catch {
      throw new Fault(n.source.utterances.map((r) => r.id));
    }
  });
  function object(n: AirNode): OutObject {
    const key = keys.get(n.id)!;
    const s = show(n, nodes, input.words);
    const ai = !!n.aiTouched;
    const unchecked = ai && (n.validation.status === 'verified' || n.source.transform === 'T4'); // nothing an AI wrote is ever Verified
    const verdict = unchecked ? 'unchecked' : n.validation.status;
    const { source: _s, spoken_names: _n, validation, ...rest } = out.get(key)!;
    return {
      key,
      kind: s.kind,
      title: cut(line(s.title ?? cap(n.spoken_names[0] ?? '')), 200),
      description: cut(s.description ?? '', 2000),
      payload: s.payload,
      spoken_names: n.spoken_names.slice(0, 10).map((x) => cut(line(x), 100)),
      source: n.source.utterances,
      transform: n.source.transform,
      actor: ai ? 'ai_proposal' : makers.get(n.id) === 'system' ? 'system' : 'student',
      state: stateOf(verdict, n.validation.checks, n.amber),
      verdict,
      checks: validation.checks,
      air: {
        key,
        depends: above(n),
        names: n.spoken_names.slice(0, 10).map((x) => cut(line(x), 100)),
        speech: Object.fromEntries(LEVELS.map((l) => [l, engine.describe(n, l, false)]).filter(([, t]) => t.length <= 8000)),
        node: { ...rest, validation: { status: validation.status } },
        children: nodes.filter((c) => c.parent === n.id).map((c) => out.get(keys.get(c.id)!)!),
      },
    };
  }

  // words that no object came of: kept as they are, as an object of their own, and never as anything else
  const unread = run.words
    .filter((w) => w.read_as === 'dictation' && w.state === 'unread')
    .map((w): OutObject => {
      const { text } = input.words.find((x) => x.seq === w.seq)!;
      const key = `unread|${w.seq}`;
      return {
        key,
        kind: 'paragraph',
        title: 'Unread words',
        description: '',
        payload: { text },
        spoken_names: ['the unread text'],
        source: [{ id: w.seq, span: [0, text.length] }],
        transform: 'T0',
        actor: 'student',
        state: 'needs-review',
        verdict: 'unchecked',
        checks: [{ checker: 'parser@1', verdict: 'unchecked', detail: cut(`Kept exactly as given, and not read. ${w.say}`, 2000) }],
        air: { key, depends: [], names: ['the unread text'], speech: {}, node: { key, type: 'text.unread' }, children: [] },
      };
    });

  const extra = nodes.filter((n) => n.parent === null && !isObject(n)).map((n) => out.get(keys.get(n.id)!)!);
  return { words: run.words, objects: [...objects, ...unread], extra, questions: questions(engine, keys, top), changes: run.subject === 'humanities' ? changes(run, keys) : [] };
}

// --- questions

/** Where two readings give different numbers: shown, so that the student sees why the choice matters. */
function differ(asts: MathNode[]): string | undefined {
  const names = [...new Set(asts.flatMap((a) => [...freeSymbols(a)]))].filter((s) => s !== 'e' && s !== 'pi').sort();
  for (const start of [2, 3, 5, 7]) {
    const env: Record<string, number> = Object.fromEntries(names.map((s, i) => [s, start + i]));
    try {
      const v = asts.map((a) => evaluate(a.k === 'eq' ? a.rhs : a, { ...env, e: Math.E, pi: Math.PI }));
      if (!v.every(Number.isFinite) || v.every((x) => Math.abs(x - v[0]) < 1e-9 * Math.max(1, Math.abs(v[0])))) continue;
      return `${names.length ? `With ${names.map((s) => `${s} = ${env[s]}`).join(', ')}, t` : 'T'}hey come to ${v.map((x) => String(+x.toPrecision(6))).join(' and ')}.`;
    } catch {
      /* not a value there */
    }
  }
  return undefined;
}

function questions(engine: Engine, keys: Map<string, string>, top: (id: string) => string) {
  const out: unknown[] = [];
  for (const n of engine.store.all().filter((x) => x.type !== WT.proposal && x.type !== WT.cutplan)) {
    for (const c of n.validation.checks) {
      if (!c.question) continue;
      const pending = (n.payload as { pending?: { readings: { ast: MathNode; label: string }[] } }).pending;
      if (c.checker.startsWith('ambiguity') && pending) {
        out.push({
          key: top(n.id),
          kind: 'reading',
          text: c.question,
          why: differ(pending.readings.map((r) => r.ast)) ?? 'They are different expressions.',
          readings: pending.readings.map((r, i) => ({ number: i + 1, label: r.label, latex: cut(toLatex(r.ast), 5000), speech: cut(speak(r.ast, 'detailed'), 2000) })),
        });
      } else out.push({ key: top(n.id), kind: 'conflict', text: c.question, why: c.detail, readings: [], where: outCheck(c, keys).where ?? [] });
    }
  }
  return out;
}

// --- changes of wording (writing): what was held, applied or decided

function changes(run: Run, keys: Map<string, string>) {
  const { store } = run.engine;
  const doc = docOf(store);
  const units = unitsOf(doc);
  const unit = (sid: string) => units.find((x) => x.s.id === sid);
  const text = (sid: string) => unit(sid)?.s.text;
  const at = (sid: string): { key?: string; name: string } => {
    const u = unit(sid);
    if (!u) return { name: 'a sentence that is gone' };
    const node = store.all().find((n) => n.type.startsWith('writing.') && (n.payload as Block).key === doc.blocks[u.block].key);
    return { key: node && keys.get(node.id), name: u.kind === 'item' ? `list item ${u.n}` : `${u.kind} ${u.n}` };
  };
  const out: unknown[] = [];
  for (const h of run.held) {
    const now = text(h.sid);
    if (now === h.after && unit(h.sid)?.s.ai === 'polish') continue; // listed below, as applied
    const status = h.rejected ? 'rejected' : now === h.before ? 'held' : 'stale';
    const say = (d: string) => ({ text: `${d} the polish of ${at(h.sid).name}`, about: `polish|${d}|${h.sid}` });
    out.push({
      id: `polish-${h.sid}`, ...at(h.sid), class: 'T2', status, before: h.before, after: h.after, by: SIMULATED_LABEL,
      reasons: ['An edit from a closed list of meaning-preserving changes, held because the Semantic Lock was on.'],
      decide: status === 'held' ? { accept: say('accept'), reject: say('reject') } : {},
    });
  }
  for (const n of store.all()) {
    if (n.type === WT.proposal) {
      const p = n.payload as ProposalPayload;
      if (p.status === 'approved') continue; // listed below, as accepted
      const status = p.status === 'held' && text(p.sid) !== p.before ? 'stale' : p.status;
      const decide = { accept: { text: `approve change ${p.n}`, about: null }, reject: { text: `reject change ${p.n}`, about: null } };
      out.push({ id: `change-${p.n}`, ...at(p.sid), class: 'T3', status, before: p.before, after: p.after, by: p.by, reasons: p.reason, decide: status === 'held' ? decide : {} });
    }
    if (n.type === WT.cutplan) {
      const p = n.payload as CutPlanPayload;
      const notes = cutNotes(doc, p.cuts);
      const size = `${countWords(doc)} words now; the limit is ${p.limit}.`;
      for (const c of p.cuts) {
        const status = c.status === 'proposed' ? 'held' : c.status === 'approved' ? 'accepted' : 'rejected';
        const decide = { accept: { text: `approve cut ${c.n}`, about: null }, reject: { text: `keep cut ${c.n}`, about: null } };
        out.push({ id: `cut-${c.n}`, ...at(c.sid), class: 'T3', status, before: c.text, after: '', by: p.rule, reasons: [...(notes.bySid[c.sid] ?? []), size], decide: status === 'held' ? decide : {} });
      }
    }
  }
  for (const u of units) {
    if (!u.s.ai) continue;
    const polish = u.s.ai === 'polish';
    out.push({
      id: `applied-${u.s.id}`, ...at(u.s.id), class: polish ? 'T2' : 'T3', status: polish ? 'applied' : 'accepted', before: u.s.aiBase ?? u.s.original, after: u.s.text, by: SIMULATED_LABEL, reasons: [],
      decide: { restore: { text: `restore the original of ${at(u.s.id).name}`, about: null } },
    });
  }
  return out;
}

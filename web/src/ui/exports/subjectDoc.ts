// Node -> DocBlock mapping, per subject. Works on any list of nodes (a live store, or the answer nodes of an
// exam bundle). It exports the ANSWER only: no verdicts, no checks, no held changes, no diffs, no cut plan, no
// tests, no oral defence. Words the parser could not read (amber) are included verbatim.

import type { AirNode } from '../../core/air/types';
import type { DocBlock, ExportDoc, Inline } from '../../core/doc';
import { speak, toLatex } from '../../core/math/print';
import type { MathNode } from '../../core/math/ast';
import { FbdScene, ForceClaim, describeFbd } from '../../core/physics/fbd';
import { describeScene } from '../../demos/codeRender';
import type { AlgorithmPayload, FlowPayload, TextPayload } from '../../demos/codeTypes';
import { TYPES as CT } from '../../demos/codeTypes';
import type { MathPayload } from '../../demos/maths';
import { GridPayload, PiecePayload, StaffPayload, RAGAS, TALAS, describeStaff } from '../../demos/music';
import { EquationsPayload, ForcesPayload, GraphPayload, ProsePayload, TYPES as PT, TablePayload } from '../../demos/physics';
import { graphText } from '../../demos/physicsModule';
import type { Block } from '../../demos/writingTypes';
import { flowSvg, physicsSvg, staffSvg } from './figures';

/** What the mapping needs of a node: the live store's nodes and a bundle's answer nodes both have it. */
export type NodeLike = Pick<AirNode, 'id' | 'type' | 'payload'> & Partial<Pick<AirNode, 'spoken_names' | 'amber' | 'parent'>>;

const t = (s: string): Inline => ({ t: 'text', s });
const strong = (s: string): Inline => ({ t: 'strong', s });
const em = (s: string): Inline => ({ t: 'em', s });
const para = (...inlines: Inline[]): DocBlock => ({ k: 'para', inlines });
const heading = (s: string, level: 1 | 2 | 3 = 2): DocBlock => ({ k: 'heading', level, inlines: [t(s)] });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const label = (n: NodeLike) => cap(n.spoken_names?.[0] ?? n.type);

/** Words that were kept exactly as typed because they could not be read. Never altered. */
function raw(text: string): DocBlock[] {
  return [para(strong('Kept as typed (not understood by SCRIBE): '), t(text))];
}

const isRaw = (p: unknown): p is { kind: 'raw'; text: string } => (p as { kind?: string })?.kind === 'raw' && typeof (p as { text?: unknown }).text === 'string';

// ------------------------------------------------------------------ maths
function mathLatex(p: MathPayload): string | undefined {
  switch (p.kind) {
    case 'problem': return toLatex(p.expr);
    case 'parts': {
      const a = `u = ${toLatex(p.u)}, \\quad dv = ${toLatex(p.dv)}\\,dx`;
      const b = p.du && p.v ? ` \\quad\\quad du = ${p.du.k === 'num' && p.du.v === 1 ? '' : toLatex(p.du)}\\,dx, \\quad v = ${toLatex(p.v)}` : '';
      return a + b;
    }
    case 'step': return p.lhs ? `${toLatex(p.lhs)} = ${toLatex(p.rhs)}` : `= ${toLatex(p.rhs)}`;
    case 'equation': return toLatex(p.expr);
    default: return undefined;
  }
}

function mathsBlocks(n: NodeLike): DocBlock[] {
  const p = n.payload as MathPayload;
  if (p.kind === 'raw') return raw(p.text);
  const tex = mathLatex(p);
  if (!tex) return [];
  const out: DocBlock[] = [para(strong(label(n)))];
  out.push({ k: 'math', tex, alt: p.kind === 'step' ? speak(p.rhs) : p.kind === 'problem' || p.kind === 'equation' ? speak(p.expr) : undefined });
  if (p.kind === 'equation' && p.pending) out.push(para(em('A question about how to read this line was not answered.')));
  if (p.kind === 'equation' && p.ai) out.push(para(em(`An AI reading by ${p.ai.by}, picked by the student. The student's own words: ${p.ai.words}`)));
  return out;
}

// ------------------------------------------------------------------ physics
function proseBlocks(p: ProsePayload): DocBlock[] {
  const items: Inline[][] = p.sentences.map((s) => {
    const row: Inline[] = [];
    if (s.unread) row.push(strong('Kept as typed: '));
    row.push(t(s.text));
    if (s.src && s.src !== s.text) row.push(em(` (the student's own words: ${s.src})`));
    return row;
  });
  return items.length ? [heading('Explanation'), { k: 'list', ordered: true, items }] : [];
}

function physicsBlocks(n: NodeLike, all: NodeLike[]): DocBlock[] {
  const p = n.payload as { kind: string };
  switch (n.type) {
    case PT.prose: return proseBlocks(n.payload as ProsePayload);
    case PT.equations: {
      const eq = n.payload as EquationsPayload;
      return [heading('Equations'), ...eq.lines.map((l): DocBlock => ({ k: 'math', tex: toLatex(l.expr as MathNode), alt: speak(l.expr as MathNode) }))];
    }
    case PT.fbd: {
      const scene = n.payload as FbdScene;
      const forces = (all.find((x) => x.type === PT.forces)?.payload as ForcesPayload | undefined)?.forces ?? [];
      const description = describeFbd(scene, forces as ForceClaim[]);
      const svg = physicsSvg(n as AirNode, description);
      return [heading('Free-body diagram'), ...(svg ? [{ k: 'image', svg, alt: description } as DocBlock] : []), para(em('Description of the figure: '), t(description))];
    }
    case PT.graph: {
      const g = n.payload as GraphPayload;
      if (!g.plotted) return [];
      const description = graphText(g);
      const svg = physicsSvg(n as AirNode, description);
      return [heading('v-t graph'), ...(svg ? [{ k: 'image', svg, alt: description } as DocBlock] : []), para(em('Description of the figure: '), t(description))];
    }
    case PT.table: {
      const tb = n.payload as TablePayload;
      return [
        heading('Variables and units'),
        {
          k: 'table',
          header: ['Symbol', 'Meaning', 'SI unit', 'Dimension', 'Value', 'From'].map((h) => [t(h)]),
          rows: tb.rows.map((r) => [r.sym, r.meaning, r.unit, r.dim, r.value ?? '', r.source].map((c) => [t(c)])),
        },
      ];
    }
  }
  void p;
  return [];
}

// ------------------------------------------------------------------ music
function musicBlocks(n: NodeLike, all: NodeLike[]): DocBlock[] {
  const p = n.payload as { kind: string };
  if (isRaw(p)) return raw(p.text);
  if (p.kind === 'piece') {
    const piece = n.payload as PiecePayload;
    const raga = RAGAS[piece.raga]?.name ?? piece.raga;
    const tala = TALAS[piece.tala];
    return [heading(piece.title || 'Piece'), para(t(`Raga: ${raga}. Tala: ${tala ? `${tala.name}, ${tala.aksharas} aksharas, ${tala.angas.join(' + ')}` : piece.tala}. ${piece.events.length} swaras.`))];
  }
  if (p.kind === 'grid') {
    const g = n.payload as GridPayload;
    const cell = (c: GridPayload['avartanas'][number]['cells'][number]) => (c.labels.length ? c.labels.join(' ') : c.cont ? ',' : '');
    return [
      {
        k: 'table',
        caption: `Swara grid, ${g.tala.name} tala: ${g.tala.aksharas} aksharas per avartana, divided ${g.tala.angas.join(' plus ')}. A comma means the swara before it is held.`,
        header: [[t('Avartana')], ...Array.from({ length: g.tala.aksharas }, (_, i) => [t(String(i + 1))])],
        rows: g.avartanas.map((a) => [[t(`Avartana ${a.n}`)], ...a.cells.map((c) => [t(cell(c))])]),
      },
    ];
  }
  if (p.kind === 'staff') {
    const s = n.payload as StaffPayload;
    const description = describeStaff(s, 'brief');
    const svg = staffSvg(n as AirNode, description);
    void all;
    return [heading('Western staff (Sa = C, an assumption)'), ...(svg ? [{ k: 'image', svg, alt: description } as DocBlock] : []), para(em('Description of the figure: '), t(description))];
  }
  return [];
}

// ------------------------------------------------------------------ code
function codeBlocks(n: NodeLike, all: NodeLike[]): DocBlock[] {
  const p = n.payload as { kind: string };
  if (isRaw(p)) return raw(p.text);
  if (n.type === CT.algorithm) return [heading((n.payload as AlgorithmPayload).title || 'Algorithm')];
  if (n.type === CT.pseudocode) return [heading('Pseudocode', 3), { k: 'code', text: (n.payload as TextPayload).lines.map((l) => l.text).join('\n') }];
  if (n.type === CT.python) return [heading('Python', 3), { k: 'code', lang: 'python', text: (n.payload as TextPayload).lines.map((l) => l.text).join('\n') }];
  if (n.type === CT.flowchart) {
    const scene = (n.payload as FlowPayload).scene;
    const description = describeScene(scene, 'detailed');
    const svg = flowSvg(scene, description);
    void all;
    return [heading('Flowchart', 3), ...(svg ? [{ k: 'image', svg, alt: description } as DocBlock] : []), para(em('Description of the figure: '), t(description))];
  }
  return [];
}

// ------------------------------------------------------------------ writing
function writingBlocks(n: NodeLike): DocBlock[] {
  const b = n.payload as Block;
  if (b.kind === 'heading') return [{ k: 'heading', level: 2, inlines: [t(b.s.text)] }];
  if (b.kind === 'paragraph') return [para(t(b.sentences.map((s) => s.text).join(' ')))];
  if (b.kind === 'list') return [para(t(b.lead.text)), { k: 'list', ordered: true, items: b.items.map((i) => [t(i.text)]) }];
  return [];
}

const isPhysics = (n: NodeLike) => n.type === PT.prose || n.type === PT.equations || n.type === PT.fbd || n.type === PT.graph || n.type === PT.table;

/** The blocks of an answer. Claim nodes, held changes, the cut plan and tutoring nodes are not part of it. */
export function answerBlocks(nodes: readonly NodeLike[], lookup: readonly NodeLike[] = nodes): DocBlock[] {
  const all = [...lookup];
  const out: DocBlock[] = [];
  for (const n of nodes) {
    if (n.type.startsWith('math.') || n.type === 'text.raw') out.push(...mathsBlocks(n));
    else if (isPhysics(n)) out.push(...physicsBlocks(n, all));
    else if (n.type.startsWith('music.')) out.push(...musicBlocks(n, all));
    else if (n.type.startsWith('code.')) out.push(...codeBlocks(n, all));
    else if (n.type === 'writing.heading' || n.type === 'writing.paragraph' || n.type === 'writing.list') out.push(...writingBlocks(n));
  }
  return out;
}

/** The top-level objects only (claim nodes have a parent and are a semantic layer, not the answer). */
export const isAnswerNode = (n: NodeLike): boolean => n.parent === undefined || n.parent === null;

export function exportDoc(title: string, nodes: readonly NodeLike[], lang = 'en'): ExportDoc {
  return { title, lang, blocks: answerBlocks(nodes.filter(isAnswerNode), nodes) };
}

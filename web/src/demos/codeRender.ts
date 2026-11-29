// Demo 4, Code: the three projections of one IR (build-spec M7).
//   pseudocode  (text, one line per statement)
//   Python      (text, exactly what the .py export contains)
//   flowchart   (a scene graph: boxes and arrows, drawn by our own SVG code)
// Every line and every box carries the id of the statement it came from, so line N of
// the pseudocode, line M of the Python and a flowchart box map to each other.
//
// Registered notation transforms that are NOT literally spoken (README lists them):
//   - the function header (def / FUNCTION) with a snake_case name made from the title
//   - indentation, colons, "elif", "else:", THEN / DO / ELSE keywords
//   - the arrow in "low ← 0", ≤ ≥ ≠ in pseudocode, == in Python
//   - the Start box and the End box of the flowchart
//   - "pass" for an empty block (Python only)

import { AlgorithmPayload, CodeLine, Expr, LineRole, Scene, SceneEdge, SceneKind, SceneNode, Stmt } from './codeTypes';

export type Style = 'py' | 'ps';

// ------------------------------------------------------------------ expressions
const CMP_PY: Record<string, string> = { '<': '<', '<=': '<=', '>': '>', '>=': '>=', '==': '==', '!=': '!=' };
const CMP_PS: Record<string, string> = { '<': '<', '<=': '≤', '>': '>', '>=': '≥', '==': '=', '!=': '≠' };
const isCmp = (op: string) => op in CMP_PY;

function prec(e: Expr, st: Style): number {
  switch (e.k) {
    case 'num': case 'var': case 'bool': case 'none': case 'len': return 9;
    case 'index': return 8;
    case 'neg': return 7;
    case 'not': return 3;
    case 'and': return 2;
    case 'or': return 1;
    case 'bin':
      if (isCmp(e.op)) return 4;
      if (e.op === '+' || e.op === '-') return 5;
      if (e.op === '//') return st === 'py' ? 6 : 9; // floor(a / b) is a call in the pseudocode
      return 6;
  }
}

const numText = (v: number, f?: boolean) => (f && Number.isInteger(v) ? `${v}.0` : String(v));

export function printExpr(e: Expr, st: Style, min = 0): string {
  const p = prec(e, st);
  const s = raw(e, st);
  return p < min ? `(${s})` : s;
}
function raw(e: Expr, st: Style): string {
  switch (e.k) {
    case 'num': return numText(e.v, e.f);
    case 'var': return e.name;
    case 'bool': return st === 'py' ? (e.v ? 'True' : 'False') : e.v ? 'true' : 'false';
    case 'none': return st === 'py' ? 'None' : 'none';
    case 'len': return st === 'py' ? `len(${printExpr(e.arg, st)})` : `length(${printExpr(e.arg, st)})`;
    case 'index': return `${printExpr(e.arr, st, 8)}[${printExpr(e.idx, st)}]`;
    case 'neg': return `-${printExpr(e.e, st, 7)}`;
    case 'not': return `not ${printExpr(e.e, st, 3)}`;
    case 'and': return `${printExpr(e.l, st, 2)} and ${printExpr(e.r, st, 3)}`;
    case 'or': return `${printExpr(e.l, st, 1)} or ${printExpr(e.r, st, 2)}`;
    case 'bin': {
      if (isCmp(e.op)) return `${printExpr(e.l, st, 5)} ${(st === 'py' ? CMP_PY : CMP_PS)[e.op]} ${printExpr(e.r, st, 5)}`;
      if (e.op === '+' || e.op === '-') return `${printExpr(e.l, st, 5)} ${e.op} ${printExpr(e.r, st, 6)}`;
      if (e.op === '//' && st === 'ps') return `floor(${printExpr(e.l, st, 6)} / ${printExpr(e.r, st, 7)})`;
      const op = e.op === '%' && st === 'ps' ? 'mod' : e.op;
      return `${printExpr(e.l, st, 6)} ${op} ${printExpr(e.r, st, 7)}`;
    }
  }
}

export const oneLine = (t: string) => t.replace(/\s+/g, ' ').trim();

// ------------------------------------------------------------------ text projections
export function renderLines(a: AlgorithmPayload, st: Style): CodeLine[] {
  const lines: CodeLine[] = [];
  const push = (depth: number, text: string, stmt: string | undefined, role: LineRole) =>
    lines.push({ n: lines.length + 1, text: `${'    '.repeat(depth)}${text}`, stmt, role });
  const py = st === 'py';
  push(0, py ? `def ${a.name}(${a.params.join(', ')}):` : `FUNCTION ${a.name}(${a.params.join(', ')})`, undefined, 'header');

  const block = (stmts: Stmt[], depth: number) => {
    for (const s of stmts) stmt(s, depth);
    // Python needs a statement in every block: a block of only comments (unread words) is not valid Python
    if (py && !stmts.some((s) => s.k !== 'raw')) push(depth, 'pass', undefined, 'pass');
  };
  const ifChain = (s: Extract<Stmt, { k: 'if' }>, depth: number, first: boolean) => {
    const c = printExpr(s.cond, st);
    push(depth, py ? `${first ? 'if' : 'elif'} ${c}:` : `${first ? 'IF' : 'ELSE IF'} ${c} THEN`, s.id, 'cond');
    block(s.then, depth + 1);
    if (s.orelse.length === 1 && s.orelse[0].k === 'if') ifChain(s.orelse[0], depth, false);
    else if (s.orelse.length) {
      push(depth, py ? 'else:' : 'ELSE', s.id, 'else');
      block(s.orelse, depth + 1);
    }
  };
  const stmt = (s: Stmt, depth: number) => {
    switch (s.k) {
      case 'assign': push(depth, py ? `${s.name} = ${printExpr(s.expr, st)}` : `${s.name} ← ${printExpr(s.expr, st)}`, s.id, 'assign'); break;
      case 'return': push(depth, py ? `return${s.expr ? ` ${printExpr(s.expr, st)}` : ''}` : `RETURN${s.expr ? ` ${printExpr(s.expr, st)}` : ''}`, s.id, 'return'); break;
      case 'raw': push(depth, py ? `# UNREAD: ${oneLine(s.text)}` : `UNREAD: ${oneLine(s.text)}`, s.id, 'raw'); break;
      case 'while':
        push(depth, py ? `while ${printExpr(s.cond, st)}:` : `WHILE ${printExpr(s.cond, st)} DO`, s.id, 'cond');
        block(s.body, depth + 1);
        break;
      case 'if': ifChain(s, depth, true); break;
    }
  };
  block(a.body, 1);
  return lines;
}

export const renderPython = (a: AlgorithmPayload) => renderLines(a, 'py');
export const renderPseudo = (a: AlgorithmPayload) => renderLines(a, 'ps');
export const pythonSource = (lines: CodeLine[]) => `${lines.map((l) => l.text).join('\n')}\n`;

/** All statements, depth first, in reading order. */
export function allStmts(body: Stmt[]): Stmt[] {
  const out: Stmt[] = [];
  const walk = (xs: Stmt[]) => {
    for (const s of xs) {
      out.push(s);
      if (s.k === 'if') { walk(s.then); walk(s.orelse); }
      if (s.k === 'while') walk(s.body);
    }
  };
  walk(body);
  return out;
}

// ------------------------------------------------------------------ flowchart scene
const CHAR_W = 7.4;
const GAP = 34;
const PROC_H = 36;
const DEC_H = 58;
const TERM_H = 34;
const LANE = 22;
const SIDE = 36;
const MARGIN = 26;

const textW = (t: string) => t.length * CHAR_W;
function sizeOf(kind: SceneKind, text: string): { w: number; h: number } {
  if (kind === 'decision') return { w: Math.round(textW(text) * 1.35 + 44), h: DEC_H };
  if (kind === 'start' || kind === 'end' || kind === 'return') return { w: Math.round(Math.max(72, textW(text) + 36)), h: TERM_H };
  return { w: Math.round(Math.max(80, textW(text) + 32)), h: PROC_H };
}

interface Exit {
  kind: 'bottom' | 'side' | 'lane';
  x: number;
  y: number;
  from: string;
  label?: 'yes' | 'no';
  laneX?: number;
}
interface Blk {
  entry: SceneNode | null;
  exits: Exit[];
  top: number;
  bottom: number;
  left: number;
  right: number;
}
interface Ctx {
  nodes: SceneNode[];
  edges: SceneEdge[];
}

const r1 = (n: number) => Math.round(n);

function stmtText(s: Stmt): { kind: SceneKind; text: string } {
  switch (s.k) {
    case 'assign': return { kind: 'process', text: `${s.name} ← ${printExpr(s.expr, 'ps')}` };
    case 'return': return { kind: 'return', text: `return${s.expr ? ` ${printExpr(s.expr, 'ps')}` : ''}` };
    case 'raw': return { kind: 'raw', text: `unread: ${oneLine(s.text)}` };
    case 'if': return { kind: 'decision', text: `${printExpr(s.cond, 'ps')} ?` };
    case 'while': return { kind: 'decision', text: `${printExpr(s.cond, 'ps')} ?` };
  }
}

function mk(ctx: Ctx, kind: SceneKind, text: string, stmt: string | undefined, cx: number, top: number): SceneNode {
  const { w, h } = sizeOf(kind, text);
  const n: SceneNode = { id: `fc${ctx.nodes.length + 1}`, n: ctx.nodes.length + 1, kind, text, stmt, x: r1(cx), y: r1(top + h / 2), w, h };
  ctx.nodes.push(n);
  return n;
}

function connect(ctx: Ctx, ex: Exit, target: SceneNode, topY: number) {
  const tx = target.x;
  const ty = r1(topY);
  const busY = r1(topY - GAP / 2);
  let pts: [number, number][];
  if (ex.kind === 'side') pts = [[ex.x, ex.y], [tx, ex.y], [tx, ty]];
  else if (ex.kind === 'lane') pts = [[ex.x, ex.y], [ex.laneX!, ex.y], [ex.laneX!, busY], [tx, busY], [tx, ty]];
  else pts = ex.x === tx ? [[ex.x, ex.y], [tx, ty]] : [[ex.x, ex.y], [ex.x, busY], [tx, busY], [tx, ty]];
  ctx.edges.push({ from: ex.from, to: target.id, label: ex.label, points: pts });
}

function placeSeq(ctx: Ctx, stmts: Stmt[], cx: number, top: number, incoming: Exit[]): Blk {
  let exits = incoming;
  let cursor = top;
  let entry: SceneNode | null = null;
  let left = cx;
  let right = cx;
  let bottom = top;
  for (const s of stmts) {
    const b = placeStmt(ctx, s, cx, cursor);
    for (const ex of exits) connect(ctx, ex, b.entry!, cursor);
    exits = b.exits;
    entry = entry ?? b.entry;
    left = Math.min(left, b.left);
    right = Math.max(right, b.right);
    bottom = b.bottom;
    cursor = b.bottom + GAP;
  }
  return { entry, exits, top, bottom, left, right };
}

function measure(stmts: Stmt[]): { l: number; r: number } {
  const dry: Ctx = { nodes: [], edges: [] };
  const b = placeSeq(dry, stmts, 0, 0, []);
  return { l: -b.left, r: b.right };
}

function placeStmt(ctx: Ctx, s: Stmt, cx: number, top: number): Blk {
  const { kind, text } = stmtText(s);
  const node = mk(ctx, kind, text, s.id, cx, top);
  const half = node.w / 2;
  const base = { entry: node, top, left: cx - half, right: cx + half };
  if (s.k === 'assign' || s.k === 'raw') {
    return { ...base, exits: [{ kind: 'bottom', x: node.x, y: top + node.h, from: node.id }], bottom: top + node.h };
  }
  if (s.k === 'return') return { ...base, exits: [], bottom: top + node.h };

  const dBottom = top + node.h;
  const branchTop = dBottom + GAP;
  const vL = { x: node.x - half, y: node.y };
  const vR = { x: node.x + half, y: node.y };

  if (s.k === 'while') {
    const yes: Exit = { kind: 'bottom', x: node.x, y: dBottom, from: node.id, label: 'yes' };
    const body = placeSeq(ctx, s.body, cx, branchTop, [yes]);
    const bl = Math.min(body.left, node.x - half);
    const br = Math.max(body.right, node.x + half);
    const laneL = r1(bl - LANE);
    const laneR = r1(br + LANE);
    const bodyBottom = body.entry ? body.bottom : dBottom;
    const backY = r1(bodyBottom + GAP / 2);
    for (const ex of body.exits) {
      const pts: [number, number][] =
        ex.kind === 'lane' ? [[ex.x, ex.y], [ex.laneX!, ex.y], [ex.laneX!, backY], [laneL, backY], [laneL, node.y], [vL.x, node.y]] : [[ex.x, ex.y], [ex.x, backY], [laneL, backY], [laneL, node.y], [vL.x, node.y]];
      ctx.edges.push({ from: ex.from, to: node.id, label: ex.label, points: pts });
    }
    return {
      entry: node, top,
      exits: [{ kind: 'lane', x: vR.x, y: vR.y, from: node.id, label: 'no', laneX: laneR }],
      bottom: bodyBottom + GAP, left: laneL - 4, right: laneR + 4,
    };
  }

  // if
  const hasThen = s.then.length > 0;
  const hasElse = s.orelse.length > 0;
  if (hasThen && hasElse) {
    const mt = measure(s.then);
    const me = measure(s.orelse);
    let a = half + 8;
    let b = half + 8;
    const need = mt.r + SIDE + me.l;
    if (a + b < need) {
      const extra = (need - a - b) / 2;
      a += extra;
      b += extra;
    }
    const lx = r1(cx - a);
    const rx = r1(cx + b);
    const t = placeSeq(ctx, s.then, lx, branchTop, [{ kind: 'side', x: vL.x, y: vL.y, from: node.id, label: 'yes' }]);
    const e = placeSeq(ctx, s.orelse, rx, branchTop, [{ kind: 'side', x: vR.x, y: vR.y, from: node.id, label: 'no' }]);
    return { entry: node, top, exits: [...t.exits, ...e.exits], bottom: Math.max(t.bottom, e.bottom), left: Math.min(t.left, cx - half), right: Math.max(e.right, cx + half) };
  }
  // one branch only: it goes straight down, the other leaves by the side and joins below
  const yesDown = hasThen || !hasElse;
  const down = yesDown ? s.then : s.orelse;
  const dl: 'yes' | 'no' = yesDown ? 'yes' : 'no';
  const sl: 'yes' | 'no' = yesDown ? 'no' : 'yes';
  const blk = placeSeq(ctx, down, cx, branchTop, [{ kind: 'bottom', x: node.x, y: dBottom, from: node.id, label: dl }]);
  const br = Math.max(blk.right, node.x + half);
  const laneR = r1(br + LANE);
  return {
    entry: node, top,
    exits: [...blk.exits, { kind: 'lane', x: vR.x, y: vR.y, from: node.id, label: sl, laneX: laneR }],
    bottom: blk.entry ? blk.bottom : dBottom, left: Math.min(blk.left, node.x - half), right: laneR + 4,
  };
}

export function buildScene(a: AlgorithmPayload): Scene {
  const ctx: Ctx = { nodes: [], edges: [] };
  const start = mk(ctx, 'start', `Start: ${a.name}(${a.params.join(', ')})`, undefined, 0, 0);
  const body = placeSeq(ctx, a.body, 0, start.h + GAP, [{ kind: 'bottom', x: 0, y: start.h, from: start.id }]);
  let bottom = body.entry ? body.bottom : start.h;
  let left = Math.min(body.left, -start.w / 2);
  let right = Math.max(body.right, start.w / 2);
  if (body.exits.length) {
    const endTop = (body.entry ? body.bottom : start.h) + GAP;
    const end = mk(ctx, 'end', 'End', undefined, 0, endTop);
    for (const ex of body.exits) connect(ctx, ex, end, endTop);
    bottom = endTop + end.h;
    left = Math.min(left, -end.w / 2);
    right = Math.max(right, end.w / 2);
  }
  const dx = r1(MARGIN - left);
  const nodes = ctx.nodes.map((n) => ({ ...n, x: n.x + dx, y: n.y + MARGIN }));
  const edges = ctx.edges.map((e) => ({ ...e, points: e.points.map(([x, y]) => [r1(x + dx), r1(y + MARGIN)] as [number, number]) }));
  return { width: r1(right - left + 2 * MARGIN), height: r1(bottom + 2 * MARGIN), nodes, edges };
}

// ------------------------------------------------------------------ scene description (same scene as the drawing)
export function describeScene(scene: Scene, level: 'brief' | 'detailed' | 'structural' = 'brief'): string {
  const decisions = scene.nodes.filter((n) => n.kind === 'decision').length;
  const head = `Flowchart with ${scene.nodes.length} boxes and ${scene.edges.length} arrows, ${decisions} decision${decisions === 1 ? '' : 's'}.`;
  if (level === 'structural') return head;
  const num = (id: string) => scene.nodes.find((n) => n.id === id)!.n;
  const kindWord: Record<SceneKind, string> = { start: 'start', end: 'end', process: 'step', decision: 'decision', return: 'return', raw: 'unread words' };
  const parts = scene.nodes.map((n) => {
    const out = scene.edges.filter((e) => e.from === n.id);
    let tail: string;
    if (n.kind === 'decision') {
      const yes = out.find((e) => e.label === 'yes');
      const no = out.find((e) => e.label === 'no');
      tail = `yes goes to box ${yes ? num(yes.to) : 'none'}, no goes to box ${no ? num(no.to) : 'none'}`;
    } else if (n.kind === 'return') tail = 'the function ends here';
    else if (n.kind === 'end') tail = 'the function ends here';
    else tail = out.length ? `then box ${num(out[0].to)}` : 'nothing follows';
    return `Box ${n.n}, ${kindWord[n.kind]}: ${n.text}; ${tail}.`;
  });
  return `${head} ${parts.join(' ')}`;
}

// ------------------------------------------------------------------ SVG (string, shared by the app and the HTML export)
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const escapeHtml = esc;

export interface SvgOpts {
  /** statement ids to mark as most suspicious (a marker and a word, never colour alone) */
  flagged?: ReadonlySet<string>;
  /** box numbers to mark as disagreeing across views */
  conflict?: ReadonlySet<number>;
  idPrefix?: string;
}

export function sceneSvgInner(scene: Scene, o: SvgOpts = {}): string {
  const pre = o.idPrefix ?? 'fc';
  const out: string[] = [];
  out.push(`<defs><marker id="${pre}-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" class="fc-arrowhead"/></marker></defs>`);
  for (const e of scene.edges) {
    const d = e.points.map(([x, y], i) => `${i ? 'L' : 'M'} ${x} ${y}`).join(' ');
    out.push(`<path d="${d}" class="fc-edge" fill="none" marker-end="url(#${pre}-arrow)"/>`);
    if (e.label) {
      const [x, y] = e.points[0];
      const second = e.points[1];
      const horiz = second && second[1] === y && second[0] !== x;
      const lx = horiz ? x + (second[0] < x ? -30 : 8) : x + 8;
      const ly = horiz ? y - 6 : y + 15;
      out.push(`<text x="${lx}" y="${ly}" class="fc-label">${e.label}</text>`);
    }
  }
  for (const n of scene.nodes) {
    const flag = n.stmt && o.flagged?.has(n.stmt);
    const conf = o.conflict?.has(n.n);
    const cls = `fc-node fc-${n.kind}${flag ? ' flag' : ''}${conf ? ' conflict' : ''}`;
    const x = n.x - n.w / 2;
    const y = n.y - n.h / 2;
    let shape: string;
    if (n.kind === 'decision') shape = `<polygon points="${n.x},${y} ${n.x + n.w / 2},${n.y} ${n.x},${y + n.h} ${n.x - n.w / 2},${n.y}" class="fc-shape"/>`;
    else if (n.kind === 'start' || n.kind === 'end' || n.kind === 'return') shape = `<rect x="${x}" y="${y}" width="${n.w}" height="${n.h}" rx="${n.h / 2}" class="fc-shape"/>`;
    else shape = `<rect x="${x}" y="${y}" width="${n.w}" height="${n.h}" rx="4" class="fc-shape"/>`;
    out.push(
      `<g class="${cls}" data-box="${n.n}"${n.stmt ? ` data-stmt="${n.stmt}"` : ''}>${shape}<text x="${n.x}" y="${n.y + 4.5}" text-anchor="middle" class="fc-text">${esc(n.text)}</text><text x="${x + 4}" y="${y + 11}" class="fc-num">${n.n}${flag ? ' ⚑' : ''}${conf ? ' ⚠' : ''}</text></g>`,
    );
  }
  return out.join('');
}

export function sceneSvg(scene: Scene, o: SvgOpts = {}, title = 'Flowchart', desc = ''): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${scene.width} ${scene.height}" width="${scene.width}" height="${scene.height}" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title><desc>${esc(desc)}</desc>${sceneSvgInner(scene, o)}</svg>`;
}

// ------------------------------------------------------------------ HTML / print export (all three views, no tests)
export function exportHtml(a: AlgorithmPayload, pseudo: CodeLine[], py: CodeLine[], scene: Scene): string {
  const list = (lines: CodeLine[], label: string) =>
    `<ol class="code" aria-label="${esc(label)}">${lines.map((l) => `<li value="${l.n}"><code>${esc(l.text)}</code></li>`).join('')}</ol>`;
  const desc = describeScene(scene);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(a.title)}: pseudocode, Python and flowchart</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;color:#1b1d21}
h1,h2{line-height:1.2} ol.code{list-style:none;padding:0;margin:0;font:14px/1.6 ui-monospace,Consolas,monospace;background:#f4f2ec;border:1px solid #d9d6cd;border-radius:6px}
ol.code li{display:flex;gap:1rem;padding:0 .75rem} ol.code li::before{content:attr(value);width:2rem;text-align:right;color:#4a4f57}
code{white-space:pre} svg{max-width:100%;height:auto} .fc-shape{fill:#fff;stroke:#1b1d21;stroke-width:1.4}.fc-edge{stroke:#1b1d21;stroke-width:1.4}.fc-arrowhead{fill:#1b1d21}
.fc-text{font:13px system-ui,sans-serif;fill:#1b1d21}.fc-num{font:9px system-ui,sans-serif;fill:#4a4f57}.fc-label{font:12px system-ui,sans-serif;font-weight:700;fill:#1b1d21}.fc-raw .fc-shape{stroke-dasharray:4 3;fill:#fff3d6}
@media print{body{margin:0}}
</style></head><body>
<h1>${esc(a.title.charAt(0).toUpperCase() + a.title.slice(1))}</h1>
<p>Three views of one algorithm, produced from the student's own words. Line numbers and box numbers refer to the same steps. This page holds the answer only: no test results, no checks.</p>
<h2>Pseudocode</h2>${list(pseudo, 'Pseudocode')}
<h2>Python</h2>${list(py, 'Python')}
<h2>Flowchart</h2>${sceneSvg(scene, { idPrefix: 'x' }, 'Flowchart', desc)}
<p><strong>Text description of the flowchart:</strong> ${esc(desc)}</p>
</body></html>
`;
}

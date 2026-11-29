// Demo 4, Code: reading the three views back, independently of the IR (build-spec M7).
//
//   Python text      -> Python-subset AST (also what the interpreter runs) -> CFG
//   pseudocode text  -> tree -> CFG
//   flowchart scene  -> CFG (boxes and arrows as drawn)
//
// None of these look at the IR or at the statement ids. The CFGs are normalised (labels are
// canonical expression strings) and compared pairwise; a disagreement names both locations.
// What this proves: the three views describe the same control flow. It does not say the
// algorithm is right.

import { BinOp, CodeLine, Expr, Scene } from './codeTypes';
import { oneLine } from './codeRender';

export class SyntaxErr extends Error {
  constructor(public line: number, message: string) {
    super(message);
  }
}

/** Canonical prefix form of an expression: unambiguous, independent of how it was printed. */
export function canon(e: Expr): string {
  switch (e.k) {
    case 'num': return e.f ? `${e.v}f` : String(e.v);
    case 'var': return e.name;
    case 'bool': return e.v ? 'T' : 'F';
    case 'none': return 'None';
    case 'bin': return `(${e.op} ${canon(e.l)} ${canon(e.r)})`;
    case 'neg': return `(neg ${canon(e.e)})`;
    case 'not': return `(not ${canon(e.e)})`;
    case 'and': return `(and ${canon(e.l)} ${canon(e.r)})`;
    case 'or': return `(or ${canon(e.l)} ${canon(e.r)})`;
    case 'index': return `(idx ${canon(e.arr)} ${canon(e.idx)})`;
    case 'len': return `(len ${canon(e.arg)})`;
  }
}

// ------------------------------------------------------------------ shared tokeniser for expressions
interface Tok {
  t: string; // text
  k: 'num' | 'name' | 'op';
}
const NAME = /^[A-Za-z_][A-Za-z0-9_]*/;
const NUM = /^\d+(?:\.\d+)?/;

function lex(src: string, line: number, ops: string[]): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const sorted = [...ops].sort((a, b) => b.length - a.length);
  while (i < src.length) {
    const rest = src.slice(i);
    if (/^\s/.test(rest)) { i++; continue; }
    let m: RegExpMatchArray | null;
    if ((m = rest.match(NUM))) { out.push({ t: m[0], k: 'num' }); i += m[0].length; continue; }
    if ((m = rest.match(NAME))) { out.push({ t: m[0], k: 'name' }); i += m[0].length; continue; }
    const op = sorted.find((o) => rest.startsWith(o));
    if (!op) throw new SyntaxErr(line, `unexpected character "${rest[0]}"`);
    out.push({ t: op, k: 'op' });
    i += op.length;
  }
  return out;
}

const own = <T,>(o: Record<string, T>, k: string): T | undefined => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

/** A small precedence-climbing parser, parameterised by the dialect. */
interface Dialect {
  ops: string[];
  cmp: Record<string, BinOp>;
  mul: Record<string, BinOp>;
  words: { and: string; or: string; not: string };
  atom: (p: ExprParser) => Expr | undefined; // dialect-specific atoms (len(...), floor(...), literals)
  reserved: Set<string>;
}

class ExprParser {
  i = 0;
  constructor(public toks: Tok[], public line: number, public d: Dialect) {}
  peek = () => this.toks[this.i];
  isOp = (t: string) => this.peek()?.k === 'op' && this.peek().t === t;
  isWord = (t: string) => this.peek()?.k === 'name' && this.peek().t === t;
  fail(msg: string): never {
    throw new SyntaxErr(this.line, msg);
  }
  expectOp(t: string) {
    if (!this.isOp(t)) this.fail(`expected "${t}"`);
    this.i++;
  }
  done = () => this.i >= this.toks.length;

  parse(): Expr {
    const e = this.or();
    if (!this.done()) this.fail(`unexpected "${this.peek().t}"`);
    return e;
  }
  or(): Expr {
    let l = this.and();
    while (this.isWord(this.d.words.or)) { this.i++; l = { k: 'or', l, r: this.and() }; }
    return l;
  }
  and(): Expr {
    let l = this.not();
    while (this.isWord(this.d.words.and)) { this.i++; l = { k: 'and', l, r: this.not() }; }
    return l;
  }
  not(): Expr {
    if (this.isWord(this.d.words.not)) { this.i++; return { k: 'not', e: this.not() }; }
    return this.cmp();
  }
  cmp(): Expr {
    const l = this.add();
    const p = this.peek();
    if (p && p.k === 'op' && own(this.d.cmp, p.t)) {
      this.i++;
      const r = this.add();
      const q = this.peek();
      if (q && q.k === 'op' && own(this.d.cmp, q.t)) this.fail('chained comparisons are not supported');
      return { k: 'bin', op: own(this.d.cmp, p.t)!, l, r };
    }
    return l;
  }
  add(): Expr {
    let l = this.mul();
    for (;;) {
      const p = this.peek();
      if (p?.k === 'op' && (p.t === '+' || p.t === '-')) { this.i++; l = { k: 'bin', op: p.t, l, r: this.mul() }; } else return l;
    }
  }
  mul(): Expr {
    let l = this.unary();
    for (;;) {
      const p = this.peek();
      const op = p && (p.k === 'op' || p.k === 'name') ? own(this.d.mul, p.t) : undefined;
      if (op) { this.i++; l = { k: 'bin', op, l, r: this.unary() }; } else return l;
    }
  }
  unary(): Expr {
    if (this.isOp('-')) { this.i++; return { k: 'neg', e: this.unary() }; }
    return this.postfix();
  }
  postfix(): Expr {
    let e = this.primary();
    while (this.isOp('[')) {
      this.i++;
      const idx = this.or();
      this.expectOp(']');
      e = { k: 'index', arr: e, idx };
    }
    return e;
  }
  primary(): Expr {
    const p = this.peek();
    if (!p) this.fail('the expression ends too early');
    if (p.k === 'num') { this.i++; return p.t.includes('.') ? { k: 'num', v: parseFloat(p.t), f: true } : { k: 'num', v: parseInt(p.t, 10) }; }
    if (p.k === 'op' && p.t === '(') {
      this.i++;
      const e = this.or();
      this.expectOp(')');
      return e;
    }
    const special = this.d.atom(this);
    if (special) return special;
    if (p.k === 'name') {
      if (this.d.reserved.has(p.t)) this.fail(`"${p.t}" cannot be used here`);
      this.i++;
      return { k: 'var', name: p.t };
    }
    return this.fail(`unexpected "${p.t}"`);
  }
}

// ------------------------------------------------------------------ Python subset
const PY_RESERVED = new Set(['and', 'or', 'not', 'if', 'elif', 'else', 'while', 'return', 'def', 'pass', 'for', 'in', 'is', 'True', 'False', 'None', 'lambda', 'class', 'import']);
const PY: Dialect = {
  ops: ['//', '==', '!=', '<=', '>=', '<', '>', '+', '-', '*', '/', '%', '(', ')', '[', ']', ','],
  cmp: { '==': '==', '!=': '!=', '<': '<', '<=': '<=', '>': '>', '>=': '>=' },
  mul: { '*': '*', '/': '/', '//': '//', '%': '%' },
  words: { and: 'and', or: 'or', not: 'not' },
  reserved: PY_RESERVED,
  atom(p) {
    const t = p.peek();
    if (t.k !== 'name') return undefined;
    if (t.t === 'True' || t.t === 'False') { p.i++; return { k: 'bool', v: t.t === 'True' }; }
    if (t.t === 'None') { p.i++; return { k: 'none' }; }
    const next = p.toks[p.i + 1];
    if (next?.k === 'op' && next.t === '(') {
      if (t.t !== 'len') p.fail(`only len() can be called in this subset, not ${t.t}()`);
      p.i += 2;
      const arg = p.or();
      p.expectOp(')');
      return { k: 'len', arg };
    }
    return undefined;
  },
};

export function parsePyExpr(src: string, line = 0): Expr {
  return new ExprParser(lex(src, line, PY.ops), line, PY).parse();
}

export type PyStmt =
  | { k: 'assign'; name: string; expr: Expr; line: number }
  | { k: 'return'; expr?: Expr; line: number }
  | { k: 'if'; cond: Expr; then: PyStmt[]; orelse: PyStmt[]; line: number }
  | { k: 'while'; cond: Expr; body: PyStmt[]; line: number }
  | { k: 'pass'; line: number }
  | { k: 'raw'; text: string; line: number };

export interface PyProgram {
  name: string;
  params: string[];
  body: PyStmt[];
  headerLine: number;
}

interface LogLine {
  indent: number;
  text: string;
  line: number;
}

/** The Python subset: one `def`, assignment, if/elif/else, while, return, pass, len(). Not CPython. */
export function parsePython(lines: { text: string }[]): PyProgram {
  const logical: LogLine[] = [];
  lines.forEach((l, idx) => {
    const line = idx + 1;
    if (/\t/.test(l.text.match(/^\s*/)![0])) throw new SyntaxErr(line, 'tabs are not supported, use spaces');
    const trimmed = l.text.trim();
    if (!trimmed) return;
    const indent = l.text.length - l.text.trimStart().length;
    if (trimmed.startsWith('#')) {
      const m = trimmed.match(/^#\s*UNREAD:\s?(.*)$/);
      if (m) logical.push({ indent, text: `#UNREAD ${m[1]}`, line });
      return;
    }
    const noComment = trimmed.replace(/\s+#.*$/, '');
    logical.push({ indent, text: noComment, line });
  });
  if (!logical.length) throw new SyntaxErr(1, 'there is no code');
  const head = logical[0];
  const hm = head.text.match(/^def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*:$/);
  if (!hm || head.indent !== 0) throw new SyntaxErr(head.line, 'the first line must be a def with a colon at the end');
  const params = hm[2].trim() ? hm[2].split(',').map((s) => s.trim()) : [];
  for (const p of params) if (!NAME.test(p) || p.match(NAME)![0] !== p || PY_RESERVED.has(p)) throw new SyntaxErr(head.line, `"${p}" is not a parameter name`);
  let pos = 1;

  const block = (indent: number): PyStmt[] => {
    const out: PyStmt[] = [];
    while (pos < logical.length) {
      const l = logical[pos];
      if (l.indent < indent) break;
      if (l.indent > indent) throw new SyntaxErr(l.line, 'unexpected indent');
      out.push(statement(indent));
    }
    return out;
  };
  const body = (parentIndent: number, header: LogLine): PyStmt[] => {
    const nxt = logical[pos];
    if (!nxt || nxt.indent <= parentIndent) throw new SyntaxErr(header.line, 'this line needs an indented block under it');
    return block(nxt.indent);
  };
  const cond = (text: string, l: LogLine) => parsePyExpr(text, l.line);

  const statement = (indent: number): PyStmt => {
    const l = logical[pos++];
    const t = l.text;
    let m: RegExpMatchArray | null;
    if ((m = t.match(/^#UNREAD (.*)$/))) return { k: 'raw', text: m[1], line: l.line };
    if ((m = t.match(/^while\s+(.+):$/))) return { k: 'while', cond: cond(m[1], l), body: body(indent, l), line: l.line };
    if ((m = t.match(/^if\s+(.+):$/))) return ifChain(indent, l, m[1]);
    if (/^(elif\s.*|else\s*):$/.test(t)) throw new SyntaxErr(l.line, `"${t.split(/[\s:]/)[0]}" has no "if" before it`);
    if (t === 'pass') return { k: 'pass', line: l.line };
    if ((m = t.match(/^return(?:\s+(.+))?$/))) return { k: 'return', expr: m[1] ? parsePyExpr(m[1], l.line) : undefined, line: l.line };
    if ((m = t.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(\+=|-=|\*=|\/\/=|\/=|%=|=)\s*(.+)$/)) && !/^=/.test(m[3])) {
      if (PY_RESERVED.has(m[1])) throw new SyntaxErr(l.line, `"${m[1]}" cannot be assigned to`);
      const rhs = parsePyExpr(m[3], l.line);
      if (m[2] === '=') return { k: 'assign', name: m[1], expr: rhs, line: l.line };
      const op = m[2].slice(0, -1) as BinOp;
      return { k: 'assign', name: m[1], expr: { k: 'bin', op, l: { k: 'var', name: m[1] }, r: rhs }, line: l.line };
    }
    throw new SyntaxErr(l.line, `this subset cannot read "${t}"`);
  };
  const ifChain = (indent: number, l: LogLine, condText: string): PyStmt => {
    const then = body(indent, l);
    let orelse: PyStmt[] = [];
    const nxt = logical[pos];
    if (nxt && nxt.indent === indent) {
      let m: RegExpMatchArray | null;
      if ((m = nxt.text.match(/^elif\s+(.+):$/))) {
        pos++;
        orelse = [ifChain(indent, nxt, m[1])];
      } else if (/^else\s*:$/.test(nxt.text)) {
        pos++;
        orelse = body(indent, nxt);
      }
    }
    return { k: 'if', cond: cond(condText, l), then, orelse, line: l.line };
  };

  const first = logical[1];
  if (first && first.indent <= 0) throw new SyntaxErr(first.line, 'the function body must be indented');
  const stmts = first ? block(first.indent) : [];
  if (pos < logical.length) throw new SyntaxErr(logical[pos].line, 'unexpected indentation');
  return { name: hm[1], params, body: stmts, headerLine: head.line };
}

// ------------------------------------------------------------------ pseudocode
const PS: Dialect = {
  ops: ['←', '≤', '≥', '≠', '=', '<', '>', '+', '-', '*', '/', '(', ')', '[', ']', ','],
  cmp: { '=': '==', '≠': '!=', '<': '<', '≤': '<=', '>': '>', '≥': '>=' },
  mul: { '*': '*', '/': '/', mod: '%' },
  words: { and: 'and', or: 'or', not: 'not' },
  reserved: new Set(['and', 'or', 'not', 'mod', 'floor', 'length', 'true', 'false', 'none', 'IF', 'THEN', 'ELSE', 'WHILE', 'DO', 'RETURN', 'FUNCTION', 'UNREAD']),
  atom(p) {
    const t = p.peek();
    if (t.k !== 'name') return undefined;
    if (t.t === 'true' || t.t === 'false') { p.i++; return { k: 'bool', v: t.t === 'true' }; }
    if (t.t === 'none') { p.i++; return { k: 'none' }; }
    if (t.t === 'length' || t.t === 'floor') {
      p.i++;
      p.expectOp('(');
      const arg = p.or();
      p.expectOp(')');
      if (t.t === 'length') return { k: 'len', arg };
      if (arg.k === 'bin' && arg.op === '/') return { k: 'bin', op: '//', l: arg.l, r: arg.r };
      return p.fail('floor() needs a division inside it');
    }
    return undefined;
  },
};

export function parsePseudoExpr(src: string, line = 0): Expr {
  return new ExprParser(lex(src, line, PS.ops), line, PS).parse();
}

// ------------------------------------------------------------------ CFG
export type CfgView = 'pseudocode' | 'python' | 'flowchart';
export interface CfgNode {
  id: string;
  label: string; // canonical
  text: string; // as shown to the student
  loc: string; // "Python line 6", "flowchart box 5"
  n: number; // line or box number
}
export interface Cfg {
  view: CfgView;
  start: string;
  nodes: CfgNode[];
  edges: { from: string; to: string; kind: 'next' | 'yes' | 'no' }[];
}

/** A parsed statement tree, view independent. */
interface TStmt {
  kind: 'assign' | 'return' | 'raw' | 'if' | 'while';
  label: string;
  text: string;
  n: number;
  then?: TStmt[];
  orelse?: TStmt[];
}

const VIEW_WORD: Record<CfgView, string> = { pseudocode: 'pseudocode line', python: 'Python line', flowchart: 'flowchart box' };
const headerLabel = (name: string, params: string[]) => `start ${name}(${params.join(',')})`;
const assignLabel = (name: string, e: Expr) => `assign ${name} := ${canon(e)}`;
const returnLabel = (e?: Expr) => `return ${e ? canon(e) : ''}`.trim();
const condLabel = (e: Expr) => `cond ${canon(e)}`;
const rawLabel = (t: string) => `raw ${oneLine(t)}`;

function treeToCfg(view: CfgView, head: { label: string; text: string; n: number }, body: TStmt[]): Cfg {
  const nodes: CfgNode[] = [];
  const edges: Cfg['edges'] = [];
  const add = (label: string, text: string, n: number) => {
    const id = `${view[0]}${nodes.length}`;
    nodes.push({ id, label, text: text.trim(), loc: `${VIEW_WORD[view]} ${n}`, n });
    return id;
  };
  const start = add(head.label, head.text, head.n);
  const end = add('end', 'the end of the function', head.n);
  const build = (stmts: TStmt[], follow: string): string => {
    let entry = follow;
    for (let i = stmts.length - 1; i >= 0; i--) {
      const s = stmts[i];
      if (s.kind === 'return') entry = add(s.label, s.text, s.n);
      else if (s.kind === 'assign' || s.kind === 'raw') {
        const n = add(s.label, s.text, s.n);
        edges.push({ from: n, to: entry, kind: 'next' });
        entry = n;
      } else if (s.kind === 'if') {
        const n = add(s.label, s.text, s.n);
        const t = build(s.then ?? [], entry);
        const e = s.orelse?.length ? build(s.orelse, entry) : entry;
        edges.push({ from: n, to: t, kind: 'yes' }, { from: n, to: e, kind: 'no' });
        entry = n;
      } else {
        const n = add(s.label, s.text, s.n);
        const b = build(s.then ?? [], n);
        edges.push({ from: n, to: b, kind: 'yes' }, { from: n, to: entry, kind: 'no' });
        entry = n;
      }
    }
    return entry;
  };
  edges.push({ from: start, to: build(body, end), kind: 'next' });
  return { view, start, nodes, edges };
}

export function pyToCfg(p: PyProgram, lines: { text: string }[]): Cfg {
  const txt = (n: number) => lines[n - 1]?.text ?? '';
  const conv = (xs: PyStmt[]): TStmt[] => {
    const out: TStmt[] = [];
    for (const s of xs) {
      if (s.k === 'pass') continue;
      if (s.k === 'assign') out.push({ kind: 'assign', label: assignLabel(s.name, s.expr), text: txt(s.line), n: s.line });
      else if (s.k === 'return') out.push({ kind: 'return', label: returnLabel(s.expr), text: txt(s.line), n: s.line });
      else if (s.k === 'raw') out.push({ kind: 'raw', label: rawLabel(s.text), text: txt(s.line), n: s.line });
      else if (s.k === 'if') out.push({ kind: 'if', label: condLabel(s.cond), text: txt(s.line), n: s.line, then: conv(s.then), orelse: conv(s.orelse) });
      else out.push({ kind: 'while', label: condLabel(s.cond), text: txt(s.line), n: s.line, then: conv(s.body) });
    }
    return out;
  };
  return treeToCfg('python', { label: headerLabel(p.name, p.params), text: txt(p.headerLine), n: p.headerLine }, conv(p.body));
}

/** Pseudocode text to a CFG. Indentation gives the blocks. */
export function pseudoToCfg(lines: { text: string }[]): Cfg {
  const logical = lines
    .map((l, i) => ({ indent: l.text.length - l.text.trimStart().length, text: l.text.trim(), line: i + 1 }))
    .filter((l) => l.text);
  const head = logical[0];
  const hm = head?.text.match(/^FUNCTION\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)$/);
  if (!head || !hm || head.indent !== 0) throw new SyntaxErr(head?.line ?? 1, 'the first line must be FUNCTION name(inputs)');
  const params = hm[2].trim() ? hm[2].split(',').map((s) => s.trim()) : [];
  let pos = 1;

  const block = (indent: number): TStmt[] => {
    const out: TStmt[] = [];
    while (pos < logical.length) {
      const l = logical[pos];
      if (l.indent < indent) break;
      if (l.indent > indent) throw new SyntaxErr(l.line, 'unexpected indent');
      out.push(statement(indent));
    }
    return out;
  };
  const body = (parentIndent: number): TStmt[] => {
    const nxt = logical[pos];
    if (!nxt || nxt.indent <= parentIndent) return []; // an empty block
    return block(nxt.indent);
  };
  const ifChain = (indent: number, l: { text: string; line: number }, condText: string): TStmt => {
    const then = body(indent);
    let orelse: TStmt[] = [];
    const nxt = logical[pos];
    if (nxt && nxt.indent === indent) {
      let m: RegExpMatchArray | null;
      if ((m = nxt.text.match(/^ELSE IF\s+(.+)\s+THEN$/))) {
        pos++;
        orelse = [ifChain(indent, nxt, m[1])];
      } else if (nxt.text === 'ELSE') {
        pos++;
        orelse = body(indent);
      }
    }
    return { kind: 'if', label: condLabel(parsePseudoExpr(condText, l.line)), text: l.text, n: l.line, then, orelse };
  };
  const statement = (indent: number): TStmt => {
    const l = logical[pos++];
    const t = l.text;
    let m: RegExpMatchArray | null;
    if ((m = t.match(/^UNREAD:\s?(.*)$/))) return { kind: 'raw', label: rawLabel(m[1]), text: t, n: l.line };
    if ((m = t.match(/^WHILE\s+(.+)\s+DO$/))) return { kind: 'while', label: condLabel(parsePseudoExpr(m[1], l.line)), text: t, n: l.line, then: body(indent) };
    if ((m = t.match(/^IF\s+(.+)\s+THEN$/))) return ifChain(indent, l, m[1]);
    if (/^(ELSE IF\s.*|ELSE)$/.test(t)) throw new SyntaxErr(l.line, 'ELSE has no IF before it');
    if ((m = t.match(/^RETURN(?:\s+(.+))?$/))) return { kind: 'return', label: returnLabel(m[1] ? parsePseudoExpr(m[1], l.line) : undefined), text: t, n: l.line };
    if ((m = t.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*←\s*(.+)$/))) return { kind: 'assign', label: assignLabel(m[1], parsePseudoExpr(m[2], l.line)), text: t, n: l.line };
    throw new SyntaxErr(l.line, `cannot read "${t}"`);
  };
  const first = logical[1];
  const stmts = first ? block(first.indent) : [];
  if (pos < logical.length) throw new SyntaxErr(logical[pos].line, 'unexpected indentation');
  return treeToCfg('pseudocode', { label: headerLabel(hm[1], params), text: head.text, n: head.line }, stmts);
}

/** The flowchart as drawn: boxes and arrows. Labels are read from the box text. */
export function sceneToCfg(scene: Scene): Cfg {
  const nodes: CfgNode[] = [];
  let start = '';
  for (const b of scene.nodes) {
    let label: string;
    const t = b.text;
    if (b.kind === 'start') {
      const m = t.match(/^Start:\s*([A-Za-z_][A-Za-z0-9_]*)\((.*)\)$/);
      if (!m) throw new SyntaxErr(b.n, `box ${b.n}: cannot read the start box "${t}"`);
      label = headerLabel(m[1], m[2].trim() ? m[2].split(',').map((s) => s.trim()) : []);
      start = b.id;
    } else if (b.kind === 'end') label = 'end';
    else if (b.kind === 'decision') label = condLabel(parsePseudoExpr(t.replace(/\s*\?$/, ''), b.n));
    else if (b.kind === 'return') {
      const m = t.match(/^return(?:\s+(.+))?$/);
      if (!m) throw new SyntaxErr(b.n, `box ${b.n}: cannot read "${t}"`);
      label = returnLabel(m[1] ? parsePseudoExpr(m[1], b.n) : undefined);
    } else if (b.kind === 'raw') label = rawLabel(t.replace(/^unread:\s?/, ''));
    else {
      const m = t.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*←\s*(.+)$/);
      if (!m) throw new SyntaxErr(b.n, `box ${b.n}: cannot read "${t}"`);
      label = assignLabel(m[1], parsePseudoExpr(m[2], b.n));
    }
    nodes.push({ id: b.id, label, text: t, loc: `${VIEW_WORD.flowchart} ${b.n}`, n: b.n });
  }
  if (!start) throw new SyntaxErr(1, 'the flowchart has no start box');
  return { view: 'flowchart', start, nodes, edges: scene.edges.map((e) => ({ from: e.from, to: e.to, kind: e.label ?? 'next' })) };
}

// ------------------------------------------------------------------ comparison
export interface Mismatch {
  kind: 'label' | 'edges' | 'join' | 'unreachable';
  a?: CfgNode;
  b?: CfgNode;
  via?: { kind: string; fromA: CfgNode; fromB: CfgNode };
  extra?: string;
}

const ORDER = ['next', 'yes', 'no'] as const;

function reachable(g: Cfg): Set<string> {
  const seen = new Set<string>([g.start]);
  const stack = [g.start];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const e of g.edges) if (e.from === cur && !seen.has(e.to)) { seen.add(e.to); stack.push(e.to); }
  }
  return seen;
}

export function compareCfg(A: Cfg, B: Cfg): Mismatch[] {
  const na = new Map(A.nodes.map((n) => [n.id, n]));
  const nb = new Map(B.nodes.map((n) => [n.id, n]));
  const outs = (g: Cfg, id: string) => g.edges.filter((e) => e.from === id).sort((x, y) => ORDER.indexOf(x.kind) - ORDER.indexOf(y.kind));
  const fwd = new Map<string, string>();
  const rev = new Map<string, string>();
  const out: Mismatch[] = [];
  const visit = (a: string, b: string, via?: Mismatch['via']) => {
    if (fwd.has(a) || rev.has(b)) {
      if (fwd.get(a) !== b || rev.get(b) !== a) out.push({ kind: 'join', a: na.get(a), b: nb.get(b), via });
      return;
    }
    fwd.set(a, b);
    rev.set(b, a);
    const A1 = na.get(a)!;
    const B1 = nb.get(b)!;
    if (A1.label !== B1.label) { out.push({ kind: 'label', a: A1, b: B1, via }); return; }
    const oa = outs(A, a);
    const ob = outs(B, b);
    if (oa.map((e) => e.kind).join() !== ob.map((e) => e.kind).join()) { out.push({ kind: 'edges', a: A1, b: B1, via, extra: `${oa.map((e) => e.kind).join('/') || 'no exit'} against ${ob.map((e) => e.kind).join('/') || 'no exit'}` }); return; }
    oa.forEach((e, i) => visit(e.to, ob[i].to, { kind: e.kind, fromA: A1, fromB: B1 }));
  };
  visit(A.start, B.start);
  // statements that no path reaches (dead code after a return) must still agree
  const ra = reachable(A);
  const rb = reachable(B);
  const ua = A.nodes.filter((n) => !ra.has(n.id) && n.label !== 'end');
  const ub = B.nodes.filter((n) => !rb.has(n.id) && n.label !== 'end');
  if (ua.map((n) => n.label).sort().join('|') !== ub.map((n) => n.label).sort().join('|')) {
    out.push({ kind: 'unreachable', a: ua[0], b: ub[0], extra: `${ua.length} against ${ub.length} statements that no path reaches` });
  }
  return out;
}

export const VIEW_NAME: Record<CfgView, string> = { pseudocode: 'the pseudocode', python: 'the Python', flowchart: 'the flowchart' };

export function mismatchText(m: Mismatch, A: CfgView, B: CfgView): { detail: string; where: string[] } {
  const q = (n?: CfgNode) => (n ? `${n.loc} "${n.text}"` : 'nothing');
  const where = [m.a?.loc, m.b?.loc].filter((x): x is string => !!x);
  const via = m.via && m.via.kind !== 'next' ? `Following the ${m.via.kind} arrow from ${q(m.via.fromA)} (${A}) and ${q(m.via.fromB)} (${B}): ` : '';
  const sentence = (s: string) => (via ? `${via}${s}` : s.charAt(0).toUpperCase() + s.slice(1));
  switch (m.kind) {
    case 'label': return { detail: sentence(`${VIEW_NAME[A]} has ${q(m.a)} where ${VIEW_NAME[B]} has ${q(m.b)}.`), where };
    case 'edges': return { detail: sentence(`${q(m.a)} (${A}) and ${q(m.b)} (${B}) leave differently: ${m.extra}.`), where };
    case 'join': return { detail: sentence(`the paths rejoin differently: ${q(m.a)} (${A}) and ${q(m.b)} (${B}) do not correspond.`), where };
    case 'unreachable': return { detail: `${VIEW_NAME[A].replace(/^the/, 'The')} and ${VIEW_NAME[B]} disagree about statements that no path reaches (${m.extra}).`, where };
  }
}

export interface Parsed {
  cfgs: Partial<Record<CfgView, Cfg>>;
  errors: { view: CfgView; line: number; message: string }[];
  py?: PyProgram;
}

/** Read all three views back from what is stored, each on its own. */
export function readViews(pseudo: CodeLine[], py: CodeLine[], scene: Scene): Parsed {
  const cfgs: Parsed['cfgs'] = {};
  const errors: Parsed['errors'] = [];
  let prog: PyProgram | undefined;
  const run = <T,>(view: CfgView, f: () => T): T | undefined => {
    try {
      return f();
    } catch (e) {
      if (e instanceof SyntaxErr) { errors.push({ view, line: e.line, message: e.message }); return undefined; }
      throw e;
    }
  };
  run('pseudocode', () => (cfgs.pseudocode = pseudoToCfg(pseudo)));
  prog = run('python', () => parsePython(py));
  if (prog) cfgs.python = pyToCfg(prog, py);
  run('flowchart', () => (cfgs.flowchart = sceneToCfg(scene)));
  return { cfgs, errors, py: prog };
}

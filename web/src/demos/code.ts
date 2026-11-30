// Demo 4, Code: binary search dictated in plain English (build-spec M7).
//
// ONE IR node (the algorithm exactly as the student said it) with THREE projections derived
// from it: pseudocode, Python and a flowchart. Edits change only the IR, through typed ops;
// the projections are re-derived. Every statement has a stable id shared by all views.
//
// What is checked, and how each result is labelled (it is never more than the checker is):
//  - Structure: each view is read back from its OWN text (or drawn boxes) into a control-flow
//    graph, independently of the IR, and the graphs are compared. Agreement is Verified, and it
//    says only that the three views describe the same control flow. It does not say the
//    algorithm is right.
//  - Behaviour: the Python text is run by an in-browser interpreter (a Python subset, not
//    CPython) on the student's tests and on AI tests whose expected answers come from a plain
//    linear search. All pass: Consistent, never Verified (tests do not prove correctness).
//    A failing test is a Conflict with input, expected and got. Out of steps or time: Unchecked.
//  - Localisation: Ochiai spectrum over the statements passing and failing runs executed. A
//    heuristic: "most suspicious", never "the bug is".
// Report, don't fix: a missing step is never inserted. In scribe and assessment modes no test
// runs, nothing is localised and nothing is hinted (notation only).

import { AirStore, makeNode, newId } from '../core/air/store';
import { can } from '../core/air/policy';
import { canonical } from '../core/air/canonical';
import { GroundingCtx, GroundingRule } from '../core/air/grounding';
import { LedgerEntry } from '../core/air/ledger';
import { AirNode, Check, OpSpec, SourceRef, Verdict } from '../core/air/types';
import { entryBody, normaliseCommand } from '../core/edit';
import {
  AlgorithmPayload, CodeLine, Expr, FlowPayload, NAMES, RawPayload, Scene, Stmt, StudentTest, TYPES, TextPayload, clone,
} from './codeTypes';
import { allStmts, buildScene, describeScene, oneLine, printExpr, pythonSource, renderPseudo, renderPython } from './codeRender';
import { CfgView, Mismatch, Parsed, compareCfg, mismatchText, readViews } from './codeParse';
import { ORACLE_NOTE, Suspect, TestRun, aiTests, describeTest, guardsOf, localise, runSuite, studentTests } from './codeRun';

export { TYPES, NAMES };

// ------------------------------------------------------------------ the demo script
export const CODE_SCRIPT = {
  /** the natural first attempt: the loop runs while low is LESS than high (misses the last candidate) */
  natural:
    'Binary search. Inputs are items and target. Low is zero. High is length of items minus one. While low is less than high, set mid to floor of low plus high by two. If the item at mid equals the target, return mid. Otherwise if the item at mid is less than the target, set low to mid plus one. Otherwise set high to mid minus one. After the loop, return minus one.',
  /** the spec's bug: "if mid is less than the target, set high to mid minus one" */
  bug:
    'Binary search. Inputs are items and target. Low is zero. High is length of items minus one. While low is less than or equal to high, set mid to floor of low plus high by two. If the item at mid equals the target, return mid. Otherwise if mid is less than the target, set high to mid minus one. Otherwise set high to mid minus one. After the loop, return minus one.',
  /** no punctuation at all, "till" for while, Indian-English phrasing */
  indian:
    'binary search taking items and target low is zero high is length of items minus one till low is less than or equal to high set mid to floor of low plus high by two if the item at mid equals the target return mid otherwise if the item at mid is less than the target set low to mid plus one otherwise set high to mid minus one after the loop return minus one',
  studentTest: 'Test: in 1 3 5 7 find 7 expect 3',
  fixLoop: 'Change the loop condition to low less than or equal to high',
  breakCond: 'Change the condition on line 8 to the item at mid is less than the target',
  readLine: 'Read line 4',
  exportPy: 'Export Python',
  exportHtml: 'Export HTML',
  runTests: 'Run the tests',
  unreadable: 'Binary search. Inputs are items and target. Low is zero. Then wibble the flarp sideways. After the loop, return minus one.',
};

// ------------------------------------------------------------------ tokens
type TokKind = 'word' | 'num' | 'sym' | 'sep';
interface Tok {
  w: string; // lower-cased word, number text, or symbol
  s: number;
  e: number;
  kind: TokKind;
}
export function tokenize(raw: string): Tok[] {
  const text = raw.replace(/[‘’]/g, "'").replace(/[–—−]/g, '-');
  const re = /(\r?\n)|([A-Za-z_][A-Za-z0-9_']*)|(\d+(?:\.\d+)?)|(<=|>=|!=|==|:=|\/\/|[<>=+\-*/%()[\]])|([,.;:!?])|(\S)/g;
  const out: Tok[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const s = m.index;
    const e = s + m[0].length;
    if (m[1]) out.push({ w: '\n', s, e, kind: 'sep' });
    else if (m[2]) out.push({ w: m[2].toLowerCase(), s, e, kind: 'word' });
    else if (m[3]) out.push({ w: m[3], s, e, kind: 'num' });
    else if (m[4]) out.push({ w: m[4], s, e, kind: 'sym' });
    else if (m[5]) out.push({ w: m[5], s, e, kind: 'sep' });
    else out.push({ w: m[6], s, e, kind: 'sym' });
  }
  return out;
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};
const numWord = (w: string): number | undefined => (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, w) ? NUMBER_WORDS[w] : undefined);
const PY_KEYWORDS = new Set(['false', 'none', 'true', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield', 'len']);
/** words that can never be a variable name in the spoken grammar */
const RESERVED = new Set([
  'set', 'to', 'is', 'are', 'equals', 'equal', 'less', 'greater', 'than', 'or', 'and', 'not', 'plus', 'minus', 'times', 'into', 'over', 'divided', 'multiplied', 'by',
  'mod', 'modulo', 'if', 'then', 'otherwise', 'else', 'elif', 'while', 'till', 'until', 'do', 'return', 'returns', 'after', 'end', 'loop', 'repeat', 'floor', 'of', 'at',
  'let', 'be', 'becomes', 'gets', 'increase', 'decrease', 'increment', 'decrement', 'initialise', 'initialize', 'test', 'the', 'length', 'len', 'size', 'open', 'close', 'bracket',
  ...Object.keys(NUMBER_WORDS),
]);
const STARTERS = new Set(['set', 'let', 'if', 'otherwise', 'else', 'elif', 'while', 'till', 'until', 'return', 'returns', 'after', 'increase', 'decrease', 'increment', 'decrement', 'initialise', 'initialize', 'test', 'repeat', 'end']);
const ITEM_WORDS = new Set(['item', 'items', 'element', 'elements', 'entry', 'entries', 'value', 'values']);
const FILLERS = new Set(['a', 'an', 'the', 'and', 'sorted', 'list', 'lists', 'array', 'arrays', 'of', 'numbers', 'number', 'integers', 'integer', 'to', 'for', 'in', 'on', 'with', 'called', 'named', 'search', 'also']);

const TERMINATORS = ['.', ';', '\n', '!', '?'];
const IMPERATIVE = new Set(['set', 'let', 'return', 'returns', 'increase', 'decrease', 'increment', 'decrement', 'initialise', 'initialize', 'test']);
const CONDITIONAL = new Set(['if', 'while', 'till', 'until', 'repeat']);
/** words that hedge, negate, condition or contrast: a clause after one of them belongs to it, so it is never split off */
export const HEDGES = new Set(['unless', 'if', 'while', 'until', 'till', 'when', 'whenever', 'only', 'except', 'but', 'because', 'since', 'without', 'not', 'never', 'no', 'nor', 'neither', "don't", 'dont', "doesn't", 'doesnt', 'instead', 'or', 'after', 'before', 'maybe', 'perhaps', 'suppose', 'probably', 'might', 'should', 'could', 'would', "can't", 'cant', 'cannot', 'however', 'although', 'though', 'also', 'even', 'just', 'actually']);

class ParseErr extends Error {
  /** `short`: a stray marker (like "after the loop") that is kept alone, not with the rest of its sentence */
  constructor(public pos: number, message: string, public short = 0) {
    super(message);
  }
}

const validName = (w: string) => /^[a-z_][a-z0-9_]*$/.test(w) && !RESERVED.has(w) && !PY_KEYWORDS.has(w);

// ------------------------------------------------------------------ the English parser
class Parser {
  pos = 0;
  /** > 0 while reading the dividend of "floor of X by Y": a "divided by" there belongs to the floor */
  noDiv = 0;
  /** nodes made by a spoken "divided by": "low plus high divided by two" is ambiguous until the student groups it */
  wordedDiv = new WeakSet<object>();
  /** conditions the student grouped with brackets */
  grouped = new WeakSet<object>();
  /** the dictation has sentence ends: then an unread stretch runs to the end of its sentence */
  punctuated: boolean;
  constructor(public toks: Tok[], public src: string, public a: AlgorithmPayload) {
    this.punctuated = toks.some((t) => t.kind === 'sep' && TERMINATORS.includes(t.w));
  }

  cur = (): Tok | undefined => this.toks[this.pos];
  at = (...ws: string[]) => { const t = this.cur(); return !!t && t.kind === 'word' && ws.includes(t.w); };
  atSym = (...ws: string[]) => { const t = this.cur(); return !!t && t.kind === 'sym' && ws.includes(t.w); };
  /** the phrase starting at the current token, e.g. phrase('less', 'than') */
  phrase = (...ws: string[]) => ws.every((w, i) => { const t = this.toks[this.pos + i]; return !!t && t.kind === 'word' && t.w === w; });
  take = (n = 1) => { this.pos += n; };
  eat = (...ws: string[]) => { if (this.at(...ws)) { this.pos++; return true; } return false; };
  eatPhrase = (...ws: string[]) => { if (this.phrase(...ws)) { this.pos += ws.length; return true; } return false; };
  skipSeps() { while (this.cur()?.kind === 'sep') this.pos++; }
  eof = () => this.pos >= this.toks.length;
  fail(msg: string, at = this.pos): never {
    throw new ParseErr(at, msg);
  }
  tokText(i: number) { const t = this.toks[i]; return t ? this.src.slice(t.s, t.e) : 'the end of the text'; }
  wordsBetween(a: number, b: number): string {
    return oneLine(this.src.slice(this.toks[a].s, this.toks[b].e));
  }
  newId(prefix = 's') {
    return `${prefix}${this.a.next++}`;
  }

  // ---- statement starts
  isStarter(i = this.pos): boolean {
    const t = this.toks[i];
    if (!t) return false;
    if (t.kind === 'sep') return false;
    if (t.kind !== 'word') return false;
    if (STARTERS.has(t.w)) return true;
    return this.isNameAssign(i);
  }
  /** "low is ...": a name followed by is / equals / becomes / gets / = */
  isNameAssign(i = this.pos): boolean {
    const t = this.toks[i];
    const n = this.toks[i + 1];
    return !!t && t.kind === 'word' && validName(t.w) && !!n && ((n.kind === 'word' && ['is', 'equals', 'becomes', 'gets'].includes(n.w)) || (n.kind === 'sym' && (n.w === '=' || n.w === ':=')));
  }
  /** "as long as", "keep going while", "loop while" start a loop, never a title */
  isLoopStart(i = this.pos): boolean {
    const w = (k: number) => { const t = this.toks[i + k]; return t && t.kind === 'word' ? t.w : ''; };
    return (w(0) === 'as' && w(1) === 'long' && w(2) === 'as') || (w(0) === 'keep' && w(1) === 'going') || (w(0) === 'loop' && w(1) === 'while');
  }
  isCloser(i = this.pos): boolean {
    const w = (k: number) => { const t = this.toks[i + k]; return t && t.kind === 'word' ? t.w : ''; };
    if (w(0) === 'after' && (w(1) === 'loop' || (w(1) === 'the' && w(2) === 'loop'))) return true;
    if (w(0) === 'end' && ['while', 'loop', 'endwhile'].includes(w(1))) return true;
    if (w(0) === 'end' && w(1) === 'of' && (w(2) === 'loop' || (w(2) === 'the' && w(3) === 'loop'))) return true;
    if (w(0) === 'outside' && (w(1) === 'loop' || (w(1) === 'the' && w(2) === 'loop'))) return true;
    if (w(0) === 'when' && w(1) === 'the' && w(2) === 'loop' && ['ends', 'finishes', 'is', 'terminates', 'exits'].includes(w(3))) return true;
    if (w(0) === 'endwhile') return true;
    return false;
  }
  closerLen(i = this.pos): number {
    const w = (k: number) => { const t = this.toks[i + k]; return t && t.kind === 'word' ? t.w : ''; };
    if (w(0) === 'after' || w(0) === 'outside') return w(1) === 'the' ? 3 : 2;
    if (w(0) === 'end' && w(1) === 'of') return w(2) === 'the' ? 4 : 3;
    if (w(0) === 'end') return 2;
    if (w(0) === 'when') return 4;
    return 1;
  }
  consumeCloser() {
    this.pos += this.closerLen();
  }
  /** is the next token a clear end of a step: the end, a sentence end, or the start of another step? */
  atBoundary(extra: string[] = []): boolean {
    let i = this.pos;
    while (this.toks[i]?.kind === 'sep' && this.toks[i].w === ',') i++;
    const t = this.toks[i];
    if (!t || t.kind === 'sep') return true;
    if (t.kind !== 'word') return false;
    const startAt = (k: number) => {
      let j = k;
      while (this.toks[j]?.kind === 'sep' && this.toks[j].w === ',') j++;
      const u = this.toks[j];
      return !!u && u.kind === 'word' && (STARTERS.has(u.w) || this.isNameAssign(j) || this.isCloser(j) || this.isLoopStart(j));
    };
    if (STARTERS.has(t.w) || this.isNameAssign(i) || this.isCloser(i) || this.isLoopStart(i) || extra.includes(t.w)) return true;
    // an inputs sentence starts a new sentence too ("Binary search, inputs are items and target")
    if (PARAM_HEADS.some((h) => h.every((w, k) => this.toks[i + k]?.kind === 'word' && this.toks[i + k].w === w))) return true;
    if (t.w === 'then') return startAt(i + 1);
    if (t.w === 'and' && this.toks[i + 1]?.w === 'then') return startAt(i + 2);
    return false;
  }
  /**
   * Is a step finished? Where the dictation has sentence ends, a step ends at one (or at "otherwise", a closer, "then" + a
   * step, or a comma + another step). A conditional word ("if", "while", ...) after a step without a separator is never
   * "the next step": it is a guard or a hedge, so the sentence is only partly understood. Without any sentence ends,
   * a step word starts the next step, except that a conditional word counts only when it starts a whole step with a body.
   */
  afterLeaf(leaf?: Stmt): boolean {
    let i = this.pos;
    let comma = false;
    while (this.toks[i]?.kind === 'sep' && this.toks[i].w === ',') { i++; comma = true; }
    const t = this.toks[i];
    if (!t || t.kind === 'sep') return true;
    if (t.kind !== 'word') return false;
    if (['otherwise', 'else', 'elif'].includes(t.w) || this.isCloser(i)) return true;
    const imperativeAt = (k: number) => {
      let j = k;
      while (this.toks[j]?.kind === 'sep' && this.toks[j].w === ',') j++;
      const u = this.toks[j];
      return !!u && u.kind === 'word' && (IMPERATIVE.has(u.w) || this.isNameAssign(j));
    };
    if (this.punctuated) {
      if (t.w === 'then') return imperativeAt(i + 1);
      if (t.w === 'and' && this.toks[i + 1]?.w === 'then') return imperativeAt(i + 2);
      if (PARAM_HEADS.some((h) => h.every((w, k) => this.toks[i + k]?.kind === 'word' && this.toks[i + k].w === w))) return comma;
      if (IMPERATIVE.has(t.w)) return true;
      return comma && this.isNameAssign(i);
    }
    if (CONDITIONAL.has(t.w) || this.isLoopStart(i)) return leaf?.k === 'return' ? false : this.canParseStepAt(i);
    return this.atBoundary();
  }
  /** would a whole step (with its body) read from token i? Nothing is kept. */
  canParseStepAt(i: number): boolean {
    const sp = this.pos;
    const sn = this.a.next;
    this.pos = i;
    try {
      this.stmtInner();
      return true;
    } catch (e) {
      if (!(e instanceof ParseErr)) throw e;
      return false;
    } finally {
      this.pos = sp;
      this.a.next = sn;
    }
  }
  /** where a whole step starting at token j ends, or -1 */
  stepEnd(j: number): number {
    const sp = this.pos;
    const sn = this.a.next;
    this.pos = j;
    try {
      this.stmtInner();
      return this.pos;
    } catch (e) {
      if (!(e instanceof ParseErr)) throw e;
      return -1;
    } finally {
      this.pos = sp;
      this.a.next = sn;
    }
  }
  /** "do" / "then" are keywords only when a step follows ("do set x"); "do not set x" keeps its "do" */
  eatLead(...ws: string[]): boolean {
    if (!this.at(...ws)) return false;
    let k = this.pos + 1;
    while (this.toks[k]?.kind === 'sep' && this.toks[k].w === ',') k++;
    const u = this.toks[k];
    if (u && u.kind === 'word' && (STARTERS.has(u.w) || this.isNameAssign(k) || this.isCloser(k) || this.isLoopStart(k))) {
      this.pos++;
      return true;
    }
    return false;
  }
  /** "Return zero if low is greater than high": a readable guard is read as `if c: step`; anything else is unread, whole */
  postfixGuard(s: Stmt, start: number): Stmt | undefined {
    let i = this.pos;
    if (this.toks[i]?.kind === 'sep' && this.toks[i].w === ',') i++;
    const t = this.toks[i];
    if (!t || t.kind !== 'word' || !['if', 'when', 'unless'].includes(t.w)) return undefined;
    // without sentence ends, "set x to y if c return z" is a step followed by a whole if-step
    if (!this.punctuated && s.k === 'assign' && t.w === 'if' && this.canParseStepAt(i)) return undefined;
    this.pos = i + 1;
    const c = this.cond();
    const end = this.pos - 1;
    // the guard must end its sentence: "... unless c return x" could guard the next step too, so it is not guessed
    const nx = this.toks[this.pos];
    const ends = !nx || (nx.kind === 'sep' && TERMINATORS.includes(nx.w)) || (nx.kind === 'word' && (['otherwise', 'else', 'elif'].includes(nx.w) || this.isCloser(this.pos)));
    if (!ends) this.fail(`I could not read "${this.tokText(this.pos)}" after that condition`);
    return { id: this.newId(), k: 'if', cond: t.w === 'unless' ? { k: 'not', e: c } : c, then: [s], orelse: [], words: this.wordsBetween(start, end) };
  }
  /** a condition ends at a comma or sentence end (its body follows), or at a clear step word */
  condEnds(extra: string[]): boolean {
    const t = this.cur();
    return !t || t.kind === 'sep' || this.atBoundary(extra);
  }
  /** "if unless low is zero": a bare name as a condition, straight into an assignment, is junk before a step, not a condition */
  bareThenAssign(c: Expr): boolean {
    return (c.k === 'var' || c.k === 'num') && this.isNameAssign();
  }
  /** a step is over: anything left in its sentence means the sentence was only partly understood */
  endStep(leaf?: Stmt) {
    if (!this.afterLeaf(leaf)) {
      let i = this.pos;
      while (this.toks[i]?.kind === 'sep' && this.toks[i].w === ',') i++;
      this.fail(`I could not read "${this.tokText(i)}" after this step`, i);
    }
  }
  /** a name that can be a variable */
  name(): string {
    const t = this.cur();
    if (!t || t.kind !== 'word') return this.fail(`I expected a variable name but found ${t ? `"${this.tokText(this.pos)}"` : 'the end of the sentence'}`);
    if (PY_KEYWORDS.has(t.w) && !RESERVED.has(t.w)) return this.fail(`"${t.w}" is a Python keyword, so it cannot be a variable name`);
    if (!validName(t.w)) return this.fail(`"${this.tokText(this.pos)}" cannot be used as a variable name here`);
    this.pos++;
    return t.w;
  }

  // ---- expressions
  listVar(): string | undefined {
    return this.a.params[0];
  }
  additive(): Expr {
    let l = this.mul();
    for (;;) {
      const spoken = this.at('plus', 'minus');
      if (spoken || this.atSym('+', '-')) {
        const op = this.cur()!.w === 'plus' || this.cur()!.w === '+' ? '+' : '-';
        this.take();
        const r = this.mul();
        if (spoken && this.wordedDiv.has(r)) {
          return this.fail('"plus/minus ... divided by" can mean two things: only the last value divided, or the whole sum divided. Say "low plus the quantity high divided by two" for the first, or "low plus high, the whole divided by two" (or "floor of low plus high by two") for the second');
        }
        l = { k: 'bin', op, l, r };
      } else break;
    }
    return this.noDiv ? l : this.wholeDivide(l);
  }
  /** "low plus high, the whole divided by two" */
  private wholeDivide(l: Expr): Expr {
    let i = this.pos;
    while (this.toks[i]?.kind === 'sep' && this.toks[i].w === ',') i++;
    if (!(this.toks[i]?.w === 'the' && this.toks[i + 1]?.w === 'whole')) return l;
    this.pos = i + 2;
    if (this.phrase('divided', 'by')) this.take(2);
    else if (this.at('by', 'over') || this.atSym('/')) this.take();
    else return this.fail('"the whole" needs "divided by" and a divisor, for example "low plus high, the whole divided by two"');
    return { k: 'bin', op: '/', l, r: this.unary() };
  }
  mul(): Expr {
    let l = this.unary();
    for (;;) {
      if (this.at('times', 'into') || this.atSym('*')) { this.take(); l = { k: 'bin', op: '*', l, r: this.unary() }; }
      else if (this.phrase('multiplied', 'by')) { this.take(2); l = { k: 'bin', op: '*', l, r: this.unary() }; }
      else if (!this.noDiv && (this.phrase('divided', 'by') || this.at('by', 'over'))) { this.take(this.phrase('divided', 'by') ? 2 : 1); l = { k: 'bin', op: '/', l, r: this.unary() }; this.wordedDiv.add(l); }
      else if (!this.noDiv && this.atSym('/')) { this.take(); l = { k: 'bin', op: '/', l, r: this.unary() }; }
      else if (this.atSym('//')) { this.take(); l = { k: 'bin', op: '//', l, r: this.unary() }; }
      else if (this.at('mod', 'modulo') || this.atSym('%')) { this.take(); l = { k: 'bin', op: '%', l, r: this.unary() }; }
      else return l;
    }
  }
  unary(): Expr {
    if (this.at('minus') || this.atSym('-')) { this.take(); return { k: 'neg', e: this.unary() }; }
    return this.atom();
  }
  atom(): Expr {
    if (this.phrase('the', 'quantity')) {
      this.take(2);
      const q = this.mul();
      this.wordedDiv.delete(q); // grouped on purpose
      return q;
    }
    this.eat('the');
    const t = this.cur();
    if (!t) return this.fail('the sentence ends where a value should be');
    if (t.kind === 'num') {
      const v = t.w.includes('.') ? parseFloat(t.w) : parseInt(t.w, 10);
      if (!Number.isSafeInteger(Math.trunc(v)) || !/^\d+(\.\d+)?$/.test(String(v))) return this.fail(`the number ${t.w.slice(0, 20)}${t.w.length > 20 ? '...' : ''} is too large or too long for me to keep exactly`);
      this.take();
      return t.w.includes('.') ? { k: 'num', v, f: true } : { k: 'num', v };
    }
    if (t.kind === 'sym' && t.w === '(') {
      this.take();
      const keep = this.noDiv;
      this.noDiv = 0;
      const e = this.additive();
      this.noDiv = keep;
      if (!this.atSym(')')) return this.fail('a bracket was opened and not closed');
      this.take();
      return e;
    }
    if (t.kind !== 'word') return this.fail(`I cannot read "${this.tokText(this.pos)}" here`);
    if (this.phrase('open', 'bracket') || this.phrase('open', 'brackets')) {
      this.take(2);
      const keep = this.noDiv;
      this.noDiv = 0;
      const e = this.additive();
      this.noDiv = keep;
      if (!this.eatPhrase('close', 'bracket')) return this.fail('a bracket was opened and not closed');
      return e;
    }
    if (numWord(t.w) !== undefined) { this.take(); return { k: 'num', v: numWord(t.w)! }; }
    if (t.w === 'true' || t.w === 'false') { this.take(); return { k: 'bool', v: t.w === 'true' }; }
    if (t.w === 'floor') {
      this.take();
      this.eat('of');
      this.noDiv++;
      const l = this.additive();
      this.noDiv--;
      if (this.phrase('divided', 'by')) this.take(2);
      else if (this.at('by', 'over') || this.atSym('/')) this.take();
      else return this.fail('"floor of" needs "by" (or "divided by") and a divisor, for example "floor of low plus high by two"');
      return { k: 'bin', op: '//', l, r: this.unary() };
    }
    if (t.w === 'len' && this.toks[this.pos + 1]?.w === '(') {
      this.take(2);
      const arg = this.additive();
      if (!this.atSym(')')) return this.fail('a bracket was opened and not closed');
      this.take();
      return { k: 'len', arg };
    }
    if (['length', 'len', 'size'].includes(t.w)) {
      this.take();
      if (!this.eat('of')) return this.fail(`"${t.w}" needs "of" and a list, for example "length of items"`);
      return { k: 'len', arg: this.atom() };
    }
    if (t.w === 'middle' && ITEM_WORDS.has(this.toks[this.pos + 1]?.w ?? '')) {
      this.take(2);
      const arr = this.listVar();
      if (!arr) return this.fail('"the middle item" needs a list, and no inputs were named');
      return { k: 'index', arr: { k: 'var', name: arr }, idx: { k: 'var', name: 'mid' } };
    }
    if (ITEM_WORDS.has(t.w) && this.toks[this.pos + 1]?.w === 'at') {
      this.take(2);
      this.eat('index', 'position', 'location');
      const idx = this.unary();
      const list = this.listVar();
      const arr = list ?? (t.w.endsWith('s') && t.w !== 'item' ? t.w : undefined);
      if (!arr) return this.fail(`"the ${t.w} at ..." needs a list, and no inputs were named`);
      return { k: 'index', arr: { k: 'var', name: arr }, idx };
    }
    const nm = this.name();
    let e: Expr = { k: 'var', name: nm };
    while (this.atSym('[')) {
      this.take();
      const idx = this.additive();
      if (!this.atSym(']')) return this.fail('a square bracket was opened and not closed');
      this.take();
      e = { k: 'index', arr: e, idx };
    }
    return e;
  }

  // ---- conditions
  cond(): Expr {
    let l = this.andC();
    while (this.at('or') && !this.starterAfter(1)) {
      this.take();
      const r = this.andC();
      if ((l.k === 'and' && !this.grouped.has(l)) || (r.k === 'and' && !this.grouped.has(r))) {
        return this.fail('a condition that mixes "and" with "or" can be read two ways. Put one pair in brackets, for example "open bracket low is 1 and high is 2 close bracket or mid is 3", or use separate if steps');
      }
      l = { k: 'or', l, r };
    }
    return l;
  }
  private starterAfter(k: number) {
    const t = this.toks[this.pos + k];
    return !t || t.kind === 'sep' || (t.kind === 'word' && (STARTERS.has(t.w) || t.w === 'then'));
  }
  andC(): Expr {
    let l = this.notC();
    while (this.at('and') && !this.starterAfter(1)) { this.take(); l = { k: 'and', l, r: this.notC() }; }
    return l;
  }
  notC(): Expr {
    if (this.at('not')) { this.take(); return { k: 'not', e: this.notC() }; }
    if (this.atSym('(') || this.phrase('open', 'bracket')) {
      // a bracketed condition: "open bracket low is 1 and high is 2 close bracket"
      const save = this.pos;
      this.take(this.atSym('(') ? 1 : 2);
      try {
        const inner = this.cond();
        const closed = this.atSym(')') ? (this.take(), true) : this.eatPhrase('close', 'bracket');
        const boolish = inner.k === 'and' || inner.k === 'or' || inner.k === 'not' || (inner.k === 'bin' && ['<', '<=', '>', '>=', '==', '!='].includes(inner.op));
        const t = this.cur();
        const opAhead = !!t && ((t.kind === 'sym' && ['<', '<=', '>', '>=', '==', '=', '!=', '+', '-', '*', '/', '%', '//'].includes(t.w)) || (t.kind === 'word' && ['is', 'are', 'equals', 'equal', 'plus', 'minus', 'times', 'into', 'over', 'divided', 'multiplied', 'by', 'mod', 'modulo', 'less', 'greater', 'at', 'not'].includes(t.w)));
        if (closed && boolish && !opAhead) {
          this.grouped.add(inner);
          return inner;
        }
      } catch (e) {
        if (!(e instanceof ParseErr)) throw e;
      }
      this.pos = save;
    }
    return this.cmp();
  }
  cmp(): Expr {
    const l = this.additive();
    const op = this.cmpOp();
    if (!op) return l;
    return { k: 'bin', op, l, r: this.additive() };
  }
  cmpOp(): '<' | '<=' | '>' | '>=' | '==' | '!=' | undefined {
    const save = this.pos;
    if (this.cur()?.kind === 'sym') {
      const s = this.cur()!.w;
      const m: Record<string, '<' | '<=' | '>' | '>=' | '==' | '!='> = { '<': '<', '<=': '<=', '>': '>', '>=': '>=', '==': '==', '=': '==', '!=': '!=' };
      if (s in m) { this.take(); return m[s]; }
      return undefined;
    }
    const isWord = this.eat('is', 'are');
    const tryPhrases = (): ReturnType<Parser['cmpOp']> => {
      const lt = this.phrase('less', 'than') || this.phrase('lesser', 'than') || this.phrase('smaller', 'than') || this.phrase('fewer', 'than');
      if (lt) { this.take(2); if (this.eatPhrase('or', 'equal', 'to') || this.eatPhrase('or', 'equals')) return '<='; return '<'; }
      const gt = this.phrase('greater', 'than') || this.phrase('more', 'than') || this.phrase('bigger', 'than') || this.phrase('larger', 'than');
      if (gt) { this.take(2); if (this.eatPhrase('or', 'equal', 'to') || this.eatPhrase('or', 'equals')) return '>='; return '>'; }
      if (this.phrase('at', 'most') || this.phrase('no', 'more', 'than')) { this.take(this.phrase('at', 'most') ? 2 : 3); return '<='; }
      if (this.phrase('at', 'least') || this.phrase('no', 'less', 'than')) { this.take(this.phrase('at', 'least') ? 2 : 3); return '>='; }
      if (this.phrase('not', 'equal', 'to') || this.phrase('not', 'equal')) { this.take(this.phrase('not', 'equal', 'to') ? 3 : 2); return '!='; }
      if (this.phrase('different', 'from')) { this.take(2); return '!='; }
      if (this.phrase('equal', 'to')) { this.take(2); return '=='; }
      if (this.at('equals', 'equal')) { this.take(); return '=='; }
      return undefined;
    };
    const p = tryPhrases();
    if (p) return p;
    if (isWord) {
      if (this.at('not') && !this.starterAfter(1)) { this.take(); return '!='; }
      if (this.starterAfter(0)) return this.fail('"is" needs something to compare with');
      return '==';
    }
    this.pos = save;
    return undefined;
  }

  // ---- statements
  /** one statement (which may be a compound statement) */
  stmt(): Stmt {
    this.skipSeps();
    const start = this.pos;
    const s = this.stmtInner();
    // a step must end where its sentence ends: leftover words mean it was only partly understood
    if (s.k === 'assign' || s.k === 'return') {
      const g = this.postfixGuard(s, start);
      if (g) return g;
      this.endStep(s);
    }
    return s;
  }
  private stmtInner(): Stmt {
    this.skipSeps();
    const start = this.pos;
    const t = this.cur();
    if (!t) return this.fail('the sentence ends too early');
    if (t.kind !== 'word') return this.fail(`I cannot start a step with "${this.tokText(this.pos)}"`);
    if (t.w === 'if') return this.parseIf(false);
    if (['while', 'till', 'until'].includes(t.w) || this.phrase('as', 'long', 'as') || this.phrase('repeat', 'while') || this.phrase('repeat', 'until') || this.phrase('keep', 'going', 'while') || this.phrase('loop', 'while')) return this.parseLoop();
    if (t.w === 'return' || t.w === 'returns') {
      this.take();
      let expr: Expr | undefined;
      const n = this.cur();
      if (n && n.kind !== 'sep' && !this.isStarter() && !this.isCloser()) expr = this.additive();
      return { id: this.newId(), k: 'return', expr, words: this.wordsBetween(start, this.pos - 1) };
    }
    if (['set', 'initialise', 'initialize'].includes(t.w) || (t.w === 'let' && this.toks[this.pos + 1]?.kind === 'word')) {
      this.take();
      const nm = this.name();
      if (this.eat('to', 'as', 'be')) { /* set x to ... */ }
      else if (this.atSym('=', ':=')) this.take();
      else if (this.eat('equal', 'equals')) this.eat('to');
      else return this.fail(`after "${t.w} ${nm}" I expected "to" and a value`);
      return { id: this.newId(), k: 'assign', name: nm, expr: this.additive(), words: this.wordsBetween(start, this.pos - 1) };
    }
    if (['increase', 'decrease'].includes(t.w)) {
      this.take();
      const nm = this.name();
      if (!this.eat('by')) return this.fail(`after "${t.w} ${nm}" I expected "by" and an amount`);
      const amount = this.additive();
      return { id: this.newId(), k: 'assign', name: nm, expr: { k: 'bin', op: t.w === 'increase' ? '+' : '-', l: { k: 'var', name: nm }, r: amount }, words: this.wordsBetween(start, this.pos - 1) };
    }
    if (['increment', 'decrement'].includes(t.w)) {
      this.take();
      const nm = this.name();
      return { id: this.newId(), k: 'assign', name: nm, expr: { k: 'bin', op: t.w === 'increment' ? '+' : '-', l: { k: 'var', name: nm }, r: { k: 'num', v: 1 } }, words: this.wordsBetween(start, this.pos - 1) };
    }
    if (t.w === 'otherwise' || t.w === 'else' || t.w === 'elif') return this.fail(`"${t.w}" has no "if" before it`);
    if (this.isCloser()) throw new ParseErr(this.pos, 'this marks the end of a loop, but there is no open loop', this.closerLen());
    if (this.isNameAssign()) {
      const nm = this.name();
      this.take(); // is | equals | becomes | gets | = | :=
      this.eat('equal');
      this.eat('to');
      return { id: this.newId(), k: 'assign', name: nm, expr: this.additive(), words: this.wordsBetween(start, this.pos - 1) };
    }
    return this.fail(`I do not know how to read "${this.tokText(this.pos)}" as the start of a step`);
  }

  private branchBody(): Stmt[] {
    const body = [this.stmt()];
    for (;;) {
      const save = this.pos;
      this.skipSeps();
      if (this.at('then') || (this.at('and') && this.toks[this.pos + 1]?.w === 'then')) {
        this.pos += this.at('and') ? 2 : 1;
        body.push(this.stmt());
      } else { this.pos = save; return body; }
    }
  }
  private parseIf(afterElif: boolean): Stmt {
    const start = this.pos;
    if (!afterElif) this.take(); // if
    const cond = this.cond();
    const end = this.pos - 1;
    if (!this.condEnds(['then']) || this.bareThenAssign(cond)) this.fail(`I could not read "${this.tokText(this.pos)}" after that condition`);
    this.skipSeps();
    this.eatLead('then');
    const then = this.branchBody();
    let orelse: Stmt[] = [];
    const save = this.pos;
    this.skipSeps();
    if (this.at('otherwise', 'else', 'elif')) {
      const kw = this.cur()!.w;
      this.take();
      this.skipSeps();
      if (kw === 'elif') orelse = [this.parseIf(true)];
      else if (this.at('if')) orelse = [this.parseIf(false)];
      else orelse = this.branchBody();
    } else this.pos = save;
    const keep = this.pos;
    this.skipSeps();
    if (!this.eatPhrase('end', 'if') && !this.eat('endif')) this.pos = keep;
    return { id: this.newId(), k: 'if', cond, then, orelse, words: this.wordsBetween(start, end) };
  }
  private parseLoop(): Stmt {
    const start = this.pos;
    let until = false;
    if (this.phrase('as', 'long', 'as')) this.take(3);
    else if (this.phrase('repeat', 'while') || this.phrase('loop', 'while')) this.take(2);
    else if (this.phrase('repeat', 'until')) { this.take(2); until = true; }
    else if (this.phrase('keep', 'going', 'while')) this.take(3);
    else { until = this.at('until'); this.take(); }
    const c = this.cond();
    const end = this.pos - 1;
    if (!this.condEnds(['do', 'then']) || this.bareThenAssign(c)) this.fail(`I could not read "${this.tokText(this.pos)}" after that condition`);
    this.skipSeps();
    this.eatLead('do', 'then');
    const body = this.seq(true);
    if (this.isCloser()) this.consumeCloser();
    if (!body.length) return this.fail('this loop has no steps inside it', start);
    return { id: this.newId(), k: 'while', cond: until ? { k: 'not', e: c } : c, body, words: this.wordsBetween(start, end) };
  }

  /** statements up to the end of the text, or (inside a loop) a closer or an "otherwise" that belongs to an outer if */
  seq(inLoop: boolean): Stmt[] {
    const out: Stmt[] = [];
    for (;;) {
      this.skipSeps();
      if (this.eof()) break;
      if (inLoop && (this.isCloser() || this.at('otherwise', 'else', 'elif'))) break;
      const start = this.pos;
      try {
        out.push(this.stmt());
      } catch (e) {
        if (!(e instanceof ParseErr)) throw e;
        out.push(this.rawFrom(start, e));
      }
    }
    return out;
  }
  /** never lose words: keep the unread stretch as typed, up to the next sentence or step */
  rawFrom(start: number, e: ParseErr): Stmt {
    let j = start + 1;
    if (e.short) j = start + e.short;
    else {
      // the whole sentence goes with it. With no sentence ends in the dictation, up to the next clear step; a failed
      // if/while header takes its body (the first step keyword after it) along.
      const head = this.toks[start].kind === 'word' && ['if', 'while', 'till', 'until', 'otherwise', 'else', 'elif', 'as', 'repeat', 'keep', 'loop'].includes(this.toks[start].w);
      // without sentence ends the unread words may qualify the step after them ("never low is zero", "low is one banana
      // set high to two"), so that step goes with them: swallowing too much is safer than an unspoken or unguarded step
      let swallow = true;
      while (j < this.toks.length) {
        const t = this.toks[j];
        if (t.kind === 'sep' && TERMINATORS.includes(t.w)) break;
        if (!this.punctuated && t.kind === 'word') {
          if (HEDGES.has(t.w)) { j = this.toks.length; break; } // a hedge takes the rest of the dictation with it
          if (this.isStarter(j) || this.isCloser(j)) {
            if (swallow && !this.isCloser(j)) {
              swallow = false;
              const end = this.stepEnd(j);
              j = end > j ? end : j + 1;
              continue;
            }
            break;
          }
        }
        j++;
      }
    }
    const lastTok = this.toks[Math.max(start, j - 1)];
    const text = oneLine(this.src.slice(this.toks[start].s, lastTok.e));
    this.pos = j;
    const id = this.newId();
    return { id, k: 'raw', text, reason: `${e.message}` };
  }
}

// ------------------------------------------------------------------ headers and tests
const TITLE_FILLERS = new Set(['write', 'implement', 'design', 'the', 'a', 'an', 'algorithm', 'function', 'program', 'code', 'for', 'to', 'explain', 'describe', 'lets', "let's", 'we', 'will', 'are', 'going', 'is', 'about', 'on', 'now', 'next', 'first', 'okay', 'ok', 'so']);
const LEAD_INS = new Set(['taking', 'takes', 'of', 'on', 'for', 'with', 'given', 'using', 'that', 'which', 'inputs', 'input', 'parameters', 'arguments']);
const PARAM_HEADS = [['inputs', 'are'], ['inputs', 'is'], ['input', 'is'], ['input', 'are'], ['parameters', 'are'], ['arguments', 'are'], ['it', 'takes'], ['we', 'are', 'given'], ['we', 'are', 'given'], ['takes'], ['taking'], ['given'], ['inputs'], ['input'], ['parameters'], ['arguments']];

export const snakeName = (title: string): string => {
  const n = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'algorithm';
  const safe = /^[0-9]/.test(n) ? `a_${n}` : n;
  return PY_KEYWORDS.has(safe) ? `${safe}_` : safe;
};

/** Titles are accepted only when they are clearly titles: a known algorithm name, or an explicit form. */
export const KNOWN_TITLES = ['binary search', 'linear search', 'sequential search', 'bubble sort', 'selection sort', 'insertion sort', 'merge sort', 'quick sort', 'greatest common divisor', 'factorial', 'fibonacci'];
const TITLE_LEAD = new Set(['write', 'implement', 'design', 'the', 'a', 'an', 'lets', "let's", 'we', 'will', 'now', 'next', 'first', 'okay', 'ok', 'so', 'explain', 'describe', 'about', 'is', 'are', 'going', 'to']);
export function titleOf(words: string[]): string | undefined {
  let w = [...words];
  while (w.length && TITLE_LEAD.has(w[0])) w.shift();
  if (w.length > 1 && w[0] === 'title') return w.slice(1).join(' ');
  if (w.length > 2 && ['algorithm', 'function', 'program'].includes(w[0]) && ['for', 'called', 'named', 'of'].includes(w[1])) return w.slice(2).join(' ');
  if (w.length > 1 && ['algorithm', 'function', 'program'].includes(w[w.length - 1])) return w.slice(0, -1).join(' ');
  while (w.length && ['algorithm', 'function', 'program', 'for'].includes(w[0])) w.shift();
  return KNOWN_TITLES.includes(w.join(' ')) ? w.join(' ') : undefined;
}

function paramList(p: Parser): string[] {
  const names: string[] = [];
  let justName = false; // two names in a row with nothing between them are not a list
  for (;;) {
    const t = p.cur();
    if (!t) break;
    if (t.kind === 'sep' && t.w === ',') { p.take(); justName = false; continue; }
    if (t.kind !== 'word') break;
    if (FILLERS.has(t.w)) {
      // "a" is an article in "a sorted list items", but a name in "inputs are a and b"
      const nx = p.toks[p.pos + 1];
      const lone = t.w === 'a' && (!nx || nx.kind === 'sep' || (nx.kind === 'word' && nx.w === 'and'));
      if (!lone) { p.take(); justName = false; continue; }
    }
    if (p.isStarter() || p.isCloser()) break;
    if (!validName(t.w) || justName) break;
    names.push(t.w);
    justName = true;
    p.take();
  }
  return [...new Set(names)];
}

function parseTest(p: Parser, start: number): StudentTest {
  p.take(); // test
  p.eat('case');
  while (p.cur()?.kind === 'sep') p.take();
  const number = (): number => {
    let neg = false;
    if (p.at('minus') || p.atSym('-')) { p.take(); neg = true; }
    const t = p.cur();
    if (t?.kind === 'num' && !t.w.includes('.')) {
      const v = parseInt(t.w, 10);
      if (!Number.isSafeInteger(v)) return p.fail('a test number is too large for me to keep exactly');
      p.take();
      return neg ? -v : v;
    }
    if (t?.kind === 'word' && numWord(t.w) !== undefined) { p.take(); return neg ? -numWord(t.w)! : numWord(t.w)!; }
    return p.fail(`a test needs whole numbers, and I found ${t ? `"${p.tokText(p.pos)}"` : 'nothing'}`);
  };
  p.eat('in', 'on', 'with', 'for', 'list', 'array', 'items', 'input');
  p.eat('list', 'array', 'items');
  const items: number[] = [];
  const FIND = ['find', 'search', 'target', 'look', 'looking', 'seek', 'finding', 'searching'];
  if (p.at('empty')) { p.take(); p.eat('list', 'array'); }
  else {
    while (!p.eof() && !p.at(...FIND)) {
      if (p.cur()?.kind === 'sep' || p.at('and')) { p.take(); continue; }
      items.push(number());
    }
  }
  if (!p.at(...FIND)) return p.fail('a test needs "find" and the number to look for, for example "test: in 1 3 5 7 find 7 expect 3"');
  p.take();
  p.eat('for');
  p.eat('the');
  p.eat('target');
  while (p.cur()?.kind === 'sep') p.take();
  const target = number();
  while (p.cur()?.kind === 'sep') p.take();
  if (!(p.at('expect', 'expected', 'expecting', 'returns', 'gives', 'result', 'answer') || p.phrase('should', 'give') || p.phrase('should', 'return') || p.phrase('should', 'be'))) return p.fail('a test needs "expect" and the expected answer');
  if (p.at('should')) p.take(2); else p.take();
  p.eat('is', 'be', 'the');
  p.eat('answer', 'result', 'index');
  while (p.cur()?.kind === 'sep') p.take();
  let expect: number;
  if (p.phrase('not', 'found') || p.at('none', 'nothing') ) { p.take(p.at('not') ? 2 : 1); expect = -1; }
  else expect = number();
  p.endStep();
  return { id: p.newId('t'), items, target, expect, words: p.wordsBetween(start, p.pos - 1) };
}

/**
 * Add one dictation to the algorithm (or start it). A string means nothing at all could be
 * read and there is no algorithm yet (the caller keeps the words raw, in the review queue).
 * Anything that cannot be read inside an algorithm becomes a visible "unread" step: the
 * views never look complete when a sentence was dropped.
 */
export function addDictation(base: AlgorithmPayload | undefined, text: string): AlgorithmPayload | string {
  const a: AlgorithmPayload = base ? clone(base) : { kind: 'algorithm', title: '', name: '', params: [], headerWords: '', body: [], tests: [], next: 1 };
  const toks = tokenize(text);
  if (!toks.some((t) => t.kind === 'word' || t.kind === 'num')) return 'there are no words to read';
  const p = new Parser(toks, text, a);
  let understood = 0;
  let firstProblem = '';
  let titled = !!a.title;
  let hdrFirst = -1;
  let hdrLast = -1;
  while (!p.eof()) {
    p.skipSeps();
    if (p.eof()) break;
    const start = p.pos;
    const t = p.cur()!;
    const saved = { title: a.title, name: a.name, params: [...a.params], titled };
    try {
      if (t.kind === 'word' && t.w === 'test') {
        a.tests.push(parseTest(p, start));
        understood++;
        continue;
      }
      // an inputs sentence, at any time: "inputs are items and target"
      const head = t.kind === 'word' ? PARAM_HEADS.find((h) => p.phrase(...h)) : undefined;
      if (head) {
        p.take(head.length);
        const names = paramList(p);
        if (!names.length) p.fail('I did not find any input names after that');
        p.endStep();
        a.params = names;
        if (hdrFirst < 0) hdrFirst = start;
        hdrLast = p.pos - 1;
        understood++;
        continue;
      }
      // the title: only as the first sentence of a new algorithm
      if (!titled && !a.body.length && t.kind === 'word' && !p.isStarter() && !p.isCloser() && !p.isLoopStart()) {
        const words: string[] = [];
        let i = p.pos;
        while (i < toks.length && toks[i].kind === 'word' && !p.isStarter(i) && !p.isLoopStart(i) && words.length < 10) { words.push(toks[i].w); i++; }
        // only a clear title is a title: anything else ("Sort the list first.") is a step we cannot read, kept as typed.
        // The title ends at the first lead-in word ("taking", "of") that leaves a clear title before it, else at the sentence end.
        const cuts = [...words.map((w, k) => (k > 0 && LEAD_INS.has(w) ? k : -1)).filter((k) => k > 0), words.length];
        let kept: string[] | undefined;
        for (const cut of cuts) {
          const t = titleOf(words.slice(0, cut));
          if (t) { kept = t.split(' '); i = p.pos + cut; break; }
        }
        if (kept && kept.length >= 1 && kept.length <= 5 && i > p.pos) {
          p.pos = i;
          a.title = kept.join(' ');
          a.name = snakeName(a.title);
          titled = true;
          const lead = p.cur();
          if (lead?.kind === 'word' && LEAD_INS.has(lead.w) && !['inputs', 'input', 'parameters', 'arguments'].includes(lead.w)) {
            p.take();
            const names = paramList(p);
            if (names.length) a.params = names;
          }
          p.endStep();
          if (hdrFirst < 0) hdrFirst = start;
          hdrLast = Math.max(start, p.pos - 1);
          understood++;
          continue;
        }
      }
      // an ordinary step
      const s = p.stmt();
      a.body.push(s);
      if (s.k !== 'raw') understood++;
    } catch (e) {
      if (!(e instanceof ParseErr)) throw e;
      // a header sentence that was only partly understood changes nothing: it is kept whole as unread words
      a.title = saved.title;
      a.name = saved.name;
      a.params = saved.params;
      titled = saved.titled;
      const raw = p.rawFrom(start, e);
      if (raw.k === 'raw' && !firstProblem) firstProblem = raw.reason;
      a.body.push(raw);
    }
  }
  if (hdrFirst >= 0) a.headerWords = oneLine(`${a.headerWords} ${p.wordsBetween(hdrFirst, hdrLast)}`);
  if (!base && !understood) return firstProblem || 'I could not read this as an algorithm';
  if (!a.title) {
    a.title = 'algorithm';
    a.name = 'algorithm';
  }
  return a;
}

export const hasUnread = (a: AlgorithmPayload) => allStmts(a.body).some((s) => s.k === 'raw');
export const unreadOf = (a: AlgorithmPayload) => allStmts(a.body).filter((s): s is Extract<Stmt, { k: 'raw' }> => s.k === 'raw');

// ------------------------------------------------------------------ voice edits (pure, so grounding can replay them)
export type CodeEdit =
  | { refuse: string; code?: 'ambiguous_reference' }
  | { kind: 'cond' | 'leaf' | 'delete' | 'insert' | 'test'; payload: AlgorithmPayload; stmt?: string; label: string; removed?: number; words?: string };

const ORD: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const lineNo = (s: string) => (/^\d+$/.test(s) ? parseInt(s, 10) : ORD[s.toLowerCase()]);

export function findStmt(body: Stmt[], id: string): Stmt | undefined {
  return allStmts(body).find((s) => s.id === id);
}
function containing(body: Stmt[], id: string): Stmt[] | undefined {
  if (body.some((s) => s.id === id)) return body;
  for (const s of body) {
    const kids = s.k === 'if' ? [s.then, s.orelse] : s.k === 'while' ? [s.body] : [];
    for (const k of kids) {
      const r = containing(k, id);
      if (r) return r;
    }
  }
  return undefined;
}

/** Parse a condition on its own ("low less than or equal to high"). */
export function parseCondition(text: string, a: AlgorithmPayload): Expr | string {
  const toks = tokenize(text.replace(/[.?!]+$/, ''));
  const p = new Parser(toks, text, clone(a));
  try {
    while (p.at('if', 'while', 'till', 'until', 'otherwise', 'elif', 'else', 'so', 'when')) p.take();
    if (p.at('the') && p.toks[p.pos + 1]?.w === 'condition') p.take(2);
    p.eat('is');
    const c = p.cond();
    while (p.cur()?.kind === 'sep') p.take();
    if (!p.eof()) return `I could not read "${p.tokText(p.pos)}"`;
    return c;
  } catch (e) {
    if (e instanceof ParseErr) return e.message;
    throw e;
  }
}
/** Parse text as ordinary steps, all of which must be readable. */
export function parseSteps(text: string, a: AlgorithmPayload): { stmts: Stmt[]; next: number } | string {
  const copy = clone(a);
  const toks = tokenize(text.replace(/[.?!]+$/, ''));
  const p = new Parser(toks, text, copy);
  const stmts = p.seq(false);
  const raw = stmts.find((s) => s.k === 'raw') as Extract<Stmt, { k: 'raw' }> | undefined;
  if (raw) return `${raw.reason} ("${raw.text}")`;
  if (!stmts.length) return 'there is nothing to read';
  return { stmts, next: copy.next };
}

interface LineRef {
  stmt?: string;
  role: CodeLine['role'];
  n: number;
  total: number;
  view: 'pseudocode' | 'Python';
}
function lineRef(a: AlgorithmPayload, viewWord: string | undefined, n: number): LineRef | string {
  const view = /python/i.test(viewWord ?? '') ? 'Python' : 'pseudocode';
  const lines = view === 'Python' ? renderPython(a) : renderPseudo(a);
  if (!Number.isFinite(n) || n < 1 || n > lines.length) return `There is no ${view} line ${Number.isFinite(n) ? n : '?'}: it has ${lines.length} line${lines.length === 1 ? '' : 's'}.`;
  const l = lines[n - 1];
  return { stmt: l.stmt, role: l.role, n, total: lines.length, view };
}

const withNext = (a: AlgorithmPayload, next: number): AlgorithmPayload => ({ ...a, next });

/** The student's voice edits of the algorithm. Never inserts anything the student did not say. */
export function applyCodeCommand(t: string, base: AlgorithmPayload | undefined): CodeEdit | undefined {
  let m: RegExpMatchArray | null;
  // ---- add a test by command
  if ((m = t.match(/^(?:add )?(?:a )?(test\b.*)$/i))) {
    if (!base) return { refuse: 'Dictate the algorithm first, then add tests.' };
    const a = clone(base);
    const toks = tokenize(m[1]);
    const p = new Parser(toks, m[1], a);
    try {
      const test = parseTest(p, 0);
      p.skipSeps();
      if (!p.eof()) return { refuse: `I could not read "${p.tokText(p.pos)}" in that test, so nothing was added.` };
      a.tests.push(test);
      return { kind: 'test', payload: a, label: `add test ${test.id}`, words: test.words };
    } catch (e) {
      if (e instanceof ParseErr) return { refuse: `${e.message}. Nothing was added.` };
      throw e;
    }
  }
  const patterns: [RegExp, string][] = [
    [/^(?:change|make|set|edit|update) the (?:loop|while|while loop|loop's) condition (?:to|as|into) (.+)$/i, 'loop'],
    [/^(?:change|make|set|edit|update|replace) (?:the )?(?:(condition|assignment|statement|step|return|test)\s+)?(?:(?:on|of|at|in)\s+)?(?:(python|pseudocode|pseudo code)\s+)?line (\d+|\w+) (?:to|with|as|into) (.+)$/i, 'line'],
    [/^delete (?:the )?(?:(python|pseudocode|pseudo code)\s+)?line (\d+|\w+)$/i, 'delete'],
    [/^(?:add|insert|put) (.+?) after (?:the )?(?:(python|pseudocode|pseudo code)\s+)?line (\d+|\w+)$/i, 'insert'],
    [/^after (?:the )?(?:(python|pseudocode|pseudo code)\s+)?line (\d+|\w+),?\s*(?:add|insert|put) (.+)$/i, 'insert2'],
  ];
  for (const [re, kind] of patterns) {
    if (!(m = t.match(re))) continue;
    if (!base) return { refuse: 'Dictate the algorithm first.' };
    const a = clone(base);
    if (kind === 'loop') {
      const loops = allStmts(a.body).filter((s) => s.k === 'while');
      if (!loops.length) return { refuse: 'There is no loop in your algorithm, so there is no loop condition to change.' };
      if (loops.length > 1) return { refuse: `There are ${loops.length} loops. Say which: "change the condition on line N to ...".`, code: 'ambiguous_reference' };
      return setCondition(a, loops[0] as Extract<Stmt, { k: 'while' }>, m[1]);
    }
    if (kind === 'line') {
      const [, what, view, ln, text] = m;
      const ref = lineRef(a, view, lineNo(ln));
      if (typeof ref === 'string') return { refuse: ref };
      const where = `${ref.view} line ${ref.n}`;
      if (ref.role === 'header') return { refuse: `${where} is the function header. Changing the name or the inputs by a line edit is not supported; dictate "inputs are ..." instead.` };
      if (ref.role === 'else') return { refuse: `${where} is an else: it has no condition or value to change.` };
      if (ref.role === 'pass') return { refuse: `${where} is an empty block marker, not one of your steps.` };
      const s = findStmt(a.body, ref.stmt!)!;
      const wantCond = what && /condition/i.test(what);
      const wantLeaf = what && /assignment|return/i.test(what);
      if (s.k === 'if' || s.k === 'while') {
        if (wantLeaf) return { refuse: `${where} is a condition, not an assignment.` };
        return setCondition(a, s, text);
      }
      if (wantCond) return { refuse: `${where} is not a condition.` };
      const parsed = parseSteps(text, a);
      if (typeof parsed === 'string') return { refuse: `I could not read "${text}" as a step (${parsed}). Nothing was changed.` };
      if (parsed.stmts.length !== 1 || parsed.stmts[0].k === 'if' || parsed.stmts[0].k === 'while') return { refuse: `Line ${ref.n} is one step, and "${text}" is not a single assignment or return. Nothing was changed.` };
      const fresh = parsed.stmts[0];
      const list = containing(a.body, s.id)!;
      const at = list.findIndex((x) => x.id === s.id);
      list[at] = { ...fresh, id: s.id } as Stmt; // the same id: every view keeps pointing at this step
      return { kind: 'leaf', payload: withNext(a, parsed.next), stmt: s.id, label: `change ${where}`, words: text };
    }
    if (kind === 'delete') {
      const [, view, ln] = m;
      const ref = lineRef(a, view, lineNo(ln));
      if (typeof ref === 'string') return { refuse: ref };
      const where = `${ref.view} line ${ref.n}`;
      if (ref.role === 'header') return { refuse: `${where} is the function header and is not deleted by voice.` };
      if (ref.role === 'else' || ref.role === 'pass') return { refuse: `${where} is not one of your steps. Delete the steps inside it instead.` };
      const s = findStmt(a.body, ref.stmt!)!;
      const list = containing(a.body, s.id)!;
      list.splice(list.findIndex((x) => x.id === s.id), 1);
      return { kind: 'delete', payload: a, stmt: s.id, label: `delete ${where}`, removed: allStmts([s]).length };
    }
    // insert
    const [text, view, ln] = kind === 'insert' ? [m[1], m[2], m[3]] : [m[3], m[1], m[2]];
    const ref = lineRef(a, view, lineNo(ln));
    if (typeof ref === 'string') return { refuse: ref };
    const where = `${ref.view} line ${ref.n}`;
    const parsed = parseSteps(text, a);
    if (typeof parsed === 'string') return { refuse: `I could not read "${text}" as steps (${parsed}). Nothing was added.` };
    if (ref.role === 'header') a.body.unshift(...parsed.stmts);
    else if (ref.role === 'else') (findStmt(a.body, ref.stmt!) as Extract<Stmt, { k: 'if' }>).orelse.unshift(...parsed.stmts);
    else if (ref.role === 'pass') return { refuse: `${where} is an empty block marker. Say "after line ${ref.n - 1}" instead.` };
    else {
      const list = containing(a.body, ref.stmt!)!;
      list.splice(list.findIndex((x) => x.id === ref.stmt) + 1, 0, ...parsed.stmts);
    }
    return { kind: 'insert', payload: withNext(a, parsed.next), stmt: parsed.stmts[0].id, label: `add after ${where}`, words: text };
  }
  return undefined;
}

function setCondition(a: AlgorithmPayload, s: Extract<Stmt, { k: 'if' | 'while' }>, text: string): CodeEdit {
  const c = parseCondition(text, a);
  if (typeof c === 'string') return { refuse: `I could not read "${text}" as a condition (${c}). Nothing was changed.` };
  s.cond = c;
  s.words = oneLine(text);
  return { kind: 'cond', payload: a, stmt: s.id, label: `change the condition of ${s.k === 'while' ? 'the loop' : 'the if'}`, words: s.words };
}

// ------------------------------------------------------------------ derived views
export interface Views {
  pseudo: TextPayload;
  py: TextPayload;
  flow: FlowPayload;
}
export function deriveViews(a: AlgorithmPayload): Views {
  return { pseudo: { kind: 'pseudocode', lines: renderPseudo(a) }, py: { kind: 'python', lines: renderPython(a) }, flow: { kind: 'flowchart', scene: buildScene(a) } };
}

// ------------------------------------------------------------------ locating one statement in every view
export interface Loc {
  stmt: string;
  words: string;
  pseudoLine?: number;
  pseudoText?: string;
  pyLine?: number;
  pyText?: string;
  box?: number;
  boxText?: string;
}
export function locate(stmt: string, a: AlgorithmPayload | undefined, pseudo: CodeLine[], py: CodeLine[], scene: Scene): Loc {
  const s = a ? findStmt(a.body, stmt) : undefined;
  const words = s ? (s.k === 'raw' ? s.text : s.words) : '';
  const pl = pseudo.find((l) => l.stmt === stmt && l.role !== 'else');
  const yl = py.find((l) => l.stmt === stmt && l.role !== 'else');
  const b = scene.nodes.find((n) => n.stmt === stmt);
  return { stmt, words, pseudoLine: pl?.n, pseudoText: pl?.text.trim(), pyLine: yl?.n, pyText: yl?.text.trim(), box: b?.n, boxText: b?.text };
}
export const locText = (l: Loc): string =>
  [l.pseudoLine ? `pseudocode line ${l.pseudoLine} "${l.pseudoText}"` : '', l.pyLine ? `Python line ${l.pyLine} "${l.pyText}"` : '', l.box ? `flowchart box ${l.box} "${l.boxText}"` : ''].filter(Boolean).join(', ');

// ------------------------------------------------------------------ analysis
export interface PairResult {
  a: CfgView;
  b: CfgView;
  mismatches: Mismatch[];
}
export interface Structure {
  ok: boolean;
  parsed: Parsed;
  pairs: PairResult[];
  steps: number;
  arrows: number;
  conflicts: { views: [CfgView, CfgView] | [CfgView]; detail: string; where: string[] }[];
}

/** Read each view back on its own and compare the control-flow graphs. */
export function compareViews(pseudo: CodeLine[], py: CodeLine[], scene: Scene): Structure {
  const parsed = readViews(pseudo, py, scene);
  const conflicts: Structure['conflicts'] = [];
  const NAME: Record<CfgView, string> = { pseudocode: 'The pseudocode', python: 'The Python', flowchart: 'The flowchart' };
  for (const e of parsed.errors) {
    const where = e.view === 'flowchart' ? `flowchart box ${e.line}` : `${e.view === 'python' ? 'Python' : 'pseudocode'} line ${e.line}`;
    conflicts.push({ views: [e.view], detail: `${NAME[e.view]} could not be read back: ${e.message} (${where}).`, where: [where] });
  }
  const pairs: PairResult[] = [];
  const order: [CfgView, CfgView][] = [['pseudocode', 'python'], ['python', 'flowchart'], ['pseudocode', 'flowchart']];
  for (const [x, y] of order) {
    const A = parsed.cfgs[x];
    const B = parsed.cfgs[y];
    if (!A || !B) continue;
    const mismatches = compareCfg(A, B);
    pairs.push({ a: x, b: y, mismatches });
  }
  // report each disagreement once: a single bad view shows up in two pairs, so name the first pair that has it
  const seen = new Set<string>();
  for (const p of pairs) {
    for (const m of p.mismatches.slice(0, 2)) {
      const t = mismatchText(m, p.a, p.b);
      const key = `${m.a?.label}|${m.b?.label}|${m.kind}`;
      if (seen.has(key)) continue;
      seen.add(key);
      conflicts.push({ views: [p.a, p.b], detail: `${t.detail}`, where: t.where });
    }
  }
  const ref = parsed.cfgs.python ?? parsed.cfgs.pseudocode ?? parsed.cfgs.flowchart;
  const reach = ref ? ref.nodes.filter((n) => n.label !== 'end' && !n.label.startsWith('start')).length : 0;
  return { ok: !conflicts.length && !!parsed.cfgs.pseudocode && !!parsed.cfgs.python && !!parsed.cfgs.flowchart, parsed, pairs, steps: reach, arrows: ref ? ref.edges.length : 0, conflicts };
}

export interface Behaviour {
  state: 'ran' | 'unread' | 'noprogram';
  runs: TestRun[];
  pass: number;
  fail: number;
  budget: number;
  suspects: Suspect[];
}

export function behave(alg: AlgorithmPayload, struct: Structure, pyLines: CodeLine[], opts: { maxSteps?: number; budgetMs?: number; now?: () => number } = {}): Behaviour {
  const empty = { runs: [], pass: 0, fail: 0, budget: 0, suspects: [] };
  if (hasUnread(alg)) return { state: 'unread', ...empty };
  const prog = struct.parsed.py;
  if (!prog) return { state: 'noprogram', ...empty };
  const runs = runSuite(prog, [...studentTests(alg.tests), ...aiTests()], opts);
  const lineToStmt = new Map<number, string>();
  for (const l of pyLines) if (l.stmt && l.role !== 'else') lineToStmt.set(l.n, l.stmt);
  const order = allStmts(alg.body).map((s) => s.id);
  const suspects = localise(runs, lineToStmt, order, guardsOf(alg.body));
  return {
    state: 'ran', runs, suspects,
    pass: runs.filter((r) => r.outcome === 'pass').length,
    fail: runs.filter((r) => r.outcome === 'fail').length,
    budget: runs.filter((r) => r.outcome === 'budget').length,
  };
}

/** A bare variable that the algorithm uses as an index elsewhere, compared as a value in a suspect step. */
export function indexQuestion(alg: AlgorithmPayload, ids: string[]): { name: string; stmt: string } | undefined {
  const used = new Set<string>();
  const scan = (e: Expr | undefined) => {
    if (!e) return;
    if (e.k === 'index') { if (e.idx.k === 'var') used.add(e.idx.name); scan(e.arr); scan(e.idx); }
    else if (e.k === 'bin' || e.k === 'and' || e.k === 'or') { scan(e.l); scan(e.r); }
    else if (e.k === 'neg' || e.k === 'not') scan(e.e);
    else if (e.k === 'len') scan(e.arg);
  };
  for (const s of allStmts(alg.body)) {
    if (s.k === 'assign') scan(s.expr);
    if (s.k === 'if' || s.k === 'while') scan(s.cond);
    if (s.k === 'return') scan(s.expr);
  }
  const bare = (e: Expr | undefined): string | undefined => {
    if (!e) return undefined;
    if (e.k === 'bin' && ['<', '<=', '>', '>=', '==', '!='].includes(e.op)) {
      for (const side of [e.l, e.r]) if (side.k === 'var' && used.has(side.name)) return side.name;
      return undefined;
    }
    if (e.k === 'and' || e.k === 'or') return bare(e.l) ?? bare(e.r);
    if (e.k === 'not') return bare(e.e);
    return undefined;
  };
  for (const id of ids) {
    const s = findStmt(alg.body, id);
    if (!s) continue;
    const n = s.k === 'if' || s.k === 'while' ? bare(s.cond) : undefined;
    if (n) return { name: n, stmt: id };
  }
  return undefined;
}

// ------------------------------------------------------------------ the validator
const rank: Verdict[] = ['invalid', 'conflict', 'unchecked', 'consistent', 'verified'];
const worst = (checks: Check[]): Verdict => checks.reduce<Verdict>((w, c) => (rank.indexOf(c.verdict) < rank.indexOf(w) ? c.verdict : w), 'verified');
const NOTATION_ONLY = (mode: string, what: string): Check => ({ checker: 'notation.wellformed@1', verdict: 'unchecked', detail: `${what} Content checks are off in ${mode} mode.` });

export interface CodeDoc {
  alg: AirNode<AlgorithmPayload>;
  pseudo: AirNode<TextPayload>;
  py: AirNode<TextPayload>;
  flow: AirNode<FlowPayload>;
}
export function docFromNodes(all: AirNode[]): CodeDoc | undefined {
  const alg = all.find((n) => n.type === TYPES.algorithm) as AirNode<AlgorithmPayload> | undefined;
  const pseudo = all.find((n) => n.type === TYPES.pseudocode) as AirNode<TextPayload> | undefined;
  const py = all.find((n) => n.type === TYPES.python) as AirNode<TextPayload> | undefined;
  const flow = all.find((n) => n.type === TYPES.flowchart) as AirNode<FlowPayload> | undefined;
  return alg && pseudo && py && flow ? { alg, pseudo, py, flow } : undefined;
}
export const docOf = (store: AirStore): CodeDoc | undefined => docFromNodes(store.all());
export const algorithmNode = (store: AirStore) => store.all().find((n) => n.type === TYPES.algorithm) as AirNode<AlgorithmPayload> | undefined;

// Payloads are frozen, so object identity is a safe cache key.
const structCache = new WeakMap<object, { p: object; f: object; r: Structure }>();
export function structureOf(d: Pick<CodeDoc, 'pseudo' | 'py' | 'flow'>): Structure {
  const hit = structCache.get(d.py.payload);
  if (hit && hit.p === d.pseudo.payload && hit.f === d.flow.payload) return hit.r;
  const r = compareViews(d.pseudo.payload.lines, d.py.payload.lines, d.flow.payload.scene);
  structCache.set(d.py.payload, { p: d.pseudo.payload, f: d.flow.payload, r });
  return r;
}
const behCache = new WeakMap<object, { a: object; r: Behaviour }>();
export function behaviourOf(d: CodeDoc): Behaviour {
  const hit = behCache.get(d.py.payload);
  if (hit && hit.a === d.alg.payload) return hit.r;
  const r = behave(d.alg.payload, structureOf(d), d.py.payload.lines);
  behCache.set(d.py.payload, { a: d.alg.payload, r });
  return r;
}

const quote = (s: string) => `“${s}”`;

export function suspectLines(d: CodeDoc, b: Behaviour): { top: Suspect[]; text: string; where: string[]; question?: string } {
  const alg = d.alg.payload;
  const top = b.suspects.slice(0, 2);
  const guards = guardsOf(alg.body);
  const parts = top.map((s, i) => {
    const loc = locate(s.stmt, alg, d.pseudo.payload.lines, d.py.payload.lines, d.flow.payload.scene);
    const g = guards.get(s.stmt);
    const gl = g ? locate(g.stmt, alg, d.pseudo.payload.lines, d.py.payload.lines, d.flow.payload.scene) : undefined;
    const said = loc.words ? ` You said ${quote(loc.words)}.` : '';
    const inside = gl ? ` It sits in the branch of ${gl.pseudoLine ? `pseudocode line ${gl.pseudoLine}` : 'the condition'}${gl.pyLine ? ` / Python line ${gl.pyLine}` : ''}, where you said ${quote(gl.words)}.` : '';
    const stat = `Ochiai ${s.score.toFixed(2)}: used by ${s.ef} of ${b.fail} failing and ${s.ep} of ${b.pass} passing runs${s.tied ? '; tied with a neighbour in the ranking' : ''}`;
    return `${i === 0 ? 'Most suspicious' : 'Next'}: ${locText(loc)}.${said}${inside} (${stat}.)`;
  });
  const q = indexQuestion(alg, top.flatMap((s) => [s.stmt, guards.get(s.stmt)?.stmt].filter((x): x is string => !!x)));
  let question: string | undefined;
  if (q) {
    const l = locate(q.stmt, alg, d.pseudo.payload.lines, d.py.payload.lines, d.flow.payload.scene);
    question = `You said "${q.name}" in ${quote(l.words)}. I kept it as the variable ${q.name} (the position), not as the item at ${q.name}. Which did you mean?`;
  }
  return { top, text: parts.join(' '), where: top.map((s) => `${d.alg.id}/stmt/${s.stmt}`), question };
}

export function testChecks(d: CodeDoc, b: Behaviour): Check[] {
  const id = d.alg.id;
  const alg = d.alg.payload;
  if (b.state === 'unread') {
    const n = unreadOf(alg).length;
    return [{ checker: 'code.tests@1', verdict: 'unchecked', detail: `${n} sentence${n === 1 ? ' was' : 's were'} not understood, so the algorithm is incomplete and the tests were not run. Your words are kept exactly as typed (amber) and are in the review queue.` }];
  }
  if (b.state === 'noprogram') return [{ checker: 'code.tests@1', verdict: 'unchecked', detail: 'The Python view could not be read back, so the tests were not run.' }];
  const fails = b.runs.filter((r) => r.outcome === 'fail');
  const ns = b.runs.filter((r) => r.label === 'student').length;
  const na = b.runs.length - ns;
  const counts = `${ns} student test${ns === 1 ? '' : 's'}, ${na} AI test${na === 1 ? '' : 's'}`;
  if (fails.length) {
    const f = fails[0];
    const detail =
      `Test failed (${f.label === 'AI' ? 'AI test, expected answer from a linear search' : 'student test'}): ${describeTest(f)}: expected ${f.expected}, got ${f.got}.${f.unsorted ? ' (This list is not sorted, so the test itself may be the problem.)' : ''} ` +
      `${fails.length} of ${b.runs.length} tests failed (${counts})${b.budget ? `; ${b.budget} could not be decided within the step and time budget` : ''}.`;
    const checks: Check[] = [
      {
        checker: 'code.tests@1',
        verdict: 'conflict',
        detail,
        where: [`${id}/test/${f.id}`, ...b.suspects.slice(0, 1).map((s) => `${id}/stmt/${s.stmt}`)],
        question: f.label === 'AI' ? `Which do you mean: is the expected answer ${f.expected} right for ${describeTest(f)}, or is the algorithm meant to behave differently?` : `Which do you mean: is the answer ${f.expected} you expected right, or is the algorithm meant to give ${f.got}?`,
      },
    ];
    if (b.suspects.length) {
      const s = suspectLines(d, b);
      checks.push({
        checker: 'code.localise-ochiai@1',
        verdict: 'unchecked',
        detail: `Heuristic, not a verdict (it ranks the steps failing runs used and passing runs did not; the fault may be elsewhere, or a step may be missing). ${s.text}`,
        where: s.where,
        question: s.question,
      });
    }
    return checks;
  }
  if (b.budget) {
    return [{ checker: 'code.tests@1', verdict: 'unchecked', detail: `${b.pass} of ${b.runs.length} tests passed and ${b.budget} could not be decided within the step and time budget, so nothing is claimed (${counts}).` }];
  }
  return [{ checker: 'code.tests@1', verdict: 'consistent', detail: `${b.pass} tests passed (${counts}). Passing tests do not prove the algorithm is correct. The code was run by an in-browser interpreter of a Python subset, not by CPython. ${ORACLE_NOTE}` }];
}

function structureCheck(s: Structure): Check {
  if (s.ok) {
    return { checker: 'code.cfg-compare@1', verdict: 'verified', detail: `Structure agrees: the pseudocode, the Python and the flowchart were each read back from their own text or boxes, and their control-flow graphs match (${s.steps} steps, ${s.arrows} arrows). This says the three views agree with each other. It does not say the algorithm is right.` };
  }
  const first = s.conflicts[0];
  const views = first.views.length === 2 ? `${first.views[0]} and ${first.views[1]}` : first.views[0];
  return {
    checker: 'code.cfg-compare@1',
    verdict: 'conflict',
    detail: `The views disagree (${views}). ${first.detail}${s.conflicts.length > 1 ? ` ${s.conflicts.length - 1} more disagreement${s.conflicts.length === 2 ? '' : 's'} found.` : ''}`,
    where: first.where,
    question: first.views.length === 2 ? 'Which do you mean? Nothing was changed.' : 'Re-derive the views from your words?',
  };
}

export function validateCode(node: AirNode, store: AirStore): { status: Verdict; checks: Check[] } {
  const mode = store.mode;
  const content = can(mode, 'consistency_feedback');
  const doc = docOf(store);
  let checks: Check[] = [];
  switch (node.type) {
    case TYPES.raw:
      checks = [{ checker: 'parser@1', verdict: 'unchecked', detail: `Kept exactly as typed: ${(node.payload as RawPayload).reason}. It is in the review queue.` }];
      break;
    case TYPES.algorithm: {
      const a = node.payload as AlgorithmPayload;
      if (!content || !doc) {
        const n = unreadOf(a).length;
        checks = [NOTATION_ONLY(mode, `${allStmts(a.body).length} steps kept as said.${n ? ` ${n} unread sentence${n === 1 ? ' is' : 's are'} kept as typed and in the review queue.` : ''}`)];
        break;
      }
      checks = [structureCheck(structureOf(doc)), ...testChecks(doc, behaviourOf(doc))];
      break;
    }
    case TYPES.pseudocode:
    case TYPES.python:
    case TYPES.flowchart: {
      const label = node.type === TYPES.pseudocode ? 'pseudocode' : node.type === TYPES.python ? 'Python' : 'flowchart';
      if (!content || !doc) {
        checks = [NOTATION_ONLY(mode, `The ${label} is laid out from the steps you said.`)];
        break;
      }
      const fresh = deriveViews(doc.alg.payload);
      const want = node.type === TYPES.pseudocode ? fresh.pseudo : node.type === TYPES.python ? fresh.py : fresh.flow;
      if (canonical(want) !== canonical(node.payload)) {
        checks = [{ checker: 'code.projection@1', verdict: 'conflict', detail: `The ${label} is not what your algorithm produces any more.`, where: [`${node.id}`, `${doc.alg.id}`], question: 'Re-derive it from the algorithm?' }];
        break;
      }
      const s = structureOf(doc);
      const mine: CfgView = node.type === TYPES.pseudocode ? 'pseudocode' : node.type === TYPES.python ? 'python' : 'flowchart';
      const bad = s.conflicts.filter((c) => c.views.includes(mine));
      checks = bad.length
        ? [{ checker: 'code.cfg-compare@1', verdict: 'conflict', detail: `The ${label} disagrees with another view. ${bad[0].detail}`, where: bad[0].where, question: 'Which do you mean? Nothing was changed.' }]
        : [{ checker: 'code.cfg-compare@1', verdict: s.ok ? 'verified' : 'unchecked', detail: s.ok ? `The ${label} is exactly what your algorithm produces, and its control-flow graph, read back from its own text, matches the other two views. That says the views agree, not that the algorithm is right.` : `The ${label} matches your algorithm, but the other views could not all be read back.` }];
      break;
    }
  }
  return { status: checks.length ? worst(checks) : 'unchecked', checks };
}

// ------------------------------------------------------------------ compile and ops
const refOf = (e: LedgerEntry): SourceRef => ({ id: e.seq, span: [0, e.text.length] });
const TRANSFORM = 'T1' as const; // spoken forms are re-expressed in code notation (<=, floor, def, indentation)
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

function planInsert(store: AirStore, a: AlgorithmPayload, ref: SourceRef): OpSpec[] {
  const ids = { alg: newId('n'), pseudo: newId('n'), py: newId('n'), flow: newId('n') };
  const v = deriveViews(a);
  const mk = (key: keyof typeof ids, type: string, payload: unknown, names: string[], role: string, amber?: boolean) =>
    makeNode<unknown>(
      { id: ids[key], type, role, payload, spoken_names: [...names], derived_from: key === 'alg' ? [] : [ids.alg], source: { utterances: [ref], transform: TRANSFORM }, amber: amber || undefined },
      store,
    );
  const nodes = [
    mk('alg', TYPES.algorithm, a, NAMES.algorithm, 'claims', hasUnread(a)),
    mk('pseudo', TYPES.pseudocode, v.pseudo, NAMES.pseudocode, 'projection.pseudocode'),
    mk('py', TYPES.python, v.py, NAMES.python, 'projection.python'),
    mk('flow', TYPES.flowchart, v.flow, NAMES.flowchart, 'projection.flowchart'),
  ];
  const label = ['dictate the algorithm', 'derive the pseudocode', 'derive the Python', 'derive the flowchart'];
  return nodes.map((node, i) => ({ kind: 'insert' as const, target: node.id, node, transform: TRANSFORM, actor: i === 0 ? ('student' as const) : ('system' as const), label: label[i] }));
}

/** An edit of the algorithm: replace its payload, then re-derive the three views, one undo group. */
export function planUpdate(doc: CodeDoc, next: AlgorithmPayload, ref: SourceRef, label: string): { specs: OpSpec[]; changed: string[]; rederived: string[] } {
  const src = { utterances: [...doc.alg.source.utterances, ref], transform: TRANSFORM };
  const specs: OpSpec[] = [
    { kind: 'replace_subtree', target: doc.alg.id, after: next, transform: TRANSFORM, actor: 'student', label },
    { kind: 'set_attr', target: doc.alg.id, attr: 'source', after: src, transform: TRANSFORM, actor: 'student', label: 'record words as source' },
  ];
  const amber = hasUnread(next) || undefined;
  if (!!amber !== !!doc.alg.amber) specs.push({ kind: 'set_attr', target: doc.alg.id, attr: 'amber', after: amber, transform: TRANSFORM, actor: 'student', label: amber ? 'flag unread words' : 'unread words resolved' });
  const v = deriveViews(next);
  const rederived: string[] = [];
  for (const [n, payload, name] of [[doc.pseudo, v.pseudo, 'pseudocode'], [doc.py, v.py, 'Python'], [doc.flow, v.flow, 'flowchart']] as const) {
    if (!same(n.payload, payload)) {
      specs.push({ kind: 'replace_subtree', target: n.id, after: payload, transform: TRANSFORM, actor: 'system', label: `re-derive the ${name}` });
      rederived.push(n.id);
    }
    specs.push({ kind: 'set_attr', target: n.id, attr: 'source', after: src, transform: TRANSFORM, actor: 'system', label: `sources of the ${name}` });
  }
  return { specs, changed: [doc.alg.id], rederived };
}

export function compileCode(text: string, entry: LedgerEntry, store: AirStore): OpSpec[] {
  const doc = docOf(store);
  const r = addDictation(doc?.alg.payload, text);
  if (typeof r === 'string') {
    // never lose words: keep the text as typed, amber, in the review queue
    const node = makeNode<RawPayload>(
      { type: TYPES.raw, role: 'raw', payload: { kind: 'raw', text, reason: r }, spoken_names: [...NAMES.raw], source: { utterances: [refOf(entry)], transform: 'T0' }, amber: true, confidence: { parse: 0 } },
      store,
    );
    return [{ kind: 'insert', target: node.id, node, transform: 'T0', actor: 'student', label: 'keep unread words' }];
  }
  return doc ? planUpdate(doc, r, refOf(entry), 'add to the algorithm').specs : planInsert(store, r, refOf(entry));
}

// ------------------------------------------------------------------ grounding (exam modes)
/** Replay the cited words, in order, and return the algorithm they produce (or why they do not). */
function replay(refs: SourceRef[], ctx: GroundingCtx): AlgorithmPayload | string {
  let a: AlgorithmPayload | undefined;
  let last = 0;
  for (const ref of refs) {
    const e = ctx.entry(ref.id);
    if (!e || ref.id <= last || ref.span[0] !== 0 || ref.span[1] !== e.text.length) return 'its sources are not cited whole and in order';
    last = ref.id;
    if (e.kind === 'dictation') {
      const r = addDictation(a, e.text);
      if (typeof r === 'string') return `Layer A #${e.seq} does not compile (${r})`;
      a = r;
    } else if (e.kind === 'command') {
      const r = applyCodeCommand(normaliseCommand(entryBody(e)), a);
      if (!r || 'refuse' in r) return `Layer A #${e.seq} is not an edit that applies here`;
      a = r.payload;
    } else return `Layer A #${e.seq} is neither dictation nor a command`;
  }
  return a ?? 'it cites no words';
}

const groundAlg: GroundingRule = (node, ctx) => {
  const a = replay(node.source.utterances, ctx);
  if (typeof a === 'string') return a;
  return { payload: a, spoken_names: NAMES.algorithm, role: 'claims', amber: hasUnread(a) };
};
const groundDerived =
  (key: 'pseudo' | 'py' | 'flow'): GroundingRule =>
  (node, ctx) => {
    const alg = ctx.nodes().find((n) => n.type === TYPES.algorithm);
    if (!alg) return 'the algorithm it is derived from is missing';
    if (canonical(node.derived_from) !== canonical([alg.id])) return 'its derived_from edge is not the algorithm';
    if (canonical(node.source.utterances) !== canonical(alg.source.utterances)) return 'its sources are not the sources of the algorithm';
    const a = replay(alg.source.utterances, ctx);
    if (typeof a === 'string') return a;
    const v = deriveViews(a);
    const names = key === 'pseudo' ? NAMES.pseudocode : key === 'py' ? NAMES.python : NAMES.flowchart;
    return { payload: key === 'pseudo' ? v.pseudo : key === 'py' ? v.py : v.flow, spoken_names: names, role: `projection.${key === 'pseudo' ? 'pseudocode' : key === 'py' ? 'python' : 'flowchart'}` };
  };
const groundRaw: GroundingRule = (node, ctx) => {
  const p = node.payload as RawPayload;
  const e = ctx.entry(node.source.utterances[0]?.id ?? -1);
  if (!e || e.kind !== 'dictation' || e.text !== p.text) return 'its text is not the words it cites';
  const alg = ctx.nodes().find((n) => n.type === TYPES.algorithm)?.payload as AlgorithmPayload | undefined;
  const why = [undefined, alg].map((c) => addDictation(c, e.text)).find((r) => typeof r === 'string' && r === p.reason);
  if (!why) return 'those words do compile, so they would not be kept raw';
  return { payload: p, spoken_names: NAMES.raw, role: 'raw', amber: true, confidence: { parse: 0 } };
};

export const CODE_GROUNDING: Record<string, GroundingRule> = {
  [TYPES.algorithm]: groundAlg,
  [TYPES.pseudocode]: groundDerived('pseudo'),
  [TYPES.python]: groundDerived('py'),
  [TYPES.flowchart]: groundDerived('flow'),
  [TYPES.raw]: groundRaw,
};

export { describeScene, pythonSource, printExpr };

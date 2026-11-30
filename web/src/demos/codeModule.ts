// Demo 4, Code: the engine hooks (describe, voice commands, read-back) for the code subject.

import { Engine, Result, SubjectModule } from '../core/engine';
import { AirNode, Check } from '../core/air/types';
import { AirStore, ChangeSummary } from '../core/air/store';
import { can, requireCap } from '../core/air/policy';
import { SpeechLevel } from '../core/math/print';
import { toInt } from '../core/edit';
import { VERDICT_WORD, listWords } from './physicsModule';
import { AlgorithmPayload, CodeLine, Expr, FlowPayload, RawPayload, TextPayload, TYPES } from './codeTypes';
import { allStmts, describeScene, pythonSource, exportHtml } from './codeRender';
import {
  CODE_GROUNDING, CodeDoc, Views, applyCodeCommand, compileCode, deriveViews, docOf, findStmt, hasUnread, planUpdate, unreadOf, validateCode,
} from './code';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const quote = (s: string) => `“${s}”`;

// ------------------------------------------------------------------ saying code aloud
const CMP_WORD: Record<string, string> = { '<': 'is less than', '<=': 'is at most', '>': 'is greater than', '>=': 'is at least', '==': 'equals', '!=': 'is not equal to' };
const PREC = (e: Expr): number => (e.k === 'or' ? 1 : e.k === 'and' ? 2 : e.k === 'not' ? 3 : e.k === 'bin' ? (e.op in CMP_WORD ? 4 : e.op === '+' || e.op === '-' ? 5 : 6) : e.k === 'neg' ? 7 : 9);

export function sayExpr(e: Expr, min = 0): string {
  const s = sayRaw(e);
  return PREC(e) < min ? `open bracket ${s} close bracket` : s;
}
function sayRaw(e: Expr): string {
  switch (e.k) {
    case 'num': return String(e.v);
    case 'var': return e.name;
    case 'bool': return e.v ? 'true' : 'false';
    case 'none': return 'none';
    case 'len': return `the length of ${sayExpr(e.arg, 9)}`;
    case 'index': return `${sayExpr(e.arr, 9)} at ${sayExpr(e.idx, 9)}`;
    case 'neg': return `minus ${sayExpr(e.e, 7)}`;
    case 'not': return `not ${sayExpr(e.e, 3)}`;
    case 'and': return `${sayExpr(e.l, 2)} and ${sayExpr(e.r, 3)}`;
    case 'or': return `${sayExpr(e.l, 1)} or ${sayExpr(e.r, 2)}`;
    case 'bin': {
      if (e.op in CMP_WORD) return `${sayExpr(e.l, 5)} ${CMP_WORD[e.op]} ${sayExpr(e.r, 5)}`;
      if (e.op === '+') return `${sayExpr(e.l, 5)} plus ${sayExpr(e.r, 6)}`;
      if (e.op === '-') return `${sayExpr(e.l, 5)} minus ${sayExpr(e.r, 6)}`;
      if (e.op === '*') return `${sayExpr(e.l, 6)} times ${sayExpr(e.r, 7)}`;
      if (e.op === '/') return `${sayExpr(e.l, 6)} divided by ${sayExpr(e.r, 7)}`;
      if (e.op === '//') return `floor of ${sayExpr(e.l, 5)} divided by ${sayExpr(e.r, 7)}`;
      return `${sayExpr(e.l, 6)} mod ${sayExpr(e.r, 7)}`;
    }
  }
}

/** One rendered line as a sentence. It comes from the statement behind the line, so every view reads the same. */
export function sayLine(l: CodeLine, a: AlgorithmPayload, view: 'pseudocode' | 'Python'): string {
  if (l.role === 'header') return `${view === 'Python' ? 'define' : 'function'} ${a.name} with ${a.params.length ? `inputs ${listWords(a.params)}` : 'no inputs'}`;
  if (l.role === 'pass') return 'do nothing';
  const s = l.stmt ? findStmt(a.body, l.stmt) : undefined;
  if (l.role === 'else') return 'else';
  if (!s) return l.text.trim();
  const elif = /^\s*(elif|ELSE IF)\b/.test(l.text);
  switch (s.k) {
    case 'assign': return `${s.name} gets ${sayExpr(s.expr)}`;
    case 'return': return s.expr ? `return ${sayExpr(s.expr)}` : 'return';
    case 'raw': return `unread words, kept as typed: ${quote(s.text)}`;
    case 'while': return `while ${sayExpr(s.cond)}`;
    case 'if': return `${elif ? 'else if' : 'if'} ${sayExpr(s.cond)}`;
  }
}

const linesSpeech = (lines: CodeLine[], a: AlgorithmPayload, view: 'pseudocode' | 'Python') => lines.map((l) => `Line ${l.n}: ${sayLine(l, a, view)}.`).join(' ');

function describeAlgorithm(p: AlgorithmPayload, level: SpeechLevel): string {
  const steps = allStmts(p.body);
  const loops = steps.filter((s) => s.k === 'while').length;
  const ifs = steps.filter((s) => s.k === 'if').length;
  const un = unreadOf(p);
  const head = `The algorithm: ${p.title}, ${p.params.length ? `with inputs ${listWords(p.params)}` : 'with no inputs stated'}, ${steps.length} step${steps.length === 1 ? '' : 's'} in your words${p.tests.length ? `, and ${p.tests.length} test${p.tests.length === 1 ? '' : 's'} of your own` : ''}.`;
  const unread = un.length ? ` ${un.length} sentence${un.length === 1 ? ' was' : 's were'} not understood and ${un.length === 1 ? 'is' : 'are'} kept as typed, so the algorithm is incomplete: ${un.map((u) => quote(u.text)).join('; ')}.` : '';
  if (level === 'structural') return `${head} ${loops} loop${loops === 1 ? '' : 's'}, ${ifs} decision${ifs === 1 ? '' : 's'}.${unread}`;
  if (level === 'brief') return `${head}${unread}`;
  const said = steps.map((s, i) => `Step ${i + 1}, you said ${quote(s.k === 'raw' ? s.text : s.words)}.`).join(' ');
  return `${head} ${said}${p.tests.length ? ` Your tests: ${p.tests.map((t) => quote(t.words)).join('; ')}.` : ''}${unread}`;
}

function describeCode(node: AirNode, level: SpeechLevel, store: AirStore): string {
  const alg = docOf(store)?.alg.payload;
  switch (node.type) {
    case TYPES.algorithm: return describeAlgorithm(node.payload as AlgorithmPayload, level);
    case TYPES.pseudocode:
    case TYPES.python: {
      const p = node.payload as TextPayload;
      const view = node.type === TYPES.python ? 'Python' : 'pseudocode';
      const name = view === 'Python' ? 'The Python' : 'The pseudocode';
      if (!alg) return `${name}, ${p.lines.length} lines.`;
      const loops = p.lines.filter((l) => l.role === 'cond' && /^\s*(while|WHILE)\b/.test(l.text)).length;
      const ifs = p.lines.filter((l) => l.role === 'cond' && /^\s*(if|IF|elif|ELSE IF)\b/.test(l.text)).length;
      if (level === 'structural') return `${name}: ${p.lines.length} lines, ${loops} loop${loops === 1 ? '' : 's'}, ${ifs} decision${ifs === 1 ? '' : 's'}.`;
      return `${name}, ${p.lines.length} lines. ${linesSpeech(p.lines, alg, view)}`;
    }
    case TYPES.flowchart: return `The flowchart. ${describeScene((node.payload as FlowPayload).scene, level)}`;
    case TYPES.raw: {
      const p = node.payload as RawPayload;
      return `The unread text: kept exactly as typed, "${p.text}". ${p.reason}.`;
    }
  }
  return node.type;
}

// ------------------------------------------------------------------ what changed
type Snap = Views & { tests?: AlgorithmPayload['tests'] };
const snap = (d: CodeDoc | undefined): Snap | undefined => (d ? { pseudo: d.pseudo.payload, py: d.py.payload, flow: d.flow.payload, tests: d.alg.payload.tests } : undefined);
/** The same snapshot from a list of nodes (an earlier version of the document). */
function snapOf(ns: AirNode[]): { views?: Snap; ids: string[] } {
  const by = (t: string) => ns.find((n) => n.type === t);
  const [alg, p, y, f] = [by(TYPES.algorithm), by(TYPES.pseudocode), by(TYPES.python), by(TYPES.flowchart)];
  if (!alg || !p || !y || !f) return { ids: [] };
  return { views: { pseudo: p.payload as Views['pseudo'], py: y.payload as Views['py'], flow: f.payload as FlowPayload, tests: (alg.payload as AlgorithmPayload).tests }, ids: [alg.id, p.id, y.id, f.id] };
}
function codeDiff(before: AirNode[], after: AirNode[]): { say: string; covers: string[] } {
  const [b, a] = [snapOf(before), snapOf(after)];
  return { say: b.views || a.views ? readChanged(b.views, a.views) : '', covers: [...b.ids, ...a.ids] };
}

function diffText(a: CodeLine[], b: CodeLine[], view: string): string[] {
  const key = (l: CodeLine) => (l.stmt ? `${l.stmt}:${l.role}` : `-${l.role}`);
  const old = new Map(a.map((l) => [key(l), l]));
  const now = new Map(b.map((l) => [key(l), l]));
  const out: string[] = [];
  for (const l of b) {
    const o = old.get(key(l));
    if (!o) out.push(`${view} line ${l.n} is new: "${l.text.trim()}".`);
    else if (o.text.trim() !== l.text.trim()) out.push(`${view} line ${l.n} was "${o.text.trim()}" and is now "${l.text.trim()}".`);
  }
  for (const l of a) if (!now.has(key(l))) out.push(`${view} line ${l.n} ("${l.text.trim()}") is gone.`);
  return out;
}
function diffBoxes(a: FlowPayload, b: FlowPayload): string[] {
  const old = new Map(a.scene.nodes.filter((n) => n.stmt).map((n) => [n.stmt!, n]));
  const out: string[] = [];
  for (const n of b.scene.nodes) {
    if (!n.stmt) continue;
    const o = old.get(n.stmt);
    if (!o) out.push(`Flowchart box ${n.n} is new: "${n.text}".`);
    else if (o.text !== n.text) out.push(`Flowchart box ${n.n} was "${o.text}" and is now "${n.text}".`);
  }
  const now = new Set(b.scene.nodes.map((n) => n.stmt));
  for (const n of a.scene.nodes) if (n.stmt && !now.has(n.stmt)) out.push(`Flowchart box "${n.text}" is gone.`);
  return out;
}
/** Only what changed, in all three views. Lines that merely moved down are not repeated. */
export function readChanged(before: Snap | undefined, after: Snap | undefined): string {
  if (!after) return 'The algorithm is gone.';
  if (!before) return 'The algorithm is new.';
  const parts = [...diffText(before.pseudo.lines, after.pseudo.lines, 'Pseudocode'), ...diffText(before.py.lines, after.py.lines, 'Python'), ...diffBoxes(before.flow, after.flow)];
  const [was, is] = [before.tests ?? [], after.tests ?? []];
  for (const t of is) if (!was.some((x) => x.id === t.id)) parts.push(`Your test ${quote(t.words)} is there now.`);
  for (const t of was) if (!is.some((x) => x.id === t.id)) parts.push(`Your test ${quote(t.words)} is gone.`);
  if (!parts.length) return 'Nothing in the three views changed.';
  const moved = before.pseudo.lines.length !== after.pseudo.lines.length ? ' Later lines were renumbered.' : '';
  return `${parts.join(' ')}${moved}`;
}

// ------------------------------------------------------------------ the practice-mode verdict, as speech
const find = (checks: Check[], prefix: string) => checks.find((c) => c.checker.startsWith(prefix));

/** The checks the algorithm node holds right now. Empty in scribe and assessment: the validator emits no test checks there. */
export function checkSpeech(store: AirStore): { say: string; question: boolean } | undefined {
  if (!can(store.mode, 'consistency_feedback')) return undefined;
  const alg = docOf(store)?.alg;
  if (!alg) return undefined;
  const checks = alg.validation.checks;
  const structure = find(checks, 'code.cfg-compare');
  const tests = find(checks, 'code.tests');
  const loc = find(checks, 'code.localise');
  const parts: string[] = [];
  if (structure) parts.push(structure.verdict === 'verified' ? 'Structure: Verified, the three views agree (they do not say the algorithm is right).' : `Structure: ${VERDICT_WORD[structure.verdict]}. ${structure.detail} ${structure.question ?? ''}`.trim());
  if (tests) parts.push(`Tests: ${VERDICT_WORD[tests.verdict]}. ${tests.detail}`);
  if (tests?.question) parts.push(tests.question);
  if (loc) parts.push(loc.detail);
  if (loc?.question) parts.push(loc.question);
  const question = checks.some((c) => c.verdict === 'conflict') || !!loc?.question;
  return { say: parts.join(' '), question };
}

const NOTATION_NOTE = (mode: string) => `Notation checks only in ${mode} mode: no tests, no feedback.`;
const noDoc = (): Result => ({ ok: false, say: 'Dictate the algorithm first.', politeness: 'polite', kind: 'error' });
const lastEntry = (store: AirStore) => store.ledger.all()[store.ledger.all().length - 1];

function lineNumber(w: string) {
  return /^\d+$/.test(w) ? parseInt(w, 10) : toInt(w);
}

function readLine(t: string, engine: Engine): Result | undefined {
  const m = t.match(/^(?:read|go to)(?: back)? (?:the )?(?:(python|pseudocode|pseudo code) )?line (\d+|\w+)(?: (?:slowly|in detail|detailed|structurally|briefly))?$/i);
  if (!m) return undefined;
  const doc = docOf(engine.store);
  if (!doc) return noDoc();
  const view = /python/i.test(m[1] ?? '') ? 'Python' : 'pseudocode';
  const lines = view === 'Python' ? doc.py.payload.lines : doc.pseudo.payload.lines;
  const n = lineNumber(m[2]);
  if (!Number.isFinite(n) || n < 1 || n > lines.length) return { ok: false, say: `There is no ${view} line ${m[2]}: it has ${lines.length} lines.`, politeness: 'polite', kind: 'error', code: 'ambiguous_reference' };
  const l = lines[n - 1];
  const other = (view === 'Python' ? doc.pseudo.payload.lines : doc.py.payload.lines).find((x) => x.stmt === l.stmt && x.role === l.role);
  const box = doc.flow.payload.scene.nodes.find((b) => b.stmt === l.stmt);
  const s = l.stmt ? findStmt(doc.alg.payload.body, l.stmt) : undefined;
  const alg = doc.alg.payload;
  let say = `${cap(view)} line ${n}: ${sayLine(l, alg, view)}.`;
  say += ` In ${view === 'Python' ? 'the pseudocode' : 'Python'} that is ${other ? `line ${other.n}` : 'not shown'}${l.role === 'else' ? ' (the else)' : ''}`;
  say += l.role === 'header' ? ', and the flowchart starts at box 1.' : box ? `, and in the flowchart it is box ${box.n}.` : l.role === 'else' ? ', and in the flowchart it is the no arrow of the decision above.' : '.';
  if (s) say += ` You said ${quote(s.k === 'raw' ? s.text : s.words)}.`;
  engine.store.lastTouched = doc.alg.id;
  return { ok: true, say, politeness: 'polite', kind: 'command' };
}

function editResult(engine: Engine, label: string, before: Snap | undefined, extraSay = ''): Result {
  const store = engine.store;
  const change = store.lastChange as ChangeSummary;
  const doc = docOf(store);
  const changed = readChanged(before, snap(doc));
  let say = `${label} ${changed}`;
  const mode = store.mode;
  if (!can(mode, 'consistency_feedback')) return { ok: true, say: `${say} ${NOTATION_NOTE(mode)}${extraSay}`, politeness: 'polite', kind: 'command', change };
  const c = checkSpeech(store);
  if (c) say += ` ${c.say}`;
  return { ok: true, say: `${say}${extraSay}`, politeness: c?.question ? 'assertive' : 'polite', kind: c?.question ? 'question' : 'command', change };
}

function runReport(engine: Engine): Result {
  requireCap(engine.mode, 'consistency_feedback', 'Running the tests');
  const doc = docOf(engine.store);
  if (!doc) return noDoc();
  const c = checkSpeech(engine.store)!;
  const alg = doc.alg;
  const nTests = alg.payload.tests.length;
  const head = `Ran the tests in the in-browser interpreter, which runs a Python subset and is not CPython. Your own tests: ${nTests}. AI tests, labelled AI: their expected answers come from a plain linear search.`;
  return { ok: true, say: `${head} ${c.say}`, politeness: c.question ? 'assertive' : 'polite', kind: c.question ? 'question' : 'command' };
}

function codeCommand(t: string, engine: Engine): Result | undefined {
  const store = engine.store;
  const doc = docOf(store);
  let m: RegExpMatchArray | null;

  // the algorithm and its three views are linked: deleting one alone would leave a half document
  if ((m = t.match(/^delete (.+)$/i)) && !/^(everything|all|the whole answer)$/i.test(m[1]) && !/\bline\b/i.test(m[1])) {
    const node = engine.resolve(m[1]);
    if (doc && node && [doc.alg.id, doc.pseudo.id, doc.py.id, doc.flow.id].includes(node.id)) {
      return { ok: false, say: `${cap(node.spoken_names[0])} is linked to the rest of the algorithm, so it is not deleted on its own. Say "delete everything" to remove it all, or "delete line N" for one step.`, politeness: 'polite', kind: 'error' };
    }
  }

  // ---- undo / redo: read back only what changed
  if (doc) {
    const before = snap(doc);
    const u = engine.undoStep(t);
    if (u && 'ok' in u) return u;
    if (u) return editResult(engine, u.label, before, docOf(store) || u.redo ? '' : ' Say redo to bring it back.');
  }

  // ---- tests, checks and the failure report (practice only)
  if (/^(?:run|rerun|re-run|execute) (?:the |my |all |ai |the ai |the student )?(?:tests?|test suite|checks?)$/i.test(t) || /^(?:check my answer|check|test it|run it)$/i.test(t) || /^(?:where is|what is|show me|which line is)(?: the)?\s*(?:bug|fault|problem|failure|wrong|suspicious)(?:.*)?$/i.test(t) || /^explain the failure$/i.test(t)) {
    requireCap(engine.mode, 'consistency_feedback', /check/i.test(t) ? 'Checking your answer' : 'Running the tests');
    return runReport(engine);
  }

  // ---- read line N, and "read the X" with no document
  const rl = readLine(t, engine);
  if (rl) return rl;
  if (!doc && /^read(?: back)? (?:the )?(?:pseudo ?code|python(?: code)?|code|flow ?chart|flow diagram|algorithm)/i.test(t)) return noDoc();

  // ---- exports (the file itself is made by the UI from the same views)
  if ((m = t.match(/^export(?: (?:it|this|the))?(?: as)?(?: the)? (python(?: file)?|py|code|html|printable|print(?: view)?|all three views|page)$/i))) {
    if (!doc) return noDoc();
    const html = /html|print|three|page/i.test(m[1]);
    const lines = doc.py.payload.lines.length;
    return html
      ? { ok: true, say: `The print page is ready: pseudocode, Python and the flowchart with its text description, from the same steps. It holds your answer only, with no test results. Use the Export HTML button to download it.`, politeness: 'polite', kind: 'command' }
      : { ok: true, say: `The Python file is ready: ${lines} lines, exactly the Python shown, in ${doc.alg.payload.name}.py. Use the Export Python button to download it.`, politeness: 'polite', kind: 'command' };
  }

  // ---- edits of the algorithm: change a condition or a line, delete a line, add after a line, add a test
  const edit = applyCodeCommand(t, doc?.alg.payload);
  if (edit) {
    if ('refuse' in edit) return { ok: false, say: edit.refuse, politeness: 'polite', kind: 'error', code: edit.code };
    const d = doc!;
    const entry = lastEntry(store);
    const run = (): Result => {
      const fresh = docOf(store)!;
      const before = snap(fresh);
      const plan = planUpdate(fresh, edit.payload, { id: entry.seq, span: [0, entry.text.length] }, edit.label);
      const change = store.apply(plan.specs, edit.label);
      store.lastChange = { ...change, nodes: plan.changed, refreshed: plan.rederived };
      if (edit.kind === 'test') {
        const test = edit.payload.tests[edit.payload.tests.length - 1];
        const label = `Saved your test (a student test): list ${test.items.length ? `[${test.items.join(', ')}]` : 'empty'}, find ${test.target}, expect ${test.expect}.`;
        return editResult(engine, label, before, can(store.mode, 'consistency_feedback') ? '' : ' It is stored with your words and is not run in this mode.');
      }
      const said = edit.words ? ` You said ${quote(edit.words)}.` : '';
      return editResult(engine, `Done: ${edit.label}.${said}`, before);
    };
    if (edit.kind === 'delete' && (edit.removed ?? 0) > 1) {
      engine.pendingConfirm = { say: `This deletes ${edit.removed} steps of your algorithm. Say yes to confirm.`, run };
      return { ok: true, say: engine.pendingConfirm.say, politeness: 'assertive', kind: 'confirm' };
    }
    void d;
    return run();
  }
  return undefined;
}

// ------------------------------------------------------------------ read-back after dictation
function codeAfterDictation(change: ChangeSummary, engine: Engine): Result | undefined {
  const store = engine.store;
  const raw = change.nodes.map((id) => store.get(id)).find((n) => n?.type === TYPES.raw);
  if (raw) {
    const p = raw.payload as RawPayload;
    return { ok: true, say: `I could not read that: ${p.reason}. Your words are kept exactly as typed (amber) and added to the review queue. Nothing was guessed and no algorithm was made.`, politeness: 'polite', kind: 'dictation', change };
  }
  const doc = docOf(store);
  if (!doc) return undefined;
  const a = doc.alg.payload;
  const steps = allStmts(a.body);
  const un = unreadOf(a);
  // what this dictation added, from the op log
  const group = store.ops().filter((o) => o.group === change.group);
  const old = group.find((o) => o.kind === 'replace_subtree' && o.target === doc.alg.id)?.before as AlgorithmPayload | undefined;
  const addedTests = a.tests.length - (old?.tests.length ?? 0);
  const addedSteps = steps.length - (old ? allStmts(old.body).length : 0);
  let head = old
    ? `Added ${addedSteps} step${addedSteps === 1 ? '' : 's'}${addedTests ? ` and ${addedTests} test${addedTests === 1 ? '' : 's'}` : ''} to the algorithm. It has ${steps.length} step${steps.length === 1 ? '' : 's'} now.`
    : `Saved the algorithm ${quote(a.title)}${a.params.length ? ` with inputs ${listWords(a.params)}` : ' (no inputs were stated)'}: ${steps.length} step${steps.length === 1 ? '' : 's'}. The pseudocode, the Python and the flowchart are three views of those same steps.`;
  if (un.length) head += ` ${un.length} sentence${un.length === 1 ? '' : 's'} could not be read and ${un.length === 1 ? 'is' : 'are'} kept exactly as typed (amber, in the review queue). The algorithm is INCOMPLETE: nothing was guessed and no step was added for you.`;
  if (!can(engine.mode, 'consistency_feedback')) return { ok: true, say: `${head} ${NOTATION_NOTE(engine.mode)}`, politeness: 'polite', kind: 'dictation', change };
  const c = checkSpeech(store);
  return { ok: true, say: `${head} ${c?.say ?? ''}`.trim(), politeness: c?.question || un.length ? 'assertive' : 'polite', kind: c?.question ? 'question' : 'dictation', change };
}

export const codeModule: SubjectModule = {
  id: 'code',
  compile: compileCode,
  validatorPrefix: ['code.'],
  validator: validateCode,
  describe: describeCode,
  command: codeCommand,
  grounding: CODE_GROUNDING,
  afterDictation: codeAfterDictation,
  diff: codeDiff,
};

export { deriveViews, exportHtml, hasUnread, pythonSource };

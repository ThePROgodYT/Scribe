// Grounding rules for the maths nodes (exam modes). A node is reproducible when
// recompiling the dictation it cites yields it, after replaying, in order, the
// clarification answers and voice edits it also cites. Machine algebra ("take X
// common") has no replay rule, so it can never be grounded in an exam.

import { MathNode } from '../core/math/ast';
import { AirStore, makeNode } from '../core/air/store';
import { canonical, clone } from '../core/air/canonical';
import { GroundingCtx, GroundingRule } from '../core/air/grounding';
import { LedgerEntry } from '../core/air/ledger';
import { AirNode } from '../core/air/types';
import { PartEdit, answerIndex, applyPartEdit, entryBody, normaliseCommand, parsePartEdit, partChoice, refNames } from '../core/edit';
import { EquationPayload, MathPayload, ProblemPayload, compileMaths, mathExprOf, setMathExpr } from './maths';

const NAMES = [/^step \d+$/, /^equation \d+$/, /^the (problem|question|parts|final answer|answer|unread text)$/, /^by parts$/];

/** Nodes that one dictation entry compiles to, with an optional earlier problem in scope. */
function recompile(entry: LedgerEntry, seed?: MathNode): AirNode<MathPayload>[] {
  const scratch = new AirStore('practice');
  if (seed) {
    const p = makeNode<MathPayload>({ type: 'math.problem', payload: { kind: 'problem', expr: seed } }, scratch);
    scratch.apply([{ kind: 'insert', target: p.id, node: p, transform: 'T0', actor: 'student' }], 'seed');
  }
  return clone(compileMaths(entry.text, entry, scratch).map((s) => s.node as AirNode<MathPayload>));
}

/** Problems the student has stated so far: an earlier one can be the left side of a later step. */
function problemsInScope(ctx: GroundingCtx, before: number): MathNode[] {
  const out: MathNode[] = [];
  for (const e of ctx.entries()) {
    if (e.kind !== 'dictation' || e.seq >= before || !/integrate/i.test(e.text)) continue;
    for (const n of recompile(e)) if (n.payload.kind === 'problem') out.push(n.payload.expr);
  }
  for (const n of ctx.nodes()) {
    if (n.type !== 'math.problem') continue;
    const r = replay(n as AirNode<MathPayload>, ctx, []);
    if (typeof r !== 'string') out.push((r.payload as ProblemPayload).expr);
  }
  return out;
}

function replay(node: AirNode<MathPayload>, ctx: GroundingCtx, seeds: MathNode[], want?: string): AirNode<MathPayload> | string {
  const [first, ...edits] = node.source.utterances;
  const entry = ctx.entry(first.id)!;
  if (entry.kind !== 'dictation') return 'its first source is not a dictation';
  let why = 'its content is not what the cited words compile to';
  for (const seed of [undefined, ...seeds]) {
    const base = recompile(entry, seed).find((n) => n.type === node.type && canonical(n.source.utterances) === canonical([first]));
    if (!base) continue;
    if (base.payload.kind === 'raw' && base.payload.text !== entry.text.slice(first.span[0], first.span[1])) continue;
    let payload = base.payload;
    let last = first.id;
    let fault: string | undefined;
    let asked: PartEdit | undefined; // an edit that named several parts, and the question that asked which
    for (const ref of edits) {
      const e = ctx.entry(ref.id)!;
      if (ref.id <= last || ref.span[0] !== 0 || ref.span[1] !== e.text.length) fault = 'its edits are not cited whole and in order';
      last = ref.id;
      if (fault) break;
      if (asked) {
        const nth = e.kind === 'answer' ? partChoice(entryBody(e), asked.role) : undefined;
        const done = nth === undefined ? undefined : applyPartEdit(mathExprOf({ ...node, payload })!, { ...asked, nth });
        if (!done || 'parts' in done) fault = 'it cites an edit that does not say which part it changes';
        else payload = setMathExpr(payload, done.next);
        asked = undefined;
      } else if (e.kind === 'answer') {
        const pending = (payload as EquationPayload).pending;
        if (!pending) fault = 'it cites an answer to a question that was not open';
        else payload = { ...(payload as EquationPayload), expr: pending.readings[answerIndex(entryBody(e))].ast, pending: undefined };
      } else if (e.kind === 'command') {
        const edit = parsePartEdit(normaliseCommand(entryBody(e)));
        const expr = mathExprOf({ ...node, payload });
        const names = edit && refNames(edit.ref);
        const done = edit && expr ? applyPartEdit(expr, edit) : undefined;
        if (!done) fault = 'it cites a command that is not a replayable notation edit';
        else if (names && !names.some((n) => node.spoken_names.includes(n))) fault = 'it cites a command addressed to another object';
        else if ('parts' in done) asked = edit;
        else payload = setMathExpr(payload, done.next);
      } else fault = 'it cites a second dictation';
      if (fault) break;
    }
    if (!fault && asked) fault = 'it cites an edit that does not say which part it changes';
    if (fault) {
      why = fault;
      continue;
    }
    const out = { ...base, payload };
    if (!want || canonical(payload) === want) return out;
  }
  return why;
}

export const groundMath: GroundingRule = (node, ctx) => {
  const n = node as AirNode<MathPayload>;
  const r = replay(n, ctx, problemsInScope(ctx, n.source.utterances[0].id), canonical(n.payload));
  if (typeof r === 'string') return r;
  return { payload: r.payload, spoken_names: NAMES, role: r.role, confidence: r.confidence, amber: r.amber };
};

export const MATHS_GROUNDING: Record<string, GroundingRule> = {
  'math.problem': groundMath,
  'math.parts': groundMath,
  'math.step': groundMath,
  'math.equation': groundMath,
  'text.raw': groundMath,
};

// Demo 1 — Mathematics: integration by parts (blueprint §15, build-spec M4).
// Rule-based compiler from dictated sentences to a derivation in AIR, plus the
// deterministic validators for each step.

import { MathNode, integral, num, stripIds } from '../core/math/ast';
import { analyse } from '../core/math/ambiguity';
import { parseMath, ParseError } from '../core/math/parser';
import { diff, equivalent, simplify } from '../core/math/cas';
import { toPlain } from '../core/math/print';
import { AirStore, makeNode } from '../core/air/store';
import { AirNode, Check, OpSpec, Verdict } from '../core/air/types';
import { can } from '../core/air/policy';
import { LedgerEntry } from '../core/air/ledger';

export interface ProblemPayload { kind: 'problem'; expr: MathNode }
export interface PartsPayload { kind: 'parts'; u: MathNode; dv: MathNode; du?: MathNode; v?: MathNode }
export interface StepPayload { kind: 'step'; lhs?: MathNode; rhs: MathNode }
export interface EquationPayload {
  kind: 'equation';
  expr: MathNode;
  pending?: { question: string; readings: { ast: MathNode; label: string }[] };
  /** this expression is not SCRIBE's reading of the words but one an AI suggested and the student picked */
  ai?: { by: string; model?: string; words: string; picked: number; of: number };
}
export interface RawPayload { kind: 'raw'; text: string; reason: string }
export type MathPayload = ProblemPayload | PartsPayload | StepPayload | EquationPayload | RawPayload;

const RE = {
  integrate: /^integrate (.+)$/i,
  parts: /^by parts,?\s*u (?:equals|is|=) (.+?),\s*(?:and )?dv (?:equals|is|=) (.+)$/i,
  duv: /^(?:so |then )?du (?:is|equals|=) (.+?),? and v (?:is|equals|=) (.+)$/i,
  integralIs: /^(?:so |hence |therefore )?the integral (?:is|equals|=) (.+?)(?:,\s*which is (.+))?$/i,
  whichIs: /^(?:which is|this is|that is|so it is|equals|=) (.+)$/i,
};

function stripDx(s: string): { body: string; v: string } {
  const m = s.trim().match(/^(.*?)\s*d\s?([xyzt])$/i);
  return m ? { body: m[1].trim(), v: m[2].toLowerCase() } : { body: s.trim(), v: 'x' };
}

export function splitSentences(text: string): { s: string; start: number; end: number }[] {
  const out: { s: string; start: number; end: number }[] = [];
  const re = /[^.?!]+[.?!]?/g;
  for (const m of text.matchAll(re)) {
    const raw = m[0];
    const s = raw.replace(/[.?!]\s*$/, '').trim();
    if (!s) continue;
    const start = (m.index ?? 0) + raw.indexOf(s.charAt(0));
    out.push({ s, start, end: start + s.length });
  }
  return out;
}

/** Compile one dictation into AIR ops (one undo group). */
export function compileMaths(text: string, entry: LedgerEntry, store: AirStore): OpSpec[] {
  const specs: OpSpec[] = [];
  const src = (start: number, end: number) => ({ utterances: [{ id: entry.seq, span: [start, end] as [number, number] }], transform: 'T1' as const });
  let problem: AirNode<MathPayload> | undefined = store.all().find((n) => n.type === 'math.problem') as AirNode<MathPayload> | undefined;
  let parts: AirNode<PartsPayload> | undefined;
  const highest = (noun: string) => Math.max(0, ...store.all().flatMap((n) => n.spoken_names).map((x) => Number(x.match(new RegExp(`^${noun} (\\d+)$`))?.[1] ?? 0)));
  let stepNo = highest('step'); // not a count: after a delete, a count would name two objects the same
  const push = (node: AirNode<MathPayload>) => specs.push({ kind: 'insert', target: node.id, node, transform: node.source.transform, actor: 'student', label: `dictate ${node.role ?? node.type}` });
  const names = (n: number, extra: string[] = []) => [`step ${n}`, ...extra];

  for (const { s, start, end } of splitSentences(text)) {
    let m: RegExpMatchArray | null;
    try {
      if ((m = s.match(RE.integrate))) {
        const { body, v } = stripDx(m[1]);
        const expr = integral(stripIds(parseMath(body)), v);
        stepNo += 1;
        problem = makeNode<MathPayload>({ type: 'math.problem', role: 'derivation.problem', payload: { kind: 'problem', expr }, spoken_names: names(stepNo, ['the problem', 'the question']), source: src(start, end) }, store);
        push(problem);
        continue;
      }
      if ((m = s.match(RE.parts))) {
        const dv = stripDx(m[2]);
        stepNo += 1;
        parts = makeNode<PartsPayload>({ type: 'math.parts', role: 'derivation.step', payload: { kind: 'parts', u: stripIds(parseMath(m[1])), dv: stripIds(parseMath(dv.body)) }, derived_from: problem ? [problem.id] : [], spoken_names: names(stepNo, ['the parts', 'by parts']), source: src(start, end) }, store);
        push(parts as AirNode<MathPayload>);
        continue;
      }
      if ((m = s.match(RE.duv)) && parts) {
        const du = stripDx(m[1]);
        (parts.payload as PartsPayload).du = du.body ? stripIds(parseMath(du.body)) : num(1);
        (parts.payload as PartsPayload).v = stripIds(parseMath(m[2]));
        parts.source.utterances[0].span[1] = end;
        parts.original = JSON.parse(JSON.stringify(parts.payload));
        continue;
      }
      if ((m = s.match(RE.integralIs))) {
        stepNo += 1;
        const s1 = makeNode<MathPayload>({ type: 'math.step', role: 'derivation.step', payload: { kind: 'step', lhs: problem ? (problem.payload as ProblemPayload).expr : undefined, rhs: stripIds(parseMath(m[1])) }, derived_from: problem ? [problem.id] : [], spoken_names: names(stepNo), source: src(start, start + s.indexOf(m[1]) + m[1].length) }, store);
        push(s1);
        if (m[2]) {
          stepNo += 1;
          const off = start + s.lastIndexOf(m[2]);
          push(makeNode<MathPayload>({ type: 'math.step', role: 'derivation.step', payload: { kind: 'step', rhs: stripIds(parseMath(m[2])) }, derived_from: problem ? [problem.id] : [], spoken_names: names(stepNo), source: src(off, off + m[2].length) }, store));
        }
        continue;
      }
      if ((m = s.match(RE.whichIs)) && problem) {
        stepNo += 1;
        push(makeNode<MathPayload>({ type: 'math.step', role: 'derivation.step', payload: { kind: 'step', rhs: stripIds(parseMath(m[1])) }, derived_from: [problem.id], spoken_names: names(stepNo), source: src(start, end) }, store));
        continue;
      }
      // generic maths sentence → equation, with ambiguity analysis
      const a = analyse(s);
      const eqCount = highest('equation') + specs.filter((x) => x.node?.type === 'math.equation').length + 1;
      const payload: EquationPayload = { kind: 'equation', expr: stripIds(a.readings[0].ast) };
      if (a.material && a.question) payload.pending = { question: a.question, readings: a.readings.slice(0, 2).map((r) => ({ ast: stripIds(r.ast), label: r.label })) };
      push(makeNode<MathPayload>({ type: 'math.equation', payload, spoken_names: [`equation ${eqCount}`], confidence: { parse: a.readings[0].score, alternatives: a.readings.slice(1).map((r) => r.label) }, source: src(start, end) }, store));
    } catch (e) {
      // NEVER lose words: keep the raw text, amber, in the review queue
      const reason = e instanceof ParseError ? e.message : 'Could not read this as maths';
      push(makeNode<MathPayload>({ type: 'text.raw', payload: { kind: 'raw', text: s, reason }, amber: true, spoken_names: ['the unread text'], source: { utterances: [{ id: entry.seq, span: [start, end] }], transform: 'T0' } }, store));
    }
  }
  // the final step gets a spoken alias
  const lastStep = [...specs].reverse().find((x) => x.node?.type === 'math.step');
  if (lastStep?.node) lastStep.node.spoken_names.push('the final answer', 'the answer');
  return specs;
}

// ------------------------------------------------------------------ validators
const NOTATION_ONLY = (mode: string): Check => ({
  checker: 'notation.wellformed@1',
  verdict: 'unchecked',
  detail: `Notation is well-formed. Content checks are off in ${mode} mode.`,
});

function integrandOf(node: AirNode, store: AirStore): MathNode | undefined {
  const p = node.derived_from.map((id) => store.get(id)).find((n) => n?.type === 'math.problem');
  const expr = (p?.payload as ProblemPayload | undefined)?.expr;
  return expr && expr.k === 'int' ? expr.body : undefined;
}

function worst(checks: Check[]): Verdict {
  const rank: Verdict[] = ['invalid', 'conflict', 'unchecked', 'consistent', 'verified'];
  return checks.reduce<Verdict>((w, c) => (rank.indexOf(c.verdict) < rank.indexOf(w) ? c.verdict : w), 'verified');
}

export function validateMath(node: AirNode, store: AirStore): { status: Verdict; checks: Check[] } {
  const p = node.payload as MathPayload;
  if (p.kind === 'raw') return { status: 'unchecked', checks: [{ checker: 'parser@1', verdict: 'unchecked', detail: `Kept as typed: ${p.reason}. Added to the review queue.` }] };
  if (p.kind === 'equation' && p.pending) return { status: 'unchecked', checks: [{ checker: 'ambiguity@1', verdict: 'unchecked', detail: 'Waiting for your answer.', question: p.pending.question }] };
  if (!can(store.mode, 'consistency_feedback')) return { status: 'unchecked', checks: [NOTATION_ONLY(store.mode)] };

  const checks: Check[] = [];
  const f = integrandOf(node, store);
  if (p.kind === 'problem') {
    checks.push({ checker: 'notation.wellformed@1', verdict: 'unchecked', detail: 'Given problem. Notation is well-formed.' });
    return { status: 'unchecked', checks };
  }
  if (p.kind === 'parts') {
    if (p.du && p.v) {
      const r1 = equivalent(simplify(diff(p.u)), p.du);
      checks.push({ checker: 'cas.du=u′dx@1', verdict: r1.verdict === 'verified' ? 'verified' : r1.verdict, detail: r1.verdict === 'verified' ? `du = ${toPlain(p.du)} dx matches d/dx(${toPlain(p.u)}).` : `d/dx(${toPlain(p.u)}) is ${toPlain(simplify(diff(p.u)))}, but du was given as ${toPlain(p.du)} dx.`, where: [node.id] });
      const r2 = equivalent(simplify(diff(p.v)), p.dv);
      checks.push({ checker: 'cas.v′=dv@1', verdict: r2.verdict, detail: r2.verdict === 'verified' ? `v = ${toPlain(p.v)} differentiates to ${toPlain(p.dv)}.` : `The derivative of v = ${toPlain(p.v)} is ${toPlain(simplify(diff(p.v)))}, not ${toPlain(p.dv)}.`, where: [node.id] });
    }
    if (f) {
      const r3 = equivalent({ k: 'mul', args: [p.u, p.dv] }, f);
      checks.push({ checker: 'cas.u·dv=integrand@1', verdict: r3.verdict, detail: r3.verdict === 'verified' ? 'u · dv reproduces the integrand.' : `u · dv is ${toPlain(simplify({ k: 'mul', args: [p.u, p.dv] }))}, not the integrand ${toPlain(f)}.`, where: [node.id, ...node.derived_from] });
    }
    return { status: checks.length ? worst(checks) : 'unchecked', checks };
  }
  if (p.kind === 'step') {
    if (!f) return { status: 'unchecked', checks: [{ checker: 'cas@1', verdict: 'unchecked', detail: 'No integrand to compare with.' }] };
    const d = simplify(diff(p.rhs));
    const r = equivalent(d, f);
    if (r.verdict === 'verified') checks.push({ checker: 'cas.derivative=integrand@1', verdict: 'verified', detail: `Differentiating this result gives ${toPlain(f)}, the integrand.` });
    else if (r.verdict === 'unchecked') checks.push({ checker: 'cas.derivative=integrand@1', verdict: 'unchecked', detail: 'Unchecked (timeout).' });
    else if (r.verdict === 'consistent') checks.push({ checker: 'cas.derivative=integrand@1', verdict: 'consistent', detail: 'Matches the integrand at every probed point (numeric check, not a proof).' });
    else {
      const problemName = store.get(node.derived_from[0])?.spoken_names[0] ?? 'the problem';
      checks.push({
        checker: 'cas.derivative=integrand@1',
        verdict: 'conflict',
        detail: `The derivative of this result is ${toPlain(d)}, not ${toPlain(f)}.`,
        where: [node.id, ...node.derived_from],
        question: `This step and ${problemName} disagree. Which do you mean: is the integrand ${toPlain(f)}, or should this step change?`,
      });
    }
    return { status: worst(checks), checks };
  }
  // an AI's reading is never more than that: nothing has checked that the student said it
  if (p.kind === 'equation' && p.ai)
    return { status: 'unchecked', checks: [{ checker: 'ai-reading@1', verdict: 'unchecked', detail: `Read by ${p.ai.by}, an AI, from “${p.ai.words}”, and picked by you (reading ${p.ai.picked} of ${p.ai.of}). Nothing has checked that this is what you said.` }] };
  // generic equation: notation only (we cannot know if it is "true")
  return { status: 'unchecked', checks: [{ checker: 'notation.wellformed@1', verdict: 'unchecked', detail: 'Notation is well-formed. No checker applies to a standalone equation.' }] };
}

export function mathExprOf(node: AirNode): MathNode | undefined {
  const p = node.payload as MathPayload;
  switch (p.kind) {
    case 'problem':
      return p.expr;
    case 'step':
      return p.rhs;
    case 'equation':
      return p.expr;
    default:
      return undefined;
  }
}

export function setMathExpr(p: MathPayload, expr: MathNode): MathPayload {
  if (p.kind === 'step') return { ...p, rhs: expr };
  if (p.kind === 'equation' || p.kind === 'problem') return { ...p, expr };
  return p;
}

export const MATHS_SCRIPT = {
  correct:
    'Integrate x e to the x dx. By parts, u equals x, dv equals e to the x dx. So du is dx and v is e to the x. The integral is x e to the x minus the integral of e to the x dx, which is x e to the x minus e to the x plus C.',
  wrong:
    'Integrate x e to the x dx. By parts, u equals x, dv equals e to the x dx. So du is dx and v is e to the x. The integral is x e to the x minus the integral of e to the x dx, which is x e to the x plus e to the x plus C.',
  ambiguous: 'open bracket x plus two close bracket squared divided by x minus one',
};

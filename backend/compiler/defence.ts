// Oral defence (blueprint §4.6): Experimental, practice only. Questions come from what the engine made of the student's words, by the
// rules below, and an answer is compared with a rule's points by patterns, as web/src/demos/oral.ts does (its question, points and clauses
// are used as they are). Every point found quotes the student's own words. There is no score, no pass or fail, and no verdict.

import type { AirNode } from '../../web/src/core/air/types';
import { MathNode, freeSymbols } from '../../web/src/core/math/ast';
import { clauses, ORAL_POINTS, ORAL_QUESTION, OralPoint } from '../../web/src/demos/oral';
import type { MathPayload } from '../../web/src/demos/maths';
import { EquationsPayload, ForcesPayload, TYPES as PT } from '../../web/src/demos/physics';
import { AlgorithmPayload, Expr, TYPES as CT } from '../../web/src/demos/codeTypes';
import { allStmts } from '../../web/src/demos/codeRender';
import { PiecePayload, TYPES as MT } from '../../web/src/demos/music';
import { keysOf } from './nodes';
import type { Run } from './replay';

interface Rule {
  key: string;
  subject: string;
  concept: string;
  level: 'recall' | 'explain';
  question: string;
  points: OralPoint[];
  /** the nodes the question is about, the one to show first, or nothing when the document does not raise it */
  about: (nodes: AirNode[]) => AirNode[] | undefined;
}

const point = (id: string, name: string, hint: string, ...alternatives: RegExp[][]): OralPoint => ({ id, name, hint, alternatives });
const one = (nodes: AirNode[], type: string) => nodes.find((n) => n.type === type);

// --- physics: a block on an incline

function incline(nodes: AirNode[], needs: (forces: ForcesPayload['forces'], a: MathNode | undefined) => boolean): AirNode[] | undefined {
  const [eqs, forces, prose, fbd] = [PT.equations, PT.forces, PT.prose, PT.fbd].map((t) => one(nodes, t));
  if (!eqs || !forces || !prose || !fbd) return undefined;
  const a = (eqs.payload as EquationsPayload).lines.find((l) => l.quantity === 'a')?.expr;
  return needs((forces.payload as ForcesPayload).forces, a) ? [eqs, forces, prose, fbd] : undefined;
}

// --- mathematics: an integral that the student worked out

const maths = (n: AirNode) => n.payload as MathPayload;
function integral(nodes: AirNode[], needs: (last: MathNode) => boolean): AirNode[] | undefined {
  const problem = nodes.find((n) => n.type === 'math.problem' && (maths(n) as { expr?: MathNode }).expr?.k === 'int');
  const steps = nodes.filter((n) => n.type === 'math.step');
  const last = steps[steps.length - 1];
  // only of a result that the checker found to be right: a question about a wrong one would say that it is
  if (!problem || !last || last.validation.status !== 'verified' || !needs((maths(last) as { rhs: MathNode }).rhs)) return undefined;
  return [last, problem];
}

// --- computer science: a binary search

function names(e: unknown, out = new Set<string>()): Set<string> {
  if (!e || typeof e !== 'object') return out;
  if ((e as Expr).k === 'var') out.add((e as { name: string }).name);
  Object.values(e).forEach((v) => names(v, out));
  return out;
}
function search(nodes: AirNode[]): AirNode[] | undefined {
  const n = one(nodes, CT.algorithm);
  if (!n) return undefined;
  const all = allStmts((n.payload as AlgorithmPayload).body);
  const set = new Set(all.flatMap((s) => (s.k === 'assign' ? [s.name] : [])));
  const loop = all.some((s) => s.k === 'while' && ['low', 'high'].every((v) => names(s.cond).has(v)));
  return loop && ['low', 'high', 'mid'].every((v) => set.has(v)) ? [n, ...nodes.filter((x) => x.type === CT.pseudocode || x.type === CT.python)] : undefined;
}

// --- music

const piece = (nodes: AirNode[], needs: (p: PiecePayload) => boolean): AirNode[] | undefined => {
  const n = one(nodes, MT.piece);
  return n && needs(n.payload as PiecePayload) ? [n] : undefined;
};

const RULES: Rule[] = [
  {
    key: 'physics.friction-and-acceleration', subject: 'physics', concept: 'Friction', level: 'explain', question: ORAL_QUESTION, points: ORAL_POINTS,
    about: (ns) => incline(ns, (fs, a) => fs.some((f) => f.kind === 'friction') && !!a && freeSymbols(a).has('mu')),
  },
  {
    key: 'physics.normal-force', subject: 'physics', concept: 'Normal force', level: 'explain', question: 'Why is the normal force on this incline mg cos θ, and not mg?',
    points: [
      point('p1', 'only the part of the weight across the slope presses on it, mg cos θ', 'You did not say which part of the weight presses on the slope.',
        [/\b(?:weight|gravity|mg)\b/i, /\b(?:component|part|perpendicular|cos|cosine|across)\b/i]),
      point('p2', 'there is no acceleration across the slope, so the forces that way balance', 'You did not say why the forces across the slope balance.',
        [/\b(?:balance\w*|cancel\w*)\b/i, /\b(?:perpendicular|across|normal|forces?|component)\b/i],
        [/\b(?:no|not|doesn't|cannot|can't|never)\b/i, /\b(?:move\w*|accelerat\w*|leave\w*|sink\w*)\b/i, /\b(?:perpendicular|across|slope|surface|normal|direction)\b/i]),
    ],
    about: (ns) => incline(ns, (fs) => fs.some((f) => f.kind === 'normal' && !!f.magnitude && freeSymbols(f.magnitude).has('theta'))),
  },
  {
    key: 'physics.mass-cancels', subject: 'physics', concept: "Newton's second law", level: 'explain', question: 'Your acceleration does not contain the mass. Why not?',
    points: [
      point('p1', 'each force on the block is proportional to its mass', 'You did not say how the forces depend on the mass.',
        [/\b(?:forces?|weight|friction|gravity)\b/i, /\b(?:mass|m)\b/i, /\b(?:proportional|depends?|grows?|contains?|times|multipl\w*)\b/i]),
      point('p2', 'the mass divides out in F = ma', 'You did not say what happens to the mass in F = ma.', [/\b(?:mass|masses|m)\b/i, /\b(?:cancel\w*|divid\w*)\b/i]),
    ],
    about: (ns) => incline(ns, (fs, a) => fs.length > 0 && a?.k === 'eq' && !freeSymbols(a.rhs).has('m') && freeSymbols(a.rhs).has('g')),
  },
  {
    key: 'mathematics.check-an-integral', subject: 'mathematics', concept: 'Integration', level: 'explain', question: 'How could you check your final answer without integrating again?',
    points: [
      point('p1', 'differentiate the answer', 'You did not say what to do with the answer.', [/\b(?:differentiat\w*|derivative)\b/i]),
      point('p2', 'the derivative must be the integrand again', 'You did not say what the result must be.',
        [/\b(?:integrand|question|original|started?|problem|beginning)\b/i, /\b(?:gets?|gives?|equals?|be|is|should|must|match\w*|compare\w*|back|same)\b/i]),
    ],
    about: (ns) => integral(ns, () => true),
  },
  {
    key: 'mathematics.constant', subject: 'mathematics', concept: 'Constant of integration', level: 'explain', question: 'Why does your answer end with + C?',
    points: [
      point('p1', 'the derivative of a constant is zero', 'You did not say what the derivative of a constant is.', [/\b(?:constants?|number|c)\b/i, /\b(?:zero|0|disappears?|vanish\w*)\b/i]),
      point('p2', 'so many functions have this derivative, one for each constant', 'You did not say how many functions have this derivative.',
        [/\b(?:any|many|infinite\w*|every|different|more than one|family)\b/i, /\b(?:constants?|functions?|answers?|antiderivatives?|integrals?|values?|curves?)\b/i]),
    ],
    about: (ns) => integral(ns, (last) => freeSymbols(last).has('C')),
  },
  {
    key: 'mathematics.by-parts', subject: 'mathematics', concept: 'Integration by parts', level: 'explain', question: 'Why did you choose u and dv that way, and not the other way round?',
    points: [
      point('p1', 'u becomes simpler when it is differentiated', 'You did not say what happens to u when it is differentiated.',
        [/\b(?:derivative|differentiat\w*)\b/i, /\b(?:simpler|easier|one|1|constant|disappears?)\b/i], [/\b(?:u|x)\b/i, /\b(?:gets?|becomes?)\b/i, /\b(?:simpler|easier|one|1|constant)\b/i]),
      point('p2', 'dv can be integrated', 'You did not say whether dv can be integrated.', [/\b(?:dv|e|v)\b/i, /\bintegrat\w*\b/i]),
      point('p3', 'the integral that is left is easier than the one at the start', 'You did not compare the new integral with the first one.',
        [/\b(?:integral)\b/i, /\b(?:left|remaining|new|other|second|next)\b/i, /\b(?:easier|simpler|easy|simple|harder|worse)\b/i]),
    ],
    about: (ns) => {
      const parts = ns.find((n) => n.type === 'math.parts' && n.validation.status === 'verified');
      return parts && integral(ns, () => true) && [parts];
    },
  },
  {
    key: 'computer-science.sorted', subject: 'computer-science', concept: 'Binary search', level: 'explain', question: 'What must be true of the list before this search works, and why?',
    points: [
      point('p1', 'the list is sorted', 'You did not say what must be true of the list.', [/\b(?:sorted|ordered|in order|ascending|increasing)\b/i]),
      point('p2', 'so one comparison with the middle tells which half can be left out', 'You did not say why one comparison is enough to leave out half.',
        [/\b(?:half|left|right|side|rest)\b/i, /\b(?:ignor\w*|discard\w*|throw\w*|leave|left out|eliminat\w*|remov\w*|skip\w*|rule|cannot|can't)\b/i], [/\b(?:middle|mid)\b/i, /\b(?:compar\w*|smaller|larger|bigger|less|greater)\b/i]),
    ],
    about: search,
  },
  {
    key: 'computer-science.ends', subject: 'computer-science', concept: 'Loop termination', level: 'explain', question: 'Why does your loop end when the target is not in the list?',
    points: [
      point('p1', 'each turn moves low up or high down', 'You did not say what each turn of the loop changes.',
        [/\b(?:low|high)\b/i, /\b(?:mov\w*|increas\w*|decreas\w*|goes|up|down|plus|minus|chang\w*)\b/i], [/\b(?:range|interval)\b/i, /\b(?:shrinks?|smaller|halv\w*|half)\b/i]),
      point('p2', 'so low passes high, and the condition of the loop is false', 'You did not say how the condition of the loop becomes false.',
        [/\blow\b/i, /\bhigh\b/i, /\b(?:pass\w*|greater|more|bigger|above|cross\w*|exceeds?|larger|past)\b/i], [/\bcondition\b/i, /\b(?:false|fails?)\b/i]),
    ],
    about: search,
  },
  {
    key: 'music.tala', subject: 'music', concept: 'Adi tala', level: 'recall', question: 'How are the eight aksharas of Adi tala divided?',
    points: [
      point('p1', 'a laghu of four aksharas', 'You did not say which part has four aksharas.', [/\blaghu\b/i, /\b(?:four|4)\b/i], [/\b(?:four|4)\b/i, /\b(?:two|2)\b/i]),
      point('p2', 'two drutams of two aksharas each', 'You did not say what follows the laghu.', [/\bdrutams?\b/i, /\b(?:two|2)\b/i], [/\b(?:two|2)\b.*\b(?:two|2)\b/i]),
    ],
    about: (ns) => piece(ns, (p) => p.tala === 'adi'),
  },
  {
    key: 'music.raga', subject: 'music', concept: 'Mayamalavagowla', level: 'explain', question: 'How can you tell that a swara does not belong to Mayamalavagowla?',
    points: [
      point('p1', 'the raga has a fixed set of seven swaras: S R1 G3 M1 P D1 N3', 'You did not say which swaras the raga has.',
        [/\b(?:seven|7|scale|fixed|set|arohana|avarohana|melakarta)\b/i, /\b(?:swaras?|notes?|raga|scale)\b/i], [/\bR1\b/i, /\bG3\b/i]),
      point('p2', 'a swara outside that set is foreign to it (anya)', 'You did not say what a swara outside the set is.', [/\b(?:foreign|anya|outside|not (?:in|one of|part of))\b/i]),
    ],
    about: (ns) => piece(ns, (p) => p.raga === 'mayamalavagowla'),
  },
];

const MAX_CLAUSES = 400;

/** The questions this document raises. One about something in conflict, unread or open is left out: it would say what is wrong there. */
export function questionsOf(run: Run) {
  const nodes = run.engine.store.all();
  const keys = keysOf(nodes);
  const questions: unknown[] = [];
  const left_out: { question: string; why: string }[] = [];
  for (const r of RULES.filter((x) => x.subject === run.subject)) {
    const about = r.about(nodes);
    if (!about) continue;
    const open = about.some(
      (n) =>
        n.amber || n.aiTouched || n.validation.status === 'conflict' || n.validation.status === 'invalid' ||
        n.validation.checks.some((c) => c.question || c.checker.startsWith('dag.') || c.detail.startsWith('Stale:')),
    );
    if (open) {
      left_out.push({ question: r.key, why: 'What this question is about has a conflict, an open question, or an AI in it. Settle that first.' });
      continue;
    }
    questions.push({
      key: r.key,
      concept: r.concept,
      level: r.level,
      text: r.question,
      about: keys.get(about[0].id)!,
      name: about[0].spoken_names[0] ?? '',
      points: r.points.map((p) => ({ id: p.id, name: p.name })),
    });
  }
  return { questions, left_out };
}

/** Which points of the rule are in these words, with the words. The rules read English only: an answer in another language is not called
 * wrong, it is not read. */
export function assess(key: string, answer: string, language: string) {
  const rule = RULES.find((r) => r.key === key);
  if (!rule) throw new Error('unknown question');
  const read = language === 'en' && /[a-z]{2}/i.test(answer);
  const cs = read ? clauses(answer).slice(0, MAX_CLAUSES) : [];
  return {
    read,
    points: rule.points.map((p) => {
      const quotes = cs.filter((c) => p.alternatives.some((alt) => alt.every((re) => re.test(c)))).slice(0, 10);
      return { id: p.id, name: p.name, present: read ? quotes.length > 0 : null, quotes, hint: read && !quotes.length ? p.hint : null };
    }),
  };
}

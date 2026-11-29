// Oral Defence (blueprint §4.6) — Experimental, practice mode only.
// The question is planned from the claim set; the typed answer is compared
// with expected reasoning points by rules. Every judgement quotes the
// student's own words. There is never a bare score.

export const ORAL_QUESTION = 'Why does a larger μ reduce the acceleration?';

export interface OralPoint {
  id: string;
  name: string; // the expected reasoning, as read back
  hint: string; // said when the point is missing
  /** present if ANY alternative has ALL its patterns matching within ONE clause */
  alternatives: RegExp[][];
}

export const ORAL_POINTS: OralPoint[] = [
  {
    id: 'p1',
    name: 'friction = μN = μmg cos θ, so friction grows with μ',
    hint: 'You did not say how the size of the friction depends on μ.',
    alternatives: [[/\bmu\b|μ|coefficient/i, /\bfriction/i, /\b(times|bigger|larger|greater|more|increases?|higher|grows?|proportional)\b/i]],
  },
  {
    id: 'p2',
    name: 'friction opposes the motion',
    hint: 'You did not say which way friction acts compared with the motion.',
    alternatives: [[/\bfriction|\bit\b/i, /\b(oppos\w*|against|resist\w*|backwards?|up the slope|slows?)\b/i]],
  },
  {
    id: 'p3',
    name: 'the net force down the slope, mg sin θ − μmg cos θ, shrinks, so a = F_net/m falls',
    hint: 'You did not say what happens to the net force down the slope.',
    alternatives: [
      [/\b(net|resultant|overall|total|unbalanced|remaining)\b/i, /\bforce\b/i],
      [/\bsin\b/i, /\b(minus|less|smaller)\b/i],
    ],
  },
];

export interface PointFeedback {
  id: string;
  name: string;
  present: boolean;
  quotes: string[]; // the student's own words that matched
  hint?: string;
}

export interface OralPayload {
  kind: 'oral';
  question: string;
  level: 'explain';
  expected: { id: string; name: string }[];
  answer?: string;
  answerSeq?: number;
  feedback?: PointFeedback[];
}

export function clauses(answer: string): string[] {
  return answer
    .split(/[,;.!?]|\s+\b(?:and|so|because|which|but|therefore)\b\s+/i)
    .map((c) => c.trim().replace(/^(because|so|and|which|but|therefore)\s+/i, '').trim())
    .filter(Boolean);
}

export function assessAnswer(answer: string): PointFeedback[] {
  const cs = clauses(answer);
  return ORAL_POINTS.map((p) => {
    const quotes = cs.filter((c) => p.alternatives.some((alt) => alt.every((re) => re.test(c))));
    return { id: p.id, name: p.name, present: quotes.length > 0, quotes, hint: quotes.length ? undefined : p.hint };
  });
}

export function feedbackText(answer: string, fb: PointFeedback[]): string {
  const lines = fb.map((p) =>
    p.present ? `Present: ${p.name}. In your words: ${p.quotes.map((q) => `“${q}”`).join(' and ')}.` : `Missing: ${p.name}. ${p.hint}`,
  );
  return `Feedback on your answer (Experimental, rule-based, not a grade). You said: “${answer.trim()}” ${lines.join(' ')}`;
}

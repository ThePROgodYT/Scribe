// v–t graph data (blueprint §7 "Graph ↔ equation: recompute numerically from
// the expression"). The series is DERIVED from the equation; the checker
// recomputes the slope from the plotted points, independently of how they were
// produced, and compares it with a evaluated from the equation.

export interface Point {
  t: number;
  v: number;
}

/** Sample v(t) = v0 + a t on [0, tMax]. */
export function sampleLine(a: number, v0 = 0, tMax = 5, step = 0.5): Point[] {
  const out: Point[] = [];
  const n = Math.round(tMax / step);
  for (let i = 0; i <= n; i++) {
    const t = i * step;
    out.push({ t, v: v0 + a * t });
  }
  return out;
}

/** Least-squares slope of the plotted points. */
export function fitSlope(points: Point[]): number {
  const n = points.length;
  if (n < 2) return NaN;
  const mt = points.reduce((s, p) => s + p.t, 0) / n;
  const mv = points.reduce((s, p) => s + p.v, 0) / n;
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.t - mt) * (p.v - mv);
    den += (p.t - mt) ** 2;
  }
  return num / den;
}

/** A round axis maximum at or above v. */
export function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

export const fmt2 = (x: number) => (Math.abs(x) < 5e-3 ? '0' : x.toFixed(2));

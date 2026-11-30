// Spoken and structured descriptions. Equation speech comes from the AST (the core's three levels).
// The same text is always shown on screen; speechSynthesis only reads it aloud when the visitor asks.
import { mapChildren, speak, toLatex, toPlain, type MathNode, type SpeechLevel } from "@/lib/scribe-core"
import { explanationLines, graphSeries, massAt, validationChecks, STATUS_WORDS, objectViews, type DemoCompiled } from "@/lib/demo/model"
import type { Doc } from "@/lib/demo/types"

const NAME: Record<string, string> = { F: "force", m: "mass", a: "acceleration" }
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Symbols named in words, for speech. This is a glossary applied to the AST, not new maths. */
export function nameSymbols(n: MathNode): MathNode {
  return n.k === "sym" ? { ...n, name: NAME[n.name] ?? n.name } : mapChildren(n, nameSymbols)
}

function named(n: MathNode, nested = false): string {
  switch (n.k) {
    case "eq": return `${named(n.lhs)} equals ${named(n.rhs)}`
    case "mul": return n.args.map((a) => named(a, true)).join(" multiplied by ")
    case "div": return `${named(n.num, true)} divided by ${named(n.den, true)}`
    case "sym": return NAME[n.name] ?? n.name
    case "num": return String(n.v)
    case "add": { const s = n.args.map((a, i) => (a.k === "neg" ? `minus ${named(a.arg, true)}` : i ? `plus ${named(a, true)}` : named(a, true))).join(" "); return nested ? `the quantity ${s}` : s }
    case "neg": return `minus ${named(n.arg, true)}`
    default: return speak(nameSymbols(n), "brief")
  }
}

/** "Force equals mass multiplied by acceleration." at level brief; the core's detailed and structural readings above that. */
export function speakEquation(eq: MathNode, level: SpeechLevel): string {
  if (level === "brief") return `${cap(named(eq))}.`
  const t = speak(nameSymbols(eq), level)
  return `${cap(t)}${/[.!?]$/.test(t) ? "" : "."}`
}

export const LEVEL_WORDS: Record<SpeechLevel, string> = { brief: "Brief", detailed: "Detailed", structural: "Structure only" }

export function describeGraph(c: DemoCompiled, doc: Doc): string {
  const s = graphSeries(doc.eq, doc.graph)
  if (!s) return "There is no graph, because the equation cannot give acceleration."
  const r3 = (v: number) => +v.toFixed(3)
  const first = s[0]
  const last = s[s.length - 1]
  const slopes = s.slice(1).map((p, i) => (p.a - s[i].a) / (p.F - s[i].F))
  const straight = Math.max(...slopes) - Math.min(...slopes) < 1e-6
  const mid = s[5]
  const trend = straight
    ? `a straight line through the origin, rising by ${+slopes[0].toFixed(3)} metres per second squared for each newton`
    : slopes[slopes.length - 1] < slopes[0] ? "a curve that rises but flattens as the force grows" : "a curve that rises more steeply as the force grows"
  const mass = doc.graph.massModel === "constant"
    ? `The mass is held constant at ${doc.graph.mass} kilograms.`
    : `The mass is not constant: it rises from ${+massAt(doc.graph, first.F).toFixed(2)} kilograms at ${first.F} newtons to ${+massAt(doc.graph, last.F).toFixed(2)} kilograms at ${last.F} newtons. This was planted for the demonstration.`
  void c
  return [
    "Line graph of acceleration against force.",
    `Horizontal axis: force in newtons, from ${first.F} to ${last.F}. Vertical axis: acceleration in metres per second squared, from ${r3(first.a)} to ${r3(last.a)}.`,
    `${s.length} points. At ${first.F} newtons the acceleration is ${r3(first.a)}; at ${mid.F} newtons it is ${r3(mid.a)}; at ${last.F} newtons it is ${r3(last.a)}.`,
    `Trend: acceleration increases as force increases, along ${trend}.`,
    mass,
  ].join(" ")
}

export const DIAGRAM_DESCRIPTION =
  "Diagram. A box labelled object, mass m, rests on a horizontal surface. An arrow labelled F, applied force, points to the right and pushes on the left side of the box. A second arrow labelled a, acceleration, points to the right above the box, in the same direction as the force."

export type NavId = "explanation" | "equation" | "graph" | "diagram" | "concepts" | "validation"
export const NAV: { id: NavId; label: string }[] = [
  { id: "explanation", label: "Explanation" },
  { id: "equation", label: "Equation" },
  { id: "graph", label: "Graph" },
  { id: "diagram", label: "Diagram" },
  { id: "concepts", label: "Concepts" },
  { id: "validation", label: "Validation" },
]

export function describeObject(id: NavId, c: DemoCompiled, doc: Doc, level: SpeechLevel): string {
  switch (id) {
    case "explanation": return explanationLines(c, doc).map((l) => l.text).join(" ")
    case "equation": return doc.eq ? speakEquation(doc.eq, level) : "There is no equation, because your text does not state F = ma."
    case "graph": return describeGraph(c, doc)
    case "diagram": return DIAGRAM_DESCRIPTION
    case "concepts": return c.concepts.length ? `${c.concepts.length} concepts: ${c.concepts.map((k) => k.name).join(", ")}.` : "No concepts were found."
    case "validation": {
      const ch = validationChecks(c, doc)
      return ch.map((k) => `${k.title}: ${STATUS_WORDS[k.status]}.`).join(" ")
    }
  }
}

export function reviewText(c: DemoCompiled, doc: Doc): string {
  const views = objectViews(c, doc)
  const ch = validationChecks(c, doc)
  const problems = ch.filter((k) => k.status === "problem").length
  const passed = ch.filter((k) => k.status === "passed").length
  const bits = views.map((v) => `${v.label}, version ${v.version}`).join("; ")
  return `Review. ${bits}. Checks: ${passed} passed, ${problems} with a problem. ${doc.eq ? `The equation is ${speakEquation(doc.eq, "brief")}` : "There is no equation."}`
}

export const equationLatex = (eq: MathNode | null) => (eq ? toLatex(eq) : "")
export const equationPlain = (eq: MathNode | null) => (eq ? toPlain(eq) : "")

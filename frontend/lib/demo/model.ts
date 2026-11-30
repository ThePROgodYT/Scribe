// What the demo knows, derived from the visitor's text and the document state. Pure functions.
// The mathematics (parsing, equivalence, units, evaluation) is done by the real SCRIBE core.
import {
  ACCEL, FORCE, MASS, checkDimensions, div, equalAst, equivalent, evaluate, formatUnit, dimOf, mul, sym, stripIds, toLatex, toPlain,
  type Dim, type MathNode,
} from "@/lib/scribe-core"
import { extract, type Claim, type Extraction, type Sentence, type Span } from "@/lib/demo/extractor"
import { OBJECT_IDS, type Doc, type Fingerprints, type ObjectId } from "@/lib/demo/types"

// ------------------------------------------------------------------ fingerprints
/** A 64-bit content fingerprint (cyrb53). It shows what changed. It is not a cryptographic hash. */
export function fingerprint(s: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0")
}

// ------------------------------------------------------------------ equations
/** Solve a simple equation for one symbol: X = rhs, or products and quotients. undefined when it cannot. */
export function isolate(eq: MathNode, v: string): MathNode | undefined {
  if (eq.k !== "eq") return undefined
  const isV = (n: MathNode) => n.k === "sym" && n.name === v
  const count = (n: MathNode): number => (n.k === "sym" ? (n.name === v ? 1 : 0) : childrenOf(n).reduce((s, c) => s + count(c), 0))
  if (isV(eq.lhs) && count(eq.rhs) === 0) return stripIds(eq.rhs)
  if (isV(eq.rhs) && count(eq.lhs) === 0) return stripIds(eq.lhs)
  const [side, other] = count(eq.lhs) === 1 && count(eq.rhs) === 0 ? [eq.lhs, eq.rhs] : count(eq.rhs) === 1 && count(eq.lhs) === 0 ? [eq.rhs, eq.lhs] : [null, null]
  if (!side || !other) return undefined
  const o = stripIds(other)
  if (side.k === "mul") {
    const rest = side.args.filter((a) => !(a.k === "sym" && a.name === v))
    if (rest.length === side.args.length - 1) return div(o, rest.length === 1 ? stripIds(rest[0]) : mul(...rest.map(stripIds)))
  }
  if (side.k === "div") {
    if (isV(side.num)) return mul(o, stripIds(side.den))
    if (isV(side.den)) return div(stripIds(side.num), o)
  }
  return undefined
}

function childrenOf(n: MathNode): MathNode[] {
  switch (n.k) {
    case "num": case "sym": return []
    case "add": case "mul": return n.args
    case "neg": return [n.arg]
    case "div": return [n.num, n.den]
    case "pow": return [n.base, n.exp]
    case "fn": return [n.arg]
    case "int": case "deriv": return [n.body]
    case "eq": return [n.lhs, n.rhs]
  }
}

export interface SameLaw { verdict: "same" | "different" | "unchecked"; method: string; detail: string }
/** Does `current` say the same thing as `original`? Uses the core's equivalence checker on the isolated form. */
export function sameLaw(original: MathNode, current: MathNode): SameLaw {
  if (equalAst(stripIds(original), stripIds(current))) return { verdict: "same", method: "identical structure", detail: "The equation is unchanged." }
  if (current.k !== "eq" || original.k !== "eq") return { verdict: "unchecked", method: "none", detail: "One of the two is not an equation." }
  const target = current.lhs.k === "sym" ? current.lhs.name : current.rhs.k === "sym" ? current.rhs.name : null
  if (!target) return { verdict: "unchecked", method: "none", detail: "The new equation has no single symbol on one side, so it was not compared." }
  const mine = isolate(original, target)
  const theirs = isolate(current, target)
  if (!mine || !theirs) return { verdict: "unchecked", method: "none", detail: `The original could not be solved for ${target}, so the two were not compared.` }
  const r = equivalent(mine, theirs)
  if (r.verdict === "verified") return { verdict: "same", method: "symbolic (core equivalence checker)", detail: `Solving the original for ${target} gives ${toPlain(mine)}, which the core checker verifies is the same as ${toPlain(theirs)}.` }
  if (r.verdict === "consistent") return { verdict: "same", method: "numeric (core equivalence checker, seeded points)", detail: `Solving the original for ${target} gives ${toPlain(mine)}, which agrees with ${toPlain(theirs)} at every probed point.` }
  if (r.verdict === "conflict") return { verdict: "different", method: `${r.method} (core equivalence checker)`, detail: `Solving the original for ${target} gives ${toPlain(mine)}, but the new equation gives ${toPlain(theirs)}. They disagree.` }
  return { verdict: "unchecked", method: "timeout", detail: "The checker ran out of time." }
}

export type CheckStatus = "passed" | "problem" | "not-checked" | "demo" | "note"
export interface DimResult { status: CheckStatus; message: string; unit?: string }
const UNIT_SYMBOL: Record<string, string> = { F: "N", m: "kg", a: "m/s²" }

export function unitEnv(c: Extraction): Record<string, Dim> {
  const env: Record<string, Dim> = {}
  for (const u of c.units) env[u.symbol] = u.dim
  return env
}

export function dimensionCheck(c: Extraction, eq: MathNode | null): DimResult {
  if (!eq) return { status: "not-checked", message: "Not checked: there is no equation." }
  const r = checkDimensions(eq, unitEnv(c))
  if (r.ok) {
    const side = r.dim
    const ma = dimOf(mul(sym("m"), sym("a")), { m: MASS, a: ACCEL })
    const same = formatUnit(ma) === formatUnit(FORCE)
    return {
      status: "passed",
      message: `Both sides have units ${formatUnit(side)}.${same ? ` 1 N = 1 ${formatUnit(ma)}.` : ""}`,
      unit: formatUnit(side),
    }
  }
  if (r.unchecked) return { status: "not-checked", message: `Not checked: ${r.detail} Your text does not state every unit.` }
  return { status: "problem", message: r.detail }
}
export const unitSymbolFor = (s: string) => UNIT_SYMBOL[s] ?? ""

// ------------------------------------------------------------------ graph
export interface GraphPoint { F: number; m: number; a: number }
export const GRAPH_FORCES = Array.from({ length: 11 }, (_, i) => i * 2)
/** Mass at a force. Constant, or (planted for the demonstration) rising with the force. */
export const massAt = (g: Doc["graph"], F: number) => (g.massModel === "constant" ? g.mass : g.mass * (1 + F / 10))
const r6 = (x: number) => Math.round(x * 1e6) / 1e6

/** Acceleration against force, taken from the current equation by the core's evaluator. null when the equation cannot give it. */
export function graphSeries(eq: MathNode | null, g: Doc["graph"]): GraphPoint[] | null {
  if (!eq) return null
  const fa = isolate(eq, "a")
  if (!fa) return null
  const pts: GraphPoint[] = []
  for (const F of GRAPH_FORCES) {
    const m = massAt(g, F)
    const a = evaluate(fa, { F, m })
    if (!Number.isFinite(a)) return null
    pts.push({ F, m: r6(m), a: r6(a) })
  }
  return pts
}

export interface Consistency { status: "inconsistent" | "consistent" | "not-checked"; message: string; massesUsed: number[] }
export const INCONSISTENCY_MESSAGE = "Potential inconsistency: The graph uses a changing mass assumption, while the written explanation assumes constant mass."
/** Deterministic: compares the constant-mass claim of the explanation with the masses the graph actually uses. */
export function massConsistency(c: Extraction, doc: Doc): Consistency {
  const stated = c.claims.some((k) => k.key === "assume:mass-constant")
  const series = graphSeries(doc.eq, doc.graph)
  if (!stated) return { status: "not-checked", message: "Not checked: your text does not say that the mass is constant.", massesUsed: [] }
  if (!series) return { status: "not-checked", message: "Not checked: there is no graph, because the equation cannot give acceleration.", massesUsed: [] }
  const ms = series.map((p) => p.m)
  const constant = Math.max(...ms) - Math.min(...ms) < 1e-9
  return constant
    ? { status: "consistent", message: `Checked: the graph uses one mass, ${ms[0]} kg, matching the explanation that the mass is constant.`, massesUsed: ms }
    : { status: "inconsistent", message: INCONSISTENCY_MESSAGE, massesUsed: ms }
}

// ------------------------------------------------------------------ explanation, claims, transformations
export interface Line { id: string; sentence: number; text: string; kind: "law" | "assumption" | "relation" | "unit" | "unread" | "original" | "rewrite"; claimIds: string[] }

export function explanationLines(c: Extraction, doc: Doc): Line[] {
  if (doc.explanationMode === "original") return c.sentences.map((s) => ({ id: `l:${s.index}`, sentence: s.index, text: s.text, kind: "original", claimIds: [] }))
  const out: Line[] = []
  for (const s of c.sentences) {
    const rw = doc.rewrites[s.index]
    if (rw) { out.push({ id: `l:${s.index}:rw`, sentence: s.index, text: rw.text, kind: "rewrite", claimIds: [] }); continue }
    const mine = c.claims.filter((k) => k.sentence === s.index)
    if (!mine.length) { out.push({ id: `l:${s.index}`, sentence: s.index, text: s.text, kind: "unread", claimIds: [] }); continue }
    for (const k of mine.filter((k) => k.kind !== "unit")) {
      const text =
        k.kind === "law" ? "Force equals mass multiplied by acceleration (F = ma)."
        : k.kind === "assumption" ? "Assumption: the mass is constant."
        : k.key.startsWith("rel:increase") ? "When the force increases, the acceleration increases."
        : k.key.startsWith("rel:decrease") ? "When the force decreases, the acceleration decreases."
        : "The acceleration is proportional to the force."
      out.push({ id: `l:${k.id}`, sentence: s.index, text, kind: k.kind, claimIds: [k.id] })
    }
    const units = mine.filter((k) => k.kind === "unit")
    if (units.length) {
      const words = units.map((u) => u.label.replace(" is measured in ", " in ").replace(/^(\w)/, (m) => m.toLowerCase()))
      out.push({ id: `l:${s.index}:units`, sentence: s.index, text: `Units: ${words.join(", ")}.`, kind: "unit", claimIds: units.map((u) => u.id) })
    }
  }
  return out
}

export type TClass = "T0" | "T1" | "T2" | "T3" | "T4"
export const T_WORDS: Record<TClass, string> = {
  T0: "Kept exactly as you wrote it",
  T1: "Notation: words became symbols or abbreviations",
  T2: "Wording polish: same meaning, different words",
  T3: "Changes a claim: needs your approval",
  T4: "Adds something you did not say: needs your approval",
}
export interface Transformation { id: string; cls: TClass; sentence: number; from: string; to: string; why: string }

/** The real list of changes between what the visitor wrote and the structured explanation. */
export function transformations(c: Extraction, doc: Doc): Transformation[] {
  const out: Transformation[] = []
  const lines = explanationLines(c, { ...doc, explanationMode: "structured" })
  for (const l of lines) {
    const s = c.sentences[l.sentence]
    if (l.kind === "unread") out.push({ id: `tr:${l.id}`, cls: "T0", sentence: l.sentence, from: s.text, to: l.text, why: "No rule read this sentence, so it is kept as written and marked unread." })
    else if (l.kind === "law") out.push({ id: `tr:${l.id}`, cls: "T1", sentence: l.sentence, from: s.text, to: l.text, why: "The words force, mass and acceleration became the symbols F, m and a. The claim is the same." })
    else if (l.kind === "unit") out.push({ id: `tr:${l.id}`, cls: "T1", sentence: l.sentence, from: s.text, to: l.text, why: "Unit names were written with their symbols. The claims are the same." })
    else if (l.kind === "rewrite") out.push({ id: `tr:${l.id}`, cls: doc.rewrites[l.sentence].cls, sentence: l.sentence, from: s.text, to: l.text, why: doc.rewrites[l.sentence].cls === "T2" ? "A reworded sentence whose claims match the original." : "A reworded sentence that changes the claims; applied only with your approval." })
    else out.push({ id: `tr:${l.id}`, cls: "T2", sentence: l.sentence, from: s.text, to: l.text, why: "One sentence was split into separate statements. The same claims, in different words." })
  }
  return out
}

// ------------------------------------------------------------------ the claim comparison used by the Semantic Lock
export interface WordingCheck { cls: "T2" | "T3" | "T4"; kept: string[]; removed: string[]; added: string[]; reasons: string[] }
export function compareWording(c: Extraction, sentenceIndex: number, newText: string): WordingCheck {
  const before = c.claims.filter((k) => k.sentence === sentenceIndex)
  const after = extract(newText).claims
  const bk = new Map(before.map((k) => [k.key, k.label]))
  const ak = new Map(after.map((k) => [k.key, k.label]))
  const kept = [...bk.keys()].filter((k) => ak.has(k))
  const removed = [...bk.keys()].filter((k) => !ak.has(k))
  const added = [...ak.keys()].filter((k) => !bk.has(k))
  const reasons: string[] = []
  if (!bk.size && !ak.size) return { cls: "T3", kept, removed, added, reasons: ["The rule-based comparison reads no claims in either wording, so it cannot confirm that the meaning is kept."] }
  if (removed.some((k) => k.startsWith("rel:increase")) && added.some((k) => k.startsWith("rel:proportional")))
    reasons.push("It strengthens \"increases\" to \"is proportional to\". A proportional relationship says more than an increasing one.")
  else {
    for (const k of removed) reasons.push(`It no longer says: ${bk.get(k)}.`)
    for (const k of added) reasons.push(`It now also says: ${ak.get(k)}.`)
  }
  if (!removed.length && !added.length) return { cls: "T2", kept, removed, added, reasons: ["Every claim read in the original is still stated, and no new claim appears."] }
  return { cls: removed.length ? "T3" : "T4", kept, removed, added, reasons }
}

// ------------------------------------------------------------------ the compile pipeline and what it derives
export interface StageResult { name: string; summary: string; detail: string[] }
export interface DemoCompiled extends Extraction {
  derived: { id: string; text: string; basis: string[] }[]
  background: { id: string; text: string; source: string }[]
  stages: StageResult[]
}

export const STAGE_NAMES = [
  "Understanding the explanation",
  "Identifying physics concepts",
  "Extracting relationships",
  "Structuring equations",
  "Preparing academic output",
  "Checking representations",
] as const

export function initialDoc(c: Extraction): Doc {
  return {
    eq: c.equation ? c.equation.ast : null,
    // planted on purpose, and labelled as planted wherever it is shown (step 5)
    graph: { massModel: "changing", mass: 2 },
    explanationMode: "structured",
    rewrites: {},
    versions: { explanation: 1, equation: 1, graph: 1, diagram: 1, concepts: 1 },
  }
}

const cache = new Map<string, DemoCompiled>()
export function compileDemo(text: string): DemoCompiled {
  const hit = cache.get(text)
  if (hit) return hit
  const x = extract(text)
  const massConst = x.claims.find((k) => k.key === "assume:mass-constant")
  const derived: DemoCompiled["derived"] = []
  if (x.equation && massConst)
    derived.push({ id: "d:prop", text: "Acceleration is proportional to force at constant mass", basis: [x.equation.claimId, massConst.id] })
  const background: DemoCompiled["background"] = []
  if (x.concepts.some((k) => k.id === "k:acceleration"))
    background.push({ id: "bg:rate", text: "Acceleration is the rate of change of velocity", source: "Demo glossary, background only. This is not in your text and was not extracted from it." })

  const doc = initialDoc(x)
  const dim = dimensionCheck(x, doc.eq)
  const cons = massConsistency(x, doc)
  const series = graphSeries(doc.eq, doc.graph)
  const unreadNote = x.unread.length ? `${x.unread.length} sentence${x.unread.length > 1 ? "s" : ""} not read, kept as written` : "every sentence read"
  const stages: StageResult[] = [
    { name: STAGE_NAMES[0], summary: `${x.sentences.length} sentence${x.sentences.length === 1 ? "" : "s"} found`, detail: x.sentences.map((s) => `${s.index + 1}. ${s.text}`) },
    { name: STAGE_NAMES[1], summary: x.concepts.length ? `Concepts: ${x.concepts.map((k) => k.name).join(", ")}` : "No concepts found", detail: x.concepts.map((k) => `${k.name}: ${k.spans.length} mention${k.spans.length === 1 ? "" : "s"}`) },
    { name: STAGE_NAMES[2], summary: `${x.claims.length} statement${x.claims.length === 1 ? "" : "s"} read (relationships, assumptions, units); ${unreadNote}`, detail: x.claims.map((k) => k.label) },
    { name: STAGE_NAMES[3], summary: x.equation ? `The core parser read "${x.equation.parserInput}" as ${toPlain(x.equation.ast)}` : x.parseProblem ?? "No equation stated in your text, so none was made", detail: x.equation ? [`LaTeX: ${toLatex(x.equation.ast)}`] : [] },
    { name: STAGE_NAMES[4], summary: series ? `${OBJECT_IDS.length} editable objects made, each with a version and fingerprint; graph of ${series.length} points from the equation` : `${OBJECT_IDS.length} editable objects made, each with a version and fingerprint; no graph`, detail: [] },
    { name: STAGE_NAMES[5], summary: `Units: ${dim.status === "passed" ? "passed" : dim.status === "problem" ? "problem found" : "not checked"}. Constant mass: ${cons.status === "inconsistent" ? "potential inconsistency" : cons.status === "consistent" ? "consistent" : "not checked"}`, detail: [dim.message, cons.message] },
  ]
  const out: DemoCompiled = { ...x, derived, background, stages }
  cache.set(text, out)
  return out
}

// ------------------------------------------------------------------ objects and their fingerprints
export interface ObjectView { id: ObjectId; label: string; version: number; hash: string }
export const OBJECT_LABEL: Record<ObjectId, string> = { explanation: "Explanation", equation: "Equation", graph: "Graph", diagram: "Diagram", concepts: "Concepts" }

export function objectContent(c: DemoCompiled, doc: Doc, id: ObjectId): unknown {
  switch (id) {
    case "explanation": return { mode: doc.explanationMode, lines: explanationLines(c, doc).map((l) => l.text) }
    case "equation": return doc.eq ? toPlain(doc.eq) : null
    case "graph": return { model: doc.graph.massModel, mass: doc.graph.mass, series: graphSeries(doc.eq, doc.graph)?.map((p) => [p.F, p.a]) ?? null }
    case "diagram": return { labels: ["object (mass m)", "applied force F", "acceleration a"] }
    case "concepts": return c.concepts.map((k) => k.name)
  }
}

export function fingerprints(c: DemoCompiled, doc: Doc): Fingerprints {
  const out: Fingerprints = {}
  for (const id of OBJECT_IDS) out[id] = { v: doc.versions[id], h: fingerprint(JSON.stringify(objectContent(c, doc, id))) }
  return out
}

export function objectViews(c: DemoCompiled, doc: Doc): ObjectView[] {
  const f = fingerprints(c, doc)
  return OBJECT_IDS.map((id) => ({ id, label: OBJECT_LABEL[id], version: f[id].v, hash: f[id].h }))
}

// ------------------------------------------------------------------ validation
export interface Check { id: string; title: string; status: CheckStatus; detail: string; ran: boolean; target?: string }
export const STATUS_WORDS: Record<CheckStatus, string> = {
  passed: "Checked, passed",
  problem: "Checked, problem found",
  "not-checked": "Not checked",
  demo: "Demonstration data",
  note: "Note",
}

export function validationChecks(c: DemoCompiled, doc: Doc): Check[] {
  const checks: Check[] = []
  const dim = dimensionCheck(c, doc.eq)
  checks.push({ id: "units", title: "Units of the equation", status: dim.status, detail: dim.message, ran: dim.status !== "not-checked", target: "eq" })
  if (c.equation && doc.eq) {
    const same = sameLaw(c.equation.ast, doc.eq)
    checks.push({
      id: "same-law", title: "Equation still says what your text says",
      status: same.verdict === "same" ? "passed" : same.verdict === "different" ? "problem" : "not-checked",
      detail: `${same.detail} Method: ${same.method}.`, ran: same.verdict !== "unchecked", target: "eq",
    })
  }
  const cons = massConsistency(c, doc)
  checks.push({
    id: "mass", title: "Constant mass: explanation against graph",
    status: cons.status === "consistent" ? "passed" : cons.status === "inconsistent" ? "problem" : "not-checked",
    detail: cons.message, ran: cons.status !== "not-checked", target: "graph",
  })
  const series = graphSeries(doc.eq, doc.graph)
  if (series && doc.eq) {
    const iso = isolate(doc.eq, "a")
    const ok = !!iso && series.every((p) => Math.abs(evaluate(iso, { F: p.F, m: p.m }) - p.a) < 1e-5)
    checks.push({ id: "graph-eq", title: "Graph follows the equation", status: ok ? "passed" : "problem", detail: ok ? `All ${series.length} plotted points were recomputed from the equation with the core evaluator.` : "A plotted point does not match the equation.", ran: true, target: "graph" })
  } else checks.push({ id: "graph-eq", title: "Graph follows the equation", status: "not-checked", detail: "Not checked: no graph could be made from the equation.", ran: false, target: "graph" })
  checks.push({
    id: "read", title: "Rule-based reading of your sentences",
    status: c.unread.length ? "note" : "passed",
    detail: c.unread.length ? `${c.unread.length} of ${c.sentences.length} sentences were not read by the rules and are kept as written.` : `All ${c.sentences.length} sentences matched a rule.`,
    ran: true, target: "text",
  })
  const held = Object.values(doc.rewrites).filter((r) => r.cls !== "T2").length
  checks.push({ id: "lock", title: "Semantic Lock", status: "passed", detail: held ? `${held} reworded sentence${held > 1 ? "s" : ""} changed a claim and ${held > 1 ? "were" : "was"} applied only after your approval.` : "No wording was applied that changes a claim.", ran: true, target: "lock" })
  checks.push({ id: "tamil", title: "Tamil sample translation", status: "demo", detail: "Predefined sample translation, not machine translated live; needs review by a Tamil physics teacher. No reviewer has seen it.", ran: false, target: "tamil" })
  checks.push({ id: "kg", title: "Knowledge graph evidence", status: "demo", detail: "Seeded demonstration records. They are not your learning history.", ran: false, target: "kg" })
  return checks
}

/** Source spans of anything that can be selected: a claim, a concept, an object, the equation. */
export function sourceOf(c: DemoCompiled, id: string): { spans: Span[]; note: string; sentences: Sentence[] } {
  const sentencesFor = (spans: Span[]) => c.sentences.filter((s) => spans.some(([a]) => a >= s.start && a < s.end))
  const claim = c.claims.find((k) => k.id === id)
  if (claim) return { spans: [claim.span], note: `Read from sentence ${claim.sentence + 1} by a rule of the demo compiler.`, sentences: sentencesFor([claim.span]) }
  const concept = c.concepts.find((k) => k.id === id)
  if (concept) return { spans: concept.spans, note: `${concept.spans.length} mention${concept.spans.length === 1 ? "" : "s"} in your text.`, sentences: sentencesFor(concept.spans) }
  const derived = c.derived.find((d) => d.id === id)
  if (derived) {
    const spans = derived.basis.map((b) => c.claims.find((k) => k.id === b)!.span)
    return { spans, note: "Derived, not stated in your words: it follows from the equation and your constant-mass statement.", sentences: sentencesFor(spans) }
  }
  const bg = c.background.find((b) => b.id === id)
  if (bg) return { spans: [], note: bg.source, sentences: [] }
  const group = (ids: string[], note: string) => { const spans = ids.flatMap((i) => { const k = c.claims.find((x) => x.id === i); return k ? [k.span] : [] }); return { spans, note, sentences: sentencesFor(spans) } }
  if (id === "eq" || id === "obj:equation") return group(c.equation ? [c.equation.claimId] : [], c.equation ? `The equation was read from your words: "${c.equation.wordsGiven}".` : "Your text does not state F = ma, so there is no equation.")
  if (id === "obj:explanation") return group(c.claims.map((k) => k.id), "Built from every statement the rules read in your text.")
  if (id === "obj:graph") return group(c.claims.filter((k) => k.kind === "assumption").map((k) => k.id), "Made from the equation. The mass assumption is compared with your constant-mass sentence.")
  if (id === "obj:diagram") return group(c.equation ? [c.equation.claimId] : [], "Drawn from the equation: a force F acting on a body of mass m gives an acceleration a.")
  if (id === "obj:concepts") return { spans: c.concepts.flatMap((k) => k.spans), note: "Every mention of a concept in your text.", sentences: c.sentences }
  return { spans: [], note: "No source in your text.", sentences: [] }
}

export const claimsOfKind = (c: Extraction, k: Claim["kind"]) => c.claims.filter((x) => x.kind === k)

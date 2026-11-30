import { describe, expect, it } from "vitest"
import { SAMPLE_TEXT, extract } from "@/lib/demo/extractor"
import { compileDemo, dimensionCheck, graphSeries, massConsistency, sameLaw, compareWording, fingerprints, initialDoc, INCONSISTENCY_MESSAGE, isolate, validationChecks, explanationLines, transformations } from "@/lib/demo/model"
import { analyseDictation, AMBIGUOUS_TEXT } from "@/lib/demo/ambiguity"
import { parseCommand, EXAMPLE_COMMAND } from "@/lib/demo/commands"
import { speakEquation, describeGraph } from "@/lib/demo/speech"
import { buildExport } from "@/lib/demo/exports"
import { initialState, reducer, restoreState } from "@/lib/demo/state"
import { toLatex, toPlain, parseMath } from "@/lib/scribe-core"
import { TAMIL_EQUATION_SPOKEN } from "@/lib/demo/tamil"
import { knowledgeNodes } from "@/lib/demo/knowledge"
import type { DemoAction, DemoState } from "@/lib/demo/types"

const run = (s: DemoState, ...as: DemoAction[]) => as.reduce(reducer, s)
const compiled = () => run(initialState(), { t: "compile" })

describe("rule extractor", () => {
  const x = extract(SAMPLE_TEXT)
  it("reads the equation F = ma with the real parser from the student's words", () => {
    expect(x.equation).not.toBeNull()
    expect(toLatex(x.equation!.ast)).toBe("F = m a")
    expect(x.equation!.parserInput).toBe("f is equal to m multiplied by a")
  })
  it("reads the assumption, the relation and three units", () => {
    expect(x.claims.map((c) => c.key).sort()).toEqual(["assume:mass-constant", "law:F=ma", "rel:increase:a|F", "unit:F=N", "unit:a=m/s²", "unit:m=kg"].sort())
    expect(x.unread).toHaveLength(0)
  })
  it("finds the four concepts with source spans that point at the right words", () => {
    expect(x.concepts.map((c) => c.name)).toEqual(["Force", "Mass", "Acceleration", "Newton's second law"])
    for (const c of x.concepts) for (const [a, b] of c.spans) expect(x.text.slice(a, b).toLowerCase()).toContain(c.name.toLowerCase().split(" ")[0])
  })
  it("does not extract 'rate of change' from the text: that is glossary background, labelled as such", () => {
    const c = compileDemo(SAMPLE_TEXT)
    expect(c.claims.some((k) => /rate of change/i.test(k.label))).toBe(false)
    expect(c.background[0].text).toBe("Acceleration is the rate of change of velocity")
    expect(c.background[0].source).toMatch(/Demo glossary/)
  })
  it("derives proportionality from the equation and the constant-mass sentence, and marks it derived", () => {
    const c = compileDemo(SAMPLE_TEXT)
    expect(c.derived[0].text).toBe("Acceleration is proportional to force at constant mass")
  })
  it("keeps sentences it cannot read, marked unread, and substitutes nothing", () => {
    const t = "Newton's second law states that the force acting on an object is equal to its mass multiplied by its acceleration. The weather is nice today."
    const y = extract(t)
    expect(y.unread.map((u) => u.sentence.text)).toEqual(["The weather is nice today."])
    expect(y.unread[0].reason).toMatch(/No rule/)
    const lines = explanationLines(compileDemo(t), initialDoc(compileDemo(t)))
    expect(lines.at(-1)).toMatchObject({ kind: "unread", text: "The weather is nice today." })
  })
  it("gives no equation when the text does not state F = ma", () => {
    const y = extract("Force is measured in newtons, mass in kilograms and acceleration in metres per second squared.")
    expect(y.equation).toBeNull()
    const c = compileDemo("Force is measured in newtons.")
    expect(initialDoc(c).eq).toBeNull()
    expect(graphSeries(null, { massModel: "constant", mass: 2 })).toBeNull()
    expect(extract("Mass divided by force is acceleration.").equation).toBeNull()
  })
  it("accepts F = ma typed as symbols and 'product of mass and acceleration'", () => {
    expect(toPlain(extract("F = ma").equation!.ast)).toBe("F = m a")
    expect(toPlain(extract("Force equals the product of mass and acceleration.").equation!.ast)).toBe("F = m a")
  })
  it("a curly apostrophe still finds the law name", () => {
    expect(extract("Newton’s second law holds.").concepts.map((c) => c.name)).toContain("Newton's second law")
  })
})

describe("units and the core's dimension checker", () => {
  it("N = kg·m/s² from the core's dimension vectors", () => {
    const c = extract(SAMPLE_TEXT)
    const r = dimensionCheck(c, c.equation!.ast)
    expect(r.status).toBe("passed")
    expect(r.unit).toBe("kg·m/s²")
    expect(r.message).toMatch(/1 N = 1 kg·m\/s²/)
  })
  it("says not checked when the text states no units", () => {
    const c = extract("Force equals mass times acceleration.")
    expect(dimensionCheck(c, c.equation!.ast).status).toBe("not-checked")
  })
})

describe("equation re-expression checked by the core's equivalence checker", () => {
  const fma = extract("F = ma").equation!.ast
  it("a = F/m is the same law as F = ma", () => {
    const r = reducer(compiled(), { t: "cmdRun", text: EXAMPLE_COMMAND })
    expect(toPlain(r.doc!.eq!)).toBe("a = F/m")
    expect(sameLaw(fma, r.doc!.eq!).verdict).toBe("same")
  })
  it("isolates a symbol from a product", () => {
    expect(toPlain(isolate(fma, "a")!)).toBe("F/m")
    expect(toPlain(isolate(fma, "m")!)).toBe("F/a")
  })
  it("a wrong re-expression is refused and nothing changes", () => {
    const s = compiled()
    const r = reducer(s, { t: "cmdRun", text: "Change the equation to show acceleration as force times mass." })
    expect(r.doc).toEqual(s.doc)
    expect(r.cmdLog.at(-1)).toMatchObject({ outcome: "refused" })
    expect(r.cmdLog.at(-1)!.message).toMatch(/not the same equation/)
  })
  it("a part edit applies, and the core flags the units", () => {
    const s = reducer(compiled(), { t: "cmdRun", text: EXAMPLE_COMMAND })
    const r = reducer(s, { t: "cmdRun", text: "Change the denominator to m plus one" })
    expect(toPlain(r.doc!.eq!)).toBe("a = F/(m + 1)")
    expect(r.cmdLog.at(-1)!.message).toMatch(/Flagged/)
    const checks = validationChecks(compileDemo(r.compiled!), r.doc!)
    expect(checks.find((k) => k.id === "units")!.status).toBe("problem")
    expect(checks.find((k) => k.id === "same-law")!.status).toBe("problem")
  })
})

describe("consistency check", () => {
  it("starts with the planted changing mass and says so", () => {
    const s = compiled()
    expect(s.doc!.graph.massModel).toBe("changing")
    const m = massConsistency(compileDemo(s.compiled!), s.doc!)
    expect(m.status).toBe("inconsistent")
    expect(m.message).toBe(INCONSISTENCY_MESSAGE)
    expect(m.message).toBe("Potential inconsistency: The graph uses a changing mass assumption, while the written explanation assumes constant mass.")
  })
  it("choosing constant mass updates the graph and the check passes", () => {
    const s = reducer(compiled(), { t: "graphModel", model: "constant" })
    const pts = graphSeries(s.doc!.eq, s.doc!.graph)!
    expect(new Set(pts.map((p) => p.m)).size).toBe(1)
    expect(pts[5]).toEqual({ F: 10, m: 2, a: 5 })
    expect(massConsistency(compileDemo(s.compiled!), s.doc!).status).toBe("consistent")
  })
  it("is not checked when the text does not state constant mass", () => {
    const t = "Force equals mass times acceleration."
    const s = run(initialState(), { t: "setText", text: t }, { t: "compile" })
    expect(massConsistency(compileDemo(t), s.doc!).status).toBe("not-checked")
  })
  it("the graph series comes from the equation: a changed mass slider changes it", () => {
    const s = run(compiled(), { t: "graphModel", model: "constant" }, { t: "graphMass", mass: 4 })
    expect(graphSeries(s.doc!.eq, s.doc!.graph)![10].a).toBe(5)
    expect(describeGraph(compileDemo(s.compiled!), s.doc!)).toMatch(/straight line through the origin/)
  })
})

describe("ambiguity with the real parser", () => {
  it("finds two readings that really differ and explains with numbers", () => {
    const v = analyseDictation(AMBIGUOUS_TEXT)
    if (!v.ok) throw new Error(v.error)
    expect(v.material).toBe(true)
    expect(v.readings.map((r) => r.latex)).toEqual(["\\frac{\\left(x + 2\\right)^{2}}{x - 1}", "\\frac{\\left(x + 2\\right)^{2}}{x} - 1"])
    expect(v.readings.map((r) => r.example)).toEqual(["12.5", "7.3333"])
    expect(v.why).toMatch(/different numbers/)
  })
  it("does not ask when every reading agrees", () => {
    const v = analyseDictation("x plus two")
    expect(v.ok && v.material).toBe(false)
  })
  it("reports an unknown word instead of guessing", () => {
    expect(analyseDictation("x plus banana")).toMatchObject({ ok: false })
  })
  it("picking a reading is recorded", () => {
    expect(run(initialState(), { t: "ambiAsk" }, { t: "ambiPick", index: 1 }).ambi).toMatchObject({ asked: true, choice: 1 })
  })
})

describe("Semantic Lock", () => {
  it("lists real transformations with classes", () => {
    const c = compileDemo(SAMPLE_TEXT)
    const t = transformations(c, initialDoc(c))
    expect(t.map((x) => x.cls)).toEqual(["T1", "T2", "T2", "T1"])
    expect(t[0].from).toMatch(/^Newton's second law states/)
  })
  it("holds a rewording that strengthens 'increases' to 'proportional' when locked", () => {
    const s = run(compiled(), { t: "lockDraft", text: "Acceleration is proportional to force.", sentence: 1 }, { t: "lockSubmit" })
    expect(s.lock.held).toHaveLength(1)
    expect(s.lock.held[0].cls).toBe("T3")
    expect(s.lock.held[0].reasons.join(" ")).toMatch(/strengthens/)
    expect(s.doc).toEqual(compiled().doc)
  })
  it("applies it when the lock is off, flagged T3", () => {
    const s = run(compiled(), { t: "lockToggle" }, { t: "lockDraft", text: "Acceleration is proportional to force.", sentence: 1 }, { t: "lockSubmit" })
    expect(s.doc!.rewrites[1].cls).toBe("T3")
    expect(s.lock.held).toHaveLength(0)
  })
  it("applies a rewording that keeps every claim, as T2", () => {
    const s = run(compiled(), { t: "lockDraft", text: "If the mass stays constant, raising the force raises the acceleration.", sentence: 1 }, { t: "lockSubmit" })
    expect(s.doc!.rewrites[1].cls).toBe("T2")
  })
  it("approval applies a held change; rejection drops it", () => {
    const held = run(compiled(), { t: "lockDraft", text: "Acceleration is proportional to force.", sentence: 1 }, { t: "lockSubmit" })
    const id = held.lock.held[0].id
    expect(reducer(held, { t: "lockApprove", id }).doc!.rewrites[1].cls).toBe("T3")
    expect(reducer(held, { t: "lockReject", id }).lock.held).toHaveLength(0)
  })
  it("compares claims, not words: dropping the constant-mass claim is T3", () => {
    const c = compileDemo(SAMPLE_TEXT)
    expect(compareWording(c, 1, "Increasing the applied force increases the acceleration.").cls).toBe("T3")
  })
  it("restore returns the original wording and can be undone", () => {
    const s = run(compiled(), { t: "lockRestore" })
    expect(s.doc!.explanationMode).toBe("original")
    expect(reducer(s, { t: "undo" }).doc!.explanationMode).toBe("structured")
  })
  it("accepting formatting accepts only T0 to T2", () => {
    const s = run(compiled(), { t: "lockAccept", id: "all" })
    expect(s.lock.accepted.length).toBe(4)
  })
})

describe("Speak-to-Edit isolation and history", () => {
  const s0 = compiled()
  const edited = reducer(s0, { t: "cmdRun", text: EXAMPLE_COMMAND })
  it("changes only the equation: every other object keeps its version and fingerprint", () => {
    const c = compileDemo(s0.compiled!)
    const a = fingerprints(c, s0.doc!)
    const b = fingerprints(c, edited.doc!)
    expect(edited.lastEdit!.changed).toEqual(["equation"])
    for (const id of ["explanation", "graph", "diagram", "concepts"] as const) expect(b[id]).toEqual(a[id])
    expect(b.equation.v).toBe(2)
    expect(b.equation.h).not.toBe(a.equation.h)
    expect(toLatex(edited.doc!.eq!)).toBe("a = \\frac{F}{m}")
  })
  it("undo and redo restore exactly", () => {
    const u = reducer(edited, { t: "undo" })
    expect(u.doc).toEqual(s0.doc)
    expect(reducer(u, { t: "redo" }).doc).toEqual(edited.doc)
    expect(reducer(s0, { t: "undo" })).toBe(s0)
  })
  it("a new edit clears redo", () => {
    const u = reducer(edited, { t: "undo" })
    expect(reducer(u, { t: "graphModel", model: "constant" }).future).toHaveLength(0)
  })
  it("refuses unknown commands in words and never guesses", () => {
    const r = reducer(s0, { t: "cmdRun", text: "make it prettier" })
    expect(r.doc).toEqual(s0.doc)
    expect(r.cmdLog.at(-1)).toMatchObject({ outcome: "refused" })
    expect(r.cmdLog.at(-1)!.message).toMatch(/nothing was guessed/)
  })
  it("refuses with no equation", () => {
    const s = run(initialState(), { t: "setText", text: "Mass is measured in kilograms." }, { t: "compile" })
    expect(reducer(s, { t: "cmdRun", text: EXAMPLE_COMMAND }).cmdLog.at(-1)!.message).toMatch(/no equation/)
  })
  it("parses the documented commands", () => {
    expect(parseCommand(EXAMPLE_COMMAND)).toMatchObject({ k: "form", target: "a" })
    expect(parseCommand("undo the last two changes")).toMatchObject({ k: "undo", count: 2 })
    expect(parseCommand("where am I?")).toEqual({ k: "where" })
    expect(parseCommand("")).toEqual({ k: "unknown" })
  })
})

describe("speech levels from the AST", () => {
  it("speaks the equation in words and at three levels", () => {
    const eq = extract(SAMPLE_TEXT).equation!.ast
    expect(speakEquation(eq, "brief")).toBe("Force equals mass multiplied by acceleration.")
    expect(speakEquation(eq, "detailed")).toMatch(/left side: force\. equals\. right side: mass times acceleration/i)
    expect(speakEquation(eq, "structural")).toMatch(/product of two factors/)
    const s = reducer(compiled(), { t: "cmdRun", text: EXAMPLE_COMMAND })
    expect(speakEquation(s.doc!.eq!, "brief")).toBe("Acceleration equals force divided by mass.")
  })
})

describe("Tamil lexicon in the real core", () => {
  it("reads the Tamil spoken equation as F = ma", () => {
    expect(toPlain(parseMath(TAMIL_EQUATION_SPOKEN))).toBe("f = m a")
  })
})

describe("knowledge graph", () => {
  it("separates encountered (from the text) from demonstrated (seeded only)", () => {
    const n = Object.fromEntries(knowledgeNodes(compileDemo(SAMPLE_TEXT)).map((k) => [k.id, k]))
    expect(n.force.status).toBe("encountered")
    expect(n.acceleration.status).toBe("encountered")
    expect(n["rate-of-change"]).toMatchObject({ status: "demonstrated", seeded: true })
    expect(n.differentiation).toMatchObject({ status: "demonstrated", seeded: true })
    expect(n.force.evidence).toHaveLength(0)
  })
  it("a concept absent from the text is not encountered", () => {
    expect(knowledgeNodes(compileDemo("Force is large.")).find((k) => k.id === "mass")!.status).toBe("not-yet")
  })
})

describe("validation honesty", () => {
  it("only checks that ran say passed or problem; predefined items say demonstration data", () => {
    const s = compiled()
    const checks = validationChecks(compileDemo(s.compiled!), s.doc!)
    for (const k of checks) if (!k.ran) expect(["not-checked", "demo"]).toContain(k.status)
    expect(checks.find((k) => k.id === "tamil")!.status).toBe("demo")
    expect(checks.find((k) => k.id === "kg")!.status).toBe("demo")
    expect(checks.find((k) => k.id === "tamil")!.detail).toMatch(/needs review by a Tamil physics teacher/)
    expect(checks.find((k) => k.id === "tamil")!.detail).not.toMatch(/reviewed by/i)
  })
})

describe("exports are generated from the live state", () => {
  it("markdown, html and latex contain the equation and the fingerprints, and change with the edit", () => {
    const s = compiled()
    const e = reducer(s, { t: "cmdRun", text: EXAMPLE_COMMAND })
    const md = buildExport("markdown", e).text
    expect(md).toContain("$$a = \\frac{F}{m}$$")
    expect(md).toMatch(/\| Equation \| 2 \| [0-9a-f]{16} \|/)
    expect(buildExport("markdown", s).text).toContain("$$F = m a$$")
    const html = buildExport("html", e).text
    expect(html).toContain("<math")
    expect(html).toContain('lang="en"')
    const tex = buildExport("latex", e).text
    expect(tex).toContain("\\begin{equation}")
    expect(tex).toContain("a = \\frac{F}{m}")
    expect(buildExport("markdown", initialState()).text).toMatch(/Nothing has been compiled/)
  })
})

describe("persistence shape", () => {
  it("survives a JSON round trip and rejects other versions", () => {
    const s = run(compiled(), { t: "cmdRun", text: EXAMPLE_COMMAND })
    expect(restoreState(JSON.parse(JSON.stringify(s)))).toEqual(s)
    expect(restoreState({ ...s, v: 99 })).toBeNull()
    expect(restoreState(null)).toBeNull()
    expect(restoreState({ v: 1, text: 1 })).toBeNull()
  })
})

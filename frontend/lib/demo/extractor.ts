// Rule-based demo compiler for Newton's second law. No AI.
// The input really is the visitor's text. A sentence that no rule matches is kept as written and marked unread.
// Nothing is substituted: if F = ma is not stated, there is no equation.
import { FORCE, MASS, ACCEL, mapChildren, parseMath, stripIds, type Dim, type MathNode } from "@/lib/scribe-core"

export const SAMPLE_TEXT =
  "Newton's second law states that the force acting on an object is equal to its mass multiplied by its acceleration. If the mass remains constant, increasing the applied force increases the acceleration. Force is measured in newtons, mass in kilograms and acceleration in metres per second squared."

export type Span = [number, number]
export interface Sentence { index: number; text: string; start: number; end: number }
export type ClaimKind = "law" | "assumption" | "relation" | "unit"
export interface Claim {
  id: string
  kind: ClaimKind
  /** Compared by the Semantic Lock: two wordings with the same keys mean the same thing here. */
  key: string
  label: string
  sentence: number
  span: Span
}
export interface Concept { id: string; name: string; spans: Span[] }
export interface UnitDef { symbol: "F" | "m" | "a"; quantity: string; unitName: string; unitSymbol: string; dim: Dim; claimId: string }
export interface Extraction {
  text: string
  sentences: Sentence[]
  claims: Claim[]
  concepts: Concept[]
  unread: { sentence: Sentence; reason: string }[]
  /** The equation exactly as the core parser read it from the visitor's words, or null. */
  equation: { ast: MathNode; wordsGiven: string; parserInput: string; claimId: string } | null
  parseProblem: string | null
  units: UnitDef[]
}

/** Typographic apostrophes become plain ones with the same length, so spans stay valid. */
const plain = (s: string) => s.replace(/[‘’]/g, "'")

export function splitSentences(text: string): Sentence[] {
  const out: Sentence[] = []
  const re = /[^.!?]+(?:[.!?]+|$)/g
  for (const m of text.matchAll(re)) {
    const raw = m[0]
    const lead = raw.length - raw.trimStart().length
    const body = raw.trim()
    if (!body) continue
    const start = (m.index ?? 0) + lead
    out.push({ index: out.length, text: body, start, end: start + body.length })
  }
  return out
}

const FILL = String.raw`(?:its\s+|the\s+|their\s+)?`
const LAW_TIMES = new RegExp(String.raw`\bforce\b(?:\s+acting\s+(?:on|upon)\s+(?:an?|the)\s+\w+)?\s+(?:is\s+equal\s+to|equals|is)\s+${FILL}mass\s+(?:multiplied\s+by|times|x|×|\*)\s+${FILL}acceleration\b`, "i")
const LAW_PRODUCT = new RegExp(String.raw`\bforce\b(?:\s+acting\s+(?:on|upon)\s+(?:an?|the)\s+\w+)?\s+(?:is\s+equal\s+to|equals|is)\s+the\s+product\s+of\s+${FILL}mass\s+and\s+${FILL}acceleration\b`, "i")
const LAW_SYMBOLS = /\bF\s*=\s*m\s*[*×·]?\s*a\b/

const ASSUME = /\b(?:the\s+)?mass\s+(?:remains|remain|stays|is\s+kept|is\s+held|is)\s+(?:constant|fixed|unchanged|the\s+same)\b|\b(?:constant|fixed)\s+mass\b/i
const FORCE_NOUN = String.raw`(?:the\s+)?(?:applied\s+|net\s+)?force`
const REL_INC = new RegExp(String.raw`\b(?:increas\w*|rais\w*)\s+${FORCE_NOUN}\b[^.,;]*?\b(?:increases|raises|increase)\s+(?:the\s+)?acceleration\b`, "i")
const REL_INC2 = new RegExp(String.raw`\bacceleration\s+(?:increases|rises|grows)\s+(?:when|as|if|with)\s+${FORCE_NOUN}(?:\s+(?:increases|rises|grows))?\b`, "i")
const REL_DEC = new RegExp(String.raw`\b(?:decreas\w*|reduc\w*|lower\w*)\s+${FORCE_NOUN}\b[^.,;]*?\b(?:decreases|reduces|lowers|decrease)\s+(?:the\s+)?acceleration\b`, "i")
const REL_PROP = new RegExp(String.raw`\bacceleration\s+is\s+(?:directly\s+)?proportional\s+to\s+${FORCE_NOUN}\b`, "i")
const UNIT_F = /\bforce\b[^,.;]*?\bnewtons?\b/i
const UNIT_M = /\bmass\b[^,.;]*?\bkilograms?\b/i
const UNIT_A = /\bacceleration\b[^,.;]*?\b(?:metres?|meters?)\s+per\s+second\s+squared\b/i

function hit(re: RegExp, s: string, offset: number): Span | null {
  const m = re.exec(s)
  return m ? [offset + m.index, offset + m.index + m[0].length] : null
}

/** The words of a matched law, with the symbols the core parser reads, e.g. "f is equal to m multiplied by a". */
function toParserInput(matched: string): string {
  return matched
    .toLowerCase()
    .replace(/\s+acting\s+(?:on|upon)\s+(?:an?|the)\s+\w+/, "")
    .replace(/\bthe\s+product\s+of\b/, "")
    .replace(/\bmass\s+and\b/, "mass times")
    .replace(/\b(?:its|the|their)\b/g, " ")
    .replace(/\bforce\b/, "f")
    .replace(/\bmass\b/, "m")
    .replace(/\bacceleration\b/, "a")
    .replace(/\s+/g, " ")
    .trim()
}

export const renameSyms = (n: MathNode, map: Record<string, string>): MathNode =>
  n.k === "sym" ? { ...n, name: map[n.name] ?? n.name } : mapChildren(n, (c) => renameSyms(c, map))

const UNIT_DEFS = {
  F: { quantity: "force", unitName: "newton", unitSymbol: "N", dim: FORCE, label: "Force is measured in newtons (N)" },
  m: { quantity: "mass", unitName: "kilogram", unitSymbol: "kg", dim: MASS, label: "Mass is measured in kilograms (kg)" },
  a: { quantity: "acceleration", unitName: "metre per second squared", unitSymbol: "m/s²", dim: ACCEL, label: "Acceleration is measured in metres per second squared (m/s²)" },
} as const

export function extract(input: string): Extraction {
  const text = plain(input)
  const sentences = splitSentences(text)
  const claims: Claim[] = []
  const unread: Extraction["unread"] = []
  let equation: Extraction["equation"] = null
  let parseProblem: string | null = null
  const units: UnitDef[] = []

  const add = (c: Omit<Claim, "id">, id: string) => claims.push({ ...c, id })

  for (const s of sentences) {
    const before = claims.length
    const sub = s.text
    const off = s.start

    const lawSpan = hit(LAW_TIMES, sub, off) ?? hit(LAW_PRODUCT, sub, off) ?? hit(LAW_SYMBOLS, sub, off)
    if (lawSpan && !equation) {
      const matched = text.slice(lawSpan[0], lawSpan[1])
      const symbolic = LAW_SYMBOLS.exec(matched)
      const parserInput = symbolic ? "f = m * a" : toParserInput(matched)
      try {
        const ast = stripIds(renameSyms(parseMath(parserInput), { f: "F" }))
        equation = { ast, wordsGiven: matched, parserInput, claimId: "c:law" }
        add({ kind: "law", key: "law:F=ma", label: "Force equals mass multiplied by acceleration", sentence: s.index, span: lawSpan }, "c:law")
      } catch (e) {
        parseProblem = `The core parser could not read "${parserInput}": ${(e as Error).message}`
      }
    }
    const assume = hit(ASSUME, sub, off)
    if (assume) add({ kind: "assumption", key: "assume:mass-constant", label: "Mass is held constant", sentence: s.index, span: assume }, "c:mass-const")
    const rel = hit(REL_INC, sub, off) ?? hit(REL_INC2, sub, off)
    if (rel) add({ kind: "relation", key: "rel:increase:a|F", label: "When force increases, acceleration increases", sentence: s.index, span: rel }, "c:rel-inc")
    const dec = hit(REL_DEC, sub, off)
    if (dec) add({ kind: "relation", key: "rel:decrease:a|F", label: "When force decreases, acceleration decreases", sentence: s.index, span: dec }, "c:rel-dec")
    const prop = hit(REL_PROP, sub, off)
    if (prop) add({ kind: "relation", key: "rel:proportional:a|F", label: "Acceleration is proportional to force", sentence: s.index, span: prop }, "c:rel-prop")
    for (const [sym, re, id] of [["F", UNIT_F, "c:unit-F"], ["m", UNIT_M, "c:unit-m"], ["a", UNIT_A, "c:unit-a"]] as const) {
      const span = hit(re, sub, off)
      if (!span) continue
      const d = UNIT_DEFS[sym]
      add({ kind: "unit", key: `unit:${sym}=${d.unitSymbol}`, label: d.label, sentence: s.index, span }, id)
      units.push({ symbol: sym, quantity: d.quantity, unitName: d.unitName, unitSymbol: d.unitSymbol, dim: d.dim, claimId: id })
    }
    if (claims.length === before) unread.push({ sentence: s, reason: lawSpan && parseProblem ? parseProblem : "No rule of this demo compiler matches this sentence." })
  }

  const concepts: Concept[] = []
  const conceptRules: [string, string, RegExp][] = [
    ["k:force", "Force", /\bforce\b/gi],
    ["k:mass", "Mass", /\bmass\b/gi],
    ["k:acceleration", "Acceleration", /\bacceleration\b/gi],
    ["k:n2l", "Newton's second law", /\bnewton's\s+second\s+law\b/gi],
  ]
  for (const [id, name, re] of conceptRules) {
    const spans = [...text.matchAll(re)].map((m): Span => [m.index ?? 0, (m.index ?? 0) + m[0].length])
    if (spans.length) concepts.push({ id, name, spans })
  }
  return { text, sentences, claims, concepts, unread, equation, parseProblem, units }
}

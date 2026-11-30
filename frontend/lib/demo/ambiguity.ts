// Step 7: the REAL parser reads the dictated words; the REAL materiality test decides whether to ask.
import { ParseError, analyse, evaluate, freeSymbols, toLatex, type MathNode } from "@/lib/scribe-core"

export const AMBIGUOUS_TEXT = "open bracket x plus two close bracket squared divided by x minus one"

export interface ReadingView { label: string; latex: string; ast: MathNode; example: string; value: number | null }
export type AmbiguityView =
  | { ok: true; material: boolean; question: string | null; readings: ReadingView[]; exampleAt: string; why: string }
  | { ok: false; error: string }

const fmt = (v: number) => (Number.isFinite(v) ? String(+v.toFixed(4)) : "undefined")

export function analyseDictation(text: string): AmbiguityView {
  try {
    const r = analyse(text)
    const vars = [...new Set(r.readings.flatMap((x) => [...freeSymbols(x.ast)]))].filter((v) => v !== "e" && v !== "pi")
    const env: Record<string, number> = Object.fromEntries(vars.map((v) => [v, 3]))
    const at = vars.length ? vars.map((v) => `${v} = 3`).join(", ") : "no variables"
    const readings = r.readings.map((x): ReadingView => {
      const value = vars.length ? evaluate(x.ast, env) : null
      return { label: x.label, latex: toLatex(x.ast), ast: x.ast, value, example: value === null ? "" : fmt(value) }
    })
    const why = r.material
      ? `These two readings give different numbers when ${at}: ${readings.map((x) => x.example).join(" and ")}. That is why SCRIBE asks instead of choosing for you.`
      : "Every reading gives the same value, so SCRIBE does not interrupt."
    return { ok: true, material: r.material, question: r.question ?? null, readings, exampleAt: at, why }
  } catch (e) {
    if (e instanceof ParseError) return { ok: false, error: e.message }
    throw e
  }
}

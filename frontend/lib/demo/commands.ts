// Speak-to-Edit for the demo: fixed patterns, never a guess. A command that matches no pattern is refused in words.
import { ParseError, applyPartEdit, normaliseCommand, parseMath, parsePartEdit, parseUndo, stripIds, toPlain, type MathNode, type PartEdit } from "@/lib/scribe-core"
import { renameSyms } from "@/lib/demo/extractor"
import { dimensionCheck, sameLaw, type DemoCompiled } from "@/lib/demo/model"
import type { SpeechLevel } from "@/lib/scribe-core"
import type { NavId } from "@/lib/demo/speech"

export type Command =
  | { k: "form"; target: "a" | "F" | "m"; rhsWords: string }
  | { k: "part"; edit: PartEdit }
  | { k: "undo" | "redo"; count: number }
  | { k: "read"; what: "equation" | "explanation" | "graph" | "current" }
  | { k: "where" }
  | { k: "review" }
  | { k: "select"; object: NavId }
  | { k: "level"; level: SpeechLevel }
  | { k: "unknown" }

export const EXAMPLE_COMMAND = "Change the equation to show acceleration as force divided by mass."
const SYMBOL_OF: Record<string, "a" | "F" | "m"> = { acceleration: "a", force: "F", mass: "m" }

export function parseCommand(raw: string): Command {
  const t = normaliseCommand(raw).trim()
  if (!t) return { k: "unknown" }
  const form = t.match(/^(?:please\s+)?(?:change|set|rewrite|make)\s+the\s+equation\s+to\s+(?:show\s+)?(force|mass|acceleration)\s+as\s+(.+)$/i)
  if (form) return { k: "form", target: SYMBOL_OF[form[1].toLowerCase()], rhsWords: form[2] }
  const undo = parseUndo(t)
  if (undo) return { k: undo.redo ? "redo" : "undo", count: undo.count }
  const part = parsePartEdit(t)
  if (part) return { k: "part", edit: part }
  const lower = t.toLowerCase()
  if (/^where am i\??$/.test(lower)) return { k: "where" }
  if (/^review(?: (?:the )?(?:document|work|everything))?$/.test(lower)) return { k: "review" }
  const read = lower.match(/^(?:read|speak|say|describe)\s+(?:me\s+)?(?:the\s+)?(equation|explanation|graph|this|it|current)$/)
  if (read) return { k: "read", what: read[1] === "this" || read[1] === "it" || read[1] === "current" ? "current" : (read[1] as "equation" | "explanation" | "graph") }
  const sel = lower.match(/^(?:select|go to|open|focus)\s+(?:the\s+)?(explanation|equation|graph|diagram|concepts|validation)$/)
  if (sel) return { k: "select", object: sel[1] as NavId }
  const lvl = lower.match(/^(?:read\s+)?(?:at\s+)?(brief|detailed|structural|structure)(?:\s+level)?$/)
  if (lvl) return { k: "level", level: lvl[1] === "structure" ? "structural" : (lvl[1] as SpeechLevel) }
  return { k: "unknown" }
}

export const HELP_TEXT =
  `Try: "${EXAMPLE_COMMAND}" or "Change the denominator to m plus one", "undo", "redo", "read the equation", "where am I", "select the graph".`

/** Words to symbols, then the REAL parser reads it. Anything it does not know is refused. */
export function parseFormCommand(target: "a" | "F" | "m", rhsWords: string): { ast: MathNode; heard: string } | { error: string } {
  const rhs = rhsWords
    .replace(/[.?!]+$/, "")
    .replace(/\bacceleration\b/gi, "a")
    .replace(/\bforce\b/gi, "F")
    .replace(/\bmass\b/gi, "m")
  const heard = `${target} equals ${rhs}`
  try {
    const ast = stripIds(renameSyms(parseMath(heard), { f: "F" }))
    if (ast.k !== "eq" || ast.lhs.k !== "sym" || ast.lhs.name !== target) return { error: `I read "${heard}" but it is not an equation for ${target}. Nothing changed.` }
    return { ast, heard }
  } catch (e) {
    if (e instanceof ParseError) return { error: `I could not read "${rhsWords}" as maths: ${e.message}. Nothing changed.` }
    throw e
  }
}

export type EditOutcome =
  | { ok: true; next: MathNode; message: string }
  | { ok: false; message: string }

/** Decide an equation command against the current equation. Re-expressions must be the same law; part edits are the author's choice, then flagged. */
export function evaluateEquationCommand(c: DemoCompiled, current: MathNode | null, cmd: Command): EditOutcome {
  if (!current) return { ok: false, message: "There is no equation to change, because your text does not state F = ma. Nothing changed." }
  if (cmd.k === "form") {
    const parsed = parseFormCommand(cmd.target, cmd.rhsWords)
    if ("error" in parsed) return { ok: false, message: parsed.error }
    const same = sameLaw(current, parsed.ast)
    if (same.verdict === "same") {
      const dims = dimensionCheck(c, parsed.ast)
      return { ok: true, next: parsed.ast, message: `Done. The equation now reads ${toPlain(parsed.ast)}. Checked by the core: ${same.detail} Units: ${dims.status === "passed" ? `both sides have units ${dims.unit}` : dims.message}` }
    }
    return { ok: false, message: same.verdict === "different" ? `${toPlain(parsed.ast)} is not the same equation. ${same.detail} Nothing changed.` : `I could not check that ${toPlain(parsed.ast)} says the same thing, so nothing changed. ${same.detail}` }
  }
  if (cmd.k === "part") {
    try {
      const r = applyPartEdit(current, cmd.edit)
      if (!r) return { ok: false, message: `The equation has no ${cmd.edit.role}. Nothing changed.` }
      if ("parts" in r) return { ok: false, message: `The equation has ${r.parts.length} ${cmd.edit.role}s. Say which one: "first" or "second". Nothing changed.` }
      const next = stripIds(renameSyms(r.next, { f: "F" }))
      const dims = dimensionCheck(c, next)
      const same = sameLaw(current, next)
      const flags = [dims.status === "problem" ? `Units check: ${dims.message}` : "", same.verdict === "different" ? `It is no longer the same equation. ${same.detail}` : ""].filter(Boolean)
      return { ok: true, next, message: `Done. The ${cmd.edit.role} was changed; the equation now reads ${toPlain(next)}.${flags.length ? ` Flagged: ${flags.join(" ")}` : " The checks still pass."}` }
    } catch (e) {
      if (e instanceof ParseError) return { ok: false, message: `I could not read "${cmd.edit.text}" as maths: ${e.message}. Nothing changed.` }
      throw e
    }
  }
  return { ok: false, message: "That is not an equation command. Nothing changed." }
}

/**
 * Reading what an object holds, by kind, without trusting it. `readPayload` returns a typed value or null when the
 * payload is not what the kind says (then the page shows it as plain text, never as HTML). Also: provenance and
 * validation in words.
 */
import type { ApiObject, ObjectKind } from "@/lib/api/documents"
import { OBJECT_KINDS } from "@/lib/api/documents"

export type Payload =
  | { kind: "paragraph"; text: string }
  | { kind: "heading"; text: string; level: 1 | 2 | 3 }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "equation"; latex: string; variables: { symbol: string; meaning: string; unit?: string }[] }
  | { kind: "diagram"; labels: string[] }
  | { kind: "graph"; x_label: string; y_label: string; points: { x: number; y: number }[] }
  | { kind: "code"; language: string; code: string }
  | { kind: "music"; notation: string; text: string }
  | { kind: "label"; text: string }

export const KIND_LABEL: Record<ObjectKind, string> = {
  paragraph: "Paragraph", heading: "Heading", list: "List", equation: "Equation", diagram: "Diagram", graph: "Graph", code: "Code", music: "Music", label: "Label",
}

/** An object's name for people and screen readers: its kind, its place and its title. */
export const objectLabel = (o: Pick<ApiObject, "kind" | "position" | "title">) => `${isKindName(o.kind) ? KIND_LABEL[o.kind] : "Object"} ${o.position}${o.title ? `, ${o.title}` : ""}`
const isKindName = (k: string): k is ObjectKind => (OBJECT_KINDS as readonly string[]).includes(k)
export const isKind = (k: string): k is ObjectKind => (OBJECT_KINDS as readonly string[]).includes(k)
const rec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const str = (v: unknown): v is string => typeof v === "string"
const strs = (v: unknown): v is string[] => Array.isArray(v) && v.every(str)

export function readPayload(kind: string, p: unknown): Payload | null {
  if (!rec(p)) return null
  switch (kind) {
    case "paragraph": return str(p.text) ? { kind, text: p.text } : null
    case "label": return str(p.text) ? { kind, text: p.text } : null
    case "heading": return str(p.text) && (p.level === 1 || p.level === 2 || p.level === 3) ? { kind, text: p.text, level: p.level } : null
    case "list": return typeof p.ordered === "boolean" && strs(p.items) ? { kind, ordered: p.ordered, items: p.items } : null
    case "equation": {
      if (!str(p.latex)) return null
      const raw = p.variables === undefined ? [] : p.variables
      if (!Array.isArray(raw)) return null
      const variables: { symbol: string; meaning: string; unit?: string }[] = []
      for (const v of raw) {
        if (!rec(v) || !str(v.symbol) || !str(v.meaning) || (v.unit !== undefined && v.unit !== null && !str(v.unit))) return null
        variables.push({ symbol: v.symbol, meaning: v.meaning, ...(str(v.unit) ? { unit: v.unit } : {}) })
      }
      return { kind, latex: p.latex, variables }
    }
    case "diagram": return strs(p.labels) ? { kind, labels: p.labels } : null
    case "graph": {
      if (!str(p.x_label) || !str(p.y_label) || !Array.isArray(p.points)) return null
      const points: { x: number; y: number }[] = []
      for (const pt of p.points) {
        if (!rec(pt) || typeof pt.x !== "number" || typeof pt.y !== "number" || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null
        points.push({ x: pt.x, y: pt.y })
      }
      return { kind, x_label: p.x_label, y_label: p.y_label, points }
    }
    case "code": return str(p.language) && str(p.code) ? { kind, language: p.language, code: p.code } : null
    case "music": return str(p.notation) && str(p.text) ? { kind, notation: p.notation, text: p.text } : null
    default: return null
  }
}

/** Any value as text that is safe to put in a <pre>: bounded, and never HTML (React escapes it). */
export function showAsText(value: unknown, limit = 4000): string {
  let text: string
  try {
    text = typeof value === "string" ? value : JSON.stringify(value, null, 2) ?? String(value)
  } catch {
    text = "(this content cannot be shown)"
  }
  return text.length > limit ? `${text.slice(0, limit)}\n... (${text.length - limit} more characters not shown)` : text
}

/** The payload each kind starts from in the add form. */
export function emptyPayload(kind: ObjectKind): Record<string, unknown> {
  switch (kind) {
    case "paragraph": case "label": return { text: "" }
    case "heading": return { text: "", level: 2 }
    case "list": return { ordered: false, items: [""] }
    case "equation": return { latex: "", variables: [] }
    case "diagram": return { labels: [""] }
    case "graph": return { x_label: "", y_label: "", points: [] }
    case "code": return { language: "", code: "" }
    case "music": return { notation: "", text: "" }
  }
}

// --- words for provenance and validation: the server's values, never promoted --------------------------------------
const STATE: Record<string, string> = { consistent: "Consistent", "needs-review": "Needs review", inconsistent: "Inconsistent", "not-validated": "Not validated" }
const VERDICT: Record<string, string> = { verified: "Verified", consistent: "Consistent", unchecked: "Not checked", conflict: "Conflict found", invalid: "Invalid" }

export function validationWords(o: Pick<ApiObject, "validation">): { headline: string; detail: string; checks: string[] } {
  const v = o.validation
  const headline = Object.hasOwn(STATE, v.state) ? STATE[v.state] : "Not validated"
  const verdict = Object.hasOwn(VERDICT, v.verdict) ? VERDICT[v.verdict] : "Not checked"
  const none = headline === "Not validated" && verdict === "Not checked"
  const detail = none ? "No check has been run on this object." : `Checker verdict: ${verdict}.`
  const checks = v.checks.slice(0, 20).map((c) => `${c.checker ?? "A check"}: ${c.verdict && Object.hasOwn(VERDICT, c.verdict) ? VERDICT[c.verdict] : "no verdict"}${c.detail ? `. ${c.detail.slice(0, 300)}` : ""}`)
  return { headline, detail, checks }
}

export function provenanceWords(o: Pick<ApiObject, "provenance">, words: { seq: number; text: string }[]): string[] {
  const p = o.provenance
  const out: string[] = []
  out.push(p.actor === "student" ? "Entered by you." : p.actor === "ai_proposal" ? "Proposed by an AI. Not checked." : `Made by: ${p.actor.slice(0, 40)}.`)
  out.push(p.transform ? `Transform class ${p.transform.slice(0, 8)}, set by the server.` : "Not classified.")
  if (p.sources.length === 0) out.push("No part of your words is linked to it.")
  for (const s of p.sources.slice(0, 10)) {
    const w = words.find((x) => x.seq === s.id)
    const [a, b] = s.span
    const ok = w && a >= 0 && b >= a && b <= w.text.length
    out.push(ok ? `Taken from your words, piece ${s.id}, characters ${a} to ${b}: “${w.text.slice(a, b).slice(0, 120)}”` : `Linked to your words, piece ${s.id}, characters ${a} to ${b}.`)
  }
  return out
}

const ACTIONS: Record<string, string> = {
  created: "Document created", duplicated: "Copied from another document", object_added: "Object added", object_changed: "Object changed", object_removed: "Object deleted",
  objects_reordered: "Objects reordered", undone: "Undone", redone: "Redone", restored: "Restored an earlier version",
}
export const actionWords = (a: string) => (Object.hasOwn(ACTIONS, a) ? ACTIONS[a] : "Changed")

export function timeWords(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "an unknown time"
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(d)
}

// The demo knowledge graph. What the visitor's text mentions is "encountered". "Demonstrated" needs evidence, and the only
// evidence here is SEEDED demonstration records, labelled as such. They are not anyone's learning history.
import type { DemoCompiled } from "@/lib/demo/model"

export type KgStatus = "encountered" | "demonstrated" | "not-yet"
export interface KgNode { id: string; name: string; x: number; y: number; status: KgStatus; fromText: boolean; seeded: boolean; evidence: string[]; about: string }
export interface KgEdge { from: string; to: string; label: string }

export const SEEDED_LABEL = "Seeded demonstration records"
export const SEEDED_EVIDENCE: Record<string, string[]> = {
  differentiation: ["Seeded record: worked example, differentiated x squared and x cubed correctly."],
  "rate-of-change": ["Seeded record: oral answer, explained average and instantaneous rate of change."],
}

const BASE: { id: string; name: string; x: number; y: number; concept?: string; about: string }[] = [
  { id: "force", name: "Force", x: 120, y: 70, concept: "k:force", about: "A push or pull on an object, measured in newtons." },
  { id: "mass", name: "Mass", x: 120, y: 175, concept: "k:mass", about: "The amount of matter in an object, measured in kilograms." },
  { id: "n2l", name: "Newton's second law", x: 340, y: 122, concept: "k:n2l", about: "The net force on an object equals its mass multiplied by its acceleration: F = ma." },
  { id: "acceleration", name: "Acceleration", x: 560, y: 122, concept: "k:acceleration", about: "How quickly velocity changes, measured in metres per second squared." },
  { id: "differentiation", name: "Differentiation", x: 120, y: 300, about: "The calculus tool that finds a rate of change." },
  { id: "rate-of-change", name: "Rate of change", x: 340, y: 300, about: "How fast one quantity changes with respect to another." },
]
export const KG_EDGES: KgEdge[] = [
  { from: "force", to: "n2l", label: "appears in" },
  { from: "mass", to: "n2l", label: "appears in" },
  { from: "n2l", to: "acceleration", label: "determines" },
  { from: "differentiation", to: "rate-of-change", label: "finds" },
  { from: "rate-of-change", to: "acceleration", label: "acceleration is the rate of change of velocity (background)" },
]

export function knowledgeNodes(c: DemoCompiled | null): KgNode[] {
  const present = new Set((c?.concepts ?? []).map((k) => k.id))
  return BASE.map((b) => {
    const seeded = b.id in SEEDED_EVIDENCE
    const fromText = !!b.concept && present.has(b.concept)
    const status: KgStatus = seeded ? "demonstrated" : fromText ? "encountered" : "not-yet"
    return { id: b.id, name: b.name, x: b.x, y: b.y, status, fromText, seeded, evidence: SEEDED_EVIDENCE[b.id] ?? [], about: b.about }
  })
}
export const KG_STATUS_WORDS: Record<KgStatus, string> = {
  encountered: "Encountered: it appears in your text, with no evidence of understanding yet",
  demonstrated: "Demonstrated: seeded demonstration records show it being used correctly",
  "not-yet": "Not in your text",
}

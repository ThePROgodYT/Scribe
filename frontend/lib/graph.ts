import type { EvidenceKind, Graph, GraphEdge, GraphNode } from "@/lib/api/practice"

/**
 * Words and shapes for the knowledge graph. A state says only what was KEPT (blueprint 4.8, changed by the contract): nothing here is a grade, a
 * level of mastery or a prediction, so nothing is coloured like one. The three states differ in WORDS and in SHAPE (circle, square, diamond), not in colour.
 */
export type StateKey = EvidenceKind | "none"
export const STATE_WORD: Record<StateKey, string> = { none: "No evidence kept yet", encountered: "Encountered", explained: "Explained", demonstrated: "Demonstrated" }
export const STATE_SHAPE: Record<StateKey, string> = { none: "dotted outline", encountered: "circle", explained: "square", demonstrated: "diamond" }
/** What each state does NOT mean, in words. The service's own `meaning` says what it does mean, and is shown first. */
export const STATE_NOT: Record<EvidenceKind, string> = {
  encountered: "It does not mean you understand the concept: only that something of yours that you kept mentions it.",
  explained: "It does not mean your answer was good or right. The rules only found a point of theirs in your words.",
  demonstrated: "It does not mean you have mastered the concept. A check said one object of yours was Verified, and you kept something from another document or session.",
}
export const NOT_MASTERY = "None of these states is mastery, a grade, or a prediction of how you will do. They only say what you chose to keep."
export const stateOf = (n: GraphNode): StateKey => n.state ?? "none"

/** The sentence of a connection: "A comes before B". The direction of a prerequisite is the one the person chose: from the first concept to the second. */
export const EDGE_WORD: Record<GraphEdge["kind"], string> = { related: "is related to", prerequisite: "comes before", same_as: "is the same as" }
export const EDGE_CHOICE: Record<GraphEdge["kind"], string> = { related: "Related to", prerequisite: "Comes before (a prerequisite of)", same_as: "The same as" }

/** Where the nodes go on the map: on a circle, in the order they were added, so that the same graph is always drawn the same way. */
export function layout(count: number): { x: number; y: number }[] {
  if (count <= 0) return []
  if (count === 1) return [{ x: 0, y: 0 }]
  const radius = Math.max(170, count * 34)
  return Array.from({ length: count }, (_, i) => {
    const a = (2 * Math.PI * i) / count - Math.PI / 2
    return { x: Math.round(radius * Math.cos(a)), y: Math.round(radius * Math.sin(a)) }
  })
}

export const counts = (g: Graph) => ({ nodes: g.nodes.length, edges: g.edges.length, evidence: g.nodes.reduce((n, x) => n + x.evidence.length, 0) })
export const countWords = (c: { nodes: number; edges: number; evidence: number }) =>
  `${c.nodes} ${c.nodes === 1 ? "concept" : "concepts"}, ${c.edges} ${c.edges === 1 ? "connection" : "connections"} and ${c.evidence} ${c.evidence === 1 ? "piece" : "pieces"} of evidence`

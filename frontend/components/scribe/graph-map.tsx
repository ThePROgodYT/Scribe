"use client"

import { useMemo } from "react"
import { Background, Controls, ReactFlow, type Edge, type Node } from "@xyflow/react"
import type { Graph } from "@/lib/api/practice"
import { EDGE_WORD, STATE_SHAPE, STATE_WORD, layout, stateOf } from "@/lib/graph"

const SHAPE_STYLE: Record<string, { borderRadius: number | string; borderStyle: string; borderWidth: number }> = {
  none: { borderRadius: 10, borderStyle: "dotted", borderWidth: 2 },
  encountered: { borderRadius: 999, borderStyle: "solid", borderWidth: 1 },
  explained: { borderRadius: 4, borderStyle: "solid", borderWidth: 2 },
  demonstrated: { borderRadius: 4, borderStyle: "double", borderWidth: 4 },
}
const MARK: Record<string, string> = { none: "◌", encountered: "○", explained: "□", demonstrated: "◇" }

/**
 * The map of the graph, drawn with React Flow. It is one of two EQUAL views: the list beside it holds every concept, connection and piece of evidence
 * and every action, and works with the keyboard alone. The map is for people who like to see it. Nodes are laid out on a circle in the order they were
 * added. A state is shown by the word, a mark and the shape of the outline, never by a colour that looks like a grade.
 */
export function GraphMap({ graph, selected, onSelect }: { graph: Graph; selected: string | null; onSelect: (id: string) => void }) {
  const nodes = useMemo<Node[]>(() => {
    const places = layout(graph.nodes.length)
    return graph.nodes.map((n, i) => {
      const state = stateOf(n)
      return {
        id: n.id, position: places[i], selected: n.id === selected, ariaLabel: `Concept ${n.label}. ${STATE_WORD[state]}. Press Enter to open it in the list.`,
        data: { label: `${MARK[state]} ${n.label} · ${STATE_WORD[state]}` },
        style: { ...SHAPE_STYLE[state], borderColor: n.id === selected ? "#4458d6" : "var(--foreground)", background: "var(--card)", color: "var(--foreground)", padding: 10, fontSize: 12, fontWeight: 600, width: 170, textAlign: "center" as const },
      }
    })
  }, [graph.nodes, selected])
  const edges = useMemo<Edge[]>(() => {
    const names = new Map(graph.nodes.map((n) => [n.id, n.label]))
    return graph.edges.map((e) => ({
      id: e.id, source: e.from, target: e.to, label: EDGE_WORD[e.kind].replace(/^is /, ""), ariaLabel: `${names.get(e.from) ?? "A concept"} ${EDGE_WORD[e.kind]} ${names.get(e.to) ?? "another concept"}`,
      markerEnd: e.kind === "prerequisite" ? { type: "arrowclosed" as never } : undefined,
      style: { stroke: "var(--foreground)", strokeWidth: 1.5, strokeDasharray: e.kind === "same_as" ? "6 4" : undefined },
      labelStyle: { fill: "var(--foreground)", fontSize: 10 }, labelBgStyle: { fill: "var(--card)" },
    }))
  }, [graph.nodes, graph.edges])

  return (
    <div className="h-[360px] w-full sm:h-[440px]" data-map>
      <ReactFlow nodes={nodes} edges={edges} fitView fitViewOptions={{ padding: 0.2 }} minZoom={0.3} maxZoom={1.5} nodesDraggable={false} nodesConnectable={false} elementsSelectable
        onNodeClick={(_, node) => onSelect(node.id)} proOptions={{ hideAttribution: true }} aria-label="Map of your concepts and connections">
        <Background gap={20} size={1} />
        <Controls position="bottom-left" showInteractive={false} />
      </ReactFlow>
    </div>
  )
}

export const SHAPES_LEGEND = (["encountered", "explained", "demonstrated"] as const).map((k) => ({ key: k, mark: MARK[k], shape: STATE_SHAPE[k], word: STATE_WORD[k] }))

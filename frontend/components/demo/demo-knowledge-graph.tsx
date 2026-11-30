"use client"

import { Check, List, Network } from "lucide-react"
import { KG_EDGES, KG_STATUS_WORDS, SEEDED_LABEL, knowledgeNodes, type KgNode } from "@/lib/demo/knowledge"
import { useCompiled, useDemo } from "@/components/demo/demo-provider"
import { DemoStep } from "@/components/demo/demo-step"
import { Btn, Note, Panel, TruthTag, spot } from "@/components/demo/demo-primitives"

const R = 30
function NodeShape({ n, on }: { n: KgNode; on: boolean }) {
  const ring = on ? "stroke-[#1f2a8a] dark:stroke-[#e2e5ff]" : "stroke-[#4458d6] dark:stroke-[#aab4ff]"
  if (n.status === "demonstrated")
    return <><circle r={R} className={`fill-[#dfe3ff] dark:fill-[#34396b] ${ring}`} strokeWidth={on ? 5 : 3} /><path d="M-10 0 L-3 8 L11 -8" fill="none" className="stroke-[#1f2a8a] dark:stroke-[#e2e5ff]" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" /></>
  if (n.status === "encountered")
    return <rect x={-R} y={-R + 4} width={R * 2} height={R * 2 - 8} rx="10" className={`fill-card ${ring}`} strokeWidth={on ? 5 : 3} strokeDasharray="6 5" />
  return <rect x={-R + 6} y={-R + 10} width={R * 2 - 12} height={R * 2 - 20} rx="6" className="fill-muted stroke-muted-foreground" strokeWidth="2" strokeDasharray="2 4" />
}
const statusShort = (n: KgNode) => (n.status === "demonstrated" ? "Demonstrated (seeded)" : n.status === "encountered" ? "Encountered" : "Not in your text")

export function DemoKnowledgeGraph() {
  const x = useCompiled()
  const { state, act, readOnly } = useDemo()
  const nodes = knowledgeNodes(x?.c ?? null)
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
  const sel = state.kg.selected ? byId[state.kg.selected] : null
  return (
    <DemoStep index={10} requires="compiled" lead="What you met in your text is marked Encountered. A concept is only marked Demonstrated when there is evidence of using it.">
      {x && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Knowledge graph view">
            <Btn aria-pressed={state.kg.view === "graph"} variant={state.kg.view === "graph" ? "primary" : "secondary"} disabled={readOnly} onClick={() => act.kgView("graph")}><Network className="size-4" aria-hidden="true" />Graph</Btn>
            <Btn aria-pressed={state.kg.view === "list"} variant={state.kg.view === "list" ? "primary" : "secondary"} disabled={readOnly} onClick={() => act.kgView("list")}><List className="size-4" aria-hidden="true" />List</Btn>
            <TruthTag>{SEEDED_LABEL}</TruthTag>
          </div>
          <div className="grid gap-4 @4xl:grid-cols-[1.4fr_.8fr]">
            <Panel kicker="Concept map" title={state.kg.view === "graph" ? "Nodes and links" : "The same map as a list"}>
              {state.kg.view === "graph" ? (
                <svg viewBox="0 0 680 400" role="group" aria-label="Knowledge graph. Each node is a button; the list view has the same content." className="mx-auto h-auto w-full max-w-[700px]">
                  <defs><marker id="kg-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" className="fill-muted-foreground" /></marker></defs>
                  {KG_EDGES.map((e) => { const a = byId[e.from]; const b = byId[e.to]; const dx = b.x - a.x; const dy = b.y - a.y; const len = Math.hypot(dx, dy); return <line key={e.from + e.to} x1={a.x + (dx / len) * (R + 4)} y1={a.y + (dy / len) * (R + 4)} x2={b.x - (dx / len) * (R + 10)} y2={b.y - (dy / len) * (R + 10)} className="stroke-muted-foreground" strokeWidth="2" markerEnd="url(#kg-arrow)" /> })}
                  {nodes.map((n) => (
                    <g key={n.id} transform={`translate(${n.x} ${n.y})`} role="button" tabIndex={0} aria-pressed={state.kg.selected === n.id} aria-label={`${n.name}: ${statusShort(n)}`} {...(n.id === "acceleration" ? spot("kg-node") : {})}
                      className="cursor-pointer outline-none [&:focus-visible>rect:first-child]:stroke-[5] [&:focus-visible>circle:first-child]:stroke-[5]"
                      onClick={() => !readOnly && act.kgSelect(n.id)} onKeyDown={(e) => { if (!readOnly && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); act.kgSelect(n.id) } }}>
                      <NodeShape n={n} on={state.kg.selected === n.id} />
                      <text y={R + 18} textAnchor="middle" className="fill-foreground text-[14px] font-semibold">{n.name}</text>
                      <text y={R + 34} textAnchor="middle" className="fill-muted-foreground text-[12px]">{statusShort(n)}</text>
                    </g>
                  ))}
                </svg>
              ) : (
                <ul className="flex flex-col gap-2">
                  {nodes.map((n) => (
                    <li key={n.id}>
                      <button type="button" aria-pressed={state.kg.selected === n.id} disabled={readOnly} onClick={() => act.kgSelect(n.id)} className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left text-[14px] ${state.kg.selected === n.id ? "border-[#4458d6] bg-accent" : "border-border bg-card hover:bg-muted"}`}>
                        <span className="font-medium">{n.name}</span><span className="text-[13px] text-muted-foreground">{statusShort(n)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-[13px]" aria-label="Legend">
                <span className="inline-flex items-center gap-2"><svg width="22" height="22" viewBox="-12 -12 24 24" aria-hidden="true"><circle r="10" className="fill-[#dfe3ff] stroke-[#4458d6]" strokeWidth="2.5" /></svg>Circle with a tick: Demonstrated</span>
                <span className="inline-flex items-center gap-2"><svg width="22" height="22" viewBox="-12 -12 24 24" aria-hidden="true"><rect x="-10" y="-8" width="20" height="16" rx="4" className="fill-card stroke-[#4458d6]" strokeWidth="2.5" strokeDasharray="4 3" /></svg>Dashed square: Encountered</span>
                <span className="inline-flex items-center gap-2"><svg width="22" height="22" viewBox="-12 -12 24 24" aria-hidden="true"><rect x="-7" y="-6" width="14" height="12" rx="3" className="fill-muted stroke-muted-foreground" strokeWidth="2" strokeDasharray="1.5 3" /></svg>Dotted: not in your text</span>
              </div>
            </Panel>
            <Panel kicker="Detail" title={sel ? sel.name : "Select a concept"}>
              <div aria-live="polite" className="flex flex-col gap-2 text-[14px] leading-6">
                {!sel && <p className="text-muted-foreground">Select a node or a list row to see what is known about it and why.</p>}
                {sel && (
                  <>
                    <p className="flex items-start gap-2">{sel.status === "demonstrated" && <Check className="mt-1 size-4 shrink-0" aria-hidden="true" />}<span><strong>{KG_STATUS_WORDS[sel.status]}.</strong></span></p>
                    <p>{sel.about}</p>
                    {sel.fromText && <p className="text-[13px]">It appears in your text.</p>}
                    {sel.evidence.length > 0 ? <div><p className="text-[13px] font-semibold">{SEEDED_LABEL}</p><ul className="list-disc pl-5 text-[13px]">{sel.evidence.map((e) => <li key={e}>{e}</li>)}</ul></div> : <p className="text-[13px] text-muted-foreground">No evidence of use yet, so it is not marked Demonstrated.</p>}
                    <div><p className="text-[13px] font-semibold">Links</p><ul className="list-disc pl-5 text-[13px]">{KG_EDGES.filter((e) => e.from === sel.id || e.to === sel.id).map((e) => <li key={e.from + e.to}>{byId[e.from].name} → {byId[e.to].name}: {e.label}</li>)}</ul></div>
                  </>
                )}
              </div>
            </Panel>
          </div>
          <Note tone="demo">Differentiation and Rate of change are Demonstrated only by <strong>{SEEDED_LABEL}</strong>. They are sample data, not anyone&apos;s learning history. &ldquo;Acceleration is the rate of change of velocity&rdquo; links them as background from the demo glossary.</Note>
        </div>
      )}
    </DemoStep>
  )
}

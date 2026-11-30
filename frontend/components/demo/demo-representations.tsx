"use client"

import { useRef, type KeyboardEvent } from "react"
import { explanationLines, OBJECT_LABEL } from "@/lib/demo/model"
import { equationLatex, speakEquation } from "@/lib/demo/speech"
import { TAB_IDS, type TabId } from "@/lib/demo/types"
import { useCompiled, useDemo } from "@/components/demo/demo-provider"
import { DemoStep, RuleBasedTag } from "@/components/demo/demo-step"
import { DemoSource } from "@/components/demo/demo-source"
import { DemoGraph } from "@/components/demo/demo-graph"
import { DemoDiagram } from "@/components/demo/demo-diagram"
import { DemoValidationPanel } from "@/components/demo/demo-validation-panel"
import { Equation, Note, Panel, TruthTag, spot } from "@/components/demo/demo-primitives"

const TAB_LABEL: Record<TabId, string> = { explanation: "Explanation", equation: "Equation", graph: "Graph", diagram: "Diagram", concepts: "Concepts", validation: "Validation" }

function Selectable({ id, children }: { id: string; children: React.ReactNode }) {
  const { state, act, readOnly } = useDemo()
  const on = state.selected === id
  return <button type="button" aria-pressed={on} disabled={readOnly} onClick={() => act.select(on ? null : id)} className={`min-h-11 w-full rounded-xl border px-3 py-2 text-left text-[14px] leading-6 ${on ? "border-[#4458d6] bg-accent font-medium text-accent-foreground" : "border-border bg-card hover:bg-muted"}`}>{children}</button>
}

export function DemoRepresentations() {
  const x = useCompiled()
  const { state, act, readOnly } = useDemo()
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const onKey = (e: KeyboardEvent) => {
    const i = TAB_IDS.indexOf(state.tab)
    const to = e.key === "ArrowRight" ? (i + 1) % TAB_IDS.length : e.key === "ArrowLeft" ? (i + TAB_IDS.length - 1) % TAB_IDS.length : e.key === "Home" ? 0 : e.key === "End" ? TAB_IDS.length - 1 : -1
    if (to < 0) return
    e.preventDefault()
    act.tab(TAB_IDS[to])
    refs.current[TAB_IDS[to]]?.focus()
  }
  return (
    <DemoStep index={3} requires="compiled" lead="One set of objects, six views. Select anything to see the words of your text it came from.">
      {x && (
        <div className="grid gap-4 @4xl:grid-cols-[1.35fr_.65fr]">
          <Panel>
            <div role="tablist" aria-label="Representations" onKeyDown={onKey} className="mb-4 flex flex-wrap gap-1.5 border-b border-border pb-3">
              {TAB_IDS.map((id) => (
                <button key={id} ref={(el) => { refs.current[id] = el }} role="tab" id={`tab-${id}`} aria-selected={state.tab === id} aria-controls="tabpanel-rep" tabIndex={state.tab === id ? 0 : -1} type="button" disabled={readOnly} {...(id === "graph" ? spot("tab-graph") : {})} onClick={() => act.tab(id)} className={`min-h-11 rounded-xl px-3.5 text-[14px] font-medium ${state.tab === id ? "bg-[#4458d6] text-white" : "border border-border bg-card hover:bg-muted"}`}>{TAB_LABEL[id]}</button>
              ))}
            </div>
            <div role="tabpanel" id="tabpanel-rep" aria-labelledby={`tab-${state.tab}`} tabIndex={0} className="min-h-[300px]">
              {state.tab === "explanation" && (
                <ul className="flex flex-col gap-2">
                  {explanationLines(x.c, x.doc).map((l) => (
                    <li key={l.id}>
                      <Selectable id={l.claimIds[0] ?? `obj:explanation`}>
                        {l.text}
                        {l.kind === "unread" && <span className="ml-2"><TruthTag>Not read, kept as written</TruthTag></span>}
                        {l.kind === "rewrite" && <span className="ml-2"><TruthTag>Reworded by you</TruthTag></span>}
                      </Selectable>
                    </li>
                  ))}
                </ul>
              )}
              {state.tab === "equation" && (
                x.doc.eq ? (
                  <div className="flex flex-col gap-2">
                    <Selectable id="eq"><Equation latex={equationLatex(x.doc.eq)} label="The equation, drawn with KaTeX and also given as MathML" /></Selectable>
                    <p className="text-[14px]"><strong>Spoken: </strong>{speakEquation(x.doc.eq, "brief")}</p>
                    <p className="text-[12px] text-muted-foreground">Drawn with KaTeX; the same equation is also in the page as MathML for screen readers.</p>
                  </div>
                ) : <Note tone="warn">Your text does not state F = ma, so there is no equation. Nothing was substituted.</Note>
              )}
              {state.tab === "graph" && <DemoGraph />}
              {state.tab === "diagram" && <DemoDiagram />}
              {state.tab === "concepts" && (
                <ul className="flex flex-col gap-2">{x.c.concepts.map((k) => <li key={k.id}><Selectable id={k.id}>{k.name} <span className="text-muted-foreground">({k.spans.length} mention{k.spans.length === 1 ? "" : "s"})</span></Selectable></li>)}{!x.c.concepts.length && <li>No concepts found.</li>}</ul>
              )}
              {state.tab === "validation" && <DemoValidationPanel onTarget={(t) => act.tab(t === "graph" ? "graph" : "equation")} />}
            </div>
          </Panel>
          <div className="flex flex-col gap-3">
            <DemoSource />
            <Panel kicker="Objects" title="Each view is an object">
              <ul className="flex flex-col gap-1.5 text-[13px]">
                {(["explanation", "equation", "graph", "diagram", "concepts"] as const).map((id) => (
                  <li key={id}><button type="button" disabled={readOnly} onClick={() => { act.tab(id); act.select(`obj:${id}`) }} className="min-h-11 w-full rounded-lg border border-border bg-card px-3 text-left hover:bg-muted">{OBJECT_LABEL[id]} <span className="text-muted-foreground">· version {x.doc.versions[id]}</span></button></li>
                ))}
              </ul>
            </Panel>
            <RuleBasedTag />
          </div>
        </div>
      )}
    </DemoStep>
  )
}

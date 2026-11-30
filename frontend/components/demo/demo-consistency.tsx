"use client"

import { useEffect, useRef } from "react"
import { massConsistency } from "@/lib/demo/model"
import { useCompiled, useDemo } from "@/components/demo/demo-provider"
import { DemoStep } from "@/components/demo/demo-step"
import { DemoGraph } from "@/components/demo/demo-graph"
import { Btn, Note, Panel, SourceText, StatusBadge, spot } from "@/components/demo/demo-primitives"

export function DemoConsistency() {
  const x = useCompiled()
  const { state, act, readOnly } = useDemo()
  const graphRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (state.focusReq > 0) graphRef.current?.focus({ preventScroll: false })
  }, [state.focusReq])
  const cons = x ? massConsistency(x.c, x.doc) : null
  const claim = x?.c.claims.find((k) => k.key === "assume:mass-constant")
  return (
    <DemoStep index={4} requires="equation" lead="SCRIBE compares what the explanation assumes with what the graph actually uses. The check is deterministic, with no guessing.">
      {x && cons && (
        <div className="grid gap-4 @4xl:grid-cols-[.85fr_1.15fr]">
          <div className="flex flex-col gap-3">
            <Panel kicker="Consistency check" title="Explanation against graph">
              <div aria-live="polite" className="flex flex-col gap-3">
                <StatusBadge status={cons.status === "inconsistent" ? "problem" : cons.status === "consistent" ? "passed" : "not-checked"} label={cons.status === "inconsistent" ? "Potential inconsistency" : cons.status === "consistent" ? "Checked, consistent" : "Not checked"} />
                {cons.status === "inconsistent" ? (
                  <button type="button" {...spot("mass-message")} disabled={readOnly} onClick={act.focusGraph} className="min-h-11 rounded-xl border border-[#e2b3a4] bg-[#fdeee9] px-3 py-2 text-left text-[14px] leading-6 text-[#7a2813] underline-offset-2 hover:underline dark:border-[#a2573f] dark:bg-[#43241b] dark:text-[#f3b9a6]">
                    {cons.message} <span className="font-semibold">Go to the graph.</span>
                  </button>
                ) : <p className="text-[14px] leading-6">{cons.message}</p>}
              </div>
              <dl className="mt-4 grid gap-3 text-[14px]">
                <div><dt className="font-semibold">The explanation says</dt><dd>{claim ? <SourceText text={x.c.text} spans={[claim.span]} /> : <span className="text-muted-foreground">Nothing about the mass being constant.</span>}</dd></div>
                <div><dt className="font-semibold">The graph uses</dt><dd>{cons.massesUsed.length ? Math.min(...cons.massesUsed) === Math.max(...cons.massesUsed) ? `one mass, ${cons.massesUsed[0]} kg` : `masses from ${Math.min(...cons.massesUsed)} kg to ${Math.max(...cons.massesUsed)} kg` : "no graph"}</dd></div>
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                <Btn variant="primary" disabled={readOnly || x.doc.graph.massModel === "constant"} spotId="mass-constant" onClick={() => act.graphModel("constant")}>Choose constant mass</Btn>
                <Btn disabled={readOnly || state.past.length === 0} onClick={act.undo}>Undo</Btn>
              </div>
            </Panel>
            <Note tone="demo">The changing-mass graph is planted on purpose, so the check has something to find. It is a demonstration, not an error SCRIBE made.</Note>
          </div>
          <Panel kicker="Graph" title="Acceleration against force">
            <div ref={graphRef} tabIndex={-1} aria-label="Graph region" className="demo-focus-target rounded-xl p-1">
              <DemoGraph compact />
            </div>
          </Panel>
        </div>
      )}
    </DemoStep>
  )
}

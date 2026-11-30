"use client"

import { CircleCheck, Loader } from "lucide-react"
import { toLatex } from "@/lib/scribe-core"
import { STAGE_NAMES } from "@/lib/demo/model"
import { useCompiled, useDemo } from "@/components/demo/demo-provider"
import { DemoStep, RuleBasedTag } from "@/components/demo/demo-step"
import { DemoSource } from "@/components/demo/demo-source"
import { Equation, Note, Panel, TruthTag } from "@/components/demo/demo-primitives"

function Pick({ id, children, tag }: { id: string; children: React.ReactNode; tag?: React.ReactNode }) {
  const { state, act, readOnly } = useDemo()
  const on = state.selected === id
  return (
    <button type="button" aria-pressed={on} disabled={readOnly} onClick={() => act.select(on ? null : id)} className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left text-[14px] leading-5 transition-colors ${on ? "border-[#4458d6] bg-accent font-semibold text-accent-foreground" : "border-border bg-card hover:bg-muted"}`}>
      <span>{children}</span>{tag}
    </button>
  )
}

export function DemoKnowledgeCompiler() {
  const x = useCompiled()
  const { state } = useDemo()
  const shown = state.compileShown
  return (
    <DemoStep index={2} requires="compiled" lead="Six stages, shown as they finish. Each result below comes from a real function run on your text.">
      {x && (
        <div className="grid gap-4 @4xl:grid-cols-[.8fr_1.2fr] @7xl:grid-cols-[.9fr_1fr_1fr]">
          <div className="flex flex-col gap-3 @4xl:row-span-2 @7xl:row-span-1">
            <Panel kicker="Knowledge Compiler" title="Six stages">
              <ol className="flex flex-col gap-2" aria-label="Compiler stages">
                {STAGE_NAMES.map((name, i) => {
                  const done = i < shown
                  return (
                    <li key={name} className={`rounded-xl border px-3 py-2 ${done ? "border-[#9fcfb4] bg-[#f1faf5] dark:border-[#3f7a5b] dark:bg-[#1c3328]" : "border-border bg-muted/40"}`}>
                      <div className="flex items-center gap-2 text-[14px] font-medium">
                        {done ? <CircleCheck className="size-4 shrink-0 text-[#1d6240] dark:text-[#a9e0c0]" aria-hidden="true" /> : <Loader className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                        <span>{i + 1}. {name}</span>
                        <span className="ml-auto text-[12px] font-normal text-muted-foreground">{done ? "Done" : i === shown ? "Working" : "Waiting"}</span>
                      </div>
                      {done && <p className="mt-1 pl-6 text-[13px] leading-5 text-foreground/85">{x.c.stages[i].summary}</p>}
                    </li>
                  )
                })}
              </ol>
              <p className="mt-3 text-[12px] leading-5 text-muted-foreground" aria-live="polite">{shown >= STAGE_NAMES.length ? "All six stages finished." : "Paced for viewing: each stage's result is already computed; the pause only lets you read it."}</p>
            </Panel>
            <RuleBasedTag />
          </div>
          <div className="flex flex-col gap-3">
            {shown >= 2 && (
              <Panel kicker="Concepts" title="Found in your text">
                <div className="flex flex-wrap gap-2">{x.c.concepts.length ? x.c.concepts.map((k) => <div key={k.id} className="min-w-[8rem] flex-1"><Pick id={k.id} tag={<TruthTag>{k.spans.length}×</TruthTag>}>{k.name}</Pick></div>) : <p className="text-[14px]">No concepts found.</p>}</div>
              </Panel>
            )}
            {shown >= 3 && (
              <Panel kicker="Relationships" title="Stated, derived and background">
                <ul className="flex flex-col gap-2">
                  {x.c.claims.filter((k) => k.kind === "assumption" || k.kind === "relation").map((k) => <li key={k.id}><Pick id={k.id} tag={<TruthTag>Stated in your text</TruthTag>}>{k.label}</Pick></li>)}
                  {x.c.derived.map((d) => <li key={d.id}><Pick id={d.id} tag={<TruthTag>Derived, not stated</TruthTag>}>{d.text}</Pick></li>)}
                  {x.c.background.map((b) => <li key={b.id}><Pick id={b.id} tag={<TruthTag>Background from the demo glossary</TruthTag>}>{b.text}</Pick></li>)}
                </ul>
                {x.c.background.length > 0 && <div className="demo-optional"><Note tone="demo">&ldquo;Acceleration is the rate of change of velocity&rdquo; is not in your words. It comes from the demo glossary and is shown only as background; it was not extracted.</Note></div>}
              </Panel>
            )}
          </div>
          <div className="flex flex-col gap-3">
            {shown >= 4 && (
              <Panel kicker="Equation" title={x.c.equation ? "Read by the core parser" : "No equation found"}>
                {x.c.equation ? (
                  <>
                    <Pick id="eq" tag={<TruthTag>{`From your sentence ${(x.c.claims.find((k) => k.id === "c:law")?.sentence ?? 0) + 1}`}</TruthTag>}>Equation F = ma</Pick>
                    <Equation latex={toLatex(x.c.equation.ast)} />
                    <p className="text-[13px] text-muted-foreground">The words &ldquo;{x.c.equation.parserInput}&rdquo; went into the real SCRIBE parser.</p>
                  </>
                ) : <Note tone="warn">{x.c.parseProblem ?? "Your text does not state that force equals mass multiplied by acceleration, so no equation was made. Nothing was substituted."}</Note>}
              </Panel>
            )}
            {shown >= 3 && (
              <Panel kicker="Definitions" title="Symbols and units">
                <ul className="flex flex-col gap-2">
                  {(["F", "m", "a"] as const).map((sym) => {
                    const u = x.c.units.find((q) => q.symbol === sym)
                    const name = sym === "F" ? "force" : sym === "m" ? "mass" : "acceleration"
                    return u ? <li key={sym}><Pick id={u.claimId} tag={<TruthTag>{u.unitSymbol}</TruthTag>}>{sym}: {name}, measured in {u.unitSymbol === "m/s²" ? "metres per second squared" : `${u.unitName}s`}</Pick></li> : <li key={sym} className="rounded-xl border border-dashed border-border px-3 py-2 text-[14px] text-muted-foreground">{sym}: {name}. No unit stated in your text.</li>
                  })}
                </ul>
              </Panel>
            )}
            <DemoSource />
          </div>
        </div>
      )}
    </DemoStep>
  )
}

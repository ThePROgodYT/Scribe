"use client"

import { sourceOf } from "@/lib/demo/model"
import { useCompiled, useDemo } from "@/components/demo/demo-provider"
import { Panel, SourceText } from "@/components/demo/demo-primitives"

/** Selecting anything in the demo shows the words of your text it came from, marked, or says it did not come from them. */
export function DemoSource({ className = "" }: { className?: string }) {
  const { state } = useDemo()
  const x = useCompiled()
  if (!x) return null
  const id = state.selected
  const src = id ? sourceOf(x.c, id) : null
  return (
    <Panel title="Source in your text" kicker="Where this came from" className={className}>
      <div aria-live="polite">
        {!src ? (
          <p className="text-[14px] text-muted-foreground">Select a concept, a statement, the equation or an object, and the words it came from are marked here.</p>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              {src.sentences.map((s) => (
                <div key={s.index} className="flex gap-2"><span className="mt-0.5 shrink-0 text-[12px] font-semibold text-muted-foreground">{s.index + 1}.</span>
                  <SourceText text={s.text} spans={src.spans.filter((sp) => sp[0] >= s.start && sp[0] < s.end).map(([a, b]): [number, number] => [a - s.start, Math.min(b, s.end) - s.start])} /></div>
              ))}
            </div>
            <p className="mt-2 text-[13px] leading-5 text-foreground/85">
              {src.spans.length ? <strong>Marked in your text. </strong> : <strong>Not in your text. </strong>}
              {src.note}
            </p>
          </>
        )}
      </div>
    </Panel>
  )
}

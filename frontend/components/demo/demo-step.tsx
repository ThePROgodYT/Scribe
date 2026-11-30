"use client"

import type { ReactNode } from "react"
import { STEPS } from "@/lib/demo/steps"
import { STEP_COUNT } from "@/lib/demo/types"
import { useCompiled, useDemo } from "@/components/demo/demo-provider"
import { Btn, Note } from "@/components/demo/demo-primitives"

/** One step of the demo: a labelled region with its heading. Steps that need compiled text say so, in words, with a way forward. */
export function DemoStep({ index, requires, children, lead }: { index: number; requires?: "compiled" | "equation"; children: ReactNode; lead?: ReactNode }) {
  const { act, readOnly } = useDemo()
  const x = useCompiled()
  const info = STEPS[index]
  let body = children
  if (requires && !x) {
    body = (
      <div className="scribe-panel flex flex-col items-start gap-3 p-5">
        <p className="text-[15px] font-medium">Nothing is compiled yet.</p>
        <p className="text-[14px] text-muted-foreground">This step works on the output of the compiler. Compile the text from step 2 now, or go back and read it first.</p>
        <div className="flex flex-wrap gap-2">
          <Btn variant="primary" disabled={readOnly} onClick={act.compileAll}>Compile the sample text now</Btn>
          <Btn disabled={readOnly} onClick={() => act.goStep(1)}>Go to step 2, input</Btn>
        </div>
      </div>
    )
  } else if (requires === "equation" && x && !x.doc.eq) {
    body = (
      <div className="scribe-panel flex flex-col items-start gap-3 p-5">
        <p className="text-[15px] font-medium">Your text does not state F = ma, so there is no equation.</p>
        <p className="text-[14px] text-muted-foreground">Nothing was substituted for it. The compiler read your text and found no statement that force equals mass multiplied by acceleration, so this step has nothing to work on.</p>
        <Btn disabled={readOnly} onClick={() => act.goStep(1)}>Go to step 2 and edit the text</Btn>
      </div>
    )
  }
  return (
    <section aria-labelledby="demo-step-heading" data-step={index} className="flex min-h-0 flex-col gap-4">
      <header>
        <p className="scribe-kicker !text-[12px]">Step {index + 1} of {STEP_COUNT}</p>
        <h2 id="demo-step-heading" tabIndex={-1} className="mt-1 text-[24px] font-semibold leading-tight tracking-[-.03em] outline-none @3xl:text-[28px]">{info.title}</h2>
        {lead && <p className="mt-1.5 max-w-[70ch] text-[14px] leading-6 text-muted-foreground">{lead}</p>}
      </header>
      {body}
    </section>
  )
}

export function RuleBasedTag() {
  return <Note>Rule-based demo compiler, no AI. It reads the text you see, with fixed rules, and keeps what it cannot read.</Note>
}

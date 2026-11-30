"use client"

import { useMemo } from "react"
import { analyseDictation } from "@/lib/demo/ambiguity"
import { useDemo } from "@/components/demo/demo-provider"
import { DemoStep } from "@/components/demo/demo-step"
import { Equation, Btn, Note, Panel, inputCls, spot } from "@/components/demo/demo-primitives"

/** The real parser reads the dictated words, and the real materiality test decides whether SCRIBE has to ask. */
export function DemoAmbiguityDialog() {
  const { state, act, readOnly } = useDemo()
  const a = state.ambi
  const view = useMemo(() => analyseDictation(a.text), [a.text])
  const chosen = view.ok && a.choice !== null ? view.readings[a.choice] : null
  return (
    <DemoStep index={6} lead="Some spoken maths can be read two ways. SCRIBE asks only when the two readings really mean different things.">
      <div className="grid gap-4 @4xl:grid-cols-2">
        <Panel kicker="Dictated words" title="What was said">
          <label htmlFor="ambi-text" className="text-[13px] font-medium">Spoken expression (edit it to try another)</label>
          <textarea id="ambi-text" rows={3} disabled={readOnly} value={a.text} onChange={(e) => act.ambiText(e.target.value)} className={`${inputCls} mt-1 py-2`} />
          <div className="mt-3"><Btn variant="primary" spotId="ambi-ask" disabled={readOnly || !a.text.trim()} onClick={act.ambiAsk}>Read these words</Btn></div>
          <p className="mt-3 text-[12px] leading-5 text-muted-foreground">Read by the real SCRIBE parser and its materiality test. Nothing is predefined here except the starting words.</p>
        </Panel>
        <div className="flex flex-col gap-4">
          {!a.asked && <Note>Press &ldquo;Read these words&rdquo; and SCRIBE will either understand them or ask you.</Note>}
          {a.asked && !view.ok && <div role="alert"><Note tone="warn">SCRIBE could not read that: {view.error}. Nothing was guessed.</Note></div>}
          {a.asked && view.ok && !view.material && <div role="status"><Note>Every reading gives the same value, so SCRIBE does not interrupt. It reads: <span className="font-medium">{view.readings[0]?.label}</span></Note></div>}
          {a.asked && view.ok && view.material && (
            <section role="alertdialog" aria-modal="false" aria-labelledby="ambi-q" className="scribe-panel border-[#c9c0ea] p-4 dark:border-[#5d52a0]">
              <p className="scribe-kicker !text-[12px]">SCRIBE needs your decision</p>
              <h3 id="ambi-q" className="mt-1 text-[17px] font-semibold leading-snug" aria-live="assertive">{view.question}</h3>
              <div role="radiogroup" aria-labelledby="ambi-q" className="mt-3 grid gap-2 @xl:grid-cols-2">
                {view.readings.map((r, i) => (
                  <button key={i} type="button" role="radio" aria-checked={a.choice === i} disabled={readOnly} {...(i === 1 ? spot("ambi-pick") : {})} onClick={() => act.ambiPick(i as 0 | 1)} className={`flex min-h-11 flex-col gap-1 rounded-xl border p-3 text-left ${a.choice === i ? "border-[#4458d6] bg-accent" : "border-border bg-card hover:bg-muted"}`}>
                    <span className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Reading {i + 1}{a.choice === i ? " · chosen" : ""}</span>
                    <Equation latex={r.latex} size="text-[1.15rem]" label={`Reading ${i + 1}`} />
                    <span className="text-[13px] leading-5">{r.label}</span>
                  </button>
                ))}
              </div>
              <div className="mt-3 rounded-xl border border-border bg-muted/50 p-3 text-[13px] leading-5">
                <p className="font-semibold">Why did SCRIBE ask?</p>
                <p className="mt-1">{view.why}</p>
                <ul className="mt-1.5 list-disc pl-5">{view.readings.map((r, i) => <li key={i}>Reading {i + 1} at {view.exampleAt}: <strong>{r.example}</strong></li>)}</ul>
              </div>
            </section>
          )}
          <Panel kicker="The object" title="Expression object">
            {chosen ? (
              <>
                <Equation latex={chosen.latex} label="The expression object, after your choice" />
                <p className="text-[13px]" aria-live="polite">Set to reading {(a.choice ?? 0) + 1}, as you chose. Change your choice and the object changes with it.</p>
              </>
            ) : <p className="text-[14px] text-muted-foreground" aria-live="polite">{a.asked && view.ok && view.material ? "Waiting for your choice. The object is not changed until you pick a reading." : "No expression yet."}</p>}
          </Panel>
        </div>
      </div>
    </DemoStep>
  )
}

"use client"

import { useMemo } from "react"
import { parseMath, toPlain } from "@/lib/scribe-core"
import { SAMPLE_TEXT } from "@/lib/demo/extractor"
import { explanationLines } from "@/lib/demo/model"
import { equationLatex } from "@/lib/demo/speech"
import { TAMIL_EQUATION_SPOKEN, TAMIL_EQUATION_WORDS, TAMIL_GLOSSARY, TAMIL_LABEL, TAMIL_SENTENCES } from "@/lib/demo/tamil"
import { useCompiled, useDemo } from "@/components/demo/demo-provider"
import { DemoStep } from "@/components/demo/demo-step"
import { Equation, Note, Panel, TruthTag, spot } from "@/components/demo/demo-primitives"

export function DemoLanguageSwitcher() {
  const { state, act, readOnly } = useDemo()
  return (
    <div role="radiogroup" aria-label="Output language" className="inline-flex gap-1.5">
      <button type="button" role="radio" aria-checked={state.lang === "en"} disabled={readOnly} onClick={() => act.lang("en")} lang="en" className={`min-h-11 rounded-xl px-4 text-[14px] font-medium ${state.lang === "en" ? "bg-[#4458d6] text-white" : "border border-border bg-card hover:bg-muted"}`}>English</button>
      <button type="button" role="radio" aria-checked={state.lang === "ta"} disabled={readOnly} {...spot("lang-ta")} onClick={() => act.lang("ta")} lang="ta" className={`min-h-11 rounded-xl px-4 text-[15px] font-medium ${state.lang === "ta" ? "bg-[#4458d6] text-white" : "border border-border bg-card hover:bg-muted"}`}>தமிழ்</button>
    </div>
  )
}

export function DemoMultilingual() {
  const x = useCompiled()
  const { state } = useDemo()
  const tamilEq = useMemo(() => { try { return toPlain(parseMath(TAMIL_EQUATION_SPOKEN)).replace("f =", "F =") } catch { return null } }, [])
  const sample = state.text === SAMPLE_TEXT
  return (
    <DemoStep index={8} requires="compiled" lead="A Tamil explanation in, English academic output out, and the notation stays the same.">
      {x && (
        <div className="flex flex-col gap-4">
          <Note tone="demo"><strong>{TAMIL_LABEL}.</strong> No reviewer has seen it. The English side below is made live by the demo compiler; the Tamil text is fixed.</Note>
          <div className="flex flex-wrap items-center gap-3"><span className="text-[13px] font-medium">Output language</span><DemoLanguageSwitcher /></div>
          {!sample && <Note tone="warn">You changed the sample text. The Tamil sample still says the original three sentences, so it no longer matches your English text.</Note>}
          <div className="grid gap-4 @4xl:grid-cols-2">
            <Panel kicker="Input · Tamil (predefined sample)" title="தமிழ் விளக்கம்" actions={<TruthTag>Needs teacher review</TruthTag>}>
              <ol lang="ta" className="flex flex-col gap-2 text-[16px] leading-[1.65]" aria-label="Tamil explanation, predefined sample">
                {TAMIL_SENTENCES.map((s, i) => <li key={i} className="rounded-lg border border-border bg-muted/40 px-3 py-1.5">{s}</li>)}
              </ol>
            </Panel>
            <Panel kicker={state.lang === "en" ? "Output · English (made live)" : "Output · Tamil (predefined sample)"} title={state.lang === "en" ? "Structured explanation" : "தமிழில் வெளியீடு"}>
              {state.lang === "en" ? (
                <ul lang="en" className="flex flex-col gap-2 text-[14px] leading-6">{explanationLines(x.c, x.doc).map((l) => <li key={l.id} className="rounded-lg border border-border bg-card px-3 py-2">{l.text}</li>)}</ul>
              ) : (
                <ul lang="ta" className="flex flex-col gap-2 text-[16px] leading-[1.65]">{TAMIL_SENTENCES.map((s, i) => <li key={i} className="rounded-lg border border-border bg-card px-3 py-1.5">{s}</li>)}</ul>
              )}
              <p className="mt-3 text-[12px] leading-5 text-muted-foreground" aria-live="polite">{state.lang === "en" ? "Made from the English text by the rule-based compiler." : "Predefined sample translation: the same three statements in Tamil."}</p>
            </Panel>
          </div>
          <div className="grid gap-4 @4xl:grid-cols-2">
            <Panel kicker="Equation" title="The notation does not change with the language">
              {x.doc.eq ? <Equation latex={equationLatex(x.doc.eq)} /> : <Note tone="warn">No equation in your text.</Note>}
              <p lang="ta" className="text-[16px]">{TAMIL_EQUATION_WORDS}</p>
            </Panel>
            <Panel kicker="Real core, Tamil words" title="Read by the SCRIBE lexicon">
              <p lang="ta" className="text-[16px]">{TAMIL_EQUATION_SPOKEN}</p>
              <p className="mt-1 text-[13px] leading-5">The core&apos;s own Tamil lexicon (சமம் = equals, பெருக்கல் = multiplied by) reads that as <strong>{tamilEq ?? "not understood"}</strong>. This part is not predefined: the parser ran in this page.</p>
              <table className="demo-optional mt-3 w-full text-left text-[13px]"><caption className="sr-only">Tamil terms used</caption><thead><tr><th scope="col" className="pr-2">English</th><th scope="col" className="pr-2">தமிழ்</th></tr></thead><tbody>{TAMIL_GLOSSARY.map(([en, ta]) => <tr key={en}><td className="py-0.5 pr-2">{en}</td><td lang="ta" className="py-0.5 pr-2">{ta}</td></tr>)}</tbody></table>
            </Panel>
          </div>
        </div>
      )}
    </DemoStep>
  )
}

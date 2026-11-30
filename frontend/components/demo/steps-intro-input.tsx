"use client"

import { useEffect, useState } from "react"
import { AudioLines, Mic, Sparkles } from "lucide-react"
import { splitSentences } from "@/lib/demo/extractor"
import { useDemo } from "@/components/demo/demo-provider"
import { DemoStep, RuleBasedTag } from "@/components/demo/demo-step"
import { Btn, Field, Note, Panel, inputCls, spot } from "@/components/demo/demo-primitives"

const CHIPS = ["Explanation", "Equation", "Graph", "Diagram", "Concepts", "Validation"]

export function StepIntro() {
  const { state } = useDemo()
  const n = state.intro
  return (
    <DemoStep index={0}>
      <div className="demo-intro grid gap-6 py-4 @3xl:py-10">
        <p className={`text-[34px] font-semibold leading-[1.1] tracking-[-.045em] @3xl:text-[56px] ${n < 1 ? "invisible" : ""}`}>Academic understanding should never be limited by how you write.</p>
        <p className={`text-[24px] font-medium leading-tight tracking-[-.03em] text-[#4458d6] dark:text-[#aab4ff] @3xl:text-[34px] ${n < 2 ? "invisible" : ""}`}>One explanation. Every academic representation.</p>
        <ul className={`flex flex-wrap gap-2 ${n < 3 ? "invisible" : ""}`} aria-label="The representations SCRIBE makes from one explanation">
          {CHIPS.map((c) => <li key={c} className="rounded-full border border-border bg-card px-3.5 py-1.5 text-[14px] font-medium">{c}</li>)}
        </ul>
        <p className="demo-optional max-w-[62ch] text-[15px] leading-7 text-muted-foreground">This demo uses one explanation of Newton&apos;s second law. Everything you will see is produced from that text by code running in this page, with no account and no network. Anything that is simulated or predefined says so where it appears.</p>
      </div>
    </DemoStep>
  )
}

type Recognition = { start(): void; stop(): void; lang: string; interimResults: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null }

export function StepInput() {
  const { state, act, readOnly } = useDemo()
  const [micSupported, setMicSupported] = useState(false)
  const [asking, setAsking] = useState(false)
  const [listening, setListening] = useState(false)
  const [micError, setMicError] = useState("")
  const [rec, setRec] = useState<Recognition | null>(null)
  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }
    setMicSupported(!!(w.SpeechRecognition || w.webkitSpeechRecognition))
  }, [])

  const startMic = () => {
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition
    if (!Ctor) return
    const r = new Ctor()
    r.lang = "en-IN"
    r.interimResults = false
    r.onresult = (e) => { const t = Array.from(e.results).map((x) => x[0].transcript).join(" ").trim(); if (t) act.voiceHeard(t) }
    r.onerror = (e) => { setMicError(`The browser's speech recognition stopped: ${e.error}. You can type, or use the simulation.`); setListening(false) }
    r.onend = () => setListening(false)
    setRec(r); setMicError(""); setListening(true); setAsking(false)
    r.start()
  }

  const sentences = splitSentences(state.text)
  const changed = state.compiled !== null && state.compiled !== state.text
  return (
    <DemoStep index={1} lead="Type or dictate an explanation. SCRIBE reads exactly what is in the box.">
      <div className="grid gap-4 @4xl:grid-cols-[1.15fr_.85fr]">
        <Panel kicker="Your explanation" title="Natural-language input" actions={<span className="rounded-full border border-border bg-muted px-2.5 py-1 text-[12px]">Physics · English</span>}>
          <label htmlFor="demo-text" className="sr-only">Your explanation</label>
          <textarea id="demo-text" {...spot("text")} value={state.text} disabled={readOnly} onChange={(e) => act.setText(e.target.value)} rows={7} className="scribe-textarea min-h-[170px] rounded-xl border border-input bg-card p-3 text-[15px] leading-7 focus-visible:border-[#7e8be8]" />
          <div className="mt-3 grid grid-cols-1 gap-3 @xl:grid-cols-3">
            <Field label="Subject" htmlFor="demo-subject" hint="Only physics is in this demo.">
              <select id="demo-subject" className={inputCls} value="Physics" onChange={() => {}} disabled={readOnly}>
                <option>Physics</option>
              </select>
            </Field>
            <Field label="Input language" htmlFor="demo-inlang" hint="The rules read English. Tamil is a sample in step 9.">
              <select id="demo-inlang" className={inputCls} value="English" onChange={() => {}} disabled={readOnly}><option>English</option></select>
            </Field>
            <Field label="Output language" htmlFor="demo-outlang" hint="English here; Tamil sample in step 9.">
              <select id="demo-outlang" className={inputCls} value="English" onChange={() => {}} disabled={readOnly}><option>English</option></select>
            </Field>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Btn variant="primary" spotId="compile" disabled={readOnly || !state.text.trim()} onClick={act.compile}><Sparkles className="size-4" aria-hidden="true" />{state.compiled === null ? "Compile" : "Compile again"}</Btn>
            <Btn spotId="voice-sim" disabled={readOnly} onClick={act.voiceSim}><AudioLines className="size-4" aria-hidden="true" />Voice input simulation</Btn>
            {micSupported && <Btn disabled={readOnly || listening} onClick={() => setAsking(true)}><Mic className="size-4" aria-hidden="true" />Use the microphone</Btn>}
            {listening && <Btn onClick={() => rec?.stop()}>Stop listening</Btn>}
          </div>
          {asking && (
            <div role="alertdialog" aria-labelledby="mic-consent" className="mt-3 rounded-xl border border-[#e0cf9a] bg-[#fbf5df] p-3 text-[#5f4509] dark:border-[#8a7335] dark:bg-[#3b3318] dark:text-[#f0dfa6]">
              <p id="mic-consent" className="text-[14px] font-medium">Audio may leave this device.</p>
              <p className="mt-1 text-[13px] leading-5">The microphone option uses your browser&apos;s own speech recognition. Many browsers send the audio to a speech service to turn it into text. SCRIBE does not receive or keep it. Continue only if that is acceptable.</p>
              <div className="mt-2 flex gap-2"><Btn variant="primary" onClick={startMic}>Continue and listen</Btn><Btn onClick={() => setAsking(false)}>Cancel</Btn></div>
            </div>
          )}
          {micError && <Note tone="warn">{micError}</Note>}
          <p className="mt-3 text-[13px] leading-5 text-muted-foreground" aria-live="polite">
            {state.voice.note || (micSupported ? "No audio is used unless you press the microphone button and agree." : "This browser has no speech recognition. The voice button is a labelled simulation that types the fixed sample text.")}
          </p>
        </Panel>
        <div className="flex flex-col gap-4">
          <Panel kicker="Preview" title="What the compiler will read">
            <ol className="flex flex-col gap-2 text-[14px] leading-6" aria-label="Sentences found in your text">
              {sentences.length === 0 && <li className="text-muted-foreground">No text yet.</li>}
              {sentences.map((s) => <li key={s.index} className="rounded-lg border border-border bg-muted/50 px-3 py-2"><span className="mr-1.5 font-semibold">{s.index + 1}.</span>{s.text}</li>)}
            </ol>
            <p className="mt-3 text-[13px] text-muted-foreground">{sentences.length} sentence{sentences.length === 1 ? "" : "s"}. Nothing is sent anywhere.</p>
          </Panel>
          <RuleBasedTag />
          {state.compiled !== null && <Note tone={changed ? "warn" : "info"}>{changed ? "The text changed since the last compile. Press Compile again to read the new text." : "Compiled. Go to the next step to watch the six stages."}</Note>}
        </div>
      </div>
    </DemoStep>
  )
}

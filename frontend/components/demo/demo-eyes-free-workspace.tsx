"use client"

import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { Eye, EyeOff, Square, Volume2 } from "lucide-react"
import type { SpeechLevel } from "@/lib/scribe-core"
import { explanationLines, validationChecks, STATUS_WORDS } from "@/lib/demo/model"
import { LEVEL_WORDS, NAV, equationLatex, speakEquation } from "@/lib/demo/speech"
import { useCompiled, useDemo } from "@/components/demo/demo-provider"
import { DemoStep } from "@/components/demo/demo-step"
import { DemoDiagram } from "@/components/demo/demo-diagram"
import { GraphSvg } from "@/components/demo/demo-graph"
import { CommandBox } from "@/components/demo/demo-object-editor"
import { graphSeries } from "@/lib/demo/model"
import { Btn, Equation, Note, Panel, spot } from "@/components/demo/demo-primitives"

const LEVELS: SpeechLevel[] = ["brief", "detailed", "structural"]
const RATES = [0.75, 1, 1.25, 1.5, 2]

/** Reads text aloud with the browser's speechSynthesis, only when asked. Returns false when the browser has none. */
export function speakNow(text: string, rate: number): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return false
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.rate = rate
  u.lang = "en-GB"
  window.speechSynthesis.speak(u)
  return true
}
export const stopSpeaking = () => { if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel() }

export function DemoEyesFreeWorkspace() {
  const x = useCompiled()
  const { state, act, readOnly, presenting } = useDemo()
  const eyes = state.eyes
  const [speechOk, setSpeechOk] = useState(false)
  const listRef = useRef<HTMLUListElement>(null)
  const cmdWrap = useRef<HTMLDivElement>(null)
  useEffect(() => { setSpeechOk(typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") }, [])
  const last = eyes.log.at(-1) ?? ""
  const spoken = useRef(eyes.log.length)
  // speak what is new, only if the visitor switched "speak announcements" on; never on load
  useEffect(() => {
    if (presenting || !eyes.speakAloud || eyes.log.length <= spoken.current) { spoken.current = eyes.log.length; return }
    spoken.current = eyes.log.length
    speakNow(last, eyes.rate)
  }, [eyes.log.length, eyes.speakAloud, eyes.rate, last, readOnly])
  useEffect(() => () => stopSpeaking(), [])

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (readOnly || e.ctrlKey || e.metaKey || e.altKey) return
    const t = e.target as HTMLElement
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)
    if (typing) return
    const inList = t === listRef.current
    const key = e.key
    const handled = () => e.preventDefault()
    if (inList && key === "ArrowDown") { handled(); act.eyesMove("next") }
    else if (inList && key === "ArrowUp") { handled(); act.eyesMove("prev") }
    else if (inList && key === "Home") { handled(); act.eyesMove("first") }
    else if (inList && key === "End") { handled(); act.eyesMove("last") }
    else if (inList && (key === "Enter" || key === " ")) { handled(); act.eyesRead("current") }
    else if (key === "1" || key === "2" || key === "3") { handled(); act.eyesLevel(LEVELS[Number(key) - 1]) }
    else if (key === "w" || key === "W") { handled(); act.eyesRead("where") }
    else if (key === "r" || key === "R") { handled(); act.eyesRead("review") }
    else if (key === "g" || key === "G") { handled(); act.eyesRead("graph") }
    else if (key === "e" || key === "E") { handled(); act.eyesRead("equation") }
    else if (key === "c" || key === "C") { handled(); act.eyesCurtain(!eyes.curtain) }
    else if (key === "s" || key === "S") { handled(); stopSpeaking() }
    else if (key === "/") { handled(); cmdWrap.current?.querySelector("input")?.focus() }
  }

  const cur = NAV[eyes.cursor]
  const series = x ? graphSeries(x.doc.eq, x.doc.graph) : null
  return (
    <DemoStep index={9} requires="compiled" lead="Everything here works without seeing the screen: move with the keyboard, hear or read what each object is, and edit by typing a command.">
      {x && (
        <div className="flex flex-col gap-4" onKeyDown={onKey}>
          <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Eyes-free controls">
            <Btn spotId="curtain" aria-pressed={eyes.curtain} disabled={readOnly} onClick={() => act.eyesCurtain(!eyes.curtain)}>{eyes.curtain ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}Screen curtain: {eyes.curtain ? "on" : "off"}</Btn>
            <div role="radiogroup" aria-label="Speech level" className="flex gap-1.5">
              {LEVELS.map((l, i) => <Btn key={l} role="radio" aria-checked={eyes.level === l} variant={eyes.level === l ? "primary" : "secondary"} disabled={readOnly} onClick={() => act.eyesLevel(l)}>{i + 1} {LEVEL_WORDS[l]}</Btn>)}
            </div>
            <label className="flex items-center gap-2 text-[13px]">Rate
              <select value={eyes.rate} disabled={readOnly} onChange={(e) => act.eyesRate(Number(e.target.value))} className="min-h-11 rounded-xl border border-input bg-card px-2 text-[14px]">{RATES.map((r) => <option key={r} value={r}>{r}×</option>)}</select>
            </label>
            <Btn disabled={readOnly || !speechOk || !last} onClick={() => speakNow(last, eyes.rate)}><Volume2 className="size-4" aria-hidden="true" />Read aloud</Btn>
            <Btn disabled={readOnly || !speechOk} onClick={stopSpeaking}><Square className="size-4" aria-hidden="true" />Stop</Btn>
            <label className="flex min-h-11 items-center gap-2 text-[13px]"><input type="checkbox" className="size-5" checked={eyes.speakAloud} disabled={readOnly || !speechOk} onChange={(e) => act.eyesSpeakAloud(e.target.checked)} />Speak announcements as I move</label>
          </div>
          <p className="text-[13px] leading-5 text-muted-foreground">{speechOk ? "Speech uses this browser's own voices and starts only when you ask. The same words are always shown below." : "This browser has no speech synthesis, so the speech is shown as text only. Nothing else changes."}</p>

          <div className="grid gap-4 @4xl:grid-cols-[.7fr_1.3fr] @7xl:grid-cols-[.8fr_1.1fr_1fr] @7xl:items-start">
            <Panel kicker="Objects" title="Move with the arrow keys">
              <ul ref={listRef} role="listbox" tabIndex={0} {...spot("eyes-nav")} aria-label="Objects in the document. Arrow keys move, Enter reads." aria-activedescendant={`eyes-opt-${cur.id}`} className="flex flex-col gap-1.5 rounded-xl outline-offset-4">
                {NAV.map((n, i) => (
                  <li key={n.id} id={`eyes-opt-${n.id}`} role="option" aria-selected={i === eyes.cursor} onClick={() => !readOnly && act.eyesMove(i)} className={`flex min-h-11 items-center rounded-xl border px-3 text-[14px] ${i === eyes.cursor ? "border-[#4458d6] bg-accent font-semibold text-accent-foreground" : "border-border bg-card"}`}>
                    <span className="mr-2 text-muted-foreground">{i + 1}.</span>{n.label}{i === eyes.cursor && <span className="ml-auto text-[12px]">current</span>}
                  </li>
                ))}
              </ul>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px] leading-5">
                <dt className="font-semibold">Up, Down, Home, End</dt><dd>move between objects</dd>
                <dt className="font-semibold">Enter</dt><dd>read the current object</dd>
                <dt className="font-semibold">1, 2, 3</dt><dd>speech level</dd>
                <dt className="font-semibold">W, R, G, E</dt><dd>where am I, review, graph, equation</dd>
                <dt className="font-semibold">C, S, /</dt><dd>curtain, stop speech, command box</dd>
              </dl>
            </Panel>
            <Panel kicker="Announcements" title="What was said, as text">
              <div role="log" aria-live="polite" aria-label="Announcements" className="flex min-h-[8.5rem] flex-col gap-1.5 text-[14px] leading-6">
                {eyes.log.length === 0 && <p className="text-muted-foreground">Nothing announced yet. Focus the object list and press the Down arrow.</p>}
                {eyes.log.slice(-4).map((l, i, arr) => <p key={`${eyes.log.length - arr.length + i}`} className={i === arr.length - 1 ? "rounded-lg border border-border bg-muted/50 px-3 py-1.5 font-medium" : "px-3 text-foreground/75 [.demo-stage_&]:line-clamp-1"}>{l}</p>)}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Btn disabled={readOnly} onClick={() => act.eyesRead("where")}>Where am I</Btn>
                <Btn disabled={readOnly} onClick={() => act.eyesRead("review")}>Review</Btn>
                <Btn disabled={readOnly} onClick={() => act.eyesRead("graph")}>Describe the graph</Btn>
              </div>
            </Panel>
            <div className="flex flex-col gap-4 @4xl:col-span-2 @7xl:col-span-1">
          <Panel kicker="Visual pane" title={eyes.curtain ? "Hidden by the screen curtain" : `Showing: ${cur.label}`}>
            {eyes.curtain ? (
              <div role="status" className="grid min-h-[150px] place-items-center rounded-xl bg-[#0b0c10] p-6 text-center text-[15px] leading-7 text-white">Screen curtain on. The visuals are not drawn. The objects, the transcript and the commands above still work in full.</div>
            ) : (
              <div className="min-h-[150px]">
                {cur.id === "explanation" && <ul className="flex flex-col gap-1.5 text-[14px]">{explanationLines(x.c, x.doc).map((l) => <li key={l.id}>{l.text}</li>)}</ul>}
                {cur.id === "equation" && (x.doc.eq ? <Equation latex={equationLatex(x.doc.eq)} /> : <Note tone="warn">No equation.</Note>)}
                {cur.id === "graph" && (series ? <div className="max-w-[400px]"><GraphSvg points={series} changing={x.doc.graph.massModel === "changing"} label="Graph of acceleration against force" /></div> : <Note tone="warn">No graph.</Note>)}
                {cur.id === "diagram" && <div className="max-w-[400px]"><DemoDiagram showText={false} /></div>}
                {cur.id === "concepts" && <ul className="flex flex-wrap gap-2">{x.c.concepts.map((k) => <li key={k.id} className="rounded-full border border-border bg-card px-3 py-1.5 text-[14px]">{k.name}</li>)}</ul>}
                {cur.id === "validation" && <ul className="flex flex-col gap-1 text-[14px]">{validationChecks(x.c, x.doc).map((k) => <li key={k.id}><strong>{STATUS_WORDS[k.status]}:</strong> {k.title}</li>)}</ul>}
              </div>
            )}
          </Panel>
              <Panel kicker="Equation by command" title="Select and edit by typing">
                <div ref={cmdWrap}><CommandBox source="eyes" /></div>
                <p className="demo-optional mt-2 text-[12px] text-muted-foreground">Try &ldquo;select the equation&rdquo;, &ldquo;read the equation&rdquo;, the example command, or &ldquo;undo&rdquo;. Unknown commands are refused in words.</p>
              </Panel>
              {x.doc.eq && <Note>Equation spoken at the current level ({LEVEL_WORDS[eyes.level].toLowerCase()}): {speakEquation(x.doc.eq, eyes.level)}</Note>}
            </div>
          </div>
        </div>
      )}
    </DemoStep>
  )
}

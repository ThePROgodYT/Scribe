"use client"

import { useEffect, useId, useRef, useState } from "react"
import { Mic, Square } from "lucide-react"
import { ConfirmDialog } from "@/components/scribe/confirm-dialog"
import { canListen, listen, type Listening } from "@/lib/speech/browser"

/** What the person is told before the browser listens. The sentence after it says what happens to the text. */
export const MIC_NOTICE_BASE = "Your browser will listen through the microphone. Depending on the browser, the audio may be sent to its speech service, outside SCRIBE and away from this device. SCRIBE only receives the text, which is put in the box for you to check."

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"

/**
 * The browser's own microphone, optional and only after a click and a notice. What it hears goes into the box through `onText`; nothing is sent
 * anywhere and nothing is saved by this control (the page's own button does that). Where the browser has no speech recognition it says so.
 * `what` names the box ("your words"), `closing` says when the text leaves the page ("Nothing is saved until you press Create document.").
 */
export function Dictation({ lang, what, closing, onText, disabled = false }: { lang: string; what: string; closing: string; onText: (text: string) => void; disabled?: boolean }) {
  const id = useId()
  const [support, setSupport] = useState<boolean | null>(null) // known only in the browser: the server renders nothing, so nothing mismatches
  const [state, setState] = useState<"idle" | "asking" | "listening">("idle")
  const [note, setNote] = useState("")
  const active = useRef<Listening | null>(null)
  const push = useRef(onText)
  push.current = onText
  useEffect(() => { setSupport(canListen()); return () => active.current?.stop() }, [])

  const start = () => {
    setState("listening")
    setNote("")
    const l = listen(lang, (t) => push.current(t), (error) => {
      active.current = null
      setState("idle")
      setNote(error && error !== "no-speech" && error !== "aborted" ? `The browser could not listen: it was not allowed or it is not available. You can type ${what}.` : error === "no-speech" ? `Nothing was heard. You can try again or type ${what}.` : "Listening stopped. Check the words in the box.")
    })
    if (!l) { setState("idle"); setNote(`The browser could not start listening. You can type ${what}.`) }
    else active.current = l
  }

  if (support === null) return null
  if (!support) return <p data-no-microphone className="text-[11px] text-muted-foreground">This browser has no speech recognition, so you type {what}.</p>
  return (
    <div>
      {state === "listening"
        ? <button type="button" onClick={() => active.current?.stop()} aria-label={`Stop listening for ${what}`} className={BTN}><Square className="size-3.5" aria-hidden="true" />Stop listening</button>
        : <button type="button" disabled={disabled} onClick={() => setState("asking")} aria-label={`Dictate ${what} with the microphone`} className={BTN}><Mic className="size-3.5" aria-hidden="true" />Use the microphone</button>}
      {state === "listening" && <p role="status" id={`${id}-s`} className="mt-1 text-xs">Listening through your browser. What it hears is put in the box. {closing}</p>}
      {note && <p role="status" className="mt-1 text-xs text-muted-foreground">{note}</p>}
      <ConfirmDialog portal open={state === "asking"} title="Use the microphone?" confirmLabel="Start listening" onCancel={() => setState("idle")} onConfirm={start}>
        <p>{MIC_NOTICE_BASE} {closing}</p>
      </ConfirmDialog>
    </div>
  )
}

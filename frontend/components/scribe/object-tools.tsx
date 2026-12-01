"use client"

import { useEffect, useId, useRef, useState } from "react"
import { Mic, Square, Undo2, Volume2 } from "lucide-react"
import { ConfirmDialog } from "@/components/scribe/confirm-dialog"
import { useAccount } from "@/components/scribe/account-provider"
import { useSession } from "@/components/scribe/session-provider"
import { SPEECH_LEVELS, type ObjectProvenance, type Speech, type SpeechLevel } from "@/lib/api/compiler"
import type { ApiObject, DocumentFull } from "@/lib/api/documents"
import type { ApiError } from "@/lib/api/errors"
import { classWords, givenWord, kindWord, makerWords, speechFrom } from "@/lib/compiler/words"
import { focusObject } from "@/lib/documents/focus"
import { countChars, languageName } from "@/lib/documents/labels"
import { errorWords, isAborted } from "@/lib/documents/messages"
import { objectLabel } from "@/lib/documents/objects"
import type { WriteResult } from "@/lib/documents/use-document"
import { useStoredState } from "@/lib/documents/use-stored-state"
import { canListen, canSpeak, listen, recognitionLang, speak, stopSpeaking, type Listening } from "@/lib/speech/browser"
import { VerdictBadge } from "@/components/scribe/verdict"

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
const FIELD = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-1"
const MAX_COMMAND = 1000

/** A word of the student's with the exact part that was used marked. Offsets count UTF-16 code units, like JavaScript's slice. White space is kept. */
export function MarkedWords({ text, span, fallback }: { text: string; span: [number, number]; fallback: string }) {
  const [a, b] = span
  const ok = a >= 0 && b >= a && b <= text.length
  if (!ok) return <div className="break-words" style={{ whiteSpace: "pre-wrap" }}>{fallback}<span className="sr-only"> (the piece of words is not available here)</span></div>
  return (
    <div data-marked className="break-words text-sm leading-6" style={{ whiteSpace: "pre-wrap" }}>
      {text.slice(0, a)}
      <mark className="rounded-sm bg-[#fff2a8] px-0.5 font-medium text-black underline decoration-2 underline-offset-2 outline outline-1 outline-[#9a8100]"><span className="sr-only">[the part used starts: </span>{text.slice(a, b)}<span className="sr-only"> :the part used ends]</span></mark>
      {text.slice(b)}
    </div>
  )
}

/** Where an object came from: your words with the exact part marked, what kind of words, the class, who made it, and what it was derived from. */
export function ProvenanceView({ doc, object, objects }: { doc: DocumentFull; object: ApiObject; objects: ApiObject[] }) {
  const { api } = useSession()
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<ObjectProvenance | null>(null)
  const [failed, setFailed] = useState<ApiError | null>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const c = new AbortController()
    setFailed(null)
    api.compiler.provenance(doc.id, object.id, c.signal).then(setData, (e: unknown) => { if (!isAborted(e)) setFailed(e as ApiError) })
    return () => c.abort()
  }, [open, api, doc.id, doc.version, object.id])
  const byId = new Map(objects.map((o) => [o.id, o]))
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className={BTN}>{open ? "Hide where it came from" : "Where it came from"}</button>
      {open && (
        <div id={id} className="mt-2 rounded-lg border border-border/70 p-3 text-xs">
          {!data && !failed && <p role="status">Loading where it came from…</p>}
          {failed && <p role="alert" className="text-[#b84e4e]">This could not be loaded. {errorWords(failed)}</p>}
          {data && (
            <div>
              <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                <div><dt className="font-medium">Made by</dt><dd className="text-muted-foreground">{makerWords(data.actor)}</dd></div>
                <div><dt className="font-medium">Made or changed by hand</dt><dd className="text-muted-foreground">{data.made_by_hand ? "Yes: SCRIBE does not read it from your words. Compiling keeps your version." : "No: it comes from your words."}</dd></div>
                <div><dt className="font-medium">Class</dt><dd className="text-muted-foreground">{classWords(data.transform)}</dd></div>
                <div><dt className="font-medium">Derived from</dt><dd className="text-muted-foreground">{data.derived_from.length === 0 ? "Nothing else." : data.derived_from.map((d, i) => { const t = d.object_id ? byId.get(d.object_id) : undefined; return <span key={i} className="block">{t ? <button type="button" onClick={() => focusObject(t.id)} className="inline-flex min-h-11 items-center underline">{objectLabel(t)}</button> : "an object that is no longer there"}</span> })}</dd></div>
              </dl>
              <h5 className="mt-3 font-medium">Your words that were used</h5>
              {data.sources.length === 0 && <p className="mt-1 text-muted-foreground">No part of your words is linked to this object.</p>}
              <ul className="mt-1 flex flex-col gap-2">
                {data.sources.map((s, i) => {
                  const w = doc.words.find((x) => x.seq === s.seq)
                  return (
                    <li key={i} className="rounded-lg border border-border p-2">
                      <p className="text-[11px] text-muted-foreground">Piece {s.seq} · {kindWord(s.kind)} · {givenWord(s.given)} · {languageName(s.language)} · characters {s.span[0]} to {s.span[1]}</p>
                      <div className="mt-1"><MarkedWords text={w?.text ?? ""} span={w ? s.span : [0, -1]} fallback={s.text} /></div>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** Reads an object at one of three levels. The text always shows; speech starts only on a click and can be stopped. */
export function SpeechView({ doc, object }: { doc: DocumentFull; object: ApiObject }) {
  const { api } = useSession()
  const account = useAccount()
  const rate = account.preferences?.speech_rate ?? 1
  const [level, setLevel] = useState<SpeechLevel | null>(null)
  const [got, setGot] = useState<Speech | null>(null)
  const [problem, setProblem] = useState("")
  const [loading, setLoading] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const gen = useRef(0)
  useEffect(() => () => stopSpeaking(), [])
  useEffect(() => { setGot(null); setLevel(null); setProblem("") }, [doc.version, object.id])
  const read = async (l: SpeechLevel) => {
    const mine = ++gen.current
    setLevel(l)
    setLoading(true)
    setProblem("")
    try {
      const s = await api.compiler.speech(doc.id, object.id, l)
      if (gen.current !== mine) return
      setGot(s)
      setSpeaking(speak(s.text, rate))
    } catch (e) {
      if (!isAborted(e) && gen.current === mine) { setGot(null); setProblem(`This could not be read. ${errorWords(e)}`) }
    } finally {
      if (gen.current === mine) setLoading(false)
    }
  }
  const label = objectLabel(object)
  const names: Record<SpeechLevel, string> = { brief: "Read brief", detailed: "Read detailed", structural: "Read structure" }
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Read ${label} aloud`}>
        {SPEECH_LEVELS.map((l) => <button key={l} type="button" onClick={() => void read(l)} aria-label={`${names[l]} of ${label}`} aria-pressed={level === l} className={BTN}><Volume2 className="size-3.5" aria-hidden="true" />{names[l]}</button>)}
        <button type="button" onClick={() => { stopSpeaking(); setSpeaking(false) }} disabled={!speaking} aria-label={`Stop reading ${label}`} className={BTN}><Square className="size-3.5" aria-hidden="true" />Stop</button>
      </div>
      {!canSpeak() && <p className="mt-1 text-[11px] text-muted-foreground">This browser cannot read aloud. The text is shown below.</p>}
      {canSpeak() && <p className="mt-1 text-[11px] text-muted-foreground">Reading starts only when you press a button. Speed: {rate}× (from your settings).</p>}
      {loading && <p role="status" className="mt-2 text-xs text-muted-foreground">Getting the text…</p>}
      {problem && <p role="alert" className="mt-2 text-xs text-[#b84e4e]">{problem}</p>}
      {got && (
        <div className="mt-2 rounded-lg border border-border/70 p-3 text-xs" role="region" aria-label={`Spoken text, ${got.level}, of ${label}`}>
          <p className="text-[11px] text-muted-foreground">{got.level === "brief" ? "Brief" : got.level === "detailed" ? "Detailed" : "Structure"} · {speechFrom(got.from)} · Verdict: <VerdictBadge small object={{ validation: { state: got.validation.state, verdict: got.validation.verdict, checks: [] }, provenance: object.provenance }} /></p>
          <p data-spoken className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{got.text}</p>
        </div>
      )}
    </div>
  )
}

const MIC_NOTICE = "Your browser will listen through the microphone. Depending on the browser, the audio may be sent to its speech service, outside SCRIBE and away from this device. SCRIBE only receives the text, which is put in the box for you to check. Nothing is sent to SCRIBE until you press Send command."

/**
 * Speak-to-Edit for one object: a command in words, typed (or put in the box by the browser's own recognition, if the person asks for it).
 * A refused command stays in the box with the reason. A command that needs confirmation asks first and repeats with a new key.
 */
export function CommandBox({ doc, object, disabled, onSend, onUndo, canUndo }: {
  doc: DocumentFull
  object: ApiObject
  disabled: boolean
  onSend: (text: string, confirm: boolean) => Promise<WriteResult>
  onUndo: () => void
  canUndo: boolean
}) {
  const text = useStoredState<string>(`doc:${doc.id}:cmd:${object.id}`, "")
  const [refusal, setRefusal] = useState("")
  const [confirm, setConfirm] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [done, setDone] = useState(false)
  const [mic, setMic] = useState<"idle" | "asking" | "listening">("idle")
  const [micNote, setMicNote] = useState("")
  const listening = useRef<Listening | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const id = useId()
  const label = objectLabel(object)
  useEffect(() => () => listening.current?.stop(), [])

  const chars = countChars(text.value)
  const send = async (confirmed: boolean) => {
    if (sending) return
    const said = text.value
    if (said.trim() === "" || chars > MAX_COMMAND) return
    setSending(true)
    setRefusal("")
    setDone(false)
    const r = await onSend(said, confirmed)
    setSending(false)
    if (r.ok) { text.reset(); setConfirm(null); setDone(true); box.current?.focus(); return }
    if (r.error?.kind === "confirmation_needed") { setConfirm(r.error.say ?? "Do you want SCRIBE to go ahead?"); return }
    setConfirm(null)
    if (r.conflict) return // the page says what changed; the command stays in the box
    if (r.error) setRefusal(errorWords(r.error))
  }
  const startListening = () => {
    setMic("listening")
    setMicNote("")
    const l = listen(recognitionLang(doc.language), (t) => text.setValue((old) => (old.trim() ? `${old.replace(/\s+$/, "")} ${t}` : t)), (error) => {
      listening.current = null
      setMic("idle")
      setMicNote(error && error !== "no-speech" && error !== "aborted" ? "The browser could not listen: it was not allowed or it is not available. You can type the command." : error === "no-speech" ? "Nothing was heard. You can try again or type the command." : "Listening stopped. Check the words in the box, then press Send command.")
    })
    if (!l) { setMic("idle"); setMicNote("The browser could not start listening. You can type the command.") }
    else listening.current = l
  }

  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); void send(false) }}>
        <label htmlFor={`${id}-c`} className="text-xs font-medium">Type a command <span className="font-normal text-muted-foreground">for {label}, for example “change it to …”</span></label>
        <textarea ref={box} id={`${id}-c`} aria-label={`Type a command for ${label}`} value={text.value} rows={2} disabled={disabled} onChange={(e) => { text.setValue(e.target.value); setRefusal(""); setDone(false) }} aria-describedby={`${id}-n`} aria-invalid={refusal ? true : undefined} className={`${FIELD} mt-1`} />
        <p id={`${id}-n`} className={`mt-1 text-[11px] ${chars > MAX_COMMAND ? "text-[#b84e4e]" : "text-muted-foreground"}`}>{chars} of {MAX_COMMAND} characters. A command changes this object and what is made from it, and nothing else. It is typed text: SCRIBE does not listen unless you press the microphone button.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="submit" disabled={disabled || sending || text.value.trim() === "" || chars > MAX_COMMAND} aria-label={`Send command to ${label}`} className="inline-flex min-h-11 items-center rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50">{sending ? "Sending…" : "Send command"}</button>
          {canListen() && (mic === "listening"
            ? <button type="button" onClick={() => listening.current?.stop()} aria-label={`Stop listening for ${label}`} className={BTN}><Square className="size-3.5" aria-hidden="true" />Stop listening</button>
            : <button type="button" disabled={disabled || sending} onClick={() => setMic("asking")} aria-label={`Dictate a command for ${label} with the microphone`} className={BTN}><Mic className="size-3.5" aria-hidden="true" />Use the microphone</button>)}
          {done && canUndo && <button type="button" onClick={onUndo} className={BTN}><Undo2 className="size-3.5" aria-hidden="true" />Undo this change</button>}
        </div>
        {mic === "listening" && <p role="status" className="mt-1 text-xs">Listening through your browser. What it hears is put in the box. Nothing is sent to SCRIBE until you press Send command.</p>}
        {micNote && <p role="status" className="mt-1 text-xs text-muted-foreground">{micNote}</p>}
        {!canListen() && <p className="mt-1 text-[11px] text-muted-foreground">This browser has no speech recognition, so commands are typed.</p>}
        {refusal && <p role="alert" className="mt-2 rounded-lg border border-[#e3b4b4] bg-[#fbf1f1] p-2 text-xs text-[#8a2f2f] dark:bg-[#3a2323] dark:text-[#f0b9b9]"><span className="font-medium">Not done. </span>{refusal} <span>Your command is still in the box.</span></p>}
        {done && <p role="status" className="mt-2 text-xs">Done. What changed is listed above and marked on the objects.</p>}
      </form>
      <ConfirmDialog portal open={confirm !== null} title="Please confirm" confirmLabel="Yes, do it" cancelLabel="No, leave it" busy={sending} onCancel={() => setConfirm(null)} onConfirm={() => void send(true)}>
        <p>{confirm}</p>
        <p className="mt-2">Your command: “{text.value.slice(0, 300)}”</p>
      </ConfirmDialog>
      <ConfirmDialog portal open={mic === "asking"} title="Use the microphone?" confirmLabel="Start listening" onCancel={() => setMic("idle")} onConfirm={startListening}>
        <p>{MIC_NOTICE}</p>
      </ConfirmDialog>
    </div>
  )
}

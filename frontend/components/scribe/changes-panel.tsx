"use client"

import { useState } from "react"
import { BadgeAlert, Bot, Check, Clock, Hourglass, Sparkles, X } from "lucide-react"
import { ConfirmDialog } from "@/components/scribe/confirm-dialog"
import { MathView } from "@/components/scribe/object-view"
import type { Compilation, CompilerStatus, DecisionKind, Transformation } from "@/lib/api/compiler"
import type { ApiObject, DocumentFull } from "@/lib/api/documents"
import { DECISION_WORDS, WHAT_WORDS, classShort, classWords, statusWord } from "@/lib/compiler/words"
import { diffWords } from "@/lib/compiler/diff"
import { errorWords } from "@/lib/documents/messages"
import { objectLabel, readPayload } from "@/lib/documents/objects"
import type { ActResult } from "@/lib/documents/use-compiler"

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"

/** Before and after, with the difference: removed words are struck through and marked, added words are underlined and marked. Never colour alone. */
export function Difference({ before, after }: { before: string; after: string }) {
  const pieces = diffWords(before, after)
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div><p className="text-[11px] font-medium">Before</p><p data-before className="mt-0.5 whitespace-pre-wrap break-words rounded-lg bg-muted/40 p-2 text-xs">{before || "(nothing)"}</p></div>
      <div><p className="text-[11px] font-medium">After</p><p data-after className="mt-0.5 whitespace-pre-wrap break-words rounded-lg bg-muted/40 p-2 text-xs">{after || "(nothing)"}</p></div>
      <div className="sm:col-span-2">
        <p className="text-[11px] font-medium">What is different</p>
        {pieces === null ? <p className="mt-0.5 text-xs text-muted-foreground">The two texts are too long to compare here. Read them above.</p> : (
          <p data-difference className="mt-0.5 whitespace-pre-wrap break-words rounded-lg border border-border p-2 text-xs leading-5">
            {pieces.map((p, i) => p.kind === "same" ? <span key={i}>{p.text}</span>
              : p.kind === "removed" ? <del key={i} className="decoration-2"><span className="sr-only">[removed: </span>{p.text}<span className="sr-only">]</span></del>
              : <ins key={i} className="font-medium underline decoration-2"><span className="sr-only">[added: </span>{p.text}<span className="sr-only">]</span></ins>)}
            {pieces.every((p) => p.kind === "same") && <span className="text-muted-foreground"> (no difference in the words)</span>}
          </p>
        )}
        <p className="mt-1 text-[11px] text-muted-foreground">Removed words are struck through and marked “removed”; added words are underlined and marked “added”.</p>
      </div>
    </div>
  )
}

const ICON: Record<string, typeof Check> = { held: Hourglass, applied: Check, accepted: Check, rejected: X, stale: Clock }

function Proposal({ t, objects, busy, inBin, onDecide }: { t: Transformation; objects: ApiObject[]; busy: boolean; inBin: boolean; onDecide: (tid: string, d: DecisionKind, reading?: number) => Promise<ActResult> }) {
  const [problem, setProblem] = useState("")
  const target = t.object_id ? objects.find((o) => o.id === t.object_id) : undefined
  const where = target ? objectLabel(target) : t.what === "cut" ? "the whole answer" : "an object"
  const name = `${WHAT_WORDS[t.what]?.toLowerCase() ?? "change"} for ${where}${t.name ? ` (${t.name})` : ""}`
  const Icon = ICON[t.status] ?? Clock
  const ai = t.what === "reading"
  const decide = async (d: DecisionKind, reading?: number) => {
    setProblem("")
    const r = await onDecide(t.id, d, reading)
    if (!r.ok && !r.conflict && r.error) setProblem(errorWords(r.error))
  }
  return (
    <li data-transformation={t.id} data-status={t.status} className="rounded-xl border border-border bg-card p-3">
      <p className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 font-medium"><Icon className="size-3.5" aria-hidden="true" />{statusWord(t.status)}</span>
        <span className="font-medium">{WHAT_WORDS[t.what]}</span>
        <span className="text-muted-foreground">{where}{t.name ? ` (the engine calls it: ${t.name})` : ""}</span>
      </p>
      <p className="mt-1 text-[11px] text-muted-foreground">
        {classWords(t.class)}.
        {ai ? <> <span className="inline-flex items-center gap-1 font-medium text-foreground"><Bot className="size-3" aria-hidden="true" />Suggested by an AI{t.by ? ` (${t.by})` : ""}. Nothing has checked it, and it is never Verified.</span></>
          : t.by ? <> <span className="inline-flex items-center gap-1 font-medium text-foreground"><Sparkles className="size-3" aria-hidden="true" />By: {t.by}</span> (simulated: fixed rules, no AI model).</> : null}
      </p>
      {ai ? (
        <div className="mt-2">
          {t.before && <p className="text-xs"><span className="font-medium">Your words: </span><span className="break-words">{t.before}</span></p>}
          {t.readings.length > 0 && (
            <ol className="mt-2 grid gap-2 sm:grid-cols-2">{t.readings.map((r) => (
              <li key={r.number} className="rounded-lg border border-border p-2">
                <p className="text-xs font-medium">AI reading {r.number}: {r.label}</p>
                {r.latex && <MathView latex={r.latex} />}
                {r.speech && <p className="mt-1 break-words text-xs text-muted-foreground"><span className="font-medium text-foreground">Spoken: </span>{r.speech}</p>}
                {t.decisions.includes("accept") && <button type="button" disabled={busy || inBin} onClick={() => void decide("accept", r.number)} aria-label={`Accept AI reading ${r.number} for ${where}`} className={`${BTN} mt-2`}>Accept reading {r.number}</button>}
              </li>))}</ol>
          )}
          {t.picked !== null && <p className="mt-1 text-xs">You picked reading {t.picked}. It is part of the document now, marked as an AI's and not checked.</p>}
        </div>
      ) : (
        <div className="mt-2"><Difference before={t.before ?? ""} after={t.after ?? ""} /></div>
      )}
      {t.reasons.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-muted-foreground">{t.reasons.map((r, i) => <li key={i} className="break-words">{r}</li>)}</ul>}
      {t.status === "stale" && <p className="mt-2 text-xs"><span className="font-medium">Out of date: </span>this was proposed for earlier words or wording, so it cannot be decided any more. Nothing was changed by it.</p>}
      {t.decisions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={`Decide on ${name}`}>
          {t.decisions.filter((d) => !(ai && d === "accept")).map((d) => <button key={d} type="button" disabled={busy || inBin} onClick={() => void decide(d)} aria-label={`${DECISION_WORDS[d]} ${name}`} className={d === "accept" ? PRIMARY : BTN}>{DECISION_WORDS[d]}</button>)}
        </div>
      )}
      {problem && <p role="alert" className="mt-2 text-xs text-[#b84e4e]">{problem}</p>}
    </li>
  )
}

export function ChangesPanel({ doc, comp, transformations, busy, inBin, onLock, onPolish, onDecide }: {
  doc: DocumentFull
  comp: Compilation | null
  transformations: Transformation[]
  busy: boolean
  inBin: boolean
  onLock: (on: boolean) => Promise<ActResult>
  onPolish: () => Promise<ActResult>
  onDecide: (tid: string, d: DecisionKind, reading?: number) => Promise<ActResult>
}) {
  const [problem, setProblem] = useState("")
  const humanities = doc.subject === "humanities"
  const lock = comp?.semantic_lock ?? true
  const proposals = transformations.filter((t) => t.what !== "object").sort((a, b) => Number(b.status === "held") - Number(a.status === "held"))
  const made = transformations.filter((t) => t.what === "object")
  const held = proposals.filter((t) => t.status === "held").length
  const objects = doc.objects
  const run = async (f: () => Promise<ActResult>) => { setProblem(""); const r = await f(); if (!r.ok && !r.conflict && r.error) setProblem(errorWords(r.error)) }
  if (!comp?.compiled && transformations.length === 0) return null
  return (
    <section aria-labelledby="changes-title" className="mt-9" data-changes>
      <h3 id="changes-title" className="text-[17px] font-semibold tracking-[-.02em]">Wording and changes</h3>
      <p className="mt-1 text-xs text-muted-foreground">Nothing that changes the meaning of your words is applied without your decision. Every change shows what it was, what it would be, and who made it.</p>

      <div className="mt-3 flex items-start justify-between gap-4 rounded-xl border border-border bg-card p-3">
        <div><p id="lock-label" className="text-sm font-medium">Semantic Lock</p>
          <p id="lock-desc" className="mt-1 text-xs text-muted-foreground">{lock ? "On: every wording change, even one that keeps the meaning, waits until you accept it." : "Off: edits from a closed list that keep the meaning are applied (and can be undone). Changes of meaning still wait for you."} The lock of the moment your words were given counts. New documents start with the default in your settings.</p></div>
        <button type="button" role="switch" aria-checked={lock} aria-labelledby="lock-label" aria-describedby="lock-desc" disabled={busy || inBin} onClick={() => void run(() => onLock(!lock))} className="inline-flex min-h-11 min-w-16 shrink-0 items-center justify-center rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50">{lock ? "On" : "Off"}</button>
      </div>

      {humanities && (
        <div className="mt-3 rounded-xl border border-border bg-card p-3">
          <p className="text-sm font-medium">Polish your writing (simulated)</p>
          <p className="mt-1 text-xs text-muted-foreground">This is simulated: fixed rules, no AI model. One rule is unsafe on purpose, to show that unsafe changes are held for you. SCRIBE does not check facts.</p>
          <button type="button" disabled={busy || inBin || !comp?.compiled} onClick={() => void run(onPolish)} className={`${PRIMARY} mt-2`}>Polish my answer (simulated)</button>
          {!comp?.compiled && <p className="mt-1 text-[11px] text-muted-foreground">Compile your words first.</p>}
        </div>
      )}
      {problem && <p role="alert" className="mt-2 text-xs text-[#b84e4e]">{problem}</p>}

      <h4 className="mt-4 flex items-center gap-2 text-sm font-semibold"><BadgeAlert className="size-4" aria-hidden="true" />Changes and suggestions ({proposals.length}{held ? `, ${held} waiting for you` : ""})</h4>
      {proposals.length === 0 && <p className="mt-1 text-xs text-muted-foreground">There are none. {humanities ? "Polishing or asking for cuts creates them." : ""}</p>}
      <ol className="mt-2 flex flex-col gap-3">{proposals.map((t) => <Proposal key={t.id} t={t} objects={objects} busy={busy} inBin={inBin} onDecide={onDecide} />)}</ol>

      {made.length > 0 && (
        <details className="mt-4 rounded-xl border border-border bg-card p-3">
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">How each object was made ({made.length})</summary>
          <ul className="mt-2 flex flex-col gap-2 text-xs">
            {made.map((t) => {
              const o = objects.find((x) => x.id === t.object_id)
              return <li key={t.id} className="rounded-lg border border-border/70 p-2"><p><span className="font-medium">{o ? objectLabel(o) : "An object"}</span>: {classShort(t.class)}. {t.actor === "ai_proposal" ? "Suggested by an AI." : t.actor === "student" ? "Yours." : "Made by SCRIBE from your words."}</p>
                {t.before && <p className="mt-0.5 break-words text-muted-foreground">From your words: “{t.before.slice(0, 200)}”</p>}</li>
            })}
          </ul>
        </details>
      )}
    </section>
  )
}

/** Asks an AI to read the unread words of ONE object, only when the server says an AI exists and only after a yes that says what is sent. Never automatic. */
export function AiReadingBox({ doc, object, status, busy, held, onAsk }: { doc: DocumentFull; object: ApiObject; status: CompilerStatus | null; busy: boolean; held: boolean; onAsk: (objectId: string) => Promise<ActResult> }) {
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState("")
  const [sending, setSending] = useState(false)
  if (doc.subject !== "mathematics" || object.kind !== "paragraph" || object.validation.state !== "needs-review" || !status) return null
  const p = readPayload(object.kind, object.payload)
  const words = p?.kind === "paragraph" ? p.text : ""
  const label = objectLabel(object)
  if (!status.ai.available) {
    return <p data-ai-unavailable className="text-xs text-muted-foreground"><span className="font-medium text-foreground">An AI reading is not available. </span>{status.ai.reason === "no_api_key" ? "No AI is set up on this server." : "The server says no AI can be asked right now."} Your words stay as you gave them.</p>
  }
  if (held) return <p className="text-xs text-muted-foreground">An AI's readings of these words are waiting for your decision, under “Wording and changes”.</p>
  const send = async () => {
    setSending(true)
    setProblem("")
    const r = await onAsk(object.id)
    setSending(false)
    setAsking(false)
    if (!r.ok && !r.conflict && r.error) setProblem(errorWords(r.error))
  }
  return (
    <div>
      <button type="button" disabled={busy} onClick={() => setAsking(true)} aria-label={`Ask an AI to read the words of ${label}`} className={BTN}><Bot className="size-3.5" aria-hidden="true" />Ask an AI to read these words</button>
      <p className="mt-1 text-[11px] text-muted-foreground">SCRIBE could not read these words. You can ask an AI, one object at a time. Nothing is sent unless you say yes each time.</p>
      {problem && <p role="alert" className="mt-1 text-xs text-[#b84e4e]">{problem}</p>}
      <ConfirmDialog portal open={asking} title="Send these words to an AI?" confirmLabel="Send these words" cancelLabel="Do not send" busy={sending} onCancel={() => setAsking(false)} onConfirm={() => void send()}>
        <p>Only the words of this one object are sent, exactly as you wrote them, to an AI service that this server is set up to use. Nothing else from the document is sent, and the server does not keep them for anyone else.</p>
        <p className="mt-2 break-words" style={{ whiteSpace: "pre-wrap" }}>“{words.slice(0, 1000)}”</p>
        <p className="mt-2">What comes back is held for your decision. It is labelled as an AI's reading, SCRIBE does not check it, and it is never shown as Verified.</p>
      </ConfirmDialog>
    </div>
  )
}

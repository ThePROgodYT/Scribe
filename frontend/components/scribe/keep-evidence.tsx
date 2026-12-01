"use client"

import { useEffect, useId, useState } from "react"
import Link from "next/link"
import { Loader2 } from "lucide-react"
import { ConfirmDialog } from "@/components/scribe/confirm-dialog"
import { Problem } from "@/components/scribe/problem"
import { useSession } from "@/components/scribe/session-provider"
import { SUBJECTS } from "@/lib/api/documents"
import { ApiError } from "@/lib/api/errors"
import { intentFor, outcomeUnknown, settleIntent } from "@/lib/api/intent"
import type { Graph } from "@/lib/api/practice"
import { subjectName } from "@/lib/documents/labels"
import { isAborted } from "@/lib/documents/messages"

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
const FIELD = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-1"

/** What is kept: an object of a document, or an answer of an oral defence. The kind of evidence (encountered, explained, demonstrated) is set by the service from this source, never chosen here. */
export type KeepSource = { documentId: string; objectId?: string; sessionId?: string; answerId?: string }

/**
 * Keeping ONE thing in the knowledge graph, at the person's word: a button, then a dialog that says what is kept and under which concept. Nothing is kept
 * by itself, and nothing about the graph is asked of the server until the dialog is opened. If the graph is off, it says so and keeps nothing.
 */
export function KeepEvidence({ source, scope, subject, defaultLabel, buttonLabel, buttonName, confirmLabel, intro, onDone }: {
  source: KeepSource; scope: string; subject: string; defaultLabel: string; buttonLabel: string; buttonName: string; confirmLabel: string; intro: string; onDone: (message: string) => void
}) {
  const { api, session: auth } = useSession()
  const uid = useId()
  const [open, setOpen] = useState(false)
  const [graph, setGraph] = useState<Graph | null>(null)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [choice, setChoice] = useState("")
  const [label, setLabel] = useState(defaultLabel)
  const [chosenSubject, setChosenSubject] = useState(SUBJECTS.includes(subject as never) ? subject : "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const key = `${auth?.userId ?? "none"}:keep:${scope}`

  useEffect(() => {
    if (!open) return
    const c = new AbortController()
    setLoadError(null)
    api.knowledge.get(c.signal).then(setGraph, (e: unknown) => { if (!isAborted(e)) setLoadError(e instanceof ApiError ? e : null) })
    return () => c.abort()
  }, [open, api])

  const nodes = graph?.nodes ?? []
  const off = graph !== null && !graph.consent.granted
  const confirm = async () => {
    const existing = choice !== "" ? nodes.find((n) => n.id === choice) : undefined
    if (!existing && label.trim() === "") { setError(new ApiError("validation", 422, { fields: [{ field: "label", message: "a name for the concept" }] })); return }
    const body = {
      document_id: source.documentId, ...(source.objectId ? { object_id: source.objectId } : {}), ...(source.sessionId ? { session_id: source.sessionId, answer_id: source.answerId } : {}),
      ...(existing ? { node_id: existing.id } : { label: label.trim(), ...(chosenSubject ? { subject: chosenSubject } : {}) }),
    }
    const intent = intentFor(key, JSON.stringify(body))
    setBusy(true)
    setError(null)
    try {
      await api.knowledge.keep(body, intent.key)
      settleIntent(key)
      setOpen(false)
      onDone(`Kept in your knowledge graph, under “${existing ? existing.label : label.trim()}”. Nothing else was kept.`)
    } catch (e) {
      if (isAborted(e)) return
      const err = e instanceof ApiError ? e : new ApiError("protocol", null)
      if (!outcomeUnknown(err) && err.kind !== "rate_limited") settleIntent(key)
      setError(err)
    } finally { setBusy(false) }
  }

  return (
    <div className="mt-2">
      <button type="button" onClick={() => setOpen(true)} className={BTN} aria-label={buttonName}>{buttonLabel}</button>
      <ConfirmDialog portal open={open} title="Keep this in your knowledge graph?" confirmLabel={confirmLabel} busy={busy} confirmDisabled={graph === null || off || loadError !== null} onCancel={() => setOpen(false)} onConfirm={() => void confirm()}>
        <p>{intro}</p>
        {graph === null && !loadError && <p role="status" className="mt-2 flex items-center gap-2"><Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />Looking at your knowledge graph…</p>}
        {loadError && <Problem error={loadError} className="mt-2" />}
        {off && <p role="alert" className="mt-2">Your knowledge graph is off, so nothing can be kept. If you want to keep it, turn the graph on first.</p>}
        {off && <Link href="/app/knowledge" className="inline-flex min-h-11 items-center underline underline-offset-2">Turn it on first</Link>}
        {graph && !off && (
          <div className="mt-3 flex flex-col gap-2 text-foreground">
            <label htmlFor={`${uid}-node`} className="text-xs font-medium">Keep it under</label>
            <select id={`${uid}-node`} value={choice} onChange={(e) => setChoice(e.target.value)} className={`${FIELD} scribe-select min-h-11`}>
              <option value="">A new concept (or one with the name below)</option>
              {nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
            </select>
            {choice === "" && (
              <>
                <label htmlFor={`${uid}-label`} className="text-xs font-medium">Name of the concept</label>
                <input id={`${uid}-label`} value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} className={`${FIELD} min-h-11`} />
                <label htmlFor={`${uid}-subject`} className="text-xs font-medium">Subject (optional)</label>
                <select id={`${uid}-subject`} value={chosenSubject} onChange={(e) => setChosenSubject(e.target.value)} className={`${FIELD} scribe-select min-h-11`}>
                  <option value="">No subject</option>
                  {SUBJECTS.map((s) => <option key={s} value={s}>{subjectName(s)}</option>)}
                </select>
              </>
            )}
          </div>
        )}
        {error && <Problem error={error} className="mt-2" />}
      </ConfirmDialog>
    </div>
  )
}

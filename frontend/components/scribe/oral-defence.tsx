"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import Link from "next/link"
import { AudioLines, Loader2, Trash2 } from "lucide-react"
import { ConfirmDialog } from "@/components/scribe/confirm-dialog"
import { SessionView } from "@/components/scribe/defence-session"
import { MiniLabel } from "@/components/scribe/primitives"
import { Problem } from "@/components/scribe/problem"
import { useSession } from "@/components/scribe/session-provider"
import type { DocumentSummary } from "@/lib/api/documents"
import { ApiError } from "@/lib/api/errors"
import { intentFor, outcomeUnknown, settleIntent } from "@/lib/api/intent"
import type { DefenceListItem, DefenceSession, DefenceStatus } from "@/lib/api/practice"
import { subjectName } from "@/lib/documents/labels"
import { defenceWhy, engineReason, isAborted } from "@/lib/documents/messages"
import { timeWords } from "@/lib/documents/objects"

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
const FIELD = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-1"

type Load<T> = { phase: "loading" } | { phase: "ready"; value: T } | { phase: "error"; error: ApiError | null }

/**
 * Oral defence (M15A): practice only, experimental, and rule-based. The service asks questions about what SCRIBE read in one of the person's own compiled
 * documents, and compares an answer with the points of a rule. There is no score, no percentage and no pass or fail on this page, because there is none
 * in the contract. Nothing is kept in the knowledge graph unless the person chooses to keep one answer.
 */
export function OralDefence() {
  const { api, session: auth } = useSession()
  const uid = useId()
  const [status, setStatus] = useState<Load<DefenceStatus>>({ phase: "loading" })
  const [docs, setDocs] = useState<Load<DocumentSummary[]>>({ phase: "loading" })
  const [docId, setDocId] = useState("")
  const [sessions, setSessions] = useState<Load<DefenceListItem[]>>({ phase: "ready", value: [] })
  const [active, setActive] = useState<DefenceSession | null>(null)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<ApiError | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [openError, setOpenError] = useState<ApiError | null>(null)
  const [deleting, setDeleting] = useState<DefenceListItem | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<ApiError | null>(null)
  const [message, setMessage] = useState("")
  const [attempt, setAttempt] = useState(0)
  const listHeading = useRef<HTMLHeadingElement>(null)
  const sessionsFor = useRef(0)

  useEffect(() => {
    const c = new AbortController()
    setStatus({ phase: "loading" })
    setDocs({ phase: "loading" })
    api.defence.status(c.signal).then((value) => setStatus({ phase: "ready", value }), (e: unknown) => { if (!isAborted(e)) setStatus({ phase: "error", error: e instanceof ApiError ? e : null }) })
    api.documents.list({ limit: 100, sort: "updated" }, c.signal).then((page) => setDocs({ phase: "ready", value: page.items }), (e: unknown) => { if (!isAborted(e)) setDocs({ phase: "error", error: e instanceof ApiError ? e : null }) })
    return () => c.abort()
  }, [api, attempt])

  const refreshSessions = useCallback(async (id: string) => {
    const mine = ++sessionsFor.current
    if (!id) { setSessions({ phase: "ready", value: [] }); return }
    setSessions({ phase: "loading" })
    try {
      const value = await api.defence.list(id)
      if (sessionsFor.current === mine) setSessions({ phase: "ready", value })
    } catch (e) {
      if (sessionsFor.current === mine && !isAborted(e)) setSessions({ phase: "error", error: e instanceof ApiError ? e : null })
    }
  }, [api])
  useEffect(() => { void refreshSessions(docId) }, [docId, refreshSessions])

  const doc = docs.phase === "ready" ? docs.value.find((d) => d.id === docId) : undefined
  const subjects = status.phase === "ready" ? status.value.subjects : []
  const unsupported = !!doc && status.phase === "ready" && !subjects.includes(doc.subject)
  const available = status.phase === "ready" && status.value.available

  const start = async () => {
    if (!doc || starting) return
    const scope = `${auth?.userId ?? "none"}:defence-start:${doc.id}`
    const intent = intentFor(scope, `${doc.id}`)
    const base = intent.base ?? doc.version
    intent.base = base
    setStarting(true)
    setStartError(null)
    try {
      const made = await api.defence.start(doc.id, base, intent.key)
      settleIntent(scope)
      setActive(made)
      setMessage(`A practice session started with ${made.questions.length} ${made.questions.length === 1 ? "question" : "questions"}.`)
      void refreshSessions(doc.id)
    } catch (e) {
      if (isAborted(e)) return
      const err = e instanceof ApiError ? e : new ApiError("protocol", null)
      if (!outcomeUnknown(err) && err.kind !== "rate_limited") settleIntent(scope)
      setStartError(err)
    } finally { setStarting(false) }
  }

  const resume = async (item: DefenceListItem) => {
    setOpening(item.id)
    setOpenError(null)
    try { setActive(await api.defence.get(item.id)) } catch (e) { if (!isAborted(e)) setOpenError(e instanceof ApiError ? e : new ApiError("protocol", null)) } finally { setOpening(null) }
  }

  const remove = async () => {
    if (!deleting) return
    setDeleteBusy(true)
    setDeleteError(null)
    try {
      await api.defence.remove(deleting.id)
      setDeleting(null)
      setMessage("The practice session was deleted, with its answers and anything kept from them.")
      await refreshSessions(docId)
    } catch (e) {
      if (isAborted(e)) return
      const err = e instanceof ApiError ? e : new ApiError("protocol", null)
      if (err.kind === "not_found") { setDeleting(null); await refreshSessions(docId); return }
      setDeleteError(err)
    } finally { setDeleteBusy(false) }
  }

  const header = (
    <div className="mb-6">
      <div className="flex flex-wrap items-center gap-2"><MiniLabel>Explain, reflect, deepen</MiniLabel><span data-experimental className="inline-flex items-center rounded-full border border-border px-2 py-0.5 text-[11px] font-semibold">Experimental</span></div>
      <h2 className="mt-2 text-[26px] font-semibold tracking-[-.04em]">Oral defence</h2>
      <p className="mt-1.5 max-w-[640px] text-sm leading-6 text-muted-foreground">Practise explaining your own work. SCRIBE asks questions about what it has read in one of your documents, and you answer in your own words, typed or dictated. It then says which points of a rule it found in your words, and quotes you. There is no score and no pass or fail, and it is not an examination.</p>
      {!active && <p data-service-label className="mt-2 max-w-[640px] rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">{status.phase === "ready" ? status.value.label : "Experimental and rule-based: patterns of English words are compared with your answer. It is not a grade, and a point it does not find may still be there."}</p>}
      <p className="mt-2 max-w-[640px] text-xs text-muted-foreground">Nothing from a session goes into your knowledge graph unless you choose to keep one answer.</p>
      <Link href="/app/knowledge" className="inline-flex min-h-11 items-center underline underline-offset-2 text-xs">About the knowledge graph</Link>
    </div>
  )

  if (active) {
    return (
      <div className="mx-auto max-w-[900px]">
        {header}
        <SessionView session={active} onSession={setActive} onBack={() => { setActive(null); void refreshSessions(docId); window.setTimeout(() => listHeading.current?.focus(), 0) }} />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[900px]">
      {header}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">{message}</div>
      {message && <p aria-hidden="true" className="mb-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">{message}</p>}

      {status.phase === "loading" && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Checking whether oral defence is available…</p>}
      {status.phase === "error" && <Problem error={status.error ?? new ApiError("protocol", null)} onRetry={() => setAttempt((n) => n + 1)} />}
      {status.phase === "ready" && !status.value.available && (
        <p role="status" data-unavailable className="rounded-lg border border-border p-3 text-sm">Oral defence is not available on this server right now. {engineReason(status.value.reason ?? undefined)} Your documents are not affected.</p>
      )}

      {available && (
        <section aria-labelledby={`${uid}-choose`} className="scribe-panel p-4 sm:p-5">
          <div className="flex items-center gap-2"><AudioLines className="size-4 text-[#6777d8]" aria-hidden="true" /><h3 id={`${uid}-choose`} className="text-sm font-semibold">Choose one of your documents</h3></div>
          <p className="mt-1 text-xs text-muted-foreground">Oral defence asks only about a document that SCRIBE has compiled, in a subject it has questions for ({subjects.length ? subjects.map(subjectName).join(", ") : "none yet"}).</p>
          {docs.phase === "loading" && <p role="status" className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />Loading your documents…</p>}
          {docs.phase === "error" && <Problem error={docs.error ?? new ApiError("protocol", null)} onRetry={() => setAttempt((n) => n + 1)} className="mt-3" />}
          {docs.phase === "ready" && docs.value.length === 0 && <div className="mt-3 text-xs text-muted-foreground"><p>You have no documents yet. Write one, and compile it.</p><Link href="/app/create" className="inline-flex min-h-11 items-center underline underline-offset-2">Write your first document</Link></div>}
          {docs.phase === "ready" && docs.value.length > 0 && (
            <div className="mt-3">
              <label htmlFor={`${uid}-doc`} className="text-xs font-medium">Document</label>
              <select id={`${uid}-doc`} value={docId} onChange={(e) => { setDocId(e.target.value); setStartError(null); setOpenError(null) }} className={`${FIELD} scribe-select mt-1 min-h-11`}>
                <option value="">Choose a document</option>
                {docs.value.map((d) => <option key={d.id} value={d.id}>{d.title} · {subjectName(d.subject)}</option>)}
              </select>
              {unsupported && <p data-no-rules className="mt-2 text-xs text-muted-foreground">Oral defence has no questions for {subjectName(doc!.subject)} yet, so it cannot ask any about this document.</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void start()} disabled={!doc || unsupported || starting} className={PRIMARY}>{starting ? <><Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />Starting…</> : "Start a practice session"}</button>
                {!doc && <span className="text-xs text-muted-foreground">Choose a document first.</span>}
              </div>
              {startError?.kind === "defence_refused" && (
                <div role="alert" data-refused={startError.reasonCode} className="mt-3 rounded-lg border border-border bg-muted/30 p-3 text-xs leading-5">
                  <p className="font-medium">No practice session was started.</p>
                  <p className="mt-1"><ReasonWords error={startError} /></p>
                  {startError.leftOut && startError.leftOut.length > 0 && (
                    <><p className="mt-2 font-medium">Not asked, and why</p><ul className="mt-1 list-disc pl-5">{startError.leftOut.map((l, i) => <li key={i} className="break-words">{l.question}{l.why ? ` — ${l.why}` : ""}</li>)}</ul></>
                  )}
                  {startError.reasonCode === "compile_first" && doc && <Link href={`/app/document/${doc.id}`} className="inline-flex min-h-11 items-center underline underline-offset-2">Open the document and compile it</Link>}
                </div>
              )}
              {startError && startError.kind !== "defence_refused" && (
                <Problem error={startError} onRetry={startError.kind === "stale_base" ? () => setAttempt((n) => n + 1) : () => void start()} retryLabel={startError.kind === "stale_base" ? "Reload my documents" : "Try again"} className="mt-3" />
              )}
            </div>
          )}
        </section>
      )}

      {available && docId && (
        <section aria-labelledby={`${uid}-sessions`} className="mt-4 scribe-panel p-4 sm:p-5">
          <h3 id={`${uid}-sessions`} ref={listHeading} tabIndex={-1} className="text-sm font-semibold outline-none">Your sessions on this document</h3>
          {sessions.phase === "loading" && <p role="status" className="mt-2 text-xs text-muted-foreground">Loading your sessions…</p>}
          {sessions.phase === "error" && <Problem error={sessions.error ?? new ApiError("protocol", null)} onRetry={() => void refreshSessions(docId)} className="mt-2" />}
          {sessions.phase === "ready" && sessions.value.length === 0 && <p className="mt-2 text-xs text-muted-foreground">There are no sessions on this document yet.</p>}
          {openError && <Problem error={openError} className="mt-2" />}
          {sessions.phase === "ready" && sessions.value.length > 0 && (
            <ul className="mt-2 flex flex-col gap-2">
              {sessions.value.map((s) => (
                <li key={s.id} data-session-row={s.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 px-3 py-2 text-xs">
                  <span className="min-w-0 flex-1">Started <time dateTime={s.created_at}>{timeWords(s.created_at)}</time> · {s.answered_count} of {s.question_count} {s.question_count === 1 ? "question" : "questions"} answered · version {s.document_version} of the document</span>
                  <button type="button" onClick={() => void resume(s)} disabled={opening !== null} aria-label={`Resume the session started ${timeWords(s.created_at)}`} className={BTN}>{opening === s.id ? "Opening…" : "Resume"}</button>
                  <button type="button" onClick={() => { setDeleteError(null); setDeleting(s) }} aria-label={`Delete the session started ${timeWords(s.created_at)}`} className={BTN}><Trash2 className="size-3.5" aria-hidden="true" />Delete</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <ConfirmDialog open={deleting !== null} tone="danger" title="Delete this practice session?" confirmLabel="Delete the session" busy={deleteBusy} onCancel={() => setDeleting(null)} onConfirm={() => void remove()} onFocusLost={() => listHeading.current?.focus()}>
        <p>This deletes the session and every answer you gave in it, with the feedback. It also deletes anything you kept from it in your knowledge graph. It cannot be undone. Your document is not touched.</p>
        {deleteError && <Problem error={deleteError} className="mt-2" />}
      </ConfirmDialog>
    </div>
  )
}

function ReasonWords({ error }: { error: ApiError }) {
  return <>{defenceWhy(error.reasonCode)}{error.detail ? <span className="text-muted-foreground"> {error.detail}</span> : null}</>
}

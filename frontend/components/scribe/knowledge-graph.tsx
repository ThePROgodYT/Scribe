"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import Link from "next/link"
import { Download, Loader2, Trash2 } from "lucide-react"
import { ConfirmDialog } from "@/components/scribe/confirm-dialog"
import { Concept, MARK, type ConceptActions } from "@/components/scribe/graph-concept"
import { GraphMap } from "@/components/scribe/graph-map"
import { MiniLabel } from "@/components/scribe/primitives"
import { Problem } from "@/components/scribe/problem"
import { useSession } from "@/components/scribe/session-provider"
import { SUBJECTS } from "@/lib/api/documents"
import { ApiError } from "@/lib/api/errors"
import { intentFor, outcomeUnknown, settleIntent } from "@/lib/api/intent"
import type { Consent, Graph } from "@/lib/api/practice"
import { filenameFromDisposition, safeFilename, saver } from "@/lib/files"
import { NOT_MASTERY, STATE_NOT, STATE_SHAPE, STATE_WORD, countWords, counts } from "@/lib/graph"
import { subjectName } from "@/lib/documents/labels"
import { isAborted } from "@/lib/documents/messages"
import { timeWords } from "@/lib/documents/objects"

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
const FIELD = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-1"

/** Plain and always visible. docs/m12-plan.md says why: SCRIBE stores no age, so it cannot tell, and the owner has not yet decided how minors may use the graph. */
export const UNDER_18 = "Students under 18 must not use the knowledge graph until the people who run SCRIBE have decided how it may be used for them. SCRIBE does not know anyone’s age, so it cannot stop anyone: if you are under 18, leave the knowledge graph off."

const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError("protocol", null))

/**
 * The knowledge graph (M15A). Off until the person says yes to the notice. It holds only the concepts and connections they add and the evidence they
 * choose to keep: nothing is collected. The map and the list are two equal views of the same graph; the list holds every action and works with the
 * keyboard alone. A state says what was kept, never how well anything is known.
 */
export function KnowledgeGraph() {
  const { api, session: auth } = useSession()
  const uid = useId()
  const [consent, setConsent] = useState<Consent | null>(null)
  const [graph, setGraph] = useState<Graph | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<ApiError | null>(null)
  const [graphError, setGraphError] = useState<ApiError | null>(null)
  const [message, setMessage] = useState("")
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<ApiError | null>(null)
  const [read, setRead] = useState(false)
  const [offAsk, setOffAsk] = useState(false)
  const [offChoice, setOffChoice] = useState<"keep" | "delete" | "">("")
  const [offMissing, setOffMissing] = useState(false)
  const [allAsk, setAllAsk] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, []) // set again on mount: StrictMode mounts, cleans up and mounts again
  const heading = useRef<HTMLHeadingElement>(null)

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const c = await api.knowledge.consent(signal)
      if (!alive.current) return
      setConsent(c)
      setLoadError(null)
      try {
        const g = await api.knowledge.get(signal)
        if (alive.current) { setGraph(g); setConsent(g.consent); setGraphError(null) }
      } catch (e) {
        if (!isAborted(e) && alive.current) { setGraph(null); setGraphError(asError(e)) }
      }
    } catch (e) {
      if (!isAborted(e) && alive.current) setLoadError(asError(e))
    } finally { if (alive.current) setLoading(false) }
  }, [api])
  useEffect(() => {
    const c = new AbortController()
    setLoading(true)
    void load(c.signal)
    return () => c.abort()
  }, [load, attempt])

  const on = consent?.granted === true
  const total = graph ? counts(graph) : null

  /** Runs one thing the person asked for. The answer is a graph (kept) or nothing (the graph is read again). Returns the error, for the form that asked. */
  const act = useCallback(async (go: () => Promise<Graph | void>, say: string): Promise<ApiError | null> => {
    setBusy(true)
    setActionError(null)
    try {
      const next = await go()
      if (!alive.current) return null
      if (next) { setGraph(next); setConsent(next.consent) } else await load()
      setMessage(say)
      return null
    } catch (e) {
      if (isAborted(e)) return null
      const err = asError(e)
      if (err.kind === "stale_base" || err.kind === "consent_needed" || err.kind === "not_found") await load()
      if (err.kind === "consent_needed") setActionError(err) // the form that asked is gone once the graph is shown as off, and so would its message be
      return err
    } finally { if (alive.current) setBusy(false) }
  }, [load])

  const turnOn = async () => {
    if (!consent) return
    setBusy(true)
    setActionError(null)
    try {
      const c = await api.knowledge.turnOn(consent.notice.version)
      setConsent(c)
      setRead(false)
      setMessage("The knowledge graph is on. Nothing is kept until you add a concept or keep an answer.")
      await load()
    } catch (e) {
      if (isAborted(e)) return
      const err = asError(e)
      if (err.kind === "stale_notice" && err.notice) { setConsent({ ...consent, notice: err.notice }); setRead(false); setMessage("The notice was changed. Read the new notice, then decide again. Nothing was decided.") }
      setActionError(err)
    } finally { if (alive.current) setBusy(false) }
  }

  const turnOff = async () => {
    if (offChoice === "") { setOffMissing(true); return }
    setBusy(true)
    setActionError(null)
    try {
      const out = await api.knowledge.turnOff(offChoice === "delete")
      setConsent(out.consent)
      setOffAsk(false)
      setOffChoice("")
      setMessage(`The knowledge graph is off now. Nothing more will be kept.${out.deleted ? ` Deleted: ${countWords(out.deleted)}.` : " What was there is kept, and you can still view, export and delete it."}`)
      await load()
      window.setTimeout(() => heading.current?.focus(), 0)
    } catch (e) {
      if (!isAborted(e)) { setActionError(asError(e)); setOffAsk(false) }
    } finally { if (alive.current) setBusy(false) }
  }

  // --- the actions of one concept ---------------------------------------------------------------------------------
  const actions: ConceptActions = {
    edit: (n, changes) => act(() => api.knowledge.patchNode(n.id, n.version, changes), `Saved “${changes.label ?? n.label}”.`),
    merge: (n, other) => act(() => api.knowledge.merge(n.id, n.version, other.id, other.version), `“${other.label}” was merged into “${n.label}”.`),
    remove: (n) => act(() => api.knowledge.removeNode(n.id, n.version), `The concept “${n.label}” was deleted, with its connections and evidence.`),
    connect: (n, to, kind, note) => {
      const body = { from_node: n.id, to_node: to, kind, ...(note.trim() ? { note } : {}) }
      const scope = `${auth?.userId ?? "none"}:graph-edge`
      const intent = intentFor(scope, JSON.stringify(body))
      return act(async () => {
        try { const made = await api.knowledge.addEdge(body, intent.key); settleIntent(scope); return made.graph } catch (e) { if (!(e instanceof ApiError) || (!outcomeUnknown(e) && e.kind !== "rate_limited")) settleIntent(scope); throw e }
      }, "The connection was added.")
    },
    removeEdge: () => Promise.resolve(null),
    removeEvidence: () => Promise.resolve(null),
  }
  actions.removeEdge = (e) => act(() => api.knowledge.removeEdge(e.id), "The connection was deleted.")
  actions.removeEvidence = (e) => act(() => api.knowledge.removeEvidence(e.id), "The evidence was deleted.")

  // --- adding a concept -------------------------------------------------------------------------------------------
  const [label, setLabel] = useState("")
  const [subject, setSubject] = useState("")
  const [note, setNote] = useState("")
  const [labelMissing, setLabelMissing] = useState(false)
  const [addError, setAddError] = useState<ApiError | null>(null)
  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    if (label.trim() === "") { setLabelMissing(true); return }
    setLabelMissing(false)
    const body = { label: label.trim(), ...(subject ? { subject } : {}), ...(note ? { note } : {}) }
    const scope = `${auth?.userId ?? "none"}:graph-node`
    const intent = intentFor(scope, JSON.stringify(body))
    const err = await act(async () => {
      try { const made = await api.knowledge.addNode(body, intent.key); settleIntent(scope); setOpen(made.id); return made.graph } catch (x) { if (!(x instanceof ApiError) || (!outcomeUnknown(x) && x.kind !== "rate_limited")) settleIntent(scope); throw x }
    }, `The concept “${body.label}” was added.`)
    setAddError(err)
    if (err?.kind === "consent_needed") setActionError(err) // the form is gone now: the graph was turned off meanwhile
    if (!err) { setLabel(""); setSubject(""); setNote("") }
  }

  // --- export and delete everything -------------------------------------------------------------------------------
  const exportJson = async () => {
    setBusy(true)
    setActionError(null)
    try {
      const file = await api.knowledge.export()
      const name = safeFilename(filenameFromDisposition(file.disposition), "scribe-knowledge-graph", "json")
      saver.save(file.bytes, name)
      setMessage(`Saved as ${name}. It holds your whole graph, with the whole words of your evidence. SCRIBE keeps no copy of the file.`)
    } catch (e) { if (!isAborted(e)) setActionError(asError(e)) } finally { if (alive.current) setBusy(false) }
  }
  const deleteAll = async () => {
    const err = await act(async () => { await api.knowledge.deleteAll() }, "Everything in your knowledge graph was deleted. Whether it is on or off did not change.")
    setAllAsk(false)
    if (err) setActionError(err)
  }

  const selectOnMap = (id: string) => {
    setOpen(id)
    window.setTimeout(() => document.querySelector<HTMLElement>(`[data-concept="${CSS.escape(id)}"] [data-focus]`)?.focus(), 0)
  }

  return (
    <div className="mx-auto max-w-[1100px]">
      <div className="mb-5">
        <MiniLabel>Personal knowledge continuity</MiniLabel>
        <h2 ref={heading} tabIndex={-1} className="mt-2 text-[26px] font-semibold tracking-[-.04em] outline-none">Knowledge graph</h2>
        <p className="mt-1.5 max-w-[680px] text-sm leading-6 text-muted-foreground">Concepts and connections that you add, and evidence that you choose to keep, such as an answer of an oral defence. It is off until you turn it on. SCRIBE collects nothing for it by itself, and it is not a measure of what you know.</p>
        <p data-under-18 className="mt-3 max-w-[680px] rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs leading-5"><span className="font-semibold">Under 18. </span>{UNDER_18}</p>
      </div>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">{message}</div>
      {message && <p aria-hidden="true" className="mb-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">{message}</p>}

      {loading && <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Loading your knowledge graph…</p>}
      {loadError && <Problem error={loadError} onRetry={() => setAttempt((n) => n + 1)} />}

      {consent && (
        <section aria-labelledby={`${uid}-consent`} data-consent className="scribe-panel p-4 sm:p-5">
          <h3 id={`${uid}-consent`} className="text-sm font-semibold">The knowledge graph is {on ? "on" : "off"}</h3>
          <p data-consent-state className="mt-1 text-xs text-muted-foreground">{on ? `You said yes${consent.at ? ` on ${timeWords(consent.at)}` : ""}, to notice version ${consent.notice_version ?? consent.notice.version}. ` : "Nothing is being kept. "}The setting “Knowledge graph visibility” in Settings is only about showing it in your workspace. It is not consent.</p>
          <div className="mt-3 rounded-lg border border-border p-3 text-xs leading-5">
            <p className="font-medium">The notice (version {consent.notice.version})</p>
            <blockquote data-notice className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">{consent.notice.text}</blockquote>
          </div>
          {!on ? (
            <div className="mt-3 flex flex-col gap-2">
              <label className="inline-flex min-h-11 items-center gap-2 text-xs"><input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} />I have read this notice, version {consent.notice.version}.</label>
              <div><button type="button" onClick={() => void turnOn()} disabled={!read || busy} className={PRIMARY}>Turn the knowledge graph on</button></div>
            </div>
          ) : (
            <div className="mt-3"><button type="button" onClick={() => { setOffChoice(""); setOffMissing(false); setOffAsk(true) }} disabled={busy} className={BTN}>Turn the knowledge graph off…</button></div>
          )}
        </section>
      )}

      {actionError && <Problem error={actionError} className="mt-3" />}
      {graphError && <Problem error={graphError} onRetry={() => setAttempt((n) => n + 1)} className="mt-3" />}

      {graph && (
        <>
          {!on && graph.nodes.length > 0 && <p data-off-note className="mt-3 text-xs text-muted-foreground">The graph is off, so nothing can be added or changed. What is still here ({total && countWords(total)}) can be viewed, exported and deleted.</p>}
          <section aria-labelledby={`${uid}-states`} data-states className="mt-4 scribe-panel p-4 sm:p-5">
            <h3 id={`${uid}-states`} className="text-sm font-semibold">What the states say, and what they do not</h3>
            <p className="mt-1 text-xs text-muted-foreground">{NOT_MASTERY} Each state has its own word, mark and shape.</p>
            <dl className="mt-2 grid gap-2 text-xs sm:grid-cols-3">
              {(["encountered", "explained", "demonstrated"] as const).map((k) => (
                <div key={k} className="rounded-lg border border-border p-2"><dt className="font-medium"><span aria-hidden="true">{MARK[k]} </span>{STATE_WORD[k]} <span className="font-normal text-muted-foreground">({STATE_SHAPE[k]})</span></dt><dd className="mt-1 leading-5">{graph.meaning[k]}<span className="mt-1 block text-muted-foreground">{STATE_NOT[k]}</span></dd></div>
              ))}
            </dl>
          </section>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <a href={`#${uid}-list`} className="inline-flex min-h-11 items-center underline underline-offset-2 text-xs focus-visible:outline-2">Skip the map, go to the list</a>
          </div>
          <div className="mt-2 grid gap-4 xl:grid-cols-2">
            <section aria-labelledby={`${uid}-map`} data-map-section className="overflow-hidden rounded-[14px] border border-border bg-card">
              <div className="border-b border-border px-4 py-3"><h3 id={`${uid}-map`} className="text-sm font-semibold">Map</h3><p className="text-[11px] text-muted-foreground">{graph.nodes.length === 0 ? "There is nothing to draw yet." : `${countWords(counts(graph))}. The list beside it has the same things and every action.`} Choose a concept on the map to open it in the list.</p></div>
              {graph.nodes.length > 0 ? <GraphMap graph={graph} selected={open} onSelect={selectOnMap} /> : <p className="p-6 text-center text-xs text-muted-foreground">Add a concept, and it appears here.</p>}
            </section>
            <section id={`${uid}-list`} aria-labelledby={`${uid}-listh`} data-list-section className="scribe-panel p-4 sm:p-5">
              <h3 id={`${uid}-listh`} className="text-sm font-semibold">List of concepts ({graph.nodes.length})</h3>
              <p className="text-[11px] text-muted-foreground">{graph.edges.length} {graph.edges.length === 1 ? "connection" : "connections"} in all. Everything on the map is here, and everything you can do is here.</p>
              {graph.nodes.length === 0 && <p className="mt-3 text-xs text-muted-foreground">{on ? "You have no concepts yet. Add one below, or keep an answer from an oral defence." : "There is nothing here."}</p>}
              <ul className="mt-3 flex flex-col gap-3">
                {graph.nodes.map((n) => <Concept key={n.id} node={n} graph={graph} open={open === n.id} editable={on} actions={actions} onToggle={() => setOpen(open === n.id ? null : n.id)} />)}
              </ul>
            </section>
          </div>

          {on && (
            <form onSubmit={(e) => void add(e)} aria-labelledby={`${uid}-add`} className="mt-4 scribe-panel p-4 sm:p-5">
              <h3 id={`${uid}-add`} className="text-sm font-semibold">Add a concept</h3>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <div><label htmlFor={`${uid}-label`} className="text-xs font-medium">Name (1 to 120 characters)</label><input id={`${uid}-label`} value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} aria-invalid={labelMissing || undefined} className={`${FIELD} mt-1 min-h-11`} />{labelMissing && <p role="alert" className="mt-1 text-xs">A concept needs a name.</p>}</div>
                <div><label htmlFor={`${uid}-subject`} className="text-xs font-medium">Subject (optional)</label><select id={`${uid}-subject`} value={subject} onChange={(e) => setSubject(e.target.value)} className={`${FIELD} scribe-select mt-1 min-h-11`}><option value="">No subject</option>{SUBJECTS.map((s) => <option key={s} value={s}>{subjectName(s)}</option>)}</select></div>
              </div>
              <label htmlFor={`${uid}-note`} className="mt-2 block text-xs font-medium">Your note (optional, up to 2000 characters)</label>
              <textarea id={`${uid}-note`} value={note} rows={2} onChange={(e) => setNote(e.target.value)} className={`${FIELD} mt-1`} />
              {addError && <Problem error={addError} className="mt-2" />}
              <div className="mt-3"><button type="submit" disabled={busy} className={PRIMARY}>Add the concept</button></div>
            </form>
          )}

          <section aria-labelledby={`${uid}-yours`} className="mt-4 scribe-panel p-4 sm:p-5">
            <h3 id={`${uid}-yours`} className="text-sm font-semibold">Your graph, as a file, and deleting it</h3>
            <p className="mt-1 text-xs text-muted-foreground">These work whether the graph is on or off.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => void exportJson()} disabled={busy} className={BTN}><Download className="size-3.5" aria-hidden="true" />Export as a JSON file</button>
              <button type="button" onClick={() => setAllAsk(true)} disabled={busy || !total || (total.nodes === 0 && total.edges === 0 && total.evidence === 0)} className={BTN}><Trash2 className="size-3.5" aria-hidden="true" />Delete everything in the graph…</button>
            </div>
          </section>
        </>
      )}

      <ConfirmDialog portal open={offAsk} tone="danger" title="Turn the knowledge graph off?" confirmLabel="Turn it off" busy={busy} onCancel={() => setOffAsk(false)} onConfirm={() => void turnOff()}>
        <p>Turning it off stops everything at once: nothing can be added or changed. Then you choose what happens to what is there{total ? ` (${countWords(total)})` : ""}.</p>
        <fieldset className="mt-3 text-foreground">
          <legend className="text-xs font-medium">What should happen to what is there?</legend>
          <label className="mt-1 flex min-h-11 items-start gap-2 text-xs"><input type="radio" name={`${uid}-off`} checked={offChoice === "keep"} onChange={() => { setOffChoice("keep"); setOffMissing(false) }} className="mt-1" />Keep it. I can still view, export and delete it.</label>
          <label className="flex min-h-11 items-start gap-2 text-xs"><input type="radio" name={`${uid}-off`} checked={offChoice === "delete"} onChange={() => { setOffChoice("delete"); setOffMissing(false) }} className="mt-1" />Delete all of it now. This cannot be undone.</label>
          {offMissing && <p role="alert" className="text-xs">Choose one. SCRIBE asks each time.</p>}
        </fieldset>
      </ConfirmDialog>
      <ConfirmDialog portal open={allAsk} tone="danger" title="Delete everything in your knowledge graph?" confirmLabel="Delete everything" busy={busy} onCancel={() => setAllAsk(false)} onConfirm={() => void deleteAll()}>
        <p>This deletes {total ? countWords(total) : "everything in it"}. Your documents and oral defence sessions are not touched. It stays {on ? "on" : "off"}. It cannot be undone, so export it first if you want a copy.</p>
      </ConfirmDialog>
    </div>
  )
}

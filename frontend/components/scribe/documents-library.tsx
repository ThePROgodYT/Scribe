"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { Copy, FilePlus2, Grid2X2, List, Loader2, Pencil, Plus, RotateCcw, Search, Star, Trash2, Undo2 } from "lucide-react"
import { ConfirmDialog } from "@/components/scribe/confirm-dialog"
import { MiniLabel, StatusDot, SubjectMark } from "@/components/scribe/primitives"
import { useSession } from "@/components/scribe/session-provider"
import { SUBJECTS, type DocumentSummary } from "@/lib/api/documents"
import { ExamInProgressNotice, isExamInProgress } from "./exam-in-progress"
import { errorWords } from "@/lib/documents/messages"
import { isSubject, statusName, subjectName } from "@/lib/documents/labels"
import { timeWords } from "@/lib/documents/objects"
import { NO_FILTERS, hasFilters, useLibrary, type LibraryFilters } from "@/lib/documents/use-library"

const ACTION = "inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
const CONTROL = "h-11 rounded-lg border border-border bg-background px-3 text-xs outline-none focus-visible:outline-2 focus-visible:outline-offset-1"

function initialFilters(): LibraryFilters {
  const subject = typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("subject") ?? ""
  return { ...NO_FILTERS, subject: isSubject(subject) ? subject : "" }
}

export function DocumentsLibrary() {
  const { api, session } = useSession()
  const userId = session?.userId ?? "none"
  const [filters, setFilters] = useState<LibraryFilters>(initialFilters)
  const [search, setSearch] = useState(filters.q)
  const [view, setView] = useState<"list" | "grid">("list")
  const lib = useLibrary(api, filters, userId)
  const { state } = lib

  // the search waits for a pause in typing; every other filter applies at once
  useEffect(() => {
    const timer = window.setTimeout(() => setFilters((f) => (f.q === search ? f : { ...f, q: search })), 300)
    return () => window.clearTimeout(timer)
  }, [search])
  const change = (patch: Partial<LibraryFilters>) => setFilters((f) => ({ ...f, ...patch }))
  const clear = () => { setSearch(""); setFilters((f) => ({ ...NO_FILTERS, bin: f.bin, sort: f.sort })) }

  // focus: when a row goes away, to the next row (or the one before it), else the heading
  const heading = useRef<HTMLHeadingElement>(null)
  const plan = useRef<{ gone: string; to: string | null } | null>(null)
  const runPlan = useCallback(() => {
    const p = plan.current
    if (!p) return
    plan.current = null
    const target = p.to ? document.querySelector<HTMLElement>(`[data-row="${CSS.escape(p.to)}"] a, [data-row="${CSS.escape(p.to)}"] button`) : null
    ;(target ?? heading.current)?.focus()
  }, [])
  useEffect(() => {
    if (plan.current && !state.items.some((d) => d.id === plan.current?.gone)) runPlan()
  }, [state.items, runPlan])
  const planFocus = (id: string) => {
    const i = state.items.findIndex((d) => d.id === id)
    plan.current = { gone: id, to: state.items[i + 1]?.id ?? state.items[i - 1]?.id ?? null }
  }

  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null)
  const [confirming, setConfirming] = useState<DocumentSummary | null>(null)
  const renameButton = useRef<HTMLElement | null>(null)

  const submitRename = async (doc: DocumentSummary) => {
    if (!renaming) return
    const title = renaming.value.trim()
    if (!title || title.length > 200) { lib.announce("A title is 1 to 200 characters."); return }
    if (title === doc.title) { setRenaming(null); renameButton.current?.focus(); return }
    if (await lib.rename(doc, title)) { setRenaming(null); window.setTimeout(() => renameButton.current?.focus(), 0) }
  }
  const doBin = async (doc: DocumentSummary) => { planFocus(doc.id); if (!(await lib.toBin(doc))) plan.current = null }
  const doRestore = async (doc: DocumentSummary) => { planFocus(doc.id); if (!(await lib.restore(doc))) plan.current = null }
  const doDelete = async (doc: DocumentSummary) => {
    planFocus(doc.id)
    const ok = await lib.remove(doc)
    if (!ok) plan.current = null
    setConfirming(null)
  }

  const rows = useMemo(() => state.items, [state.items])
  const bin = filters.bin
  const noun = bin ? "in the bin" : ""

  const row = (doc: DocumentSummary) => {
    const busy = lib.busy.has(doc.id)
    const editing = renaming?.id === doc.id
    const grid = view === "grid"
    return (
      <li key={doc.id} data-row={doc.id} aria-busy={busy} className={`rounded-xl border border-border bg-card p-3.5 ${grid ? "" : "sm:flex sm:items-center sm:gap-3"}`}>
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <SubjectMark subject={isSubject(doc.subject) ? doc.subject : "humanities"} size="sm" />
          <div className="min-w-0 flex-1">
            {editing ? (
              <form onSubmit={(e) => { e.preventDefault(); void submitRename(doc) }} className="flex flex-wrap gap-1.5">
                <label className="sr-only" htmlFor={`rename-${doc.id}`}>New title for {doc.title}</label>
                <input id={`rename-${doc.id}`} autoFocus value={renaming.value} maxLength={200} onChange={(e) => setRenaming({ id: doc.id, value: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") { setRenaming(null); renameButton.current?.focus() } }} className={`${CONTROL} min-w-0 flex-1`} />
                <button type="submit" disabled={busy} className="inline-flex min-h-11 items-center rounded-lg bg-[#4458d6] px-3 text-xs text-white hover:bg-[#384bbf] disabled:opacity-50">Save title</button>
                <button type="button" onClick={() => { setRenaming(null); renameButton.current?.focus() }} className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-xs hover:bg-muted">Cancel</button>
              </form>
            ) : (
              <Link href={`/app/document/${encodeURIComponent(doc.id)}`} className="flex min-h-11 items-center break-words text-[13px] font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2">{doc.title}</Link>
            )}
            {doc.excerpt && <p className="mt-0.5 line-clamp-2 break-words text-xs text-muted-foreground">{doc.excerpt}</p>}
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span>{subjectName(doc.subject)}</span>
              <StatusDot label={statusName(doc.status)} tone={doc.status === "ready" ? "green" : doc.status === "needs-review" ? "amber" : "gray"} />
              <span>{doc.object_count} {doc.object_count === 1 ? "object" : "objects"}</span>
              <span>{bin && doc.deleted_at ? <>Binned <time dateTime={doc.deleted_at}>{timeWords(doc.deleted_at)}</time></> : <>Updated <time dateTime={doc.updated_at}>{timeWords(doc.updated_at)}</time></>}</span>
            </p>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-0.5 sm:mt-0">
          {bin ? (
            <>
              <button type="button" disabled={busy} onClick={() => void doRestore(doc)} aria-label={`Restore ${doc.title}`} title="Restore" className={ACTION}><Undo2 className="size-4" /></button>
              <button type="button" disabled={busy} onClick={() => setConfirming(doc)} aria-label={`Delete ${doc.title} permanently`} title="Delete permanently" className={`${ACTION} hover:text-destructive`}><Trash2 className="size-4" /></button>
            </>
          ) : (
            <>
              <button type="button" disabled={busy} aria-pressed={doc.favourite} onClick={() => lib.toggleFavourite(doc)} aria-label={`Favourite ${doc.title}`} title={doc.favourite ? "Remove from favourites" : "Add to favourites"} className={`${ACTION} ${doc.favourite ? "text-[#806a30]" : ""}`}><Star className={`size-4 ${doc.favourite ? "fill-current" : ""}`} /></button>
              <button type="button" disabled={busy} onClick={(e) => { renameButton.current = e.currentTarget; setRenaming({ id: doc.id, value: doc.title }) }} aria-label={`Rename ${doc.title}`} title="Rename" className={ACTION}><Pencil className="size-4" /></button>
              <button type="button" disabled={busy} onClick={() => void lib.duplicate(doc)} aria-label={`Duplicate ${doc.title}`} title="Duplicate" className={ACTION}><Copy className="size-4" /></button>
              <button type="button" disabled={busy} onClick={() => void doBin(doc)} aria-label={`Move ${doc.title} to the bin`} title="Move to the bin" className={ACTION}><Trash2 className="size-4" /></button>
            </>
          )}
        </div>
      </li>
    )
  }

  const failed = state.status === "error" ? state.error : null
  const offline = failed && (failed.kind === "network" || failed.kind === "timeout")

  return (
    <div className="mx-auto max-w-[1180px]">
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <MiniLabel>Personal workspace</MiniLabel>
          <h2 ref={heading} tabIndex={-1} className="mt-2 text-[26px] font-semibold tracking-[-.04em] outline-none">{bin ? "Bin" : "Documents"}</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">{bin ? "Documents here can be restored or deleted for good." : "Your explanations, structured work, and ongoing questions."}</p>
        </div>
        <Link href="/app/create" className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf]"><Plus className="size-3.5" />New document</Link>
      </div>

      <div className="flex flex-col gap-3 rounded-[14px] border border-border bg-card p-3" role="search" aria-label="Filter documents">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1">
            <label className="relative block"><Search aria-hidden="true" className="absolute left-3 top-3.5 size-4 text-muted-foreground" /><span className="sr-only">Search titles</span>
              <input type="search" value={search} maxLength={100} onChange={(e) => setSearch(e.target.value)} placeholder="Search titles" aria-describedby="search-note" className={`${CONTROL} w-full pl-9`} />
            </label>
            <p id="search-note" className="mt-1 text-xs text-muted-foreground">Searches titles only, not what is inside a document.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="f-subject">Subject</label>
            <select id="f-subject" value={filters.subject} onChange={(e) => change({ subject: e.target.value })} className={`${CONTROL} scribe-select`}><option value="">All subjects</option>{SUBJECTS.map((s) => <option key={s} value={s}>{subjectName(s)}</option>)}</select>
            <label className="sr-only" htmlFor="f-sort">Sort by</label>
            <select id="f-sort" value={filters.sort} onChange={(e) => change({ sort: e.target.value === "updated" ? "updated" : "created" })} className={`${CONTROL} scribe-select`}><option value="created">Sort: newest first</option><option value="updated">Sort: last updated</option></select>
            <button type="button" aria-pressed={filters.favourite} onClick={() => change({ favourite: !filters.favourite })} className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs ${filters.favourite ? "border-[#e5d79c] bg-[#faf6e8] text-[#806a30] dark:bg-[#393526]" : "border-border text-muted-foreground hover:bg-muted"}`}><Star className={`size-3.5 ${filters.favourite ? "fill-current" : ""}`} />Favourites</button>
            <div className="flex rounded-lg border border-border p-0.5" role="group" aria-label="Layout">
              <button type="button" aria-pressed={view === "list"} aria-label="List layout" onClick={() => setView("list")} className={`${ACTION} ${view === "list" ? "bg-muted text-foreground" : ""}`}><List className="size-4" /></button>
              <button type="button" aria-pressed={view === "grid"} aria-label="Grid layout" onClick={() => setView("grid")} className={`${ACTION} ${view === "grid" ? "bg-muted text-foreground" : ""}`}><Grid2X2 className="size-4" /></button>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-muted-foreground">Updated from<input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => change({ from: e.target.value })} className={`${CONTROL} mt-1 block`} /></label>
          <label className="text-xs text-muted-foreground">Updated to (that day included)<input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => change({ to: e.target.value })} className={`${CONTROL} mt-1 block`} /></label>
          <div className="ml-auto flex rounded-lg border border-border p-0.5" role="group" aria-label="Which documents">
            <button type="button" aria-pressed={!bin} onClick={() => change({ bin: false })} className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-3 text-xs ${!bin ? "bg-muted font-medium" : "text-muted-foreground"}`}>Documents</button>
            <button type="button" aria-pressed={bin} onClick={() => change({ bin: true })} className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-3 text-xs ${bin ? "bg-muted font-medium" : "text-muted-foreground"}`}>Bin</button>
          </div>
        </div>
      </div>

      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">{lib.message}</div>
      {lib.message && <p className="mt-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs" aria-hidden="true">{lib.message.replace(/​/g, "")}</p>}

      <div className="mt-5" aria-busy={state.status === "loading"}>
        {state.status === "loading" && <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Loading your documents…</p>}
        {failed && isExamInProgress(failed) && <ExamInProgressNotice />}
        {failed && !isExamInProgress(failed) && (
          <div role="alert" className="rounded-xl border border-border bg-card p-5">
            <h3 className="text-sm font-semibold">{offline ? "The server could not be reached" : "Your documents could not be loaded"}</h3>
            <p className="mt-1 text-xs text-muted-foreground">{offline ? "You may be offline. Nothing was changed." : errorWords(failed)}</p>
            <button type="button" onClick={lib.reload} className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf]">Try again</button>
          </div>
        )}
        {state.status === "ready" && rows.length === 0 && (
          <div className="flex min-h-[260px] flex-col items-center justify-center rounded-[14px] border border-dashed border-border bg-card px-6 text-center">
            <h3 className="text-sm font-semibold">{hasFilters(filters) ? "No documents match" : bin ? "The bin is empty" : "You have no documents yet"}</h3>
            <p className="mt-1.5 max-w-[340px] text-xs leading-5 text-muted-foreground">{hasFilters(filters) ? "Try other filters, or clear them to see everything." : bin ? "A document you move to the bin appears here." : "Write down what you know in your own words, and SCRIBE keeps it."}</p>
            {hasFilters(filters) ? <button type="button" onClick={clear} className="mt-4 inline-flex min-h-11 items-center text-xs font-medium text-[#4f62cd] hover:underline">Clear all filters</button> : !bin && <Link href="/app/create" className="mt-4 inline-flex min-h-11 items-center gap-1 text-xs font-medium text-[#4f62cd] hover:underline"><FilePlus2 className="size-3.5" />Create a document</Link>}
          </div>
        )}
        {state.status === "ready" && rows.length > 0 && (
          <>
            <p className="mb-2 text-xs text-muted-foreground">{rows.length} {rows.length === 1 ? "document" : "documents"} shown{state.next ? ". There are more." : "."}{filters.sort === "updated" && state.next ? " Sorted by last update: a document that changes while you page can be missed; reload to see the latest." : ""}</p>
            <ul aria-label={`Documents ${noun}`.trim()} className={view === "grid" ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-3" : "flex flex-col gap-2"}>{rows.map(row)}</ul>
            {state.next && (
              <div className="mt-4 flex flex-col items-center gap-2">
                <button type="button" onClick={() => void lib.loadMore()} disabled={state.more === "loading"} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-5 text-xs font-medium hover:bg-muted disabled:opacity-60">{state.more === "loading" ? "Loading…" : "Load more"}</button>
                {state.more === "error" && <p role="alert" className="text-xs text-destructive">More could not be loaded. {errorWords(state.moreError)} <button type="button" onClick={() => void lib.loadMore()} className="inline-flex min-h-11 items-center underline"><RotateCcw className="mr-1 size-3" />Try again</button></p>}
              </div>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={confirming !== null}
        tone="danger"
        title={confirming ? `Delete “${confirming.title}” for good?` : ""}
        confirmLabel="Delete for good"
        busy={confirming ? lib.busy.has(confirming.id) : false}
        onCancel={() => setConfirming(null)}
        onConfirm={() => confirming && void doDelete(confirming)}
        onFocusLost={runPlan}
      >
        <p>This deletes the document, your words, its objects and its history. It cannot be undone.</p>
      </ConfirmDialog>
    </div>
  )
}

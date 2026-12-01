"use client"

import { ExamInProgressNotice, isExamInProgress } from "./exam-in-progress"
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowDown, ArrowUp, Clock3, Download, Loader2, Pencil, Plus, Redo2, ScanSearch, Star, Trash2, Undo2 } from "lucide-react"
import { ConfirmDialog } from "@/components/scribe/confirm-dialog"
import { LeaveGuard } from "@/components/scribe/leave-guard"
import { AiReadingBox, ChangesPanel } from "@/components/scribe/changes-panel"
import { CompileSection } from "@/components/scribe/compile-section"
import { CommandBox, ProvenanceView, SpeechView } from "@/components/scribe/object-tools"
import { PageNav } from "@/components/scribe/page-nav"
import { ExportForm } from "@/components/scribe/export-panel"
import { KeepEvidence } from "@/components/scribe/keep-evidence"
import { useRegisterExportTarget } from "@/components/scribe/export-target"
import { QuestionsPanel } from "@/components/scribe/questions-panel"
import { ObjectChecks, VerdictBadge } from "@/components/scribe/verdict"
import { ObjectBody } from "@/components/scribe/object-view"
import { ObjectForm, blankForm, formFromObject, type FormState } from "@/components/scribe/object-form"
import { MiniLabel } from "@/components/scribe/primitives"
import { useSession } from "@/components/scribe/session-provider"
import { DOC_LANGUAGES, STATUSES, SUBJECTS, type ApiObject, type DocumentFull, type VersionFull, type VersionRow } from "@/lib/api/documents"
import { ApiError } from "@/lib/api/errors"
import { draftKey, setDraft } from "@/lib/draft-store"
import { countChars, languageName, statusName, subjectName } from "@/lib/documents/labels"
import { languageOption } from "@/lib/subjects"
import { errorWords, isAborted } from "@/lib/documents/messages"
import { KIND_LABEL, actionWords, isKind, objectLabel, provenanceWords, timeWords } from "@/lib/documents/objects"
import { useCompiler } from "@/lib/documents/use-compiler"
import { verdictFor } from "@/lib/compiler/words"
import { keyed, useDocument } from "@/lib/documents/use-document"
import { useStoredState } from "@/lib/documents/use-stored-state"

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
const ICON = "inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40"
const FIELD = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-1"
const MAX_WORDS = 20000


function Notice({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mx-auto mt-10 max-w-[480px] rounded-2xl border border-border bg-card p-6 text-center">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-2 text-sm text-muted-foreground">{children}</div>
      {action && <div className="mt-4 flex justify-center gap-2">{action}</div>}
    </div>
  )
}

export function DocumentPage({ id }: { id: string }) {
  const { api, session } = useSession()
  const userId = session?.userId ?? "none"
  const ctl = useDocument(api, id)
  if (ctl.load.status === "loading" || (ctl.load.status === "ready" && !ctl.doc)) {
    return <p role="status" className="flex items-center gap-2 py-16 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Loading the document…</p>
  }
  if (ctl.load.status === "not_found") {
    return <Notice title="Document not found" action={<Link href="/app/documents" className={BTN}>Back to documents</Link>}>It may have been deleted for good, or it is not in your account.</Notice>
  }
  if (ctl.load.status === "error" || !ctl.doc) {
    const error = ctl.load.status === "error" ? ctl.load.error : null
    if (isExamInProgress(error)) return <div className="p-6"><ExamInProgressNotice /></div>
    const offline = error?.kind === "network" || error?.kind === "timeout"
    return <Notice title={offline ? "The server could not be reached" : "The document could not be loaded"} action={<button type="button" onClick={ctl.reload} className={BTN}>Try again</button>}><span role="alert">{offline ? "You may be offline. Nothing was changed." : errorWords(error)}</span></Notice>
  }
  return <Loaded ctl={ctl} doc={ctl.doc} id={id} userId={userId} />
}

type Ctl = ReturnType<typeof useDocument>

function Loaded({ ctl, doc, id, userId }: { ctl: Ctl; doc: DocumentFull; id: string; userId: string }) {
  const { api } = useSession()
  const router = useRouter()
  const inBin = doc.deleted_at !== null
  const objects = useMemo(() => [...doc.objects].sort((a, b) => a.position - b.position), [doc.objects])
  const [renaming, setRenaming] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [dirtyForms, setDirtyForms] = useState<Record<string, boolean>>({})
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const exportHeading = useRef<HTMLHeadingElement>(null)
  useRegisterExportTarget(id, doc.title, () => { setExportOpen(true); window.setTimeout(() => { exportHeading.current?.scrollIntoView?.({ block: "start" }); exportHeading.current?.focus() }, 0) })
  const heading = useRef<HTMLHeadingElement>(null)
  const objectsHeading = useRef<HTMLHeadingElement>(null)
  const focusPlan = useRef<(() => void) | null>(null)
  const lastDoc = useRef(doc)
  useEffect(() => {
    if (focusPlan.current && lastDoc.current !== doc) {
      const run = focusPlan.current
      focusPlan.current = null
      run()
    }
    lastDoc.current = doc
  })

  const words = useStoredState<string>(`doc:${id}:words`, "")
  const wordsLanguage = useStoredState<string>(`doc:${id}:words-language`, doc.language)
  const markDirty = useCallback((slot: string, on: boolean) => setDirtyForms((d) => (d[slot] === on ? d : { ...d, [slot]: on })), [])
  const unsaved = words.dirty || Object.values(dirtyForms).some(Boolean)

  const write = ctl.write
  const compiler = useCompiler(api, ctl, id, userId)
  const comp = compiler.compilation
  const [wordsKind, setWordsKind] = useState<"dictation" | "command">("dictation")
  const clearDraft = (slot: string) => setDraft(draftKey(userId, slot), {})

  // --- document-level changes ------------------------------------------------------------------------------------
  const change = (label: string, changes: Parameters<typeof api.documents.patch>[2], then?: () => void) =>
    write(label, (d) => api.documents.patch(id, d.version, changes), { onOk: then })
  const rename = async (event: React.FormEvent) => {
    event.preventDefault()
    const title = (renaming ?? "").trim()
    if (!title || title.length > 200) { ctl.announce("A title is 1 to 200 characters."); return }
    if (title === doc.title) { setRenaming(null); heading.current?.focus(); return }
    const r = await change("Rename", { title }, () => { setRenaming(null); window.setTimeout(() => heading.current?.focus(), 0) })
    if (r.ok) ctl.announce(`Renamed to ${title}.`)
  }
  const toggleFavourite = async () => {
    const want = !doc.favourite
    const r = await change(want ? "Add to favourites" : "Remove from favourites", { favourite: want })
    if (r.ok) ctl.announce(want ? "Added to favourites." : "Removed from favourites.")
  }
  const toBin = async () => { const r = await write("Move to the bin", (d) => api.documents.bin(id, d.version)); if (r.ok) ctl.announce("Moved to the bin. You can restore it here.") }
  const restore = async () => { const r = await write("Restore", (d) => api.documents.restore(id, d.version)); if (r.ok) ctl.announce("Restored from the bin.") }
  const deleteForGood = async () => {
    const r = await write("Delete for good", async (d) => { await api.documents.remove(id, d.version); return d })
    setConfirmDelete(false)
    if (r.ok) router.push("/app/documents")
  }

  // --- words -----------------------------------------------------------------------------------------------------
  const wordsCount = countChars(words.value)
  const wordsTooLong = wordsCount > MAX_WORDS
  const addWords = async (event: React.FormEvent) => {
    event.preventDefault()
    if (words.value.trim() === "" || wordsTooLong) { ctl.announce(wordsTooLong ? `Words are at most ${MAX_WORDS} characters at a time.` : "There is nothing to add."); return }
    const text = words.value
    const language = wordsLanguage.value
    const kind = wordsKind
    const r = await write(kind === "command" ? "Add the command" : "Add words", (d) => keyed(`${userId}:${id}:words`, JSON.stringify({ text, language, kind }), d, (base, key) => api.documents.addWords(id, base, text, language, key, {}, kind)), {
      onOk: () => { words.reset(); wordsLanguage.reset() },
    })
    if (r.ok) ctl.announce(kind === "command" ? "Your command was saved as words, exactly as you wrote it. Compile again to carry it out." : "Your words were added exactly as you wrote them. Compile again to read them.")
  }

  // --- objects ---------------------------------------------------------------------------------------------------
  const addObject = async (f: FormState, payload: Record<string, unknown>) => {
    const input = {
      kind: f.kind, payload, title: f.title, description: f.description, spoken_names: f.spoken.split("\n").filter((s) => s.trim() !== "").slice(0, 10),
      ...(f.after === "end" ? {} : { after: f.after === "start" ? null : f.after }),
    }
    const before = new Set(doc.objects.map((o) => o.id))
    return write("Add the object", (d) => keyed(`${userId}:${id}:object`, JSON.stringify(input), d, (base, key) => api.documents.addObject(id, base, input, key)), {
      onOk: (next) => {
        clearDraft(`doc:${id}:object:new`)
        setAdding(false)
        const made = next.objects.find((o) => !before.has(o.id))
        ctl.announce(`Added ${made ? objectLabel(made) : "the object"}.`)
        focusPlan.current = () => { if (made) document.querySelector<HTMLElement>(`[data-obj="${CSS.escape(made.id)}"] [data-focus]`)?.focus() }
      },
    })
  }
  const saveObject = (o: ApiObject) => async (f: FormState, payload: Record<string, unknown>) =>
    write(`Edit ${objectLabel(o)}`, (d) => api.documents.patchObject(id, o.id, d.version, { payload, title: f.title, description: f.description, spoken_names: f.spoken.split("\n").filter((s) => s.trim() !== "").slice(0, 10) }), {
      onOk: () => {
        clearDraft(`doc:${id}:object:${o.id}`)
        setEditing(null)
        ctl.announce(`Saved ${objectLabel(o)}.`)
        focusPlan.current = () => document.querySelector<HTMLElement>(`[data-obj="${CSS.escape(o.id)}"] [data-edit]`)?.focus()
      },
    })
  const removeObject = async (o: ApiObject) => {
    const i = objects.findIndex((x) => x.id === o.id)
    const neighbour = objects[i + 1]?.id ?? objects[i - 1]?.id
    focusPlan.current = () => (neighbour ? document.querySelector<HTMLElement>(`[data-obj="${CSS.escape(neighbour)}"] [data-focus]`) : objectsHeading.current)?.focus()
    const r = await write(`Delete ${objectLabel(o)}`, (d) => api.documents.removeObject(id, o.id, d.version))
    if (r.ok) ctl.announce(`Deleted ${objectLabel(o)}. Undo is available.`)
    else focusPlan.current = null
  }
  const move = async (o: ApiObject, delta: -1 | 1) => {
    let place = 0
    let total = 0
    focusPlan.current = () => {
      const card = document.querySelector<HTMLElement>(`[data-obj="${CSS.escape(o.id)}"]`)
      const want = card?.querySelector<HTMLButtonElement>(delta < 0 ? "[data-up]" : "[data-down]")
      ;(want && !want.disabled ? want : card?.querySelector<HTMLElement>("[data-focus]"))?.focus()
    }
    const r = await write(`Move ${objectLabel(o)}`, (d) => {
      const ids = [...d.objects].sort((a, b) => a.position - b.position).map((x) => x.id)
      const from = ids.indexOf(o.id)
      if (from < 0) throw new ApiError("not_found", 404)
      const to = from + delta
      total = ids.length
      place = Math.min(Math.max(to, 0), ids.length - 1) + 1
      if (to < 0 || to >= ids.length) return Promise.resolve(d)
      ;[ids[from], ids[to]] = [ids[to], ids[from]]
      return api.documents.reorder(id, d.version, ids)
    })
    if (!r.ok) { focusPlan.current = null; return }
    ctl.announce(`${objectLabel(o)} is now in place ${place} of ${total}.`)
    if (focusPlan.current && lastDoc.current === r.doc) { const run = focusPlan.current; focusPlan.current = null; run() } // nothing moved: no new render will come
  }
  const undo = async (forward: boolean) => {
    const r = await write(forward ? "Redo" : "Undo", (d) => (forward ? api.documents.redo(id, d.version) : api.documents.undo(id, d.version)))
    if (r.ok) ctl.announce(forward ? "Redone." : "Undone.")
  }

  const places = objects.map((o) => ({ id: o.id, label: objectLabel(o) }))
  const idStatus = useId()
  const busy = ctl.pending > 0

  return (
    <div className="mx-auto max-w-[900px]">
      <LeaveGuard active={unsaved} />
      <Link href="/app/documents" className="inline-flex min-h-11 items-center text-xs text-muted-foreground hover:text-foreground">Back to documents</Link>

      <header className="mt-1">
        <MiniLabel>{subjectName(doc.subject)}</MiniLabel>
        {renaming === null ? (
          <div className="mt-1 flex flex-wrap items-start gap-2">
            <h2 ref={heading} tabIndex={-1} className="min-w-0 flex-1 break-words text-[26px] font-semibold tracking-[-.04em] outline-none">{doc.title}</h2>
            {!inBin && <button type="button" onClick={() => setRenaming(doc.title)} className={ICON} aria-label={`Rename ${doc.title}`} title="Rename"><Pencil className="size-4" /></button>}
          </div>
        ) : (
          <form onSubmit={(e) => void rename(e)} className="mt-1 flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="doc-title">Title</label>
            <input id="doc-title" autoFocus value={renaming} maxLength={200} onChange={(e) => setRenaming(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { setRenaming(null); window.setTimeout(() => heading.current?.focus(), 0) } }} className={`${FIELD} min-h-11 min-w-0 flex-1`} />
            <button type="submit" className="inline-flex min-h-11 items-center rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf]">Save title</button>
            <button type="button" onClick={() => { setRenaming(null); window.setTimeout(() => heading.current?.focus(), 0) }} className={BTN}>Cancel</button>
          </form>
        )}
        <p className="mt-1 text-xs text-muted-foreground">Version {doc.version} · updated <time dateTime={doc.updated_at}>{timeWords(doc.updated_at)}</time> · {languageName(doc.language)}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" disabled={inBin} aria-pressed={doc.favourite} onClick={() => void toggleFavourite()} className={`${BTN} ${doc.favourite ? "border-[#e5d79c] text-[#806a30]" : ""}`}><Star className={`size-3.5 ${doc.favourite ? "fill-current" : ""}`} />Favourite</button>
          <label className="text-xs text-muted-foreground"><span className="sr-only">Subject</span>
            <select value={SUBJECTS.includes(doc.subject as never) ? doc.subject : ""} disabled={inBin} onChange={(e) => void change("Change the subject", { subject: e.target.value })} className={`${FIELD} scribe-select min-h-11 w-auto`}>{!SUBJECTS.includes(doc.subject as never) && <option value="">Other</option>}{SUBJECTS.map((s) => <option key={s} value={s}>{subjectName(s)}</option>)}</select></label>
          <label className="text-xs text-muted-foreground"><span className="sr-only">Status (your own label)</span>
            <select value={doc.status} disabled={inBin} aria-describedby={idStatus} onChange={(e) => void change("Change the status", { status: e.target.value })} className={`${FIELD} scribe-select min-h-11 w-auto`}>{STATUSES.map((s) => <option key={s} value={s}>{statusName(s)}</option>)}</select></label>
          <label className="text-xs text-muted-foreground"><span className="sr-only">Language of the document</span>
            <select value={doc.language} disabled={inBin} onChange={(e) => void change("Change the language", { language: e.target.value })} className={`${FIELD} scribe-select min-h-11 w-auto`}>{DOC_LANGUAGES.map((l) => <option key={l} value={l}>{languageOption(l, doc.subject)}</option>)}</select></label>
          <button type="button" aria-expanded={exportOpen} aria-controls="export-region" onClick={() => setExportOpen((o) => !o)} className={BTN}><Download className="size-3.5" />Export</button>
          {!inBin && <button type="button" onClick={() => void toBin()} className={BTN}><Trash2 className="size-3.5" />Move to the bin</button>}
        </div>
        <p id={idStatus} className="mt-1 text-xs text-muted-foreground">The status is your own label. It says nothing about whether anything was checked.</p>
      </header>

      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">{ctl.message}</div>
      {ctl.message && <p aria-hidden="true" className="mt-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">{ctl.message.replace(/​/g, "")}</p>}
      {busy && <p className="mt-2 text-xs text-muted-foreground">Saving…</p>}

      <div id="export-region" className="mt-3">{exportOpen && <ExportForm id={id} title={doc.title} version={doc.version} inBin={inBin} onStale={() => void ctl.refresh()} headingRef={exportHeading} />}</div>

      {inBin && (
        <section aria-label="This document is in the bin" className="mt-4 rounded-xl border border-[#e5d79c] bg-[#faf6e8] p-4 text-sm dark:bg-[#393526]">
          <p className="font-medium">This document is in the bin.</p>
          <p className="mt-1 text-xs text-muted-foreground">You can read it. To change it, restore it first. Deleting it for good removes its words, objects and history.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => void restore()} className={BTN}><Undo2 className="size-3.5" />Restore</button>
            <button type="button" onClick={() => setConfirmDelete(true)} className={`${BTN} text-destructive`}><Trash2 className="size-3.5" />Delete for good</button>
          </div>
        </section>
      )}

      {ctl.conflict && (
        <section role="alert" aria-label="This document was changed somewhere else" className="mt-4 rounded-xl border border-[#e3b4b4] bg-[#fbf1f1] p-4 text-sm dark:bg-[#3a2323]">
          <p className="font-medium">{ctl.conflict.label} was not saved. This document was changed somewhere else.</p>
          <p className="mt-1 text-xs text-muted-foreground">It is now at version {ctl.conflict.headVersion ?? doc.version}. Nothing was overwritten, and the page shows what it holds now.</p>
          <ul className="mt-2 list-disc pl-5 text-xs">{ctl.conflict.changes.map((c, i) => <li key={i} className="break-words">{c}</li>)}</ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={ctl.conflict.reapply} className="inline-flex min-h-11 items-center rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf]">Apply my change again</button>
            <button type="button" onClick={ctl.conflict.dismiss} className={BTN}>Leave it as it is now</button>
          </div>
        </section>
      )}

      <CompileSection doc={doc} compiler={compiler} inBin={inBin} add={{
        value: words.value, setValue: words.setValue, restored: words.restored, language: wordsLanguage.value, setLanguage: wordsLanguage.setValue,
        kind: wordsKind, setKind: setWordsKind, count: wordsCount, max: MAX_WORDS, submit: (e) => void addWords(e),
      }} />

      <div role="alert" aria-live="assertive" aria-atomic="true" className="sr-only" data-assertive>{compiler.alert.replace(/​/g, "")}</div>
      <QuestionsPanel questions={comp?.questions ?? []} objects={objects} busy={busy || compiler.working !== null || inBin} onAnswer={compiler.answer} />

      <section aria-labelledby="objects-title" className="mt-9">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div><h3 id="objects-title" ref={objectsHeading} tabIndex={-1} className="text-[17px] font-semibold tracking-[-.02em] outline-none">Objects ({objects.length})</h3>
            <p className="mt-1 text-xs text-muted-foreground">Undo and redo cover the objects only. They do not cover the title, status, words or the bin.</p></div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => void undo(false)} disabled={inBin || !doc.history.can_undo} className={BTN}><Undo2 className="size-3.5" />Undo</button>
            <button type="button" onClick={() => void undo(true)} disabled={inBin || !doc.history.can_redo} className={BTN}><Redo2 className="size-3.5" />Redo</button>
            <button type="button" onClick={() => setVersionsOpen((o) => !o)} aria-expanded={versionsOpen} className={BTN}><Clock3 className="size-3.5" />Versions</button>
            <button type="button" disabled={inBin || adding} onClick={() => setAdding(true)} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#4458d6] px-3 text-xs text-white hover:bg-[#384bbf] disabled:opacity-50"><Plus className="size-3.5" />Add object</button>
          </div>
        </div>
        <PageNav announce={ctl.announce} count={objects.length} questions={comp?.questions.length ?? 0} />
        <p className="mt-1 text-xs text-muted-foreground">{inBin ? "Restore the document to change its objects." : `${!doc.history.can_undo ? "Nothing to undo. " : ""}${!doc.history.can_redo ? "Nothing to redo." : ""}`}</p>

        {versionsOpen && <VersionsPanel id={id} doc={doc} inBin={inBin} onRestore={(n) => write(`Restore version ${n}`, (d) => api.documents.restoreVersion(id, n, d.version), { onOk: () => ctl.announce(`Version ${n} was restored as a new version. Undo is available.`) })} />}

        {adding && (
          <div className="mt-4">
            <ObjectForm slot={`doc:${id}:object:new`} mode="add" initial={blankForm()} places={places} onSubmit={addObject} onCancel={() => setAdding(false)} onDirty={(on) => markDirty("new", on)} />
          </div>
        )}

        {objects.length === 0 && !adding && <p className="mt-4 rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">This document has no objects yet. Compile your words to make them, or add one by hand.</p>}
        <ol className="mt-4 flex flex-col gap-3">
          {objects.map((o, i) => {
            const form = editing === o.id ? formFromObject(o) : null
            const changed = compiler.marks.changed.has(o.id)
            const rechecked = compiler.marks.rechecked.has(o.id)
            const kept = comp?.kept_as_edited.includes(o.id) ?? false
            const stale = comp?.stale.filter((x) => x.object_id === o.id) ?? []
            const verdict = verdictFor(o)
            const heldAi = compiler.transformations.some((t) => t.what === "reading" && t.object_id === o.id && t.status === "held")
            const here = `${objectLabel(o)} of ${objects.length}: ${verdict.word}${kept ? ", kept as you edited it" : ""}${stale.length ? ", may be out of date" : ""}`
            return (
              <li key={o.id} data-obj={o.id} data-nav data-where={here} data-changed={changed || undefined} data-rechecked={rechecked || undefined} className={`rounded-xl border bg-card p-4 ${changed ? "border-2 border-[#4458d6]" : rechecked ? "border-2 border-dashed border-[#4458d6]" : "border-border"}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium uppercase tracking-[.08em] text-muted-foreground">{isKind(o.kind) ? KIND_LABEL[o.kind] : "Unknown kind"} · {o.position} of {objects.length}</p>
                    {o.title && <h4 data-focus tabIndex={-1} className="mt-0.5 break-words text-sm font-semibold outline-none">{o.title}</h4>}
                  </div>
                  {!inBin && (
                    <div className="flex items-center">
                      <button type="button" data-up disabled={i === 0} onClick={() => void move(o, -1)} aria-label={`Move ${objectLabel(o)} up`} title="Move up" className={ICON}><ArrowUp className="size-4" /></button>
                      <button type="button" data-down disabled={i === objects.length - 1} onClick={() => void move(o, 1)} aria-label={`Move ${objectLabel(o)} down`} title="Move down" className={ICON}><ArrowDown className="size-4" /></button>
                      <button type="button" data-edit onClick={() => setEditing(o.id)} aria-label={`Edit ${objectLabel(o)}`} title="Edit" className={ICON}><Pencil className="size-4" /></button>
                      <button type="button" onClick={() => void removeObject(o)} aria-label={`Delete ${objectLabel(o)}`} title="Delete" className={`${ICON} hover:text-destructive`}><Trash2 className="size-4" /></button>
                    </div>
                  )}
                </div>
                {!o.title && <span data-focus tabIndex={-1} className="sr-only outline-none">{objectLabel(o)}</span>}
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs"><VerdictBadge small object={o} />
                  {changed && <span data-mark="changed" className="inline-flex items-center gap-1 rounded-md border-2 border-[#4458d6] px-1.5 py-0.5 font-medium"><Pencil className="size-3" aria-hidden="true" />Changed by your last action</span>}
                  {rechecked && <span data-mark="rechecked" className="inline-flex items-center gap-1 rounded-md border-2 border-dashed border-[#4458d6] px-1.5 py-0.5 font-medium"><ScanSearch className="size-3" aria-hidden="true" />Checked again by your last action</span>}
                </p>
                {compiler.back.has(o.id) && <p data-back className="mt-2 rounded-lg border border-[#e5d79c] bg-[#faf6e8] p-2 text-xs dark:bg-[#393526]"><span className="font-medium">Back from your words. </span>You removed this by hand, but your words still say it, so compiling made it again. To remove it for good, give the command in its command box, for example “delete it”: if it is linked to other objects, the engine says what to say instead.</p>}
                {kept && <p data-kept className="mt-2 rounded-lg border border-[#e5d79c] bg-[#faf6e8] p-2 text-xs dark:bg-[#393526]"><span className="font-medium">Kept as you edited it. </span>You changed this by hand, so compiling did not overwrite it. It has not been checked, and SCRIBE does not read it from your words any more.</p>}
                {stale.map((x, k) => <p key={k} data-stale className="mt-2 rounded-lg border border-[#e5d79c] bg-[#faf6e8] p-2 text-xs dark:bg-[#393526]"><span className="font-medium">May be out of date. </span>{x.why || "Something it depends on was changed."}</p>)}
                <div className="mt-2">
                  {editing === o.id && !form ? (
                    <div><p role="alert" className="text-xs text-muted-foreground">This object cannot be edited here: it does not have the shape its kind needs.</p><button type="button" onClick={() => setEditing(null)} className={`${BTN} mt-2`}>Close</button></div>
                  ) : form ? (
                    <ObjectForm slot={`doc:${id}:object:${o.id}`} mode="edit" initial={form} onSubmit={saveObject(o)} onCancel={() => { setEditing(null); focusPlan.current = null; window.setTimeout(() => document.querySelector<HTMLElement>(`[data-obj="${CSS.escape(o.id)}"] [data-edit]`)?.focus(), 0) }} onDirty={(on) => markDirty(o.id, on)} />
                  ) : <ObjectBody object={o} />}
                </div>
                {o.description && <p className="mt-2 whitespace-pre-wrap break-words text-xs text-muted-foreground">{o.description}</p>}
                {o.spoken_names.length > 0 && <p className="mt-1 break-words text-xs text-muted-foreground">Spoken as: {o.spoken_names.join("; ")}</p>}
                <dl className="mt-3 grid gap-x-4 gap-y-1 border-t border-border/70 pt-2 text-xs sm:grid-cols-2">
                  <div><dt className="font-medium">Where it came from</dt><dd className="text-muted-foreground">{provenanceWords(o, doc.words).map((line, k) => <span key={k} className="block break-words">{line}</span>)}</dd></div>
                  <div><dt className="font-medium">Checks</dt><dd className="text-muted-foreground"><ObjectChecks object={o} objects={objects} /></dd></div>
                </dl>
                <div className="mt-3 flex flex-col gap-3 border-t border-border/70 pt-3">
                  <ProvenanceView doc={doc} object={o} objects={objects} />
                  <SpeechView doc={doc} object={o} />
                  <KeepEvidence
                    source={{ documentId: id, objectId: o.id }} scope={o.id} subject={doc.subject} defaultLabel={o.title || ""}
                    buttonLabel="Keep as evidence" buttonName={`Keep as evidence in your knowledge graph: ${objectLabel(o)}`} confirmLabel="Keep this object"
                    intro={`This keeps this object’s words, with its verdict (${verdict.word}) and the time, under a concept in your knowledge graph. It is kept only because you press the button. A concept counts as demonstrated only when an object that is Verified is kept, together with something from another document or session: it is not a mark of how well you know the concept.`}
                    onDone={ctl.announce} />
                  {!inBin && <CommandBox doc={doc} object={o} disabled={busy || compiler.working !== null} canUndo={doc.history.can_undo} onUndo={() => void undo(false)} onSend={(text, confirm) => compiler.edit(o.id, text, confirm)} />}
                  <AiReadingBox doc={doc} object={o} status={compiler.status} busy={busy || compiler.working !== null || inBin} held={heldAi} onAsk={compiler.askAi} />
                </div>
              </li>
            )
          })}
        </ol>
      </section>

      <ChangesPanel doc={doc} comp={comp} transformations={compiler.transformations} busy={busy || compiler.working !== null} inBin={inBin} onLock={compiler.setLock} onPolish={compiler.polish} onDecide={compiler.decide} />

      <ConfirmDialog open={confirmDelete} tone="danger" title={`Delete “${doc.title}” for good?`} confirmLabel="Delete for good" busy={busy} onCancel={() => setConfirmDelete(false)} onConfirm={() => void deleteForGood()}>
        <p>This deletes the document, your words, its objects and its history. It cannot be undone.</p>
      </ConfirmDialog>
    </div>
  )
}

function VersionsPanel({ id, doc, inBin, onRestore }: { id: string; doc: DocumentFull; inBin: boolean; onRestore: (n: number) => Promise<unknown> }) {
  const { api } = useSession()
  const [rows, setRows] = useState<VersionRow[]>([])
  const [next, setNext] = useState<number | null>(null)
  const [state, setState] = useState<"loading" | "ready" | "error">("loading")
  const [error, setError] = useState<ApiError | null>(null)
  const [viewing, setViewing] = useState<VersionFull | null>(null)
  const [viewError, setViewError] = useState("")
  const generation = useRef(0)
  const number = doc.history.number

  useEffect(() => {
    const mine = ++generation.current
    const c = new AbortController()
    setState("loading")
    api.documents.versions(id, { limit: 20 }, c.signal).then(
      (page) => { if (generation.current === mine) { setRows(page.items); setNext(page.next_before); setState("ready") } },
      (e: unknown) => { if (generation.current === mine && !isAborted(e)) { setError(e instanceof ApiError ? e : null); setState("error") } },
    )
    return () => c.abort()
  }, [api, id, number])

  const older = async () => {
    if (next === null) return
    const mine = generation.current
    try {
      const page = await api.documents.versions(id, { limit: 20, before: next })
      if (generation.current !== mine) return
      setRows((have) => { const seen = new Set(have.map((r) => r.number)); return [...have, ...page.items.filter((r) => !seen.has(r.number))] })
      setNext(page.next_before)
    } catch (e) {
      if (!isAborted(e)) setError(e instanceof ApiError ? e : null)
    }
  }
  const view = async (n: number) => {
    setViewError("")
    try { setViewing(await api.documents.version(id, n)) } catch (e) { if (!isAborted(e)) setViewError(`Version ${n} could not be shown. ${errorWords(e)}`) }
  }

  return (
    <div className="mt-3 rounded-xl border border-border bg-card p-4" aria-label="Versions" role="region">
      <h4 className="text-sm font-semibold">Versions</h4>
      <p className="mt-1 text-xs text-muted-foreground">Every change to the objects makes a version. Only the newest 100 are kept. Restoring one makes a new version, so it can be undone.</p>
      {state === "loading" && <p role="status" className="mt-2 text-xs text-muted-foreground">Loading versions…</p>}
      {state === "error" && <p role="alert" className="mt-2 text-xs text-destructive">The versions could not be loaded. {errorWords(error)}</p>}
      {state === "ready" && rows.length === 0 && <p className="mt-2 text-xs text-muted-foreground">There are no versions yet.</p>}
      <ul className="mt-2 flex flex-col gap-1.5">
        {rows.map((r) => (
          <li key={r.number} className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 px-3 py-1.5 text-xs">
            <span className="min-w-0 flex-1"><span className="font-medium">Version {r.number}{r.number === number ? " (now)" : ""}</span>: {actionWords(r.action)}{r.target ? ` (version ${r.target})` : ""} · {r.object_count} {r.object_count === 1 ? "object" : "objects"} · <time dateTime={r.created_at}>{timeWords(r.created_at)}</time></span>
            <button type="button" onClick={() => void view(r.number)} aria-label={`View version ${r.number}`} className={BTN}>View</button>
            <button type="button" disabled={inBin || r.number === number} onClick={() => void onRestore(r.number)} aria-label={`Restore version ${r.number}`} className={BTN}>Restore</button>
          </li>
        ))}
      </ul>
      {next !== null && <button type="button" onClick={() => void older()} className={`${BTN} mt-2`}>Load older versions</button>}
      {viewError && <p role="alert" className="mt-2 text-xs text-destructive">{viewError}</p>}
      {viewing && (
        <div className="mt-3 rounded-lg border border-dashed border-border p-3" role="region" aria-label={`Version ${viewing.number}, read only`}>
          <div className="flex items-center justify-between gap-2"><p className="text-xs font-medium">Version {viewing.number}, read only.</p><button type="button" onClick={() => setViewing(null)} className={BTN}>Close</button></div>
          {viewing.objects.length === 0 && <p className="mt-2 text-xs text-muted-foreground">It had no objects.</p>}
          <ol className="mt-2 flex flex-col gap-3">{[...viewing.objects].sort((a, b) => a.position - b.position).map((o) => <li key={o.id} className="rounded-lg border border-border p-3"><p className="text-xs text-muted-foreground">{isKind(o.kind) ? KIND_LABEL[o.kind] : "Unknown kind"}{o.title ? `: ${o.title}` : ""}</p><div className="mt-1"><ObjectBody object={o} /></div></li>)}</ol>
        </div>
      )}
    </div>
  )
}

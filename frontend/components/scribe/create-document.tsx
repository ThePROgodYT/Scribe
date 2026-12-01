"use client"

import { useEffect, useId, useRef, useState } from "react"
import Link from "next/link"
import { LeaveGuard } from "@/components/scribe/leave-guard"
import { MiniLabel } from "@/components/scribe/primitives"
import { useSession } from "@/components/scribe/session-provider"
import { DOC_LANGUAGES, SUBJECTS, type DocumentFull } from "@/lib/api/documents"
import type { ApiError } from "@/lib/api/errors"
import { intentFor, outcomeUnknown, settleIntent } from "@/lib/api/intent"
import { countChars, languageName, subjectName } from "@/lib/documents/labels"
import { errorWords } from "@/lib/documents/messages"
import { useStoredState } from "@/lib/documents/use-stored-state"

const FIELD = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-1"
const MAX_WORDS = 20000
type Form = { title: string; subject: string; language: string; words: string }
const BLANK: Form = { title: "", subject: "physics", language: "en", words: "" }

/**
 * Creates a real document with the person's exact words. Nothing is compiled yet (that arrives with the compiler), so
 * the page says so and shows no sample result. One try is one thing made: the Idempotency-Key stays the same while the
 * answer is unknown, so a retry cannot make a second document.
 */
export function CreateDocument() {
  const { api, session } = useSession()
  const userId = session?.userId ?? "none"
  const form = useStoredState<Form>("create:form", BLANK)
  const f = form.value
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [note, setNote] = useState("")
  const [made, setMade] = useState<DocumentFull | null>(null)
  const sending = useRef(false)
  const done = useRef<HTMLHeadingElement>(null)
  const id = useId()
  useEffect(() => { if (made) done.current?.focus() }, [made])

  const chars = countChars(f.words)
  const problem = f.title.trim() === "" ? "Give it a title." : f.title.trim().length > 200 ? "A title is at most 200 characters." : chars > MAX_WORDS ? `Words are at most ${MAX_WORDS} characters.` : f.words !== "" && f.words.trim() === "" ? "Words that are only spaces cannot be saved." : ""
  const set = (patch: Partial<Form>) => { form.setValue((old) => ({ ...old, ...patch })); setNote("") }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (sending.current) return
    if (problem) { setNote(problem); return }
    sending.current = true
    setBusy(true)
    setError(null)
    setNote("")
    const body = { title: f.title, subject: f.subject, language: f.language, ...(f.words !== "" ? { words: f.words, words_language: f.language } : {}) }
    const scope = `${userId}:create`
    const intent = intentFor(scope, JSON.stringify(body))
    try {
      const doc = await api.documents.create(body, intent.key)
      settleIntent(scope)
      form.reset()
      setMade(doc)
    } catch (e) {
      const err = e as ApiError
      if (err.kind === "aborted") return
      if (!outcomeUnknown(err)) settleIntent(scope)
      setError(err)
      setNote(outcomeUnknown(err)
        ? "It is not certain whether this was saved. Your words are still here. Press Create again: the same request is repeated, so it cannot be saved twice."
        : "Nothing was saved. Your words are still here.")
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  if (made) {
    return (
      <div className="mx-auto max-w-[720px]">
        <MiniLabel>Saved</MiniLabel>
        <h2 ref={done} tabIndex={-1} className="mt-2 text-[24px] font-semibold tracking-[-.03em] outline-none">{made.title}</h2>
        <p role="status" className="mt-3 text-sm">Saved as your words. Compiling arrives next.</p>
        <p className="mt-1 text-xs text-muted-foreground">{made.words.length > 0 ? "Your words are kept exactly as you wrote them. They have not been turned into objects yet, and nothing has been checked." : "The document has no words yet. You can add some on its page."}</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link href={`/app/document/${encodeURIComponent(made.id)}`} className="inline-flex min-h-11 items-center rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf]">Open the document</Link>
          <button type="button" onClick={() => setMade(null)} className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-xs hover:bg-muted">Write another</button>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="mx-auto flex max-w-[720px] flex-col gap-4" aria-label="New document" noValidate>
      <LeaveGuard active={form.dirty && !busy} />
      <div>
        <MiniLabel>New academic document</MiniLabel>
        <h2 className="mt-2 text-[24px] font-semibold tracking-[-.03em]">Write it in your own words</h2>
        <p className="mt-1 text-sm text-muted-foreground">Your words are saved exactly as you type them. Turning them into equations and other objects (compiling) arrives next.</p>
      </div>
      {form.restored && <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs">Your earlier unsaved input is back.</p>}
      <div><label htmlFor={`${id}-title`} className="text-xs font-medium">Title</label><input id={`${id}-title`} value={f.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} className={`${FIELD} mt-1 min-h-11`} /></div>
      <div className="flex flex-wrap gap-3">
        <div><label htmlFor={`${id}-subject`} className="text-xs font-medium">Subject</label><select id={`${id}-subject`} value={f.subject} onChange={(e) => set({ subject: e.target.value })} className={`${FIELD} scribe-select mt-1 min-h-11`}>{SUBJECTS.map((s) => <option key={s} value={s}>{subjectName(s)}</option>)}</select></div>
        <div><label htmlFor={`${id}-lang`} className="text-xs font-medium">Language of your words</label><select id={`${id}-lang`} value={f.language} onChange={(e) => set({ language: e.target.value })} className={`${FIELD} scribe-select mt-1 min-h-11`}>{DOC_LANGUAGES.map((l) => <option key={l} value={l}>{languageName(l)}</option>)}</select></div>
      </div>
      <div>
        <label htmlFor={`${id}-words`} className="text-xs font-medium">Your words</label>
        <textarea id={`${id}-words`} value={f.words} rows={10} onChange={(e) => set({ words: e.target.value })} aria-describedby={`${id}-count`} className={`${FIELD} mt-1`} />
        <p id={`${id}-count`} className={`mt-1 text-[11px] ${chars > MAX_WORDS ? "text-[#b84e4e]" : "text-muted-foreground"}`}>{chars} of {MAX_WORDS} characters. Spaces, line breaks and capital letters are kept as you type them.</p>
      </div>
      {(error || note) && (
        <div role="alert" className="rounded-lg border border-[#e3b4b4] bg-[#fbf1f1] p-3 text-xs text-[#8a2f2f] dark:bg-[#3a2323] dark:text-[#f0b9b9]">
          {error && <p>{errorWords(error)}</p>}
          {note && <p className={error ? "mt-1" : ""}>{note}</p>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className="inline-flex min-h-11 items-center rounded-lg bg-[#4458d6] px-5 text-xs text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60">{busy ? "Saving…" : "Create document"}</button>
        {busy && <span role="status" className="text-xs text-muted-foreground">Saving your words…</span>}
      </div>
    </form>
  )
}

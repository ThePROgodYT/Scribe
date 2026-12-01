"use client"

import { useEffect, useId, useRef, useState } from "react"
import Link from "next/link"
import { Loader2 } from "lucide-react"
import { Dictation } from "@/components/scribe/dictation"
import { LeaveGuard } from "@/components/scribe/leave-guard"
import { MiniLabel } from "@/components/scribe/primitives"
import { useSession } from "@/components/scribe/session-provider"
import type { CompilerStatus, Done } from "@/lib/api/compiler"
import { DOC_LANGUAGES, SUBJECTS, type DocumentFull } from "@/lib/api/documents"
import type { ApiError } from "@/lib/api/errors"
import { intentFor, outcomeUnknown, settleIntent } from "@/lib/api/intent"
import { LANGUAGE_SUPPORT, wordSummary } from "@/lib/compiler/words"
import { countChars, isSubject, subjectName } from "@/lib/documents/labels"
import { engineReason, errorWords } from "@/lib/documents/messages"
import { useStoredState } from "@/lib/documents/use-stored-state"
import { recognitionLang } from "@/lib/speech/browser"
import { EXAMPLES, TEMPLATES, languageOption, type SubjectExample, type Template } from "@/lib/subjects"

const FIELD = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-1"
const MAX_WORDS = 20000
type Form = { title: string; subject: string; language: string; words: string }
const BLANK: Form = { title: "", subject: "physics", language: "en", words: "" }

/**
 * Creates a real document with the person's exact words, then (on a click) compiles them. One try is one thing made: the
 * Idempotency-Key stays the same while the answer is unknown, so a retry cannot make a second document. Compiling is one
 * synchronous call: the page says it is working, never shows stages, and leaving the page stops waiting for it.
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
  const [guide, setGuide] = useState<Template | null>(null)
  const [example, setExample] = useState<{ ex: SubjectExample; subject: string; state: "applied" | "offered" } | null>(null)
  const read = useRef(false)
  const id = useId()
  useEffect(() => { if (made) done.current?.focus() }, [made?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [status, setStatus] = useState<CompilerStatus | null>(null)
  const [statusFailed, setStatusFailed] = useState(false)
  const [compiling, setCompiling] = useState(false)
  const [compileError, setCompileError] = useState<ApiError | null>(null)
  const [compiled, setCompiled] = useState<Done | null>(null)
  const compileCall = useRef<AbortController | null>(null)
  const madeId = made?.id
  useEffect(() => {
    if (!madeId) return
    const c = new AbortController()
    setStatus(null)
    setStatusFailed(false)
    api.compiler.status(c.signal).then(setStatus, (e: ApiError) => { if (e.kind !== "aborted") setStatusFailed(true) })
    return () => c.abort()
  }, [api, madeId])
  useEffect(() => () => compileCall.current?.abort(), []) // leaving the page stops waiting; the words are already saved

  // A subject page or a template can open this form with ?subject=, ?example=1 or ?template=. Only known ids are read, and nothing is saved by it.
  useEffect(() => {
    if (read.current) return
    read.current = true
    const q = new URLSearchParams(window.location.search)
    const subject = q.get("subject") ?? ""
    const tpl = TEMPLATES.find((t) => t.id === q.get("template"))
    const ex = q.get("example") === "1" && isSubject(subject) ? EXAMPLES[subject] : undefined
    if (!tpl && !isSubject(subject)) return
    window.history.replaceState(null, "", window.location.pathname)
    if (tpl) {
      setGuide(tpl)
      form.setValue((old) => ({ ...old, subject: tpl.subject, title: old.title.trim() === "" ? tpl.suggestedTitle : old.title }))
    } else if (ex) {
      if (form.value.words.trim() === "") { form.setValue((old) => ({ ...old, subject, language: ex.language, title: old.title.trim() === "" ? ex.title : old.title, words: ex.words })); setExample({ ex, subject, state: "applied" }) }
      else { form.setValue((old) => ({ ...old, subject })); setExample({ ex, subject, state: "offered" }) }
    } else form.setValue((old) => ({ ...old, subject }))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const useExample = () => {
    if (!example) return
    form.setValue((old) => ({ ...old, subject: example.subject, language: example.ex.language, title: old.title.trim() === "" ? example.ex.title : old.title, words: example.ex.words }))
    setExample({ ...example, state: "applied" })
  }

  const compile = async () => {
    if (!made || compileCall.current) return
    const call = new AbortController()
    compileCall.current = call
    setCompiling(true)
    setCompileError(null)
    try {
      const result = await api.compiler.compile(made.id, made.version, { signal: call.signal })
      setCompiled(result)
      setMade(result.document)
    } catch (e) {
      if ((e as ApiError).kind !== "aborted") setCompileError(e as ApiError)
    } finally {
      compileCall.current = null
      setCompiling(false)
    }
  }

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
    const words = made.words.length > 0
    const unavailable = status !== null && !status.available
    const noReader = compiled ? !compiled.compilation.reader : status !== null && status.subjects.length > 0 && !status.subjects.includes(made.subject)
    const counts = compiled ? wordSummary(compiled.compilation.words) : null
    const questions = compiled?.compilation.questions.length ?? 0
    return (
      <div className="mx-auto max-w-[720px]" aria-busy={compiling}>
        <MiniLabel>Saved</MiniLabel>
        <h2 ref={done} tabIndex={-1} className="mt-2 text-[24px] font-semibold tracking-[-.03em] outline-none">{made.title}</h2>
        <p role="status" className="mt-3 text-sm">Saved as your words.</p>
        <p className="mt-1 text-xs text-muted-foreground">{words ? "Your words are kept exactly as you wrote them. Until you compile them, nothing has been turned into objects and nothing has been checked." : "The document has no words yet. You can add some on its page."}</p>

        {words && (
          <section aria-labelledby="compile-now" className="mt-5 rounded-xl border border-border bg-card p-4">
            <h3 id="compile-now" className="text-sm font-semibold">Compile your words</h3>
            <p className="mt-1 text-xs text-muted-foreground">Compiling reads your words and makes the objects: equations, diagrams and so on, each checked as far as SCRIBE can. It never changes your words.</p>
            <p className="mt-1 text-[11px] text-muted-foreground">{LANGUAGE_SUPPORT}</p>
            {status === null && !statusFailed && <p role="status" className="mt-2 text-xs text-muted-foreground">Finding out whether compiling is available…</p>}
            {statusFailed && <p className="mt-2 text-xs text-muted-foreground">Whether compiling is available could not be checked. You can still try.</p>}
            {unavailable && <p role="status" data-compiler-unavailable className="mt-2 text-xs"><span className="font-medium">Compiling is not available on this server.</span> {engineReason(status?.reason ?? undefined)} Your words are kept exactly as given. You can open the document and compile later.</p>}
            {noReader && <p data-no-reader className="mt-2 text-xs"><span className="font-medium">There is no reader for this subject yet.</span> {compiled ? "Your words were kept word for word as paragraphs. Nothing was read, and nothing was checked." : "Compiling keeps your words word for word as paragraphs. Nothing is read, and nothing is checked."}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" data-compile onClick={() => void compile()} disabled={compiling || unavailable} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60">{compiling && <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />}{compiled ? "Compile again" : "Compile"}</button>
            </div>
            {compiling && <p role="status" data-working className="mt-3 text-xs">Compiling your words. This takes a few seconds and can take up to about 10. Your words are safe. You can leave this page: it then stops waiting, though the server may still finish.</p>}
            {compileError && !compiling && (
              <div role="alert" data-compile-failure className="mt-3 rounded-lg border border-[#e3b4b4] bg-[#fbf1f1] p-3 text-xs text-[#8a2f2f] dark:bg-[#3a2323] dark:text-[#f0b9b9]">
                <p className="font-medium">Compiling did not happen.</p>
                <p className="mt-1">{errorWords(compileError)}</p>
                {compileError.kind !== "compiler_unavailable" && <p className="mt-1">Your words are kept exactly as given.</p>}
                <button type="button" onClick={() => void compile()} className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-xs text-foreground hover:bg-muted">Try again</button>
              </div>
            )}
            {compiled && !compiling && (
              <div role="status" data-compile-result className="mt-3 text-xs">
                <p className="font-medium">Compiled{compiled.took_ms !== null ? ` in ${compiled.took_ms} ms` : ""}: {compiled.document.objects.length} {compiled.document.objects.length === 1 ? "object" : "objects"}.</p>
                {counts && <p className="mt-1 text-muted-foreground">Words: {counts.read} read, {counts.unread} not read, {counts.refused} refused.</p>}
                <p className="mt-1">{questions > 0 ? `${questions} ${questions === 1 ? "question needs" : "questions need"} your answer. Open the document to answer ${questions === 1 ? "it" : "them"}: until you do, the object shows your own words.` : "No open questions."}</p>
              </div>
            )}
          </section>
        )}

        <div className="mt-5 flex flex-wrap gap-2">
          <Link href={`/app/document/${encodeURIComponent(made.id)}`} className="inline-flex min-h-11 items-center rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf]">Open the document</Link>
          <button type="button" onClick={() => { compileCall.current?.abort(); setMade(null); setCompiled(null); setCompileError(null); setGuide(null); setExample(null) }} className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-xs hover:bg-muted">Write another</button>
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
        <p className="mt-1 text-sm text-muted-foreground">Your words are saved exactly as you type them. After saving you can compile them: SCRIBE then reads them and makes the equations and other objects.</p>
      </div>
      {form.restored && <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs">Your earlier unsaved input is back.</p>}
      {guide && (
        <aside id={`${id}-guide`} data-template-guide aria-labelledby={`${id}-guide-h`} className="rounded-xl border border-border bg-card p-4">
          <h3 id={`${id}-guide-h`} className="text-sm font-semibold">Starting point: {guide.title}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{guide.description}</p>
          <p className="mt-2 text-xs font-medium">Questions to think about while you write</p>
          <ul className="mt-1 list-disc pl-5 text-xs leading-5">{guide.prompts.map((p) => <li key={p}>{p}</li>)}</ul>
          <p className="mt-2 text-[11px] text-muted-foreground">These are only guidance. They are not put in your words and nothing here is saved: the box below is empty for you to fill in.</p>
          <button type="button" onClick={() => setGuide(null)} className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2">Hide the guidance</button>
        </aside>
      )}
      {example?.state === "applied" && <p role="status" data-example-note className="rounded-lg bg-muted/50 px-3 py-2 text-xs">Example words from SCRIBE&apos;s tests are in the box. Nothing has been saved. Change them as you like: Create document saves what is in the box as your words.</p>}
      {example?.state === "offered" && (
        <div role="group" aria-label="Example words" data-example-offer className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
          <p>You already have unsaved words in the box. They were left as they are.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={useExample} className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2">Replace them with the example</button>
            <button type="button" onClick={() => setExample(null)} className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2">Keep my words</button>
          </div>
        </div>
      )}
      <div><label htmlFor={`${id}-title`} className="text-xs font-medium">Title</label><input id={`${id}-title`} value={f.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} className={`${FIELD} mt-1 min-h-11`} /></div>
      <div className="flex flex-wrap gap-3">
        <div><label htmlFor={`${id}-subject`} className="text-xs font-medium">Subject</label><select id={`${id}-subject`} value={f.subject} onChange={(e) => set({ subject: e.target.value })} className={`${FIELD} scribe-select mt-1 min-h-11`}>{SUBJECTS.map((s) => <option key={s} value={s}>{subjectName(s)}</option>)}</select></div>
        <div><label htmlFor={`${id}-lang`} className="text-xs font-medium">Language of your words</label><select id={`${id}-lang`} value={f.language} onChange={(e) => set({ language: e.target.value })} className={`${FIELD} scribe-select mt-1 min-h-11`}>{DOC_LANGUAGES.map((l) => <option key={l} value={l}>{languageOption(l, f.subject)}</option>)}</select></div>
      </div>
      <p className="-mt-2 text-[11px] text-muted-foreground">{LANGUAGE_SUPPORT}</p>
      <div>
        <label htmlFor={`${id}-words`} className="text-xs font-medium">Your words</label>
        <textarea id={`${id}-words`} value={f.words} rows={10} onChange={(e) => set({ words: e.target.value })} aria-describedby={`${id}-count${guide ? ` ${id}-guide` : ""}`} className={`${FIELD} mt-1`} />
        <p id={`${id}-count`} className={`mt-1 text-[11px] ${chars > MAX_WORDS ? "text-[#b84e4e]" : "text-muted-foreground"}`}>{chars} of {MAX_WORDS} characters. Spaces, line breaks and capital letters are kept as you type them.</p>
        <div className="mt-2"><Dictation lang={recognitionLang(f.language)} what="your words" closing="Nothing is saved until you press Create document." disabled={busy} onText={(t) => form.setValue((old) => ({ ...old, words: old.words.trim() ? `${old.words.replace(/\s+$/, "")} ${t}` : t }))} /></div>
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

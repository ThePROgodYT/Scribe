"use client"

import { useState } from "react"
import { CircleAlert, CircleCheck, CircleDashed, CircleSlash, Loader2, RotateCcw, Undo2 } from "lucide-react"
import type { WordInfo, WordState } from "@/lib/api/compiler"
import { DOC_LANGUAGES, type DocumentFull } from "@/lib/api/documents"
import type { ApiError } from "@/lib/api/errors"
import { KIND_WORDS, LANGUAGE_SUPPORT, WORD_STATE_WORDS, givenWord, kindWord, wordSummary } from "@/lib/compiler/words"
import { languageName, subjectName } from "@/lib/documents/labels"
import { languageOption } from "@/lib/subjects"
import { engineReason, errorWords } from "@/lib/documents/messages"
import { focusObject } from "@/lib/documents/focus"
import { objectLabel, timeWords } from "@/lib/documents/objects"
import type { CompilerCtl } from "@/lib/documents/use-compiler"

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
const FIELD = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-1"

const STATE_ICON: Record<WordState, typeof CircleCheck> = { read: CircleCheck, unread: CircleDashed, refused: CircleAlert, "set-aside": Undo2, "not-compiled": CircleSlash }

export type AddWords = {
  value: string
  setValue: (v: string) => void
  restored: boolean
  language: string
  setLanguage: (v: string) => void
  kind: "dictation" | "command"
  setKind: (k: "dictation" | "command") => void
  count: number
  max: number
  submit: (e: React.FormEvent) => void
}

/** Why the compile is out of date, in words. */
export function staleWhy(comp: { words: WordInfo[] }): string {
  return comp.words.some((w) => w.state === "not-compiled")
    ? "You added words after the last compile, so they have not been read. Compile again to read them. The questions and notes are hidden until then."
    : "The objects were changed since the last compile (by hand, or by undo, redo, restoring a version or copying), so the questions and notes may not match them. They are hidden until you check again or compile."
}

export function CompileSection({ doc, compiler, inBin, add }: { doc: DocumentFull; compiler: CompilerCtl; inBin: boolean; add: AddWords }) {
  const { status, statusFailed, compilation: comp, working, last, problem } = compiler
  const [failure, setFailure] = useState<{ label: string; error: ApiError | null; retry: () => void } | null>(null)
  const busy = working !== null
  const noWords = doc.words.length === 0
  const unavailable = status !== null && !status.available
  const noReaderYet = (comp?.compiled ? comp.reader === false : status !== null && status.subjects.length > 0 && !status.subjects.includes(doc.subject))
  const compiled = !!comp?.compiled
  const run = async (kind: "compile" | "validate") => {
    setFailure(null)
    const r = await (kind === "compile" ? compiler.compile(compiled) : compiler.validate())
    if (!r.ok && !r.conflict) setFailure({ label: kind === "compile" ? "Compile" : "Check again", error: r.error, retry: () => void run(kind) })
  }
  const counts = comp ? wordSummary(comp.words) : null
  const byWord = new Map((comp?.words ?? []).map((w) => [w.seq, w]))

  return (
    <section aria-labelledby="words-title" className="mt-8" aria-busy={busy}>
      <h3 id="words-title" className="text-[17px] font-semibold tracking-[-.02em]">Your words</h3>
      <p className="mt-1 text-xs text-muted-foreground">Kept exactly as you gave them: spaces, line breaks and capital letters included. Compiling reads them, in order, and makes the objects below. It never changes your words.</p>

      <div className="mt-3 rounded-xl border border-border bg-card p-4">
        <h4 className="text-sm font-semibold">Compile</h4>
        {status === null && !statusFailed && <p role="status" className="mt-1 text-xs text-muted-foreground">Finding out whether compiling is available…</p>}
        {statusFailed && <p className="mt-1 text-xs text-muted-foreground">Whether compiling is available could not be checked. You can still try.</p>}
        {unavailable && <p role="status" data-compiler-unavailable className="mt-1 text-xs"><span className="font-medium">Compiling is not available on this server.</span> {engineReason(status?.reason ?? undefined)} Your words are kept exactly as given.</p>}
        {noReaderYet && (
          <p data-no-reader className="mt-1 text-xs"><span className="font-medium">There is no reader for this subject yet</span> ({subjectName(doc.subject)}). {compiled ? "Your words were kept word for word as paragraphs. Nothing was read, and nothing was checked." : "Compiling keeps your words word for word as paragraphs. Nothing is read, and nothing is checked."}</p>
        )}
        <p className="mt-1 text-[11px] text-muted-foreground">{LANGUAGE_SUPPORT}</p>
        {!compiled && !noWords && !unavailable && <p className="mt-2 text-xs">Not compiled yet.</p>}
        {noWords && <p className="mt-2 text-xs">There are no words to compile yet. Add some below.</p>}
        {compiled && comp?.current && <p className="mt-2 text-xs">Compiled with all of your words.{comp.same_engine ? "" : " The engine was updated since then: compile again to use the new one."}</p>}
        {compiled && comp && !comp.current && (
          <p role="note" data-not-current className="mt-2 rounded-lg border border-[#e5d79c] bg-[#faf6e8] p-3 text-xs dark:bg-[#393526]"><span className="font-medium">What is shown may be out of date.</span> {staleWhy(comp)}</p>
        )}
        {problem && <p role="alert" className="mt-2 text-xs text-[#b84e4e]">What the compiler says about this document could not be loaded. The objects below are still your own.</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" data-compile onClick={() => void run("compile")} disabled={busy || inBin || noWords || unavailable} className={PRIMARY}>{busy && working?.startsWith("Compile") ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}{compiled ? "Compile again" : "Compile"}</button>
          {compiled && <button type="button" onClick={() => void run("validate")} disabled={busy || inBin || unavailable} className={BTN} aria-describedby="validate-hint"><RotateCcw className="size-3.5" aria-hidden="true" />Check again</button>}
        </div>
        {compiled && <p id="validate-hint" className="mt-1 text-[11px] text-muted-foreground">Check again runs the checks on the objects as they are now. It changes nothing else and makes no version. Compile again makes what all your words say now; objects you changed by hand are kept as you left them.</p>}
        {busy && (
          <div role="status" aria-live="polite" data-working className="mt-3 flex items-start gap-2 rounded-lg bg-muted/50 p-3 text-xs">
            <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <p>{working === "Check again" ? "Checking the objects again." : working?.startsWith("Compile") ? "Compiling your words." : "Working on it."} This takes a few seconds and can take up to about 10. Your words are safe. You can leave this page: it then stops waiting, though the server may still finish what it started.</p>
          </div>
        )}
        {failure && !busy && (
          <div role="alert" data-compile-failure className="mt-3 rounded-lg border border-[#e3b4b4] bg-[#fbf1f1] p-3 text-xs text-[#8a2f2f] dark:bg-[#3a2323] dark:text-[#f0b9b9]">
            <p className="font-medium">{failure.label} did not happen.</p>
            <p className="mt-1">{errorWords(failure.error)}</p>
            {failure.error?.kind !== "compiler_unavailable" && <p className="mt-1">Your words are kept exactly as given.</p>}
            <button type="button" onClick={failure.retry} className={`${BTN} mt-2 text-foreground`}>Try again</button>
          </div>
        )}
        {last && !busy && !failure && <p data-compile-result className="mt-3 text-xs">{last.label === "Check again" ? "Checked again" : "Compiled"}{last.took_ms !== null ? ` in ${last.took_ms} ms` : ""}. {doc.objects.length} {doc.objects.length === 1 ? "object" : "objects"}.</p>}
        {comp?.current && comp.stale.length > 0 && (
          <div data-stale-list className="mt-3 rounded-lg border border-[#e5d79c] bg-[#faf6e8] p-3 text-xs dark:bg-[#393526]">
            <h5 className="font-medium">Out of date ({comp.stale.length})</h5>
            <ul className="mt-1 flex flex-col gap-1">{comp.stale.map((x, i) => { const o = doc.objects.find((q) => q.id === x.object_id); return <li key={i} className="flex flex-wrap items-center gap-2">{o ? <button type="button" onClick={() => focusObject(o.id)} className="inline-flex min-h-11 items-center underline">{objectLabel(o)}</button> : <span>An object that is no longer there</span>}<span className="break-words">{x.why || "Something it depends on was changed."}</span></li> })}</ul>
          </div>
        )}
        {comp?.current && comp.kept_as_edited.length > 0 && (
          <div data-kept-list className="mt-3 rounded-lg border border-border p-3 text-xs">
            <h5 className="font-medium">Kept as you edited them ({comp.kept_as_edited.length})</h5>
            <p className="mt-1 text-muted-foreground">You changed these by hand, so compiling did not overwrite them. They have not been checked.</p>
            <ul className="mt-1 flex flex-wrap gap-2">{comp.kept_as_edited.map((id) => { const o = doc.objects.find((q) => q.id === id); return <li key={id}>{o ? <button type="button" onClick={() => focusObject(o.id)} className="inline-flex min-h-11 items-center underline">{objectLabel(o)}</button> : "An object that is no longer there"}</li> })}</ul>
          </div>
        )}
        {counts && compiled && <p className="mt-1 text-[11px] text-muted-foreground">Words: {counts.read} read, {counts.unread} not read, {counts.refused} refused, {counts.setAside} set aside, {counts.notCompiled} not compiled yet.</p>}
      </div>

      {doc.words.length === 0 && <p className="mt-3 rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground">No words were saved with this document.</p>}
      <ol className="mt-3 flex flex-col gap-3" aria-label="Your words, in order">
        {[...doc.words].sort((a, b) => a.seq - b.seq).map((w) => {
          const info = byWord.get(w.seq)
          const state: WordState = info?.state ?? "not-compiled"
          const Icon = STATE_ICON[state]
          return (
            <li key={w.seq} data-word={w.seq} className="rounded-xl border border-border bg-card p-3">
              <p className="text-[11px] text-muted-foreground">Piece {w.seq} · {languageName(w.language)}{w.received_at && <> · saved <time dateTime={w.received_at}>{timeWords(w.received_at)}</time></>}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                <span data-word-kind className="rounded-md border border-border px-1.5 py-0.5">{kindWord(info?.kind ?? "dictation")}, {givenWord(info?.given ?? "words")}</span>
                <span data-word-state={state} className="inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 font-medium"><Icon className="size-3 shrink-0" aria-hidden="true" />{WORD_STATE_WORDS[state].word}</span>
              </p>
              <div data-words style={{ whiteSpace: "pre-wrap" }} className="mt-1 break-words text-sm leading-6">{w.text}</div>
              {info?.reason && <p data-word-reason className="mt-1 break-words text-xs text-muted-foreground"><span className="font-medium text-foreground">Why: </span>{info.reason}</p>}
              {info?.say && info.say !== info.reason && <p data-word-say className="mt-1 break-words text-xs text-muted-foreground"><span className="font-medium text-foreground">SCRIBE said: </span>{info.say}</p>}
              {state === "read" && (() => { const n = doc.objects.filter((o) => o.validation.state === "needs-review" && o.provenance.sources.some((x) => x.id === w.seq)).length; return n > 0 ? <p data-word-review className="mt-1 text-xs text-muted-foreground"><span className="font-medium text-foreground">Needs your review: </span>{n} {n === 1 ? "object made from these words is" : "objects made from these words are"} marked Needs review. “Read” means SCRIBE took the words in order; where it could not understand them it kept them as you typed them.</p> : null })()}
              {state === "not-compiled" && compiled && <p className="mt-1 text-[11px] text-muted-foreground">{WORD_STATE_WORDS[state].hint}</p>}
            </li>
          )
        })}
      </ol>

      {!inBin && (
        <form onSubmit={add.submit} className="mt-3 flex flex-col gap-2">
          {add.restored && <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs">Your earlier unsaved words are back.</p>}
          <fieldset className="flex flex-wrap gap-x-5 gap-y-1">
            <legend className="text-xs font-medium">These words are</legend>
            {(["dictation", "command"] as const).map((k) => (
              <label key={k} className="inline-flex min-h-11 items-center gap-2 text-xs"><input type="radio" name="words-kind" value={k} checked={add.kind === k} onChange={() => add.setKind(k)} className="size-4" />{k === "dictation" ? "Dictate: words to be read into objects" : "Command: an instruction, like “change it to …”"}</label>
            ))}
          </fieldset>
          <label htmlFor="more-words" className="text-xs font-medium">{add.kind === "command" ? "Add a command" : "Add more words"}</label>
          <textarea id="more-words" value={add.value} rows={4} onChange={(e) => add.setValue(e.target.value)} aria-describedby="more-words-count" className={FIELD} />
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-muted-foreground"><span className="sr-only">Language of these words</span>
              <select value={add.language} onChange={(e) => add.setLanguage(e.target.value)} className={`${FIELD} scribe-select min-h-11 w-auto`}>{DOC_LANGUAGES.map((l) => <option key={l} value={l}>{languageOption(l, doc.subject)}</option>)}</select></label>
            <span id="more-words-count" className={`text-[11px] ${add.count > add.max ? "text-[#b84e4e]" : "text-muted-foreground"}`}>{add.count} of {add.max} characters</span>
            <button type="submit" disabled={add.value.trim() === "" || add.count > add.max} className={PRIMARY}>{add.kind === "command" ? "Add command" : "Add words"}</button>
          </div>
          <p className="text-[11px] text-muted-foreground">Saving words does not compile them. {add.kind === "command" ? `A command is kept as words of the kind “${KIND_WORDS.command}” and is carried out the next time you compile.` : "Compile again to read them."}</p>
        </form>
      )}
    </section>
  )
}

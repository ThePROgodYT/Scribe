"use client"

import { ExamInProgressNotice, isExamInProgress } from "./exam-in-progress"
import { useEffect, useId, useState } from "react"
import Link from "next/link"
import { FilePlus2, Loader2 } from "lucide-react"
import { MiniLabel, SubjectMark } from "@/components/scribe/primitives"
import { useSession } from "@/components/scribe/session-provider"
import type { CompilerStatus } from "@/lib/api/compiler"
import type { DocumentSummary } from "@/lib/api/documents"
import { ApiError } from "@/lib/api/errors"
import { statusName, subjectName } from "@/lib/documents/labels"
import { engineReason, errorWords, isAborted } from "@/lib/documents/messages"
import { timeWords } from "@/lib/documents/objects"
import { DEFENCE_SUBJECTS, EXAMPLES, SUBJECT_INFO } from "@/lib/subjects"
import type { SubjectKey } from "@/lib/types"

const LINK = "inline-flex min-h-11 items-center gap-2 rounded-lg px-4 text-xs focus-visible:outline-2 focus-visible:outline-offset-2"
const SHOWN = 5

type Own = { phase: "loading" } | { phase: "ready"; items: DocumentSummary[]; more: boolean } | { phase: "error"; error: ApiError }

/**
 * One subject, said truthfully: what SCRIBE reads and does not read for it (from the compiler's own table), a labelled example made of real
 * words from its tests, and the person's own documents of that subject from the documents API. Nothing on this page is computed: the example
 * is labelled so, and "Try this example" only opens the create form with the words in it.
 */
export function SubjectWorkspace({ subject }: { subject: SubjectKey }) {
  const { api } = useSession()
  const id = useId()
  const info = SUBJECT_INFO[subject]
  const example = EXAMPLES[subject]
  const name = subjectName(subject)
  const [own, setOwn] = useState<Own>({ phase: "loading" })
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<CompilerStatus | null>(null)
  const [statusFailed, setStatusFailed] = useState(false)

  useEffect(() => {
    const c = new AbortController()
    setOwn({ phase: "loading" })
    api.documents.list({ subject, sort: "updated", limit: SHOWN + 1, bin: false }, c.signal).then(
      (page) => setOwn({ phase: "ready", items: page.items.slice(0, SHOWN), more: page.items.length > SHOWN || page.next_cursor !== null }),
      (e: unknown) => { if (!isAborted(e)) setOwn({ phase: "error", error: e instanceof ApiError ? e : new ApiError("protocol", null) }) },
    )
    return () => c.abort()
  }, [api, subject, attempt])

  useEffect(() => {
    const c = new AbortController()
    setStatus(null)
    setStatusFailed(false)
    api.compiler.status(c.signal).then(setStatus, (e: unknown) => { if (!isAborted(e)) setStatusFailed(true) })
    return () => c.abort()
  }, [api])

  const serverLine = statusFailed ? "Whether this server can compile could not be checked."
    : status === null ? "Checking what this server can compile…"
    : !status.available ? `Compiling is not available on this server. ${engineReason(status.reason ?? undefined)} Your words are kept as you write them.`
    : status.subjects.includes(subject) ? `Compiling is available on this server, and it has a reader for ${name}.`
    : `Compiling is available on this server, but it has no reader for ${name}: your words are kept as written.`

  return (
    <div className="mx-auto max-w-[900px]" data-subject={subject}>
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="flex items-center gap-3">
          <SubjectMark subject={subject} size="lg" />
          <div>
            <MiniLabel>{name}</MiniLabel>
            <h2 className="mt-1.5 text-[25px] font-semibold tracking-[-.04em]">{name} in SCRIBE</h2>
            <p className="mt-1.5 max-w-[620px] text-[13px] leading-5 text-muted-foreground">{info.reader ? `SCRIBE has a reader for ${name}: it turns your words into objects and checks them as far as it can.` : `SCRIBE has no reader for ${name} yet. Your words are kept exactly as you write them.`}</p>
          </div>
        </div>
        <Link href={`/app/create?subject=${subject}`} className={`${LINK} w-fit bg-[#4458d6] text-white hover:bg-[#384bbf]`}><FilePlus2 className="size-3.5" aria-hidden="true" />New document in this subject</Link>
      </div>

      <section aria-labelledby={`${id}-reads`} className="scribe-panel p-4 sm:p-5">
        <h3 id={`${id}-reads`} className="text-sm font-semibold">What SCRIBE does for {name}</h3>
        <dl className="mt-3 grid gap-x-4 gap-y-1 text-[13px] leading-5 sm:grid-cols-[170px_minmax(0,1fr)] sm:gap-y-3">
          <dt className="font-medium">What it reads</dt><dd data-reads className="mb-2 text-muted-foreground sm:mb-0">{info.reads}</dd>
          <dt className="font-medium">What it makes</dt><dd className="mb-2 text-muted-foreground sm:mb-0">{info.makes}</dd>
          <dt className="font-medium">What it does not read</dt><dd data-not-read className="text-muted-foreground">{info.notRead}</dd>
        </dl>
        <p role="status" data-server-line className="mt-3 text-xs text-muted-foreground">{serverLine}</p>
      </section>

      <section aria-labelledby={`${id}-more`} data-more className="scribe-panel mt-4 p-4 sm:p-5">
        <h3 id={`${id}-more`} className="text-sm font-semibold">What else works for {name} documents</h3>
        <ul className="mt-2 flex flex-col gap-2 text-[13px] leading-5 text-muted-foreground">
          <li data-export-note><span className="font-medium text-foreground">Export. </span>Any {name} document can be exported from its page as Word, PDF, LaTeX, HTML or Markdown. The file says what was checked and what was not.</li>
          <li data-defence-note>{DEFENCE_SUBJECTS.includes(subject as never)
            ? <><span className="font-medium text-foreground">Oral defence (experimental). </span>Practise explaining a compiled {name} document in your own words. It compares your answer with a rule by patterns of English words, quotes you, and gives no score. <Link href="/app/oral-defence" className="inline-flex min-h-11 items-center underline underline-offset-2">Open oral defence</Link></>
            : <><span className="font-medium text-foreground">Oral defence (experimental). </span>It has no questions for {name} yet.</>}</li>
          <li><span className="font-medium text-foreground">Knowledge graph. </span>Off until you turn it on: concepts you add and evidence you choose to keep, never a measure of how well you know them. <Link href="/app/knowledge" className="inline-flex min-h-11 items-center underline underline-offset-2">Open the knowledge graph</Link></li>
        </ul>
      </section>

      <section aria-labelledby={`${id}-ex`} className="scribe-panel mt-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id={`${id}-ex`} className="text-sm font-semibold">An example</h3>
          {example && <span data-example-label className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">Example, not computed</span>}
        </div>
        {example ? (
          <>
            <p className="mt-2 text-xs text-muted-foreground">Real words from SCRIBE&apos;s own tests of its {name} reader. Nothing on this page was computed from them.</p>
            <blockquote lang={example.language} data-example-words className="mt-3 rounded-lg border-l-2 border-border bg-muted/30 px-3 py-2 text-[13px] leading-6">{example.words}</blockquote>
            <details className="mt-3 text-xs">
              <summary className="min-h-11 cursor-pointer py-3 font-medium focus-visible:outline-2 focus-visible:outline-offset-2">What the compiler said for these words in its tests</summary>
              <p data-recorded className="rounded-lg bg-muted/30 px-3 py-2 leading-5">{example.recorded}</p>
              <p className="mt-1 text-muted-foreground">Recorded from a test run. This page did not compute it, and your own words may give a different answer.</p>
            </details>
            <Link href={`/app/create?subject=${subject}&example=1`} className={`${LINK} mt-2 border border-border hover:bg-muted`}>Try this example</Link>
            <p className="mt-1 text-xs text-muted-foreground">This opens the new-document form with these words in it. Nothing is created until you press Create document.</p>
          </>
        ) : (
          <p data-no-example className="mt-2 text-xs text-muted-foreground">There is no example for {name}: SCRIBE has no reader for it, so there is nothing it would read or show. You can still write notes in {name} and they are kept exactly as written.</p>
        )}
      </section>

      <section aria-labelledby={`${id}-own`} className="scribe-panel mt-4 p-4 sm:p-5">
        <h3 id={`${id}-own`} className="text-sm font-semibold">Your {name} documents</h3>
        {own.phase === "loading" && <p role="status" className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />Looking for your documents…</p>}
        {own.phase === "error" && isExamInProgress(own.error) && <ExamInProgressNotice className="mt-3" />}
        {own.phase === "error" && !isExamInProgress(own.error) && (
          <div role="alert" className="mt-3 text-xs">
            <p>Your documents could not be loaded. {errorWords(own.error)}</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className={`${LINK} mt-2 border border-border hover:bg-muted`}>Try again</button>
          </div>
        )}
        {own.phase === "ready" && own.items.length === 0 && <p data-none className="mt-3 text-xs text-muted-foreground">You have no {name} documents yet.</p>}
        {own.phase === "ready" && own.items.length > 0 && (
          <>
            <ul className="mt-3 flex flex-col gap-2">
              {own.items.map((d) => (
                <li key={d.id}>
                  <Link href={`/app/document/${encodeURIComponent(d.id)}`} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 rounded-lg border border-border px-3 py-2 text-xs hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-2">
                    <span className="font-medium">{d.title}</span>
                    <span className="text-muted-foreground">{statusName(d.status)} · updated {timeWords(d.updated_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <Link href={`/app/documents?subject=${subject}`} className={`${LINK} mt-2 text-[#4e61d4] hover:underline dark:text-[#aeb8ff]`}>{own.more ? `See all your ${name} documents` : "Open these in the library"}</Link>
          </>
        )}
      </section>
    </div>
  )
}

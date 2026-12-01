"use client"

import { ExamInProgressNotice, isExamInProgress } from "./exam-in-progress"
import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"
import { BookOpen, Clock3, FilePlus2, FolderOpen, Loader2, Plus, Star } from "lucide-react"
import { motion } from "framer-motion"
import { MiniLabel, StatusDot, SubjectMark } from "@/components/scribe/primitives"
import { useAccount } from "@/components/scribe/account-provider"
import { useSession } from "@/components/scribe/session-provider"
import { SUBJECTS, type DocumentSummary } from "@/lib/api/documents"
import { ApiError } from "@/lib/api/errors"
import { isSubject, statusName, subjectName } from "@/lib/documents/labels"
import { errorWords, isAborted } from "@/lib/documents/messages"
import { timeWords } from "@/lib/documents/objects"

type Recent = { status: "loading" } | { status: "ready"; items: DocumentSummary[]; more: boolean } | { status: "error"; error: ApiError }

function NotAvailable({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[14px] border border-dashed border-border bg-card p-4">
      <h4 className="text-sm font-medium">{title}</h4>
      <p className="mt-1 text-xs leading-5 text-muted-foreground"><span className="font-medium text-foreground/80">Not available yet.</span> {children}</p>
    </div>
  )
}

export function Dashboard() {
  const { me } = useAccount()
  const { api } = useSession()
  const name = me?.display_name?.trim()
  const [recent, setRecent] = useState<Recent>({ status: "loading" })
  const controller = useRef<AbortController | null>(null)

  const load = useCallback(() => {
    controller.current?.abort()
    const c = new AbortController()
    controller.current = c
    setRecent({ status: "loading" })
    // the newest changes first; first page only (a longer list is the library's job)
    api.documents
      .list({ sort: "updated", limit: 5 }, c.signal)
      .then((page) => { if (!c.signal.aborted) setRecent({ status: "ready", items: page.items, more: page.next_cursor !== null }) })
      .catch((e: unknown) => { if (c.signal.aborted || isAborted(e)) return; setRecent({ status: "error", error: e instanceof ApiError ? e : new ApiError("protocol", null) }) })
  }, [api])
  useEffect(() => {
    load()
    return () => controller.current?.abort()
  }, [load])

  const latest = recent.status === "ready" ? recent.items[0] : undefined
  const quick = [
    { title: "New academic document", detail: "Write it in your own words", href: "/app/create", icon: FilePlus2, tint: "#eef0ff", color: "#5266d6" },
    { title: "All documents", detail: "Search, filter and tidy up", href: "/app/documents", icon: FolderOpen, tint: "#f3edf9", color: "#966caf" },
    latest
      ? { title: "Continue recent work", detail: latest.title, href: `/app/document/${encodeURIComponent(latest.id)}`, icon: Clock3, tint: "#eaf4ef", color: "#4b9a77" }
      : { title: "Continue recent work", detail: recent.status === "loading" ? "Looking for your latest document…" : "You have no documents yet", href: null, icon: Clock3, tint: "#eaf4ef", color: "#4b9a77" },
    { title: "Start examination", detail: "Example workspace, not connected yet", href: "/app/exam", icon: BookOpen, tint: "#f8f0e8", color: "#b57b48" },
  ]

  return (
    <div className="mx-auto max-w-[1180px]">
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <div>
          <p className="text-sm text-muted-foreground">Welcome back</p>
          <h2 className="mt-2 break-words text-[28px] font-semibold tracking-[-.045em] sm:text-[34px]">{name ? `Hello, ${name}.` : "Hello."}</h2>
          <p className="mt-2 text-[15px] text-muted-foreground">What would you like to make sense of today?</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/demo" className="inline-flex min-h-11 w-fit items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium hover:bg-muted">Try the SCRIBE demo</Link>
          <Link href="/app/create" className="inline-flex min-h-11 w-fit items-center gap-2 rounded-xl bg-[#4458d6] px-4 text-sm text-white hover:bg-[#384bbf]"><Plus className="size-4" />New document</Link>
        </div>
      </motion.div>

      <section aria-labelledby="quick-actions-title">
        <div className="mb-3"><MiniLabel>Pick up where you left off</MiniLabel><h3 id="quick-actions-title" className="sr-only">Quick actions</h3></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {quick.map((a) => {
            const Icon = a.icon
            const body = (
              <>
                <span className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: a.tint, color: a.color }} aria-hidden="true"><Icon className="size-[18px]" strokeWidth={1.7} /></span>
                <span className="min-w-0"><span className="block text-[13px] font-medium">{a.title}</span><span className="mt-0.5 block truncate text-xs text-muted-foreground">{a.detail}</span></span>
              </>
            )
            const cls = "flex min-h-[72px] items-center gap-3 rounded-[14px] border border-border bg-card p-3.5"
            return a.href ? <Link key={a.title} href={a.href} className={`${cls} hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-2`}>{body}</Link> : <div key={a.title} className={`${cls} opacity-70`}>{body}</div>
          })}
        </div>
      </section>

      <div className="mt-9 grid gap-7 lg:grid-cols-[minmax(0,1.65fr)_minmax(280px,.85fr)]">
        <section aria-labelledby="recent-documents-title">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div><MiniLabel>Last updated</MiniLabel><h3 id="recent-documents-title" className="mt-1.5 text-[17px] font-semibold tracking-[-.02em]">Your documents</h3></div>
            <Link href="/app/documents" className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-xs font-medium text-muted-foreground hover:text-foreground">View all</Link>
          </div>
          <div aria-busy={recent.status === "loading"}>
            {recent.status === "loading" && <p role="status" className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Loading your documents…</p>}
            {recent.status === "error" && isExamInProgress(recent.error) && <ExamInProgressNotice />}
            {recent.status === "error" && !isExamInProgress(recent.error) && (
              <div role="alert" className="rounded-xl border border-border bg-card p-5">
                <h4 className="text-sm font-semibold">{recent.error.kind === "network" || recent.error.kind === "timeout" ? "The server could not be reached" : "Your documents could not be loaded"}</h4>
                <p className="mt-1 text-xs text-muted-foreground">{errorWords(recent.error)}</p>
                <button type="button" onClick={load} className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf]">Try again</button>
              </div>
            )}
            {recent.status === "ready" && recent.items.length === 0 && (
              <div className="rounded-[14px] border border-dashed border-border bg-card p-6 text-center">
                <h4 className="text-sm font-semibold">You have no documents yet</h4>
                <p className="mt-1.5 text-xs text-muted-foreground">Write down what you know in your own words, and SCRIBE keeps it.</p>
                <Link href="/app/create" className="mt-3 inline-flex min-h-11 items-center gap-1 text-xs font-medium text-[#4f62cd] hover:underline"><FilePlus2 className="size-3.5" />Create a document</Link>
              </div>
            )}
            {recent.status === "ready" && recent.items.length > 0 && (
              <>
                <ul className="flex flex-col gap-2">
                  {recent.items.map((d) => (
                    <li key={d.id}>
                      <Link href={`/app/document/${encodeURIComponent(d.id)}`} className="flex min-h-[64px] items-center gap-3 rounded-xl border border-border bg-card p-3 hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2">
                        <SubjectMark subject={isSubject(d.subject) ? d.subject : "humanities"} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-[13px] font-medium"><span className="min-w-0 break-words">{d.title}</span>{d.favourite && <Star className="size-3.5 shrink-0 fill-current text-[#806a30]" aria-label="Favourite" />}</span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                            <span>{subjectName(d.subject)}</span><StatusDot label={statusName(d.status)} tone={d.status === "ready" ? "green" : d.status === "needs-review" ? "amber" : "gray"} />
                            <span>{d.object_count} {d.object_count === 1 ? "object" : "objects"}</span><span>Updated <time dateTime={d.updated_at}>{timeWords(d.updated_at)}</time></span>
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">{recent.more ? `Your ${recent.items.length} most recently updated documents. There are more in the library.` : `${recent.items.length} ${recent.items.length === 1 ? "document" : "documents"}.`}</p>
              </>
            )}
          </div>
        </section>

        <div className="flex flex-col gap-6">
        <section aria-labelledby="graph-title" className="flex flex-col gap-3">
          <div><MiniLabel>Practice</MiniLabel><h3 id="graph-title" className="mt-1.5 text-[17px] font-semibold tracking-[-.02em]">Knowledge graph</h3></div>
          <div data-graph-card className="rounded-[14px] border border-border bg-card p-4">
            <p className="text-xs leading-5 text-muted-foreground">Off until you turn it on. It holds only the concepts you add and the evidence you choose to keep, and it never says how well you know something. Not for students under 18 yet.</p>
            <Link href="/app/knowledge" className="mt-2 inline-flex min-h-11 items-center text-xs font-medium text-[#4e61d4] hover:underline dark:text-[#aeb8ff]">Open the knowledge graph</Link>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">Oral defence (experimental) lets you practise explaining a document: <Link href="/app/oral-defence" className="inline-flex min-h-11 items-center font-medium text-[#4e61d4] hover:underline dark:text-[#aeb8ff]">open it</Link>.</p>
          </div>
        </section>
        <section aria-labelledby="not-yet-title" className="flex flex-col gap-3">
          <div><MiniLabel>Coming later</MiniLabel><h3 id="not-yet-title" className="mt-1.5 text-[17px] font-semibold tracking-[-.02em]">Not connected to your account</h3></div>
          <NotAvailable title="Learning insights">Suggestions from your own work will appear here. None are made yet.</NotAvailable>
          <NotAvailable title="Recent activity">A record of what you did will appear here. For now, the history of each document is on its page.</NotAvailable>
        </section>
        </div>
      </div>

      <section className="mt-10 border-t border-border pt-7" aria-labelledby="by-subject-title">
        <MiniLabel>Find by subject</MiniLabel>
        <h3 id="by-subject-title" className="mt-1.5 text-[17px] font-semibold tracking-[-.02em]">Your documents, by subject</h3>
        <div className="mt-4 flex flex-wrap gap-2">
          {SUBJECTS.map((s) => (
            <Link key={s} href={`/app/documents?subject=${s}`} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs hover:bg-muted/50"><SubjectMark subject={s} size="sm" />{subjectName(s)}</Link>
          ))}
        </div>
      </section>
    </div>
  )
}

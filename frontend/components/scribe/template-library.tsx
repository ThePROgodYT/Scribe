"use client"

import { useId, useMemo, useState } from "react"
import Link from "next/link"
import { ArrowRight, BookOpen, Search, Sparkles } from "lucide-react"
import { MiniLabel, SubjectMark } from "@/components/scribe/primitives"
import { subjectName } from "@/lib/documents/labels"
import { TEMPLATES } from "@/lib/subjects"

/**
 * Starting points, not documents. Choosing one opens the new-document form with the subject and a suggested title, and shows the questions as
 * guidance beside it. The questions are never put into the person's words and are never stored. Only subjects with a reader are here, and
 * each text promises only what that reader does (backend/README.md, Compiler).
 */
export function TemplateLibrary() {
  const id = useId()
  const [query, setQuery] = useState("")
  const [selectedId, setSelectedId] = useState(TEMPLATES[0].id)
  const filtered = useMemo(() => TEMPLATES.filter((t) => `${t.title} ${t.kind} ${t.description} ${subjectName(t.subject)}`.toLowerCase().includes(query.trim().toLowerCase())), [query])
  const selected = TEMPLATES.find((t) => t.id === selectedId) ?? TEMPLATES[0]

  return (
    <div className="mx-auto max-w-[1100px]">
      <div className="mb-6">
        <MiniLabel>Starting points</MiniLabel>
        <h2 className="mt-2 text-[26px] font-semibold tracking-[-.04em]">Templates</h2>
        <p className="mt-1.5 max-w-[620px] text-sm leading-6 text-muted-foreground">A template opens the new-document form with a subject and a title to start from, and some questions to think about while you write. It adds no words: what you write is yours. Chemistry, biology, geography and engineering have no template because SCRIBE has no reader for them yet: it only keeps those words.</p>
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <section aria-label="Templates">
          <label htmlFor={`${id}-q`} className="mb-3 flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3"><Search className="size-4 text-muted-foreground" aria-hidden="true" /><span className="sr-only">Search templates</span><input id={`${id}-q`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search templates" className="min-h-11 min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground" /></label>
          <p role="status" className="sr-only">{filtered.length} {filtered.length === 1 ? "template" : "templates"} shown.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {filtered.map((t) => (
              <button key={t.id} type="button" onClick={() => setSelectedId(t.id)} aria-pressed={selected.id === t.id} className={`scribe-panel min-h-11 p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${selected.id === t.id ? "border-[#a3ace7] bg-[#fbfbff] dark:bg-[#25283a]" : "hover:bg-muted/30"}`}>
                <div className="flex items-center justify-between gap-2"><SubjectMark subject={t.subject} size="sm" /><span className="rounded-full bg-muted px-2 py-1 text-[11px] text-muted-foreground">{t.kind}</span></div>
                <h3 className="mt-4 text-sm font-semibold">{t.title}</h3>
                <p className="mt-1 text-[11px] text-muted-foreground">{subjectName(t.subject)}</p>
                <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{t.description}</p>
              </button>
            ))}
          </div>
          {filtered.length === 0 && <div className="scribe-panel p-8 text-center"><BookOpen className="mx-auto size-5 text-muted-foreground" aria-hidden="true" /><p className="mt-3 text-xs font-medium">No matching templates</p><p className="mt-1 text-xs text-muted-foreground">Try a subject or a kind of work.</p></div>}
        </section>
        <aside aria-labelledby={`${id}-sel`} className="scribe-panel h-fit p-4 sm:p-5">
          <div className="flex items-center gap-2"><Sparkles className="size-4 text-[#6574d3]" aria-hidden="true" /><MiniLabel>Selected starting point</MiniLabel></div>
          <div className="mt-4 flex items-center gap-2"><SubjectMark subject={selected.subject} size="sm" /><div><h3 id={`${id}-sel`} className="text-sm font-semibold">{selected.title}</h3><p className="text-[11px] text-muted-foreground">{subjectName(selected.subject)} · {selected.kind}</p></div></div>
          <p className="mt-4 text-xs leading-5 text-muted-foreground">{selected.description}</p>
          <div className="mt-4 rounded-xl bg-muted/35 p-3">
            <h4 className="text-[11px] font-semibold uppercase tracking-[.1em] text-muted-foreground">Questions to think about</h4>
            <ul className="mt-2 list-disc pl-4 text-xs leading-5">{selected.prompts.map((p) => <li key={p}>{p}</li>)}</ul>
          </div>
          <Link href={`/app/create?template=${selected.id}`} className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2">Start a document from this<ArrowRight className="size-3.5" aria-hidden="true" /></Link>
          <p className="mt-2 text-center text-[11px] text-muted-foreground">Nothing is created until you press Create document. The questions are not saved.</p>
        </aside>
      </div>
    </div>
  )
}

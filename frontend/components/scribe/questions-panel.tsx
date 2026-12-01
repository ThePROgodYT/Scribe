"use client"

import { useId, useRef, useState } from "react"
import { MathView } from "@/components/scribe/object-view"
import { WhereLinks } from "@/components/scribe/verdict"
import type { Question } from "@/lib/api/compiler"
import type { ApiObject } from "@/lib/api/documents"
import { countChars } from "@/lib/documents/labels"
import { errorWords } from "@/lib/documents/messages"
import { objectLabel } from "@/lib/documents/objects"
import type { WriteResult } from "@/lib/documents/use-document"

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
const FIELD = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-1"

type Answer = { reading: 1 | 2 } | { text: string }

function QuestionItem({ q, objects, busy, onAnswer, afterAnswer }: { q: Question; objects: ApiObject[]; busy: boolean; onAnswer: (objectId: string, a: Answer) => Promise<WriteResult>; afterAnswer: () => void }) {
  const [text, setText] = useState("")
  const [problem, setProblem] = useState("")
  const [sending, setSending] = useState(false)
  const id = useId()
  const target = objects.find((o) => o.id === q.object_id)
  const label = target ? objectLabel(target) : "an object that is no longer there"
  const send = async (a: Answer) => {
    if (sending) return
    setSending(true)
    setProblem("")
    const r = await onAnswer(q.object_id, a)
    setSending(false)
    if (r.ok) { setText(""); afterAnswer(); return }
    if (!r.conflict && r.error) setProblem(`${errorWords(r.error)} Your answer is still here.`)
  }
  const chars = countChars(text)
  return (
    <li data-nav data-question data-where={`Question about ${label}`} className="rounded-xl border-2 border-[#4458d6] bg-card p-4">
      <h4 data-focus tabIndex={-1} className="text-sm font-semibold outline-none">{q.kind === "conflict" ? "Two places disagree" : "A question about"} {q.kind === "conflict" ? "" : label}</h4>
      <p className="mt-1 break-words text-sm">{q.text}</p>
      {q.why && <p className="mt-1 break-words text-xs text-muted-foreground"><span className="font-medium text-foreground">{q.kind === "conflict" ? "Why: " : "Why the readings differ: "}</span>{q.why}</p>}
      {q.where.length > 0 && <WhereLinks where={q.where} objects={objects} />}
      {q.readings.length > 0 && (
        <ol className="mt-3 grid gap-3 sm:grid-cols-2" aria-label="The readings">
          {q.readings.map((r) => (
            <li key={r.number} className="rounded-lg border border-border p-3">
              <p className="text-xs font-medium">Reading {r.number}: {r.label}</p>
              {r.latex && <MathView latex={r.latex} />}
              {r.speech && <p className="mt-1 break-words text-xs text-muted-foreground"><span className="font-medium text-foreground">Spoken: </span>{r.speech}</p>}
              {(r.number === 1 || r.number === 2) && <button type="button" disabled={busy || sending} onClick={() => void send({ reading: r.number as 1 | 2 })} aria-label={`Choose reading ${r.number} for ${label}`} className={`${BTN} mt-2`}>Choose reading {r.number}</button>}
            </li>
          ))}
        </ol>
      )}
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim() && chars <= 200) void send({ text }) }} className="mt-3 flex flex-col gap-2">
        <label htmlFor={`${id}-a`} className="text-xs font-medium">{q.readings.length > 0 ? "Or type your own answer" : "Type your answer"}</label>
        <input id={`${id}-a`} value={text} onChange={(e) => { setText(e.target.value); setProblem("") }} aria-describedby={`${id}-n`} aria-label={`Your answer about ${label}`} className={`${FIELD} min-h-11`} />
        <p id={`${id}-n`} className={`text-xs ${chars > 200 ? "text-destructive" : "text-muted-foreground"}`}>{chars} of 200 characters. Your answer is kept as words, and the object cites it.</p>
        <div><button type="submit" disabled={busy || sending || text.trim() === "" || chars > 200} className="inline-flex min-h-11 items-center rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50">{sending ? "Sending…" : "Send answer"}</button></div>
        {problem && <p role="alert" className="text-xs text-destructive">{problem}</p>}
      </form>
    </li>
  )
}

/** Open questions: the student's own words are in the object, not one of the readings. Choosing or typing is recorded as words. */
export function QuestionsPanel({ questions, objects, busy, onAnswer }: { questions: Question[]; objects: ApiObject[]; busy: boolean; onAnswer: (objectId: string, a: Answer) => Promise<WriteResult> }) {
  const heading = useRef<HTMLHeadingElement>(null)
  if (questions.length === 0) return null
  return (
    <section aria-labelledby="questions-title" className="mt-8" data-questions>
      <h3 id="questions-title" ref={heading} tabIndex={-1} className="text-[17px] font-semibold tracking-[-.02em] outline-none">{questions.length === 1 ? "1 question needs your answer" : `${questions.length} questions need your answer`}</h3>
      <p className="mt-1 text-xs text-muted-foreground">Until you answer, the object shows your own words, not one of the readings. SCRIBE does not guess.</p>
      <ol className="mt-3 flex flex-col gap-3">
        {questions.map((q, i) => <QuestionItem key={`${q.object_id}|${q.text}|${i}`} q={q} objects={objects} busy={busy} onAnswer={onAnswer} afterAnswer={() => window.setTimeout(() => (heading.current ?? document.getElementById("objects-title"))?.focus(), 0)} />)}
      </ol>
    </section>
  )
}

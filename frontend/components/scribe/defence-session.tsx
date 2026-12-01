"use client"

import { useEffect, useId, useRef, useState } from "react"
import { Check, CircleHelp, Loader2, Minus } from "lucide-react"
import { Dictation } from "@/components/scribe/dictation"
import { KeepEvidence } from "@/components/scribe/keep-evidence"
import { Problem } from "@/components/scribe/problem"
import { useSession } from "@/components/scribe/session-provider"
import { intentFor, outcomeUnknown, settleIntent } from "@/lib/api/intent"
import { ApiError } from "@/lib/api/errors"
import type { DefenceAnswer, DefenceQuestion, DefenceSession } from "@/lib/api/practice"
import { DOC_LANGUAGES } from "@/lib/api/documents"
import { countChars, languageName } from "@/lib/documents/labels"
import { isAborted } from "@/lib/documents/messages"
import { timeWords } from "@/lib/documents/objects"
import { useStoredState } from "@/lib/documents/use-stored-state"
import { recognitionLang } from "@/lib/speech/browser"

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
const FIELD = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-1"

/** Said once under every feedback, next to the service's own label: what the rules can and cannot tell. */
export const FEEDBACK_CAVEAT = "These are patterns of English words, compared with the points of one rule. A point that is not found may still be in your answer in other words, and a point that is found may be there by chance. This is not a grade: there is no score and no pass or fail."

const LEVEL: Record<string, string> = { recall: "Recall: say what it is", explain: "Explain: say why" }

/** Feedback exactly as the service gives it: which points were found (with the student's own words quoted), which were not, and which could not be checked. */
export function Feedback({ answer }: { answer: DefenceAnswer }) {
  const f = answer.feedback
  return (
    <div data-feedback className="mt-2 rounded-lg border border-dashed border-border p-3 text-xs leading-5">
      <p className="font-medium">Feedback on this answer</p>
      <p className="mt-1 text-muted-foreground">You wrote ({languageName(answer.language)}):</p>
      <blockquote data-student-words lang={answer.language} className="mt-1 whitespace-pre-wrap break-words rounded-md border-l-2 border-border bg-muted/30 px-3 py-2 text-[13px]">{answer.text}</blockquote>
      {!f.read ? (
        <p data-not-read className="mt-2">This answer was not read. The rules read English only, so no point was checked. Your words are kept exactly as you wrote them.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {f.points.map((p) => (
            <li key={p.id} data-point={p.id} data-present={String(p.present)} className="rounded-md border border-border/70 p-2">
              <p className="flex items-start gap-2 font-medium">
                {p.present === true ? <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> : p.present === false ? <Minus className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> : <CircleHelp className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />}
                <span className="min-w-0 break-words">{p.name}: {p.present === true ? "found in your words" : p.present === false ? "not found in your words" : "not checked"}</span>
              </p>
              {p.present === true && p.quotes.map((q, i) => <blockquote key={i} data-quote className="mt-1 whitespace-pre-wrap break-words border-l-2 border-border pl-2 text-muted-foreground">You wrote: “{q}”</blockquote>)}
              {p.present === false && p.hint && <p className="mt-1 break-words text-muted-foreground">To think about: {p.hint}</p>}
            </li>
          ))}
        </ul>
      )}
      <p data-caveat className="mt-2 text-muted-foreground">{FEEDBACK_CAVEAT}</p>
    </div>
  )
}

function AnswerBox({ session, question, onSession, announce }: { session: DefenceSession; question: DefenceQuestion; onSession: (s: DefenceSession) => void; announce: (m: string) => void }) {
  const { api, session: auth } = useSession()
  const uid = useId()
  const text = useStoredState<string>(`defence:${session.id}:${question.key}`, "")
  const language = useStoredState<string>(`defence:${session.id}:${question.key}:language`, "en")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, []) // set again on mount: StrictMode mounts, cleans up and mounts again
  const limit = 5000
  const count = countChars(text.value)
  const scope = `${auth?.userId ?? "none"}:defence-answer:${session.id}:${question.key}`
  const tooLong = count > limit
  const answers = session.answers.filter((a) => a.question === question.key)

  const send = async () => {
    if (text.value === "" || tooLong || sending) return
    const body = { question: question.key, text: text.value, language: language.value }
    const intent = intentFor(scope, JSON.stringify(body))
    setSending(true)
    setError(null)
    try {
      const next = await api.defence.answer(session.id, question.key, text.value, language.value, intent.key)
      settleIntent(scope)
      if (!alive.current) return
      onSession(next)
      text.reset()
      announce(`Your answer to question ${question.number} was sent. The feedback is below it.`)
    } catch (e) {
      if (isAborted(e)) return
      const err = e instanceof ApiError ? e : new ApiError("protocol", null)
      if (!outcomeUnknown(err) && err.kind !== "rate_limited") settleIntent(scope)
      if (alive.current) setError(err)
    } finally { if (alive.current) setSending(false) }
  }

  return (
    <li data-question={question.key} className="rounded-xl border border-border bg-card p-4">
      <p className="text-[11px] font-medium uppercase tracking-[.08em] text-muted-foreground">Question {question.number} of {session.questions.length} · {question.concept} · {LEVEL[question.level] ?? question.level}</p>
      <h4 data-focus tabIndex={-1} className="mt-1 break-words text-[15px] font-semibold outline-none">{question.text}</h4>
      {question.why && <p className="mt-1 break-words text-xs text-muted-foreground">Asked because: {question.why}</p>}
      {answers.map((a) => (
        <div key={a.id} data-answer={a.id} className="mt-3 border-t border-border/70 pt-2">
          <p className="text-[11px] text-muted-foreground">Answer given <time dateTime={a.created_at}>{timeWords(a.created_at)}</time></p>
          <Feedback answer={a} />
          <KeepEvidence
            source={{ documentId: session.document_id, sessionId: session.id, answerId: a.id }} scope={a.id} subject={session.subject} defaultLabel={question.concept}
            buttonLabel="Keep as evidence…" buttonName={`Keep this answer as evidence in your knowledge graph (question ${question.number})`} confirmLabel="Keep this answer"
            intro="This keeps your answer’s words, with which points were found and the time, under a concept. It is kept only because you press the button. It is not a mark of how well you know the concept."
            onDone={announce} />
        </div>
      ))}
      <div className="mt-3">
        <label htmlFor={`${uid}-a`} className="text-xs font-medium">{answers.length ? "Answer this question again" : "Your answer, in your own words"}</label>
        <textarea id={`${uid}-a`} value={text.value} rows={5} onChange={(e) => text.setValue(e.target.value)} aria-describedby={`${uid}-h`} aria-invalid={tooLong || undefined} className={`${FIELD} mt-1 min-h-[120px] leading-6`} />
        <p id={`${uid}-h`} className="mt-1 text-[11px] text-muted-foreground">{count} of {limit} characters. Sent exactly as written, and only when you press Send. {text.restored ? "Your earlier unsent words were kept." : ""}</p>
        {tooLong && <p role="alert" className="mt-1 text-xs text-[#b84e4e]">An answer is at most {limit} characters. Shorten it, or answer in two parts.</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="text-xs text-muted-foreground"><span className="sr-only">Language of your answer</span>
            <select value={language.value} onChange={(e) => language.setValue(e.target.value)} className={`${FIELD} scribe-select min-h-11 w-auto`}>{DOC_LANGUAGES.map((l) => <option key={l} value={l}>{languageName(l)}</option>)}</select></label>
          <Dictation lang={recognitionLang(language.value)} what="your answer" closing="Nothing is sent until you press Send this answer." disabled={sending} onText={(t) => text.setValue(`${text.value}${text.value && !/\s$/.test(text.value) ? " " : ""}${t}`)} />
        </div>
        {language.value !== "en" && <p className="mt-1 text-[11px] text-muted-foreground">The rules read English only. An answer in another language is kept, but not read: no point is checked.</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void send()} disabled={sending || text.value === "" || tooLong} className={PRIMARY}>{sending ? <><Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />Sending…</> : "Send this answer"}</button>
        </div>
        {error && <Problem error={error} onRetry={() => void send()} className="mt-2"><p className="mt-1">Your answer is still in the box.</p></Problem>}
      </div>
    </li>
  )
}

/** One practice session: its questions, what was left out and why, the answers with their feedback, and a box for the next answer. */
export function SessionView({ session, onSession, onBack }: { session: DefenceSession; onSession: (s: DefenceSession) => void; onBack: () => void }) {
  const [message, setMessage] = useState("")
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [session.id])
  return (
    <section aria-labelledby="session-title" data-session={session.id}>
      <button type="button" onClick={onBack} className={`${BTN} mb-2`}>Back to the sessions of this document</button>
      <h3 id="session-title" ref={heading} tabIndex={-1} className="text-lg font-semibold outline-none">Practice session on “{session.document_title}”</h3>
      <p className="mt-1 text-xs text-muted-foreground">Started <time dateTime={session.created_at}>{timeWords(session.created_at)}</time> from version {session.document_version} of the document · {session.questions.length} {session.questions.length === 1 ? "question" : "questions"}.</p>
      <p data-service-label className="mt-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">{session.label}</p>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">{message}</div>
      {message && <p aria-hidden="true" className="mt-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">{message}</p>}
      <ol className="mt-4 flex flex-col gap-3">{session.questions.map((q) => <AnswerBox key={q.key} session={session} question={q} onSession={onSession} announce={setMessage} />)}</ol>
      {session.left_out.length > 0 && (
        <section aria-labelledby="left-out" data-left-out className="mt-5 rounded-xl border border-dashed border-border p-4">
          <h4 id="left-out" className="text-sm font-semibold">Not asked, and why</h4>
          <p className="mt-1 text-xs text-muted-foreground">A question is asked only about what SCRIBE has read and checked in your document. These were left out.</p>
          <ul className="mt-2 flex flex-col gap-2 text-xs">{session.left_out.map((l, i) => <li key={i} className="break-words"><span className="font-medium">{l.question}</span>{l.why ? <span className="text-muted-foreground"> — {l.why}</span> : null}</li>)}</ul>
        </section>
      )}
    </section>
  )
}

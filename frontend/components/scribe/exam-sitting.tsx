"use client"

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { ConfirmDialog } from "@/components/scribe/confirm-dialog"
import { Dictation } from "@/components/scribe/dictation"
import { LeaveGuard } from "@/components/scribe/leave-guard"
import { ObjectBody } from "@/components/scribe/object-view"
import { BTN, BTN_DANGER, BTN_MAIN, INPUT, PANEL, Trouble, useExamsApi, useRemaining, whenText } from "@/components/scribe/exam-common"
import { useSession } from "@/components/scribe/session-provider"
import type { Exam, ExamNotice, ExamState } from "@/lib/api/exams"
import { canSpeak, speak, stopSpeaking } from "@/lib/speech/browser"
import { showAsText } from "@/lib/documents/objects"
import { Sitting, sittingFor, browserEnv, type Snapshot } from "@/lib/exam/sitting"
import { ANNOUNCE_WORDS, STATE_WORDS, clockText, spokenTime, timeAnnouncement, type AnnounceMode } from "@/lib/exam/words"

export const MODE_WORDS = { scribe: "Scribe mode", assessment: "Assessment mode" } as const
const MODE_MEANS = {
  scribe: "SCRIBE writes down and formats what you say or type, exactly as you give it.",
  assessment: "SCRIBE writes down what you say or type, and keeps it. It adds nothing of its own.",
} as const

/** The Sitting of this account for this exam, kept for as long as this tab lives (so moving to another page and back loses nothing). */
export function useSittingOf(examId: string): Sitting {
  const api = useExamsApi()
  const { session } = useSession()
  const user = session?.userId ?? "nobody"
  const sitting = useMemo(() => sittingFor(user, examId, () => new Sitting(api, examId, browserEnv())), [api, user, examId])
  useEffect(() => { sitting.attach(); return () => sitting.detach() }, [sitting])
  return sitting
}

// ---------------------------------------------------------------- the notice and "ready"
export function NoticeBlock({ notice }: { notice: ExamNotice }) {
  const list = (items: string[]) => <ul className="mt-1 list-disc space-y-1 pl-5">{items.map((t) => <li key={t}>{t}</li>)}</ul>
  return (
    <div className="space-y-4 text-sm leading-6">
      <p>{notice.closed}</p>
      <section aria-labelledby="n-rec"><h3 id="n-rec" className="text-[13px] font-semibold">What is recorded</h3>{list(notice.recorded)}</section>
      <section aria-labelledby="n-not"><h3 id="n-not" className="text-[13px] font-semibold">What is not recorded</h3>{list(notice.not_recorded)}</section>
      <section aria-labelledby="n-nev"><h3 id="n-nev" className="text-[13px] font-semibold">What SCRIBE will not do</h3>{list(notice.never)}</section>
      <p>{notice.kept}</p>
    </div>
  )
}

function ReadyPanel({ exam, sitting, snap }: { exam: Exam; sitting: Sitting; snap: Snapshot }) {
  const [understood, setUnderstood] = useState(false)
  const [busy, setBusy] = useState(false)
  const notice = exam.notice
  const say = async () => {
    if (!notice) return
    setBusy(true)
    await sitting.ready(notice.version)
    setBusy(false)
  }
  return (
    <section aria-labelledby="ready-h" className={PANEL}>
      <h2 id="ready-h" className="text-base font-semibold">Before you sit: what is and is not recorded</h2>
      <p className="mt-1 text-xs text-muted-foreground">Read this first. Nothing starts until the examiner starts it.</p>
      <div className="mt-4">{notice ? <NoticeBlock notice={notice} /> : <p className="text-sm">The notice could not be loaded. Reload the page.</p>}</div>
      <div className="mt-5 flex items-start gap-3">
        <input id="understood" type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} className="mt-1 size-5 shrink-0" />
        <label htmlFor="understood" className="min-h-11 text-sm leading-6">I understand what is and is not recorded, and that while I sit this exam everything else in my account is closed.</label>
      </div>
      <button type="button" disabled={!understood || busy || !notice} onClick={() => void say()} className={`${BTN_MAIN} mt-3`}>{busy ? "Working…" : "I understand: I am ready"}</button>
      <div className="mt-3"><Trouble text={snap.problem} /></div>
    </section>
  )
}

function CheckMark({ mark }: { mark: string | null }) {
  if (!mark) return null
  return (
    <p className="text-xs">Check mark, for the invigilator to compare with the examiner's: <strong aria-label={`check mark ${mark.split("").join(" ")}`} className="ml-1 rounded-md bg-muted px-2 py-1 font-mono text-sm tracking-[.2em]">{mark}</strong></p>
  )
}

function Waiting({ exam }: { exam: Exam }) {
  return (
    <section aria-labelledby="wait-h" className={PANEL}>
      <h2 id="wait-h" className="text-base font-semibold">You are ready. Waiting for the examiner to start.</h2>
      <p className="mt-2 text-sm leading-6" role="status">{STATE_WORDS[exam.state]}. This page asks the server every few seconds. You do not need to do anything, and nothing starts without the examiner.</p>
      <div className="mt-3"><CheckMark mark={exam.check_mark} /></div>
    </section>
  )
}

// ---------------------------------------------------------------- the clock
function Clock({ snap, sitting }: { snap: Snapshot; sitting: Sitting }) {
  const [mode, setMode] = useState<AnnounceMode>("key")
  const [polite, setPolite] = useState("")
  const [flip, setFlip] = useState(false)
  const left = useRemaining(snap.anchor)
  const prev = useRef<number | null>(null)
  const state = snap.exam?.state
  const say = (text: string) => { setPolite(text); setFlip((f) => !f) }
  useEffect(() => {
    if (left === null || !snap.anchor?.running) { prev.current = left; return }
    if (prev.current !== null) {
      const words = timeAnnouncement(prev.current, left, mode)
      if (words) say(words)
    }
    prev.current = left
    if (left <= 0) sitting.ensureFresh()
  }, [left, mode, snap.anchor, sitting])
  const shown = left === null ? "" : clockText(left)
  const waiting = state === "live" && left === 0
  return (
    <section aria-labelledby="clock-h" className={`${PANEL} flex flex-wrap items-center gap-4`}>
      <h2 id="clock-h" className="sr-only">Time</h2>
      <div>
        <p className="text-xs uppercase tracking-[.12em] text-muted-foreground">{state === "paused" ? "Time is paused" : state === "time_up" ? "Time is up" : "Time left"}</p>
        <p data-exam-clock aria-hidden="true" className="font-mono text-3xl font-semibold tabular-nums">{shown || "–"}</p>
        {left !== null && <p className="sr-only">{`Time left: ${spokenTime(left)}`}</p>}
        {waiting && <p role="status" className="text-xs text-muted-foreground">Waiting for the server to confirm the time. Keep going: nothing stops by itself.</p>}
        {snap.exam?.timing.rule && <p className="mt-1 text-xs text-muted-foreground">Time rule: {snap.exam.timing.rule}</p>}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <button type="button" className={BTN} onClick={() => say(left === null ? "The time is not known yet." : state === "paused" ? `Paused. ${spokenTime(left)} left.` : `${spokenTime(left)} left.`)}>Tell me the time left</button>
        <div className="grid gap-1">
          <label htmlFor="announce" className="text-xs text-muted-foreground">Time announcements</label>
          <select id="announce" value={mode} onChange={(e) => setMode(e.target.value as AnnounceMode)} className={`${INPUT} scribe-select w-auto`}>
            {(Object.keys(ANNOUNCE_WORDS) as AnnounceMode[]).map((m) => <option key={m} value={m}>{ANNOUNCE_WORDS[m]}</option>)}
          </select>
        </div>
      </div>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-exam-polite>{polite ? `${polite}${flip ? " " : ""}` : ""}</div>
    </section>
  )
}

// ---------------------------------------------------------------- the answer
function answerText(snap: Snapshot, qid: string): string {
  const objects = snap.questions[qid]?.answer.objects ?? []
  return objects.map((o) => o.speech?.brief || o.title || showAsText(o.payload, 600)).filter(Boolean).join(". ")
}

function OutboxList({ snap, sitting }: { snap: Snapshot; sitting: Sitting }) {
  if (snap.outbox.length === 0 && snap.late.length === 0) return null
  const heldFirst = snap.outbox[0]?.status === "held"
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t) } catch { /* the words stay on the page */ } }
  return (
    <section aria-labelledby="out-h" className={PANEL} data-exam-outbox>
      <h3 id="out-h" className="text-[13px] font-semibold">{snap.outbox.length > 0 ? `${snap.outbox.length} ${snap.outbox.length === 1 ? "piece" : "pieces"} of words not yet acknowledged` : "Words kept outside your answer"}</h3>
      {snap.outbox.length > 0 && <p className="mt-1 text-xs text-muted-foreground">These stay on this page, in order, until the server says it has them. They are sent again, never twice. Do not close or reload this page.</p>}
      <ol className="mt-2 space-y-2">
        {snap.outbox.map((e) => (
          <li key={`${e.question}-${e.clientSeq}`} className="rounded-lg border border-border p-2 text-xs">
            <p className="whitespace-pre-wrap break-words">{e.asCommand ? "Command: " : ""}{e.text}</p>
            <p className="mt-1 text-muted-foreground">{e.status === "sending" ? "Sending…" : e.status === "retry" ? e.note || "Will be sent again." : e.status === "held" ? e.note || "Not sent." : "Waiting its turn."}</p>
          </li>
        ))}
      </ol>
      {heldFirst && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={BTN_MAIN} onClick={() => sitting.sendAgain()}>Send again</button>
          <button type="button" className={BTN} onClick={() => void copy(snap.outbox[0].text)}>Copy these words</button>
          <button type="button" className={BTN} onClick={() => sitting.discardHeld()}>Drop these words (they are then gone)</button>
        </div>
      )}
      {snap.late.length > 0 && (
        <div className="mt-3">
          <p className="text-xs">The server kept these in the record, outside your answer, because your answer could not take them:</p>
          <ul className="mt-1 space-y-1">{snap.late.map((l, i) => <li key={i} className="whitespace-pre-wrap break-words rounded-lg bg-muted p-2 text-xs">{l.text}</li>)}</ul>
        </div>
      )}
    </section>
  )
}

function Answer({ snap, qid }: { snap: Snapshot; qid: string }) {
  const q = snap.questions[qid]
  const [speaking, setSpeaking] = useState(false)
  useEffect(() => () => stopSpeaking(), [])
  if (!q) return <p className="text-xs text-muted-foreground">Loading your answer…</p>
  const text = answerText(snap, qid)
  const read = () => { if (speak(text || "Your answer is empty.", 1)) setSpeaking(true) }
  const stop = () => { stopSpeaking(); setSpeaking(false) }
  return (
    <section aria-labelledby="ans-h" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="ans-h" className="text-[13px] font-semibold">Your answer so far</h3>
        {canSpeak() && (speaking ? <button type="button" className={BTN} onClick={stop}>Stop reading</button> : <button type="button" className={BTN} onClick={read}>Read my answer aloud</button>)}
      </div>
      {q.answer.objects.length === 0 ? <p className="text-xs text-muted-foreground">Nothing yet. What you say or type is written here by SCRIBE.</p> : (
        <ol className="space-y-3">
          {q.answer.objects.map((o) => (
            <li key={o.key} className="rounded-xl border border-border p-3">
              {o.title && <p className="text-xs font-medium">{o.title}</p>}
              <ObjectBody object={{ kind: o.kind, payload: o.payload }} />
              {o.unread && <p className="mt-1 text-xs text-muted-foreground">Not yet read by SCRIBE.</p>}
            </li>
          ))}
        </ol>
      )}
      {q.answer.withheld > 0 && <p className="text-xs text-muted-foreground">{q.answer.withheld} {q.answer.withheld === 1 ? "part" : "parts"} of your answer {q.answer.withheld === 1 ? "is" : "are"} held back by the server's rules for this exam. Your words for {q.answer.withheld === 1 ? "it are" : "them are"} kept.</p>}
      {q.answer.expects && <p role="status" className="rounded-lg bg-muted p-3 text-xs" data-exam-expects>SCRIBE is waiting for you: {q.answer.expects.say} Answer in the box below, in ordinary words.</p>}
      {q.last && (
        <p role="status" className="text-xs" data-exam-last>
          {q.last.worked ? "SCRIBE worked on your last words." : "SCRIBE could not work on your last words. They are kept exactly as you gave them, and your answer did not change. You can say them again."}
        </p>
      )}
      {q.words.length > 0 && (
        <details className="text-xs">
          <summary className="min-h-11 cursor-pointer py-3">Everything you have given for this question ({q.words.length})</summary>
          <ol className="mt-1 space-y-1">
            {q.words.map((w) => (
              <li key={w.seq} className="whitespace-pre-wrap break-words rounded-lg bg-muted/60 p-2">
                <span className="text-muted-foreground">{w.seq}. {w.kind === "command" ? "Command" : "Words"}{w.worked ? "" : ", not worked on"}: </span>{w.text}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  )
}

function WordsBox({ snap, sitting, qid, state, text, setText, speechUsed, setSpeechUsed }: {
  snap: Snapshot; sitting: Sitting; qid: string; state: ExamState; text: string; setText: (t: string) => void; speechUsed: boolean; setSpeechUsed: (b: boolean) => void
}) {
  const box = useRef<HTMLTextAreaElement>(null)
  const lastSource = useRef("keyboard text")
  const [told, setTold] = useState("")
  const locked = state !== "live" || ["asking", "confirm", "working"].includes(snap.submit.step)
  const why = state === "paused" ? "The exam is paused. Words cannot be added until the examiner resumes it." : state === "time_up" ? "Time is up. New words are closed, and nothing was submitted for you. You can still hand in." : snap.submit.step !== "idle" && snap.submit.step !== "done" ? "You are handing in. Cancel that first if you want to add words." : ""
  const go = (asCommand: boolean) => {
    const source = speechUsed ? "browser speech" : "keyboard text"
    if (source !== lastSource.current) { sitting.note("input_source_changed", `${lastSource.current} to ${source}`); lastSource.current = source }
    const r = sitting.send(qid, text, { asCommand, layer: speechUsed ? "L2" : "L1", source })
    if (!r.ok) { setTold(r.why); return }
    setTold(asCommand ? "Command sent." : "Words sent.")
    setText("")
    setSpeechUsed(false)
    box.current?.focus()
  }
  return (
    <section aria-labelledby="words-h" className="space-y-2">
      <h3 id="words-h" className="text-[13px] font-semibold">Give your words</h3>
      <label htmlFor="words" className="text-xs text-muted-foreground">Type or dictate your answer, then send it as words (Dictate) or as a command. Tab moves on; it never types a tab.</label>
      <textarea
        id="words" ref={box} value={text} disabled={locked} rows={5} aria-describedby="words-help" aria-keyshortcuts="Control+Enter"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && text.trim()) { e.preventDefault(); go(false) } }}
        className={`${INPUT} min-h-32 resize-y`} maxLength={20000}
      />
      <p id="words-help" className="text-xs text-muted-foreground">Control plus Enter sends your words. A command asks SCRIBE to change your answer, for example “delete the last line” or “undo”. Words are what you want written.</p>
      {locked && why && <p role="status" className="text-xs">{why}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={locked || !text.trim()} onClick={() => go(false)} className={BTN_MAIN}>Send as words (Dictate)</button>
        <button type="button" disabled={locked || !text.trim()} onClick={() => go(true)} className={BTN}>Send as command</button>
        <Dictation lang="en-US" what="your answer" closing="Nothing is sent until you press a send button." disabled={locked} onText={(t) => { setText(text ? `${text} ${t}` : t); setSpeechUsed(true) }} />
      </div>
      <p role="status" className="sr-only" data-exam-told>{told}</p>
    </section>
  )
}

// ---------------------------------------------------------------- handing in
function HandIn({ snap, sitting, state }: { snap: Snapshot; sitting: Sitting; state: ExamState }) {
  const [typed, setTyped] = useState("")
  const step = snap.submit.step
  const [shown, setShown] = useState(false)
  useEffect(() => { if (step === "confirm") setShown(true); else if (step === "idle" || step === "done") setShown(false) }, [step])
  const open = shown && (step === "confirm" || step === "working")
  const matches = typed.trim().toLowerCase() === "hand in"
  const un = snap.submit.unanswered
  return (
    <section aria-labelledby="hand-h" className={PANEL}>
      <h3 id="hand-h" className="text-[13px] font-semibold">Hand in</h3>
      <p className="mt-1 text-xs text-muted-foreground">Handing in is the only thing that submits your answers. It is two steps, and it cannot be undone. Nothing is ever handed in for you, not even when time is up.</p>
      <button type="button" className={`${BTN_DANGER} mt-3`} disabled={step !== "idle" || !(state === "live" || state === "paused" || state === "time_up") || snap.connection !== "connected"} onClick={() => { setTyped(""); void sitting.requestSubmit() }}>Hand in my answers…</button>
      {snap.submit.note && <p role="status" className="mt-2 text-xs" data-exam-submit-note>{snap.submit.note}</p>}
      <ConfirmDialog
        portal open={open} tone="danger" title="Hand in your answers?" confirmLabel="Hand in now" cancelLabel="Not yet, go back" busy={step === "working"} confirmDisabled={!matches}
        onCancel={() => { setTyped(""); void sitting.cancelSubmit() }} onConfirm={() => void sitting.confirmSubmit()}
      >
        <p>This sends your answers to the examiner and ends your sitting. You cannot add words afterwards.</p>
        {un.length > 0 && <p className="mt-2 font-medium">You have not answered: {un.join(", ")}.</p>}
        {snap.submit.note && <p className="mt-2 font-medium">{snap.submit.note}</p>}
        <label htmlFor="hand-typed" className="mt-3 block text-xs font-medium">Type “hand in” to confirm</label>
        <input id="hand-typed" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className={`${INPUT} mt-1`} />
      </ConfirmDialog>
    </section>
  )
}

function Receipt({ exam, snap }: { exam: Exam; snap: Snapshot }) {
  const heads = snap.submit.heads ?? []
  const short = (v: unknown): string => (typeof v === "string" ? v.slice(0, 16) : typeof v === "number" ? String(v) : "")
  return (
    <section aria-labelledby="rec-h" className={PANEL} data-exam-receipt>
      <h2 id="rec-h" className="text-base font-semibold">Your answers are handed in</h2>
      <p role="status" className="mt-2 text-sm leading-6">The server confirms: {STATE_WORDS[exam.state].toLowerCase()}. “{exam.paper.title}” is finished for you. Nothing was graded, and you cannot add words now. Everything else in your account is open again.</p>
      <dl className="mt-3 grid gap-1 text-xs">
        <div className="flex gap-2"><dt className="text-muted-foreground">Exam</dt><dd>{exam.paper.title}</dd></div>
        <div className="flex gap-2"><dt className="text-muted-foreground">Answers handed in</dt><dd>{heads.length > 0 ? heads.length : exam.questions?.length ?? 0}</dd></div>
        {heads.map((h, i) => {
          const r = typeof h === "object" && h !== null ? (h as Record<string, unknown>) : {}
          const sig = short(r.head ?? r.hash ?? r.opsHead ?? r.ledgerHead)
          return <div key={i} className="flex gap-2"><dt className="text-muted-foreground">Receipt {i + 1}</dt><dd className="font-mono">{sig || "recorded"}</dd></div>
        })}
      </dl>
    </section>
  )
}

function Connect({ snap, sitting }: { snap: Snapshot; sitting: Sitting }) {
  if (snap.connection === "elsewhere") {
    return (
      <section aria-labelledby="else-h" className={PANEL} data-exam-elsewhere>
        <h2 id="else-h" className="text-base font-semibold">This exam is open somewhere else</h2>
        <p className="mt-2 text-sm leading-6">It is connected on another device, or on this page before it was reloaded or closed. If you take it over here, the other one stops working at once, and every connection is recorded. Your time keeps running either way.</p>
        <button type="button" className={`${BTN_MAIN} mt-3`} onClick={() => void sitting.connect(true)}>Take over the sitting here</button>
      </section>
    )
  }
  if (snap.connection === "revoked") {
    return (
      <section aria-labelledby="rev-h" className={PANEL} data-exam-revoked>
        <h2 id="rev-h" className="text-base font-semibold">Another page took over</h2>
        <p className="mt-2 text-sm leading-6">This page can no longer send words. Anything not yet acknowledged is kept below. You can take the sitting back, which stops the other page.</p>
        <button type="button" className={`${BTN_MAIN} mt-3`} onClick={() => void sitting.connect(true)}>Take the sitting back here</button>
      </section>
    )
  }
  if (snap.connection === "none" || snap.connection === "connecting") {
    return (
      <section className={PANEL}>
        <p role="status" className="text-sm">{snap.connection === "connecting" ? "Connecting to your sitting…" : "This page is not connected to your sitting yet."}</p>
        {snap.connection === "none" && <button type="button" className={`${BTN_MAIN} mt-3`} onClick={() => void sitting.connect(false)}>Connect</button>}
      </section>
    )
  }
  return null
}

function Events({ snap }: { snap: Snapshot }) {
  const W = { focus_lost: "this page lost the focus", focus_regained: "this page got the focus back", offline: "the network went away", online: "the network came back", input_source_changed: "you changed how you give words" } as const
  return (
    <details className="text-xs">
      <summary className="min-h-11 cursor-pointer py-3">What this page tells the examiner</summary>
      <p className="mt-1">Only five things: the page losing or regaining focus, the network going or returning, and a change in how you give words. No camera, no sound, no keystrokes, no screen.</p>
      {snap.events.length === 0 ? <p className="mt-1 text-muted-foreground">Nothing yet.</p> : (
        <ul className="mt-1 space-y-1">{snap.events.map((e) => <li key={e.n}>{W[e.kind]}: {e.status === "sent" ? "sent" : e.status === "sending" ? "sending" : "could not be sent"}</li>)}</ul>
      )}
    </details>
  )
}

// ---------------------------------------------------------------- the sitting
function SittingView({ exam, snap, sitting }: { exam: Exam; snap: Snapshot; sitting: Sitting }) {
  const questions = exam.questions ?? []
  const [index, setIndex] = useState(0)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [speech, setSpeech] = useState<Record<string, boolean>>({})
  const q = questions[Math.min(index, Math.max(questions.length - 1, 0))]
  const [assertive, setAssertive] = useState("")
  const seen = useRef<ExamState | null>(null)
  const state = exam.state
  useEffect(() => {
    if (seen.current !== null && seen.current !== state) {
      if (state === "time_up") setAssertive("Time is up. New words are closed. Nothing was submitted for you. You can still hand in your answers.")
      else if (state === "closed") setAssertive("The examiner closed this sitting. Nothing was submitted.")
    }
    seen.current = state
  }, [state])
  const typed = Object.values(drafts).some((t) => t.trim() !== "")
  return (
    <div className="space-y-4">
      <LeaveGuard active={snap.outbox.length > 0 || typed || !snap.online} what="words that the server has not acknowledged yet" />
      <div role="alert" aria-live="assertive" aria-atomic="true" className="sr-only" data-exam-assertive>{assertive}</div>
      {!snap.online && <p role="status" className="rounded-lg border border-[#e3c9a0] bg-[#fbf5e9] p-3 text-xs leading-5 dark:bg-[#3a3123]" data-exam-offline>You are offline. Your words are kept on this page and sent, in order, when the network is back. Do not close or reload this page. Your time is counted by the server, not by this page.</p>}
      {snap.halted && snap.connection !== "revoked" && <Trouble text={snap.halted} />}
      <Trouble text={snap.problem} />
      <Clock snap={snap} sitting={sitting} />
      <p className="text-xs leading-5 text-muted-foreground"><strong>{MODE_WORDS[exam.mode]}.</strong> {MODE_MEANS[exam.mode]} {exam.notice?.never[1] ?? "Nothing is checked, corrected, suggested or graded."}</p>
      <Connect snap={snap} sitting={sitting} />
      {snap.connection === "connected" && q && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            <nav aria-label="Questions" className="flex flex-wrap gap-2">
              {questions.map((x, i) => <button key={x.id} type="button" aria-current={i === index ? "true" : undefined} onClick={() => setIndex(i)} className={`${BTN} ${i === index ? "border-[#4458d6] bg-[#eef0fc] dark:bg-[#252a45]" : ""}`}>Question {x.number || i + 1}</button>)}
            </nav>
            <section aria-labelledby="q-h" className={PANEL}>
              <h2 id="q-h" className="text-base font-semibold">Question {q.number || index + 1}{q.marks !== null ? <span className="ml-2 text-xs font-normal text-muted-foreground">{q.marks} {q.marks === 1 ? "mark" : "marks"}</span> : null}</h2>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6" data-exam-question>{q.text}</p>
            </section>
            <WordsBox snap={snap} sitting={sitting} qid={q.id} state={state} text={drafts[q.id] ?? ""} setText={(t) => setDrafts((d) => ({ ...d, [q.id]: t }))} speechUsed={speech[q.id] === true} setSpeechUsed={(b) => setSpeech((s) => ({ ...s, [q.id]: b }))} />
          </div>
          <div className="space-y-4">
            <Answer snap={snap} qid={q.id} />
          </div>
        </div>
      )}
      <OutboxList snap={snap} sitting={sitting} />
      {snap.connection === "connected" && <HandIn snap={snap} sitting={sitting} state={state} />}
      <Events snap={snap} />
      <CheckMark mark={exam.check_mark} />
    </div>
  )
}

/** The whole candidate's side of one exam, by what the server says its state is. */
export function CandidateExam({ id }: { id: string }) {
  const sitting = useSittingOf(id)
  const snap = useSyncExternalStore(sitting.subscribe, sitting.getSnapshot, sitting.getSnapshot)
  const exam = snap.exam
  if (!exam) {
    return snap.loading ? <p role="status" className="text-sm text-muted-foreground">Loading the exam…</p> : <Trouble text={snap.problem} onRetry={() => void sitting.refresh()} />
  }
  const head = (
    <header className="mb-4">
      <h1 className="text-lg font-semibold">{exam.paper.title}</h1>
      <p className="text-xs text-muted-foreground">{MODE_WORDS[exam.mode]} · {STATE_WORDS[exam.state]}{exam.paper.examiningBody ? ` · ${exam.paper.examiningBody}` : ""}</p>
    </header>
  )
  if (exam.state === "submitted" || exam.state === "signed_off") return <>{head}<Receipt exam={exam} snap={snap} /></>
  if (exam.state === "closed") {
    return (
      <>{head}
        <section className={PANEL} data-exam-closed>
          <div role="alert" className="text-sm leading-6">
            <p className="font-medium">The examiner closed this sitting.</p>
            <p className="mt-1">Nothing was submitted. Words you had already given are in the record of the exam; the examiner can say more. Everything else in your account is open again.</p>
          </div>
        </section>
      </>
    )
  }
  if (exam.state === "draft" || exam.state === "questions_approved") {
    return <>{head}{exam.ready_at ? <Waiting exam={exam} /> : <ReadyPanel exam={exam} sitting={sitting} snap={snap} />}<div className="mt-3"><Trouble text={snap.problem} /></div></>
  }
  return <>{head}<SittingView exam={exam} snap={snap} sitting={sitting} /></>
}

export { whenText }

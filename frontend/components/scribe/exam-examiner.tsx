"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ConfirmDialog } from "@/components/scribe/confirm-dialog"
import { BTN, BTN_DANGER, BTN_MAIN, Field, INPUT, PANEL, Trouble, saveFile, useExamsApi, useRemaining, whenText } from "@/components/scribe/exam-common"
import { ExamError, EXAM_MODULES, type Exam, type ExamListItem, type ExamMode, type ExamModule, type ExamStatus, type Logged, type PaperQuestion } from "@/lib/api/exams"
import { intentFor, newKey, settleIntent } from "@/lib/api/intent"
import { STATE_WORDS, clockText } from "@/lib/exam/words"

const MODE_TEXT: Record<ExamMode, string> = {
  scribe: "Scribe mode. SCRIBE writes down and formats what the candidate says or types. Nothing is solved, checked or suggested.",
  assessment: "Assessment mode. SCRIBE writes down what the candidate says or types and keeps it. It adds nothing of its own.",
}
/** Entries of the examiner's log: only these fields are shown. The words a candidate gave are never shown to the examiner's account. */
const LOG_FIELDS = ["by", "reason", "state", "from", "to", "minutes", "why", "note", "detail", "kind_of", "question", "count"]

// ---------------------------------------------------------------- the list, and a new exam
export function ExaminerHome({ status, onOpen, onChanged }: { status: ExamStatus; onOpen: (id: string) => void; onChanged: () => void }) {
  const api = useExamsApi()
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [mode, setMode] = useState<ExamMode>("scribe")
  const [minutes, setMinutes] = useState("60")
  const [extra, setExtra] = useState("")
  const [candidate, setCandidate] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const mine = status.exams.filter((e) => e.role === "examiner")

  const make = async (event: React.FormEvent) => {
    event.preventDefault()
    const base = Number(minutes)
    if (!title.trim() || !(base > 0)) { setError(new ExamError("problem", 422)); return }
    const request = { title: title.trim(), mode, base_minutes: base, ...(body.trim() ? { examining_body: body.trim() } : {}), ...(extra.trim() !== "" ? { compensatory_minutes: Number(extra) } : {}), ...(candidate.trim() ? { candidate: candidate.trim() } : {}) }
    const intent = intentFor("exam-create", JSON.stringify(request))
    setBusy(true)
    setError(null)
    try {
      const made = await api.create(request, intent.key)
      settleIntent("exam-create")
      setTitle(""); setBody(""); setCandidate("")
      onChanged()
      onOpen(made.id)
    } catch (e) {
      if (!(e instanceof ExamError && e.unknownOutcome)) settleIntent("exam-create") // an unknown outcome keeps the key, so pressing again cannot make a second exam
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="mine-h" className={PANEL}>
        <h2 id="mine-h" className="text-base font-semibold">Your exams</h2>
        <p className="mt-1 text-xs text-muted-foreground">One exam has one candidate. For a class, make one exam each. Nothing here is graded, and you never see a candidate's answer on screen.</p>
        {mine.length === 0 ? <p className="mt-3 text-sm">You have not made an exam yet.</p> : (
          <ul className="mt-3 divide-y divide-border">
            {mine.map((e: ExamListItem) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0"><p className="truncate text-sm font-medium">{e.title}</p><p className="text-xs text-muted-foreground">{STATE_WORDS[e.state]} · {e.mode === "scribe" ? "Scribe" : "Assessment"} · {e.candidate || "no name on the paper"} · {e.joined ? "candidate joined" : "no candidate yet"}</p></div>
                <button type="button" className={BTN} onClick={() => onOpen(e.id)} aria-label={`Open ${e.title}`}>Open</button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <form onSubmit={(e) => void make(e)} aria-labelledby="new-h" className={`${PANEL} grid gap-3`}>
        <h2 id="new-h" className="text-base font-semibold">Make an exam</h2>
        <Field id="x-title" label="Title"><input id="x-title" required maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} className={INPUT} /></Field>
        <Field id="x-body" label="Examining body (optional)"><input id="x-body" maxLength={300} value={body} onChange={(e) => setBody(e.target.value)} className={INPUT} /></Field>
        <fieldset className="grid gap-2">
          <legend className="text-xs font-medium">Mode (it cannot be changed later)</legend>
          {(["scribe", "assessment"] as ExamMode[]).filter((m) => status.modes.includes(m)).map((m) => (
            <label key={m} className="flex min-h-11 items-start gap-3 text-xs leading-5"><input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="mt-1 size-5" /><span>{MODE_TEXT[m]}</span></label>
          ))}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="x-min" label="Minutes" hint={`At most ${status.limits.base_minutes}.`}><input id="x-min" required inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} className={INPUT} /></Field>
          <Field id="x-extra" label="Extra minutes for the candidate (optional)" hint="Left empty, the server's rule applies (20 minutes an hour)."><input id="x-extra" inputMode="numeric" value={extra} onChange={(e) => setExtra(e.target.value)} className={INPUT} /></Field>
        </div>
        <Field id="x-cand" label="Name or roll number on the paper (optional)"><input id="x-cand" maxLength={200} value={candidate} onChange={(e) => setCandidate(e.target.value)} className={INPUT} /></Field>
        <Trouble error={error} />
        <div><button type="submit" disabled={busy} className={BTN_MAIN}>{busy ? "Making…" : "Make the exam"}</button></div>
      </form>
    </div>
  )
}

// ---------------------------------------------------------------- one exam
type Ask = { kind: "start" | "pause" | "resume" | "extend" | "close" | "signoff" | "remove"; qid?: string } | null

export function ExaminerExam({ id, compiler, onBack }: { id: string; compiler: boolean; onBack: () => void }) {
  const api = useExamsApi()
  const [exam, setExam] = useState<Exam | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const [by, setBy] = useState("")
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState<Ask>(null)
  const [reason, setReason] = useState("")
  const [minutes, setMinutes] = useState("15")
  const [typed, setTyped] = useState("")
  const [hours, setHours] = useState("72")
  const [code, setCode] = useState<{ code: string; expires_at: string } | null>(null)
  const [copied, setCopied] = useState("")
  const [log, setLog] = useState<Logged | null>(null)
  const [signed, setSigned] = useState<{ ok: boolean; problems: string[]; receipt: unknown } | null>(null)
  const [note, setNote] = useState("")
  const [anchor, setAnchor] = useState<{ remainingMs: number; at: number; running: boolean; state: Exam["state"] } | null>(null)
  const req = useRef(0)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false; setCode(null) } }, [])

  const take = useCallback((e: Exam) => {
    setExam(e)
    setAnchor({ remainingMs: e.timing.remainingMs, at: performance.now(), running: e.timing.running && e.state === "live", state: e.state })
  }, [])
  const load = useCallback(async (quiet = false) => {
    const n = ++req.current
    try {
      const e = await api.read(id)
      if (n !== req.current || !alive.current) return
      take(e)
      if (!quiet) setError(null)
    } catch (e) {
      if (n === req.current && alive.current && !quiet) setError(e)
    } finally {
      if (n === req.current && alive.current) setLoading(false)
    }
  }, [api, id, take])
  useEffect(() => { void load() }, [load])
  const live = exam && ["questions_approved", "live", "paused", "time_up"].includes(exam.state)
  useEffect(() => {
    if (!live) return
    const t = window.setInterval(() => void load(), 10_000)
    return () => window.clearInterval(t)
  }, [live, load])
  const left = useRemaining(anchor)

  const act = async (what: string, run: () => Promise<Exam>): Promise<boolean> => {
    setBusy(true)
    setError(null)
    setNote("")
    try {
      take(await run())
      return true
    } catch (e) {
      setError(e)
      if (e instanceof ExamError && e.status !== null && e.status >= 400 && e.status < 500) void load(true)
      return false
    } finally {
      setBusy(false)
      void what
    }
  }
  const name = by.trim()
  const needName = !name
  const closeAsk = () => { setAsk(null); setReason(""); setTyped("") }

  if (loading) return <p role="status" className="text-sm text-muted-foreground">Loading the exam…</p>
  if (!exam) return <div className="space-y-3"><Trouble error={error} onRetry={() => void load()} /><button type="button" className={BTN} onClick={onBack}>Back to the list</button></div>

  const editable = exam.state === "draft" || exam.state === "questions_approved"
  const questions = exam.questions ?? []
  const state = exam.state

  const confirm = async () => {
    const a = ask
    if (!a) return
    let ok = false
    if (a.kind === "start") ok = await act("start", () => api.start(id, name))
    else if (a.kind === "pause") ok = await act("pause", () => api.pause(id, name, reason.trim()))
    else if (a.kind === "resume") ok = await act("resume", () => api.resume(id, name))
    else if (a.kind === "close") ok = await act("close", () => api.close(id, name, reason.trim()))
    else if (a.kind === "remove" && a.qid) ok = await act("remove", () => api.removeQuestion(id, a.qid!, name))
    else if (a.kind === "extend") {
      const m = Number(minutes)
      const request = { by: name, reason: reason.trim(), minutes: m }
      const intent = intentFor(`exam-extend:${id}`, JSON.stringify(request))
      ok = await act("extend", async () => {
        try { const r = await api.extend(id, name, reason.trim(), m, intent.key); settleIntent(`exam-extend:${id}`); return r } catch (e) { if (!(e instanceof ExamError && e.unknownOutcome)) settleIntent(`exam-extend:${id}`); throw e }
      })
    } else if (a.kind === "signoff") {
      setBusy(true)
      setError(null)
      try { setSigned(await api.signOff(id, name)); void load() } catch (e) { setError(e) } finally { setBusy(false) }
      ok = true
    }
    if (ok) closeAsk()
    else if (a.kind !== "extend") closeAsk()
  }
  const askNeeds = ask && ["pause", "extend", "close"].includes(ask.kind)
  const confirmOk = !!ask && !needName && (!askNeeds || reason.trim() !== "") && (ask.kind !== "extend" || (Number(minutes) > 0 && Number(minutes) <= 600)) && (ask.kind !== "close" || typed.trim().toLowerCase() === "close")
  const TITLES: Record<NonNullable<Ask>["kind"], string> = { start: "Start the exam?", pause: "Pause the exam?", resume: "Resume the exam?", extend: "Give more time?", close: "Close the sitting?", signoff: "Sign off?", remove: "Remove this question?" }

  const readiness: [string, boolean][] = [
    ["The paper has at least one question", questions.length > 0],
    ["Every question is approved", state !== "draft"],
    ["A candidate has joined with the code", exam.joined],
    ["The candidate has read the notice and said they are ready", !!exam.ready_at],
    ["The answer engine is available on the server", compiler],
  ]

  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); setCopied("Copied.") } catch { setCopied("Could not copy. Select the code and copy it by hand.") } }
  const makeCode = async () => {
    setBusy(true); setError(null); setCopied("")
    try { setCode(await api.invite(id, Math.min(336, Math.max(1, Math.round(Number(hours) || 72))))) } catch (e) { setError(e) } finally { setBusy(false) }
  }
  const showLog = async () => { setBusy(true); try { setLog(await api.log(id)); setError(null) } catch (e) { setError(e) } finally { setBusy(false) } }
  const download = async (what: "record" | "script") => {
    setBusy(true); setError(null)
    try {
      const file = what === "record" ? await api.record(id) : await api.script(id)
      saveFile(`scribe-${what}-${id.slice(0, 8)}.json`, file)
      setNote(what === "record" ? "The signed record was saved as a file. It is not shown here." : "The answer script was saved as a file. It is not shown here: an answer is for the examining body, not for this page.")
    } catch (e) { setError(e) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h1 className="text-lg font-semibold">{exam.paper.title}</h1><p className="text-xs text-muted-foreground">{exam.mode === "scribe" ? "Scribe mode" : "Assessment mode"} · {STATE_WORDS[state]}{exam.paper.examiningBody ? ` · ${exam.paper.examiningBody}` : ""}</p></div>
        <div className="flex gap-2"><button type="button" className={BTN} onClick={() => void load()}>Refresh</button><button type="button" className={BTN} onClick={onBack}>Back to the list</button></div>
      </div>
      <Trouble error={error} />
      {note && <p role="status" className="text-xs">{note}</p>}

      <section aria-labelledby="by-h" className={PANEL}>
        <h3 id="by-h" className="sr-only">Your name for the record</h3>
        <Field id="by" label="Your name, as it goes in the record" hint="Needed for every change. It is written in the exam's log next to what you did."><input id="by" value={by} maxLength={200} onChange={(e) => setBy(e.target.value)} className={INPUT} autoComplete="name" /></Field>
      </section>

      <section aria-labelledby="live-h" className={PANEL} data-exam-live>
        <h3 id="live-h" className="text-[13px] font-semibold">Live status</h3>
        <dl className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
          <div className="flex gap-2"><dt className="text-muted-foreground">State</dt><dd>{STATE_WORDS[state]}</dd></div>
          <div className="flex gap-2"><dt className="text-muted-foreground">Candidate</dt><dd>{exam.candidate || "no name on the paper"}; {exam.joined ? "joined" : "not joined"}{exam.ready_at ? `, ready ${whenText(exam.ready_at)}` : ""}</dd></div>
          <div className="flex gap-2"><dt className="text-muted-foreground">Time left</dt><dd data-exam-clock>{left === null ? "–" : clockText(left)}{state === "paused" ? " (paused)" : ""}</dd></div>
          <div className="flex gap-2"><dt className="text-muted-foreground">Started</dt><dd>{whenText(exam.started_at)}</dd></div>
          <div className="flex gap-2"><dt className="text-muted-foreground">Log entries</dt><dd>{exam.log?.count ?? 0}</dd></div>
          {exam.timing.rule && <div className="flex gap-2"><dt className="text-muted-foreground">Time rule</dt><dd>{exam.timing.rule}</dd></div>}
        </dl>
        {exam.check_mark && <p className="mt-3 text-xs">Check mark, to compare with the candidate's screen, to know that the right account joined: <strong aria-label={`check mark ${exam.check_mark.split("").join(" ")}`} className="ml-1 rounded-md bg-muted px-2 py-1 font-mono text-sm tracking-[.2em]">{exam.check_mark}</strong></p>}
      </section>

      <section aria-labelledby="q-h" className={PANEL}>
        <h3 id="q-h" className="text-[13px] font-semibold">Questions ({questions.length})</h3>
        <p className="mt-1 text-xs text-muted-foreground">Questions are about notation only. The candidate sees none before the start. Editing a question removes its approval.</p>
        <ol className="mt-3 space-y-3">
          {questions.map((q) => <QuestionCard key={q.id} q={q} editable={editable} busy={busy || needName} by={name} onApprove={() => void act("approve", () => api.approve(id, q.id, name))} onRemove={() => setAsk({ kind: "remove", qid: q.id })} onSave={(c) => act("edit", () => api.editQuestion(id, q.id, { by: name, ...c }))} />)}
        </ol>
        {needName && editable && <p className="mt-2 text-xs text-muted-foreground">Write your name above to change the paper.</p>}
        {editable && <AddQuestion examId={id} by={name} busy={busy || needName} onAdd={(q, key) => act("add", () => api.addQuestion(id, name, q, key))} />}
      </section>

      {editable && <PaperForm exam={exam} busy={busy || needName} onSave={(c) => act("paper", () => api.patchPaper(id, { by: name, ...c }))} />}

      {state !== "submitted" && state !== "signed_off" && state !== "closed" && (
        <section aria-labelledby="inv-h" className={PANEL} data-exam-invite>
          <h3 id="inv-h" className="text-[13px] font-semibold">Invitation code</h3>
          <p className="mt-1 text-xs text-muted-foreground">The candidate gives this code on their exam page. It is shown once. Making a new code ends the old one. Send it by a channel you trust.</p>
          <div className="mt-2 flex flex-wrap items-end gap-3">
            <Field id="hours" label="Valid for (hours, 1 to 336)"><input id="hours" inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value)} className={`${INPUT} w-32`} /></Field>
            <button type="button" className={BTN_MAIN} disabled={busy || exam.joined} onClick={() => void makeCode()}>Make a code</button>
          </div>
          {exam.joined && <p className="mt-2 text-xs">A candidate has joined, so no new code can be made.</p>}
          {code && (
            <div className="mt-3 rounded-xl border border-border p-3" role="group" aria-label="The invitation code, shown once">
              <p className="text-xs">The code. It will not be shown again.</p>
              <p data-exam-code className="mt-1 select-all break-all font-mono text-xl tracking-[.15em]">{code.code}</p>
              <p className="mt-1 text-xs text-muted-foreground">Expires {whenText(code.expires_at)}.</p>
              <div className="mt-2 flex flex-wrap gap-2"><button type="button" className={BTN} onClick={() => void copy(code.code)}>Copy the code</button><button type="button" className={BTN} onClick={() => { setCode(null); setCopied("") }}>I have noted it: hide it</button></div>
              {copied && <p role="status" className="mt-1 text-xs">{copied}</p>}
            </div>
          )}
        </section>
      )}

      {(state === "draft" || state === "questions_approved") && (
        <section aria-labelledby="rd-h" className={PANEL}>
          <h3 id="rd-h" className="text-[13px] font-semibold">Ready to start?</h3>
          <ul className="mt-2 space-y-1 text-xs">{readiness.map(([t, ok]) => <li key={t}><span aria-hidden="true">{ok ? "✓" : "○"}</span> <span className="sr-only">{ok ? "Done: " : "Not yet: "}</span>{t}</li>)}</ul>
          <p className="mt-2 text-xs text-muted-foreground">The server decides: it refuses to start unless the candidate joined and said they are ready in the last hour.</p>
        </section>
      )}

      <section aria-labelledby="ctl-h" className={PANEL}>
        <h3 id="ctl-h" className="text-[13px] font-semibold">Controls</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={BTN_MAIN} disabled={busy || needName || state !== "questions_approved"} onClick={() => setAsk({ kind: "start" })}>Start…</button>
          <button type="button" className={BTN} disabled={busy || needName || state !== "live"} onClick={() => setAsk({ kind: "pause" })}>Pause…</button>
          <button type="button" className={BTN} disabled={busy || needName || state !== "paused"} onClick={() => setAsk({ kind: "resume" })}>Resume…</button>
          <button type="button" className={BTN} disabled={busy || needName || !["live", "paused", "time_up"].includes(state)} onClick={() => setAsk({ kind: "extend" })}>Give more time…</button>
          <button type="button" className={BTN_DANGER} disabled={busy || needName || ["submitted", "signed_off", "closed"].includes(state)} onClick={() => setAsk({ kind: "close" })}>Close the sitting…</button>
          <button type="button" className={BTN} disabled={busy || needName || !["submitted", "closed"].includes(state)} onClick={() => setAsk({ kind: "signoff" })}>Sign off…</button>
        </div>
        {needName && <p className="mt-2 text-xs text-muted-foreground">Write your name above to use the controls.</p>}
        {state === "time_up" && <p className="mt-2 text-xs">Time is up. Nothing is submitted for the candidate: they can still hand in. You can give more time, or close the sitting.</p>}
        {signed && <div className="mt-3 text-xs" role="status">{signed.ok ? "Signed off." : "Not signed off."}{signed.problems.length > 0 && <ul className="mt-1 list-disc pl-5">{signed.problems.map((p) => <li key={p}>{p}</li>)}</ul>}{signed.receipt != null && <button type="button" className={`${BTN} mt-2`} onClick={() => saveFile(`scribe-receipt-${id.slice(0, 8)}.json`, signed.receipt)}>Save the sign-off receipt as a file</button>}</div>}
      </section>

      <section aria-labelledby="log-h" className={PANEL}>
        <h3 id="log-h" className="text-[13px] font-semibold">Log and files</h3>
        <p className="mt-1 text-xs text-muted-foreground">The log lists what happened. The words a candidate gave are never shown here. The record and the answer script are saved as files for the examining body.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={BTN} disabled={busy} onClick={() => void showLog()}>{log ? "Refresh the log" : "Show the log"}</button>
          <button type="button" className={BTN} disabled={busy || !["submitted", "signed_off", "closed"].includes(state)} onClick={() => void download("record")}>Download the signed record</button>
          <button type="button" className={BTN} disabled={busy || !["submitted", "signed_off"].includes(state)} onClick={() => void download("script")}>Download the answer script</button>
        </div>
        {log && (
          <div className="mt-3 text-xs">
            {log.problems.length > 0 && <div role="alert" className="mb-2 rounded-lg border border-[#e3b4b4] bg-[#fbf1f1] p-2 dark:bg-[#3a2323]"><p className="font-medium">The log does not verify:</p><ul className="list-disc pl-5">{log.problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
            <p>{log.session.length} entries. {log.heads ? `Answers handed in: ${log.heads.length}.` : "Nothing handed in yet."}</p>
            <ol className="mt-2 max-h-80 space-y-1 overflow-y-auto">
              {log.session.map((e, i) => <li key={i} className="rounded-lg bg-muted/60 p-2"><span className="font-medium">{String(e.seq ?? i + 1)}. {String(e.kind ?? e.type ?? e.event ?? "entry")}</span>{typeof e.actor === "string" ? ` (${e.actor})` : ""}{whatOf(e) ? `: ${whatOf(e)}` : ""}</li>)}
            </ol>
          </div>
        )}
      </section>

      <ConfirmDialog
        portal open={ask !== null} tone={ask?.kind === "close" || ask?.kind === "remove" ? "danger" : "normal"} title={ask ? TITLES[ask.kind] : ""} confirmLabel={ask ? TITLES[ask.kind].replace("?", "").replace("Give more time", "Give the time") : "OK"} busy={busy}
        confirmDisabled={!confirmOk} onCancel={closeAsk} onConfirm={() => void confirm()}
      >
        {ask?.kind === "start" && <p>Starting closes everything else in the candidate's account (documents, oral defence, graph, exports) until they hand in or you close the sitting, at most 24 hours. The clock starts now.</p>}
        {ask?.kind === "pause" && <p>The clock stops and the candidate cannot add words until you resume.</p>}
        {ask?.kind === "resume" && <p>The clock starts again and the candidate can add words.</p>}
        {ask?.kind === "close" && <p>This ends the sitting for good, with nothing submitted. The candidate's account opens again. Words already given stay in the record. It cannot be undone.</p>}
        {ask?.kind === "signoff" && <p>This seals the record. The server checks every chain first and refuses if one does not verify.</p>}
        {ask?.kind === "remove" && <p>The question is taken off the paper.</p>}
        {ask?.kind === "extend" && <div className="mt-2 grid gap-2"><Field id="ext-m" label="Minutes to add (1 to 600; 1200 in all)"><input id="ext-m" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} className={INPUT} /></Field></div>}
        {askNeeds && <div className="mt-2"><Field id="why" label="Reason (it goes in the record)"><input id="why" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} className={INPUT} /></Field></div>}
        {ask?.kind === "close" && <div className="mt-2"><Field id="typed" label="Type “close” to confirm"><input id="typed" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className={INPUT} /></Field></div>}
      </ConfirmDialog>
    </div>
  )
}

function whatOf(e: Record<string, unknown>): string {
  const bits: string[] = []
  for (const k of LOG_FIELDS) if (e[k] !== undefined && typeof e[k] !== "object") bits.push(`${k.replace("_", " ")} ${String(e[k]).slice(0, 120)}`)
  const d = e.data
  if (typeof d === "object" && d !== null) for (const k of LOG_FIELDS) { const v = (d as Record<string, unknown>)[k]; if (v !== undefined && typeof v !== "object") bits.push(`${k.replace("_", " ")} ${String(v).slice(0, 120)}`) }
  return bits.join(", ")
}

function QuestionCard({ q, editable, busy, by, onApprove, onRemove, onSave }: { q: PaperQuestion; editable: boolean; busy: boolean; by: string; onApprove: () => void; onRemove: () => void; onSave: (c: { text: string; module: ExamModule; number?: string; marks?: number }) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(q.text)
  const [module, setModule] = useState<ExamModule>(q.module)
  const [number, setNumber] = useState(q.number)
  const [marks, setMarks] = useState(q.marks === null ? "" : String(q.marks))
  void by
  if (editing) {
    return (
      <li className="rounded-xl border border-border p-3">
        <div className="grid gap-2">
          <Field id={`t-${q.id}`} label="Question"><textarea id={`t-${q.id}`} rows={3} value={text} onChange={(e) => setText(e.target.value)} className={INPUT} maxLength={20000} /></Field>
          <div className="grid gap-2 sm:grid-cols-3">
            <Field id={`m-${q.id}`} label="Subject"><select id={`m-${q.id}`} value={module} onChange={(e) => setModule(e.target.value as ExamModule)} className={`${INPUT} scribe-select`}>{EXAM_MODULES.map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
            <Field id={`n-${q.id}`} label="Number"><input id={`n-${q.id}`} value={number} onChange={(e) => setNumber(e.target.value)} className={INPUT} maxLength={20} /></Field>
            <Field id={`k-${q.id}`} label="Marks"><input id={`k-${q.id}`} inputMode="numeric" value={marks} onChange={(e) => setMarks(e.target.value)} className={INPUT} /></Field>
          </div>
          <div className="flex gap-2"><button type="button" className={BTN_MAIN} disabled={busy || !text.trim()} onClick={async () => { if (await onSave({ text, module, ...(number ? { number } : {}), ...(marks !== "" ? { marks: Number(marks) } : {}) })) setEditing(false) }}>Save</button><button type="button" className={BTN} onClick={() => setEditing(false)}>Cancel</button></div>
        </div>
      </li>
    )
  }
  return (
    <li className="rounded-xl border border-border p-3">
      <p className="text-xs text-muted-foreground">Question {q.number} · {q.module}{q.marks !== null ? ` · ${q.marks} marks` : ""} · {q.approved ? "approved" : "not approved"}</p>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm">{q.text}</p>
      {editable && (
        <div className="mt-2 flex flex-wrap gap-2">
          {!q.approved && <button type="button" className={BTN_MAIN} disabled={busy} onClick={onApprove} aria-label={`Approve question ${q.number}`}>Approve</button>}
          <button type="button" className={BTN} disabled={busy} onClick={() => { setText(q.text); setModule(q.module); setNumber(q.number); setMarks(q.marks === null ? "" : String(q.marks)); setEditing(true) }} aria-label={`Edit question ${q.number}`}>Edit</button>
          <button type="button" className={BTN} disabled={busy} onClick={onRemove} aria-label={`Remove question ${q.number}`}>Remove…</button>
        </div>
      )}
    </li>
  )
}

function AddQuestion({ examId, by, busy, onAdd }: { examId: string; by: string; busy: boolean; onAdd: (q: { text: string; module: ExamModule; number?: string; marks?: number }, key: string) => Promise<boolean> }) {
  const [text, setText] = useState("")
  const [module, setModule] = useState<ExamModule>("maths")
  const [number, setNumber] = useState("")
  const [marks, setMarks] = useState("")
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const q = { text, module, ...(number ? { number } : {}), ...(marks !== "" ? { marks: Number(marks) } : {}) }
    const scope = `exam-addq:${examId}`
    const intent = intentFor(scope, JSON.stringify(q))
    if (await onAdd(q, intent.key)) { settleIntent(scope); setText(""); setNumber(""); setMarks("") }
  }
  void by; void newKey
  return (
    <form onSubmit={(e) => void submit(e)} className="mt-4 grid gap-2 border-t border-border pt-4">
      <Field id="aq-text" label="Add a question"><textarea id="aq-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} className={INPUT} maxLength={20000} /></Field>
      <div className="grid gap-2 sm:grid-cols-3">
        <Field id="aq-m" label="Subject"><select id="aq-m" value={module} onChange={(e) => setModule(e.target.value as ExamModule)} className={`${INPUT} scribe-select`}>{EXAM_MODULES.map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
        <Field id="aq-n" label="Number (optional)"><input id="aq-n" value={number} onChange={(e) => setNumber(e.target.value)} className={INPUT} maxLength={20} /></Field>
        <Field id="aq-k" label="Marks (optional)"><input id="aq-k" inputMode="numeric" value={marks} onChange={(e) => setMarks(e.target.value)} className={INPUT} /></Field>
      </div>
      <div><button type="submit" className={BTN_MAIN} disabled={busy || !text.trim()}>Add the question</button></div>
    </form>
  )
}

function PaperForm({ exam, busy, onSave }: { exam: Exam; busy: boolean; onSave: (c: { title?: string; examining_body?: string; base_minutes?: number; compensatory_minutes?: number | null }) => Promise<boolean> }) {
  const [title, setTitle] = useState(exam.paper.title)
  const [body, setBody] = useState(exam.paper.examiningBody)
  const [minutes, setMinutes] = useState(String(exam.paper.baseMinutes))
  const [extra, setExtra] = useState(String(exam.paper.compensatoryMinutes))
  const [byRule, setByRule] = useState(false)
  return (
    <section aria-labelledby="paper-h" className={PANEL}>
      <h3 id="paper-h" className="text-[13px] font-semibold">Paper settings</h3>
      <p className="mt-1 text-xs text-muted-foreground">The mode cannot change. These close when the exam starts.</p>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <Field id="p-title" label="Title"><input id="p-title" value={title} onChange={(e) => setTitle(e.target.value)} className={INPUT} maxLength={300} /></Field>
        <Field id="p-body" label="Examining body"><input id="p-body" value={body} onChange={(e) => setBody(e.target.value)} className={INPUT} maxLength={300} /></Field>
        <Field id="p-min" label="Minutes"><input id="p-min" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} className={INPUT} /></Field>
        <Field id="p-extra" label="Extra minutes for the candidate" hint={exam.paper.compensatoryRule ? `By rule now: ${exam.paper.compensatoryRule}` : undefined}><input id="p-extra" inputMode="numeric" disabled={byRule} value={extra} onChange={(e) => setExtra(e.target.value)} className={INPUT} /></Field>
      </div>
      <label className="mt-2 flex min-h-11 items-center gap-3 text-xs"><input type="checkbox" className="size-5" checked={byRule} onChange={(e) => setByRule(e.target.checked)} />Use the server's rule for the extra time</label>
      <button type="button" className={`${BTN_MAIN} mt-2`} disabled={busy || !title.trim() || !(Number(minutes) > 0)} onClick={() => void onSave({ title: title.trim(), examining_body: body.trim(), base_minutes: Number(minutes), compensatory_minutes: byRule ? null : Number(extra) })}>Save the paper settings</button>
    </section>
  )
}

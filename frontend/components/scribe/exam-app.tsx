"use client"

import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"
import { Brand } from "@/components/scribe/primitives"
import { BTN, BTN_MAIN, INPUT, PANEL, Trouble, useExamsApi } from "@/components/scribe/exam-common"
import { ExaminerExam, ExaminerHome } from "@/components/scribe/exam-examiner"
import { CandidateExam } from "@/components/scribe/exam-sitting"
import { useSession } from "@/components/scribe/session-provider"
import { ExamError, type ExamStatus } from "@/lib/api/exams"
import { forgetSittings } from "@/lib/exam/sitting"
import { STATE_WORDS, examsOffWords } from "@/lib/exam/words"

/** The same words for a code that is unknown, used or expired: the page cannot tell them apart, and the server does not say. */
export const CODE_WORDS = "This code cannot be used. Ask the examiner for another."

function JoinPanel({ onJoined }: { onJoined: (id: string) => void }) {
  const api = useExamsApi()
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [absent, setAbsent] = useState(false)
  const join = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!code.trim()) return
    setBusy(true)
    setError(null)
    setAbsent(false)
    try {
      const exam = await api.join(code)
      setCode("") // the code is not kept once it has been used
      onJoined(exam.id)
    } catch (err) {
      if (err instanceof ExamError && err.status === 404) setAbsent(true)
      else setError(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={(e) => void join(e)} aria-labelledby="join-h" className={PANEL}>
      <h2 id="join-h" className="text-base font-semibold">Join an exam with a code</h2>
      <p className="mt-1 text-xs text-muted-foreground">The examiner gives you a one-time code. Letters, spaces and dashes do not matter. You are not in the exam until it starts: first you read what is recorded, and say you are ready.</p>
      <label htmlFor="exam-code" className="mt-3 block text-xs font-medium">Exam code</label>
      <input id="exam-code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} inputMode="text" maxLength={60} className={`${INPUT} mt-1 font-mono tracking-[.1em]`} />
      {absent && <p role="alert" className="mt-2 text-xs" data-exam-code-refused>{CODE_WORDS}</p>}
      <div className="mt-2"><Trouble error={error} /></div>
      <button type="submit" className={`${BTN_MAIN} mt-3`} disabled={busy || !code.trim()}>{busy ? "Joining…" : "Join"}</button>
    </form>
  )
}

function NotExaminer() {
  return (
    <section aria-labelledby="ne-h" className={PANEL} data-exam-not-examiner>
      <h2 id="ne-h" className="text-base font-semibold">This account is not an examiner</h2>
      <p className="mt-2 text-sm leading-6">Only an administrator of the SCRIBE server can make an account an examiner. It cannot be done from this page or from any setting. If you should be one, give the administrator your account id, which is shown in your settings.</p>
    </section>
  )
}

type View = { kind: "home" } | { kind: "candidate"; id: string } | { kind: "examiner"; id: string }

/** The examination page: asks the server first, on every load, whether this account is sitting; then examiner and candidate. */
export function ExamApp() {
  const api = useExamsApi()
  const { session } = useSession()
  const [status, setStatus] = useState<ExamStatus | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<View>({ kind: "home" })
  const [tab, setTab] = useState<"sit" | "examine">("sit")
  const chose = useRef(false)  // once the person picks a tab, the page does not pick for them
  const req = useRef(0)
  const user = session?.userId ?? null

  // nothing of one person's sitting stays in the tab for the next person
  useEffect(() => { if (user) forgetSittings(user); else forgetSittings() }, [user])

  const load = useCallback(async () => {
    const n = ++req.current
    try {
      const s = await api.status()
      if (n !== req.current) return
      setStatus(s)
      setError(null)
      // an examiner who has exams and sits none opens on what is theirs; everyone else on joining with a code
      if (!chose.current && s.examiner && s.exams.some((x) => x.role === "examiner") && !s.exams.some((x) => x.role === "candidate")) setTab("examine")
    } catch (e) {
      if (n === req.current) setError(e)
    } finally {
      if (n === req.current) setLoading(false)
    }
  }, [api])
  useEffect(() => { void load() }, [load])

  const sitting = status?.sitting ?? null
  const inSitting = sitting !== null
  return (
    <div className="min-h-screen bg-background">
      <header className="flex min-h-[68px] items-center justify-between gap-3 border-b border-border/80 px-4 sm:px-6">
        <div className="flex items-center gap-3">{inSitting ? <span className="text-[16px] font-semibold tracking-[.15em]">SCRIBE</span> : <Brand />}<span className="text-sm font-semibold">Examination</span></div>
        {!inSitting && <Link href="/app" className={BTN}>Back to SCRIBE</Link>}
      </header>
      <main id="exam-main" className="mx-auto w-full max-w-[1100px] px-4 pb-24 pt-6 sm:px-6" aria-label="Examination">
        {(loading || error || !status) && <h1 className="sr-only">Examination</h1>}
        {loading ? <p role="status" className="text-sm text-muted-foreground">Checking what exams you have…</p> : error || !status ? (
          <Trouble error={error} onRetry={() => { setLoading(true); void load() }} />
        ) : !status.available ? (
          <section className={PANEL} data-exam-off><h1 className="text-lg font-semibold">Exams are not available</h1><p role="status" className="mt-2 text-sm leading-6">{examsOffWords(status.reason)}</p></section>
        ) : inSitting ? (
          <CandidateExam id={sitting} />
        ) : view.kind === "candidate" ? (
          <div className="space-y-4"><button type="button" className={BTN} onClick={() => { setView({ kind: "home" }); void load() }}>Back to your exams</button><CandidateExam id={view.id} /></div>
        ) : view.kind === "examiner" ? (
          <ExaminerExam id={view.id} compiler={status.compiler} onBack={() => { setView({ kind: "home" }); void load() }} />
        ) : (
          <div className="space-y-5">
            <h1 className="text-xl font-semibold">Examination</h1>
            <div role="tablist" aria-label="Examination" className="flex gap-2">
              {([["sit", "Sit an exam"], ["examine", "Examiner"]] as const).map(([k, label]) => (
                <button key={k} role="tab" type="button" id={`tab-${k}`} aria-selected={tab === k} aria-controls={`panel-${k}`} tabIndex={tab === k ? 0 : -1} onClick={() => { chose.current = true; setTab(k) }}
                  onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); chose.current = true; setTab(k === "sit" ? "examine" : "sit") } }}
                  className={`${BTN} ${tab === k ? "border-[#4458d6] bg-[#eef0fc] dark:bg-[#252a45]" : ""}`}>{label}</button>
              ))}
            </div>
            {tab === "sit" ? (
              <div role="tabpanel" id="panel-sit" aria-labelledby="tab-sit" className="space-y-5">
                <JoinPanel onJoined={(id) => { void load(); setView({ kind: "candidate", id }) }} />
                {status.exams.some((e) => e.role === "candidate") && (
                  <section aria-labelledby="sat-h" className={PANEL}>
                    <h2 id="sat-h" className="text-base font-semibold">Exams you joined</h2>
                    <ul className="mt-2 divide-y divide-border">
                      {status.exams.filter((e) => e.role === "candidate").map((e) => (
                        <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><div><p className="text-sm font-medium">{e.title}</p><p className="text-xs text-muted-foreground">{STATE_WORDS[e.state]}</p></div><button type="button" className={BTN} aria-label={`Open ${e.title}`} onClick={() => setView({ kind: "candidate", id: e.id })}>Open</button></li>
                      ))}
                    </ul>
                  </section>
                )}
                <section className="text-xs leading-5 text-muted-foreground"><p>While you sit an exam, everything else in this account is closed until you hand in or the examiner closes the sitting. Nothing is ever submitted for you, and nothing is graded.</p></section>
              </div>
            ) : (
              <div role="tabpanel" id="panel-examine" aria-labelledby="tab-examine">
                {status.examiner ? <ExaminerHome status={status} onOpen={(id) => setView({ kind: "examiner", id })} onChanged={() => void load()} /> : <NotExaminer />}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  )
}

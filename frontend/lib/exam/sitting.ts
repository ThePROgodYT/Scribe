/**
 * One candidate's sitting, as a plain object with no React in it (so it can be tested without a page).
 *
 * What it never does: decide that time is up, that an exam is open or over, that words were kept, or that something was submitted, from anything but
 * the server's answers; submit by itself (not at a timer, not on leaving, not on reconnecting); take over a connection without being told to; keep the
 * policy token, the words or any code anywhere but in this object's memory (it is not in the snapshot the page reads, and it is never in a URL or in storage).
 */
import { ExamError, OPEN_STATES, OVER_STATES, type Answer, type Exam, type ExamsApi, type ExamState, type IntegrityKind, type InputLayer, type QuestionRead, type WordsEntry, type WordsResult } from "@/lib/api/exams"
import { Outbox, type OutEntry } from "./outbox"
import { examWords } from "./words"

export type Connection = "none" | "connecting" | "elsewhere" | "connected" | "revoked"
export type SubmitStep = "idle" | "asking" | "confirm" | "working" | "done"
export type OutView = { clientSeq: number; text: string; asCommand: boolean; status: OutEntry["status"]; note: string; question: string }
export type Late = { question: string; text: string; why: string }
export type Last = { say: string; worked: boolean; ok: boolean | null; kind: WordsEntry["kind"]; code: string | null }
export type QView = { loaded: boolean; words: WordsEntry[]; answer: Answer; withheld: number; last: Last | null }
export type IntegrityView = { n: number; kind: IntegrityKind; status: "sending" | "sent" | "not_sent" }
export type Anchor = { remainingMs: number; at: number; running: boolean; state: ExamState }
export type Snapshot = {
  exam: Exam | null
  loading: boolean
  /** In words, for the person. */
  problem: string | null
  problemError: ExamError | null
  connection: Connection
  questions: Record<string, QView>
  outbox: OutView[]
  /** Words kept by the server in the record, outside the answer (late words). */
  late: Late[]
  online: boolean
  anchor: Anchor | null
  submit: { step: SubmitStep; unanswered: string[]; heads: unknown[] | null; note: string }
  events: IntegrityView[]
  /** This page has stopped sending (signed out, another page took over, ...). In words. */
  halted: string | null
}
export type Env = {
  /** A monotonic clock in ms for counting down on screen. Never the device's date. */
  now: () => number
  setTimeout: (f: () => void, ms: number) => unknown
  clearTimeout: (h: unknown) => void
  online: () => boolean
  win: Pick<Window, "addEventListener" | "removeEventListener"> | null
  doc: Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState"> | null
}
export const browserEnv = (): Env => ({
  now: () => performance.now(),
  setTimeout: (f, ms) => window.setTimeout(f, ms),
  clearTimeout: (h) => window.clearTimeout(h as number),
  online: () => (typeof navigator === "undefined" ? true : navigator.onLine),
  win: typeof window === "undefined" ? null : window,
  doc: typeof document === "undefined" ? null : document,
})

const EMPTY_ANSWER: Answer = { objects: [], withheld: 0, expects: null, can_undo: false, can_redo: false }
const emptyQ = (): QView => ({ loaded: false, words: [], answer: EMPTY_ANSWER, withheld: 0, last: null })
const POLL_OPEN_MS = 15_000
const POLL_WAIT_MS = 6_000
const MAX_EVENTS = 12

export class Sitting {
  private token: string | null = null // the policy token: this field only
  private box = new Outbox()
  private late: Late[] = []
  private questions: Record<string, QView> = {}
  private exam: Exam | null = null
  private loading = true
  private problemError: ExamError | null = null
  private problem: string | null = null
  private connection: Connection = "none"
  private anchor: Anchor | null = null
  private submit: Snapshot["submit"] = { step: "idle", unanswered: [], heads: null, note: "" }
  private events: IntegrityView[] = []
  private eventQueue: { n: number; kind: IntegrityKind; detail: string; tries: number }[] = []
  private eventN = 0
  private halted: string | null = null
  private sending = false
  private sendingEvent = false
  private connectTried = false
  private readReq = 0
  private pollTimer: unknown = null
  private retryTimer: unknown = null
  private listeners = new Set<() => void>()
  private snap: Snapshot
  private attached = false
  private lastFresh = -Infinity
  private onlineNow: boolean
  private off: (() => void)[] = []

  constructor(private api: ExamsApi, readonly examId: string, private env: Env = browserEnv()) {
    this.onlineNow = env.online()
    this.snap = this.build()
  }

  // ---------------------------------------------------------------- the page's side
  subscribe = (f: () => void): (() => void) => { this.listeners.add(f); return () => this.listeners.delete(f) }
  getSnapshot = (): Snapshot => this.snap
  /** Words on this page that the server has not acknowledged. */
  get unsent(): number { return this.box.size }
  get hasToken(): boolean { return this.token !== null }

  private build(): Snapshot {
    return {
      exam: this.exam, loading: this.loading, problem: this.problem, problemError: this.problemError, connection: this.connection, questions: this.questions,
      outbox: this.box.all().map((e) => ({ clientSeq: e.clientSeq, text: e.body.text, asCommand: e.body.as_command === true, status: e.status, note: e.note, question: e.question })),
      late: this.late, online: this.onlineNow, anchor: this.anchor, submit: this.submit, events: this.events, halted: this.halted,
    }
  }
  private emit(): void {
    this.snap = this.build()
    this.listeners.forEach((f) => f())
  }
  private fail(e: unknown): void {
    this.problemError = e instanceof ExamError ? e : null
    this.problem = examWords(e)
  }
  private ok(): void { this.problem = null; this.problemError = null }

  /** Starts listening for the network and the page's focus, and reads the exam. Calling it again after `detach` carries on where it was. */
  attach(): void {
    if (this.attached) return
    this.attached = true
    const { win, doc } = this.env
    const on = <T extends { addEventListener: (t: string, f: () => void) => void; removeEventListener: (t: string, f: () => void) => void }>(t: T | null, name: string, f: () => void) => {
      if (!t) return
      t.addEventListener(name, f)
      this.off.push(() => t.removeEventListener(name, f))
    }
    on(win, "online", () => { this.onlineNow = true; this.note("online"); this.nudge(); this.emit() })
    on(win, "offline", () => { this.onlineNow = false; this.note("offline"); this.emit() })
    on(win, "blur", () => this.note("focus_lost"))
    on(win, "focus", () => this.note("focus_regained"))
    on(doc, "visibilitychange", () => { if (this.env.doc?.visibilityState === "visible") void this.refresh() })
    void this.refresh().then(() => this.schedulePoll())
  }
  detach(): void {
    this.attached = false
    this.off.forEach((f) => f())
    this.off = []
    if (this.pollTimer !== null) this.env.clearTimeout(this.pollTimer)
    if (this.retryTimer !== null) this.env.clearTimeout(this.retryTimer)
    this.pollTimer = this.retryTimer = null
  }
  /** Sign-out or another account: everything goes, including words not yet acknowledged (the page has said so before). */
  destroy(): void {
    this.detach()
    this.token = null
    this.box.clear()
    this.late = []
    this.questions = {}
    this.listeners.clear()
  }

  // ---------------------------------------------------------------- reading the exam and the clock
  private setExam(e: Exam): void {
    this.exam = e
    this.anchor = { remainingMs: e.timing.remainingMs, at: this.env.now(), running: e.timing.running && e.state === "live", state: e.state }
    this.lastFresh = this.env.now()
  }
  private isOpen(): boolean { return !!this.exam && OPEN_STATES.includes(this.exam.state) }
  private isOver(): boolean { return !!this.exam && OVER_STATES.includes(this.exam.state) }

  /** Reads the exam from the server: the only source of its state and its time. Answers that arrive late are dropped. */
  async refresh(): Promise<void> {
    const req = ++this.readReq
    try {
      const e = await this.api.read(this.examId)
      if (req !== this.readReq) return
      this.setExam(e)
      this.loading = false
      this.ok()
      if (OVER_STATES.includes(e.state)) {
        this.token = null
        if (this.submit.step !== "done" && e.state === "submitted") this.submit = { ...this.submit, step: "done" }
      }
      this.emit()
      if (this.isOpen() && e.role === "candidate" && e.ready_at && this.connection === "none" && !this.connectTried) void this.connect(false)
      else if (this.isOpen() && this.connection === "connected") void this.loadAll()
    } catch (e) {
      if (req !== this.readReq) return
      this.loading = false
      this.fail(e)
      this.emit()
    }
  }
  /** For a page that has counted its display down to zero: ask the server again, but not more than once in three seconds. */
  ensureFresh(): void {
    if (this.env.now() - this.lastFresh > 3000) void this.refresh()
  }
  private schedulePoll(): void {
    if (!this.attached) return
    if (this.pollTimer !== null) this.env.clearTimeout(this.pollTimer)
    this.pollTimer = null
    if (this.isOver()) return
    const wait = this.isOpen() ? POLL_OPEN_MS : POLL_WAIT_MS
    this.pollTimer = this.env.setTimeout(() => { void this.refresh().then(() => this.schedulePoll()) }, wait)
  }

  // ---------------------------------------------------------------- ready and connect
  async ready(noticeVersion: string): Promise<boolean> {
    try {
      this.setExam(await this.api.ready(this.examId, noticeVersion))
      this.ok()
      this.emit()
      return true
    } catch (e) {
      this.fail(e)
      this.emit()
      return false
    }
  }

  /** `takeOver` only when the person said so. Without it, a connection held somewhere else is reported and nothing is taken. */
  async connect(takeOver: boolean): Promise<boolean> {
    this.connectTried = true
    this.connection = "connecting"
    this.halted = null
    this.emit()
    try {
      const e = await this.api.connect(this.examId, takeOver)
      this.token = e.token
      if (!e.token) throw new ExamError("protocol", null)
      this.setExam({ ...e, token: null })
      this.connection = "connected"
      this.ok()
      this.emit()
      await this.loadAll()
      this.nudge()
      return true
    } catch (e) {
      this.token = null
      if (e instanceof ExamError && e.code === "connected_elsewhere") { this.connection = "elsewhere"; this.ok() }
      else { this.connection = "none"; this.fail(e) }
      this.emit()
      return false
    }
  }

  private async loadAll(): Promise<void> {
    for (const q of this.exam?.questions ?? []) if (!this.questions[q.id]?.loaded) await this.loadQuestion(q.id)
  }
  async loadQuestion(qid: string): Promise<void> {
    if (!this.token || !this.isOpen()) return
    try {
      const r = await this.api.question(this.examId, qid, this.token)
      this.apply(qid, r)
      this.box.startAt(qid, Math.max(...r.words.map((w) => w.seq), r.words.length, 0) + 1)
      this.emit()
    } catch (e) {
      this.onTokenError(e)
    }
  }
  private apply(qid: string, r: QuestionRead | WordsResult, last?: Last): void {
    const was = this.questions[qid] ?? emptyQ()
    this.questions = { ...this.questions, [qid]: { loaded: true, words: r.words, answer: r.answer, withheld: r.withheld, last: last ?? was.last } }
  }

  // ---------------------------------------------------------------- words
  /** Gives words. They are in the outbox before this returns; they are sent in order and stay on the page until acknowledged. */
  send(qid: string, text: string, o: { asCommand?: boolean; layer?: InputLayer; source?: string } = {}): { ok: true } | { ok: false; why: string } {
    if (!this.exam || this.exam.state !== "live") return { ok: false, why: "The exam is not running, so words cannot be added now." }
    if (this.submit.step === "asking" || this.submit.step === "confirm" || this.submit.step === "working") return { ok: false, why: "Cancel the hand-in first: new words would cancel it." }
    if (!text.trim()) return { ok: false, why: "There is nothing to send." }
    if (text.length > 20000) return { ok: false, why: "That is more than 20,000 characters. Send it in parts." }
    if (!this.exam.questions?.some((q) => q.id === qid)) return { ok: false, why: "That question is not part of this exam." }
    this.box.add(qid, text, o)
    this.emit()
    this.nudge()
    return { ok: true }
  }
  /** Tries the head of the outbox now (for the network coming back, a connection made, a "send again"). */
  nudge(): void {
    if (this.retryTimer !== null) { this.env.clearTimeout(this.retryTimer); this.retryTimer = null }
    void this.pump()
  }
  private async pump(): Promise<void> {
    if (this.sending || !this.token || this.connection !== "connected" || this.halted) return
    const entry = this.box.head()
    if (!entry) return
    this.sending = true
    entry.status = "sending"
    entry.note = ""
    this.emit()
    try {
      const r = await this.api.words(this.examId, entry.question, { ...entry.body }, this.token)
      this.box.settle(entry)
      this.apply(entry.question, r, { say: r.say, worked: r.worked, ok: r.ok, kind: r.kind, code: r.code })
      this.ok()
    } catch (e) {
      this.onSendError(entry, e)
    } finally {
      this.sending = false
      this.emit()
    }
    if (this.box.head() && this.box.head()!.status === "queued") void this.pump()
  }
  private retryLater(entry: OutEntry, note: string): void {
    entry.status = "retry"
    entry.attempts++
    entry.note = note
    const wait = Math.min(1000 * 2 ** (entry.attempts - 1), 8000)
    this.retryTimer = this.env.setTimeout(() => { this.retryTimer = null; entry.status = "queued"; void this.pump() }, wait)
  }
  private hold(entry: OutEntry, note: string): void {
    entry.status = "held"
    entry.note = note
  }
  private onSendError(entry: OutEntry, e: unknown): void {
    if (!(e instanceof ExamError)) return this.hold(entry, examWords(e))
    if (e.kind === "unauthenticated") { entry.status = "queued"; this.halted = "Your sign-in ended. Sign in again in this tab, then choose Send again. Your words are kept on this page."; return this.hold(entry, "Waiting for you to sign in again.") }
    if (e.unknownOutcome) return this.retryLater(entry, e.code === "busy" ? "The server was busy. Sending the same words again." : "Not sent yet. Sending the same words again.")
    if (e.code === "policy_forbidden") {
      const r = e.reason
      if (r === "token_revoked") { this.token = null; this.connection = "revoked"; this.halted = "Another page took over this sitting."; entry.status = "queued"; return }
      if (r === "token_stale_policy" || r === "token_expired" || r === "token_invalid" || r === "token_missing" || r === "token_wrong_session") {
        entry.status = "queued"
        this.token = null
        this.connection = "none"
        void this.connect(false)
        return
      }
      return this.hold(entry, examWords(e))
    }
    if (e.code === "session_closed" || e.code === "payload_too_large") {
      void this.refresh()
      if (e.wordsKept === true) {
        this.box.settle(entry)
        this.late = [...this.late, { question: entry.question, text: entry.body.text, why: examWords(e) }]
        this.problem = examWords(e)
        return
      }
      return this.hold(entry, examWords(e))
    }
    if (e.status === 422 && entry.attempts < 3 && e.fields.length === 0) {
      // the server says this number was used for other words (a page that was closed and came back): the same words get a number that is new
      this.box.renumber(entry)
      entry.attempts++
      entry.status = "queued"
      return
    }
    this.hold(entry, examWords(e))
  }
  /** For held words: the person says send again. They keep their place. */
  sendAgain(): void {
    const first = this.box.first()
    if (first?.status === "held") this.box.release(first)
    this.halted = null
    if (this.connection === "revoked" || this.connection === "none") { void this.connect(false) } else this.nudge()
    this.emit()
  }
  discardHeld(): void {
    const first = this.box.first()
    if (first?.status === "held") this.box.discard(first)
    this.emit()
    this.nudge()
  }
  private onTokenError(e: unknown): void {
    if (e instanceof ExamError && e.code === "policy_forbidden" && e.reason === "token_revoked") { this.token = null; this.connection = "revoked"; this.halted = "Another page took over this sitting."; this.emit(); return }
    if (e instanceof ExamError && e.code === "policy_forbidden" && (e.reason ?? "").startsWith("token_")) { this.token = null; this.connection = "none"; this.emit(); void this.connect(false); return }
    this.fail(e)
    this.emit()
  }

  // ---------------------------------------------------------------- handing in: two steps, and nothing else ever submits
  async requestSubmit(): Promise<void> {
    if (!this.token || !this.exam || !this.isOpen()) return
    if (this.box.size > 0) { this.submit = { ...this.submit, note: "Some of your words are still being sent. Wait until they are all sent, then hand in." }; this.emit(); return }
    this.submit = { step: "working", unanswered: [], heads: null, note: "" }
    this.emit()
    try {
      const r = await this.api.submitRequest(this.examId, this.token)
      this.submit = { step: "confirm", unanswered: r.unanswered, heads: null, note: "" }
      this.ok()
    } catch (e) {
      this.submit = { step: "idle", unanswered: [], heads: null, note: "" }
      this.onTokenError(e)
      if (!(e instanceof ExamError && e.code === "policy_forbidden")) this.fail(e)
    }
    this.emit()
  }
  async cancelSubmit(): Promise<void> {
    const t = this.token
    this.submit = { step: "idle", unanswered: [], heads: null, note: "" }
    this.emit()
    if (!t) return
    try { await this.api.submitCancel(this.examId, t) } catch { /* the next word cancels it on the server too */ }
  }
  /** The one call that hands in. If its outcome is unknown, the exam is read, and it is not sent again on a guess. */
  async confirmSubmit(): Promise<void> {
    if (!this.token || this.submit.step !== "confirm") return
    this.submit = { ...this.submit, step: "working", note: "" }
    this.emit()
    try {
      const r = await this.api.submitConfirm(this.examId, this.token)
      this.token = null
      this.submit = { step: "done", unanswered: [], heads: r.heads, note: "" }
      await this.refresh()
      this.ok()
    } catch (e) {
      if (e instanceof ExamError && e.unknownOutcome) {
        await this.refresh()
        if (this.exam?.state === "submitted" || this.exam?.state === "signed_off") this.submit = { step: "done", unanswered: [], heads: null, note: "" }
        else if (this.exam?.awaitingSubmitConfirm) this.submit = { step: "confirm", unanswered: this.submit.unanswered, heads: null, note: "The answer to your hand-in did not arrive, and the server has not handed it in. Confirm again to hand in." }
        else this.submit = { step: "idle", unanswered: [], heads: null, note: "The hand-in did not go through. Nothing was handed in." }
      } else {
        this.submit = { step: "idle", unanswered: [], heads: null, note: "" }
        this.fail(e)
        if (e instanceof ExamError && e.code === "session_closed") await this.refresh()
      }
    }
    this.emit()
  }

  // ---------------------------------------------------------------- what this page tells the examiner: five events, shown here
  /** Only while connected to a running sitting, and never anything but the five kinds of the contract. */
  note(kind: IntegrityKind, detail = ""): void {
    if (!this.token || !this.isOpen()) return
    const n = ++this.eventN
    this.eventQueue.push({ n, kind, detail, tries: 0 })
    this.events = [...this.events, { n, kind, status: "sending" as const }].slice(-MAX_EVENTS)
    this.emit()
    void this.flushEvents()
  }
  private async flushEvents(): Promise<void> {
    if (this.sendingEvent) return
    this.sendingEvent = true
    try {
      while (this.eventQueue.length && this.token) {
        const ev = this.eventQueue[0]
        try {
          await this.api.integrity(this.examId, ev.kind, ev.detail, this.token)
          this.eventQueue.shift()
          this.mark(ev.n, "sent")
        } catch (e) {
          if (e instanceof ExamError && e.unknownOutcome && ++ev.tries < 4 && this.onlineNow) continue
          if (e instanceof ExamError && e.unknownOutcome && ev.tries < 4) break // offline: the rest waits for the network, in order
          this.eventQueue.shift()
          this.mark(ev.n, "not_sent")
        }
      }
    } finally {
      this.sendingEvent = false
    }
  }
  private mark(n: number, status: IntegrityView["status"]): void {
    this.events = this.events.map((e) => (e.n === n ? { ...e, status } : e))
    this.emit()
  }
}

// ---------------------------------------------------------------- one Sitting per account and exam, for as long as the tab lives
const sittings = new Map<string, Sitting>()
export function sittingFor(userId: string, examId: string, make: () => Sitting): Sitting {
  const key = `${userId}\n${examId}`
  let s = sittings.get(key)
  if (!s) { s = make(); sittings.set(key, s) }
  return s
}
/** At sign-out, or when another account signs in: nothing of one person's sitting is kept for the next. */
export function forgetSittings(exceptUser?: string): void {
  for (const [k, s] of sittings) if (!exceptUser || !k.startsWith(`${exceptUser}\n`)) { s.destroy(); sittings.delete(k) }
}
export function unsentWords(): number {
  let n = 0
  for (const s of sittings.values()) n += s.unsent
  return n
}

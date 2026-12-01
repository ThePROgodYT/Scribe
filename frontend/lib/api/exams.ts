/**
 * The exams API (/api/v1/exams, M15B), as written in backend/README.md "Exams (M15B)".
 *
 * Why this does not use the shared client's request(): that one keeps a problem's `code` only if it is a known one and its `reason` only for 401,
 * so 403 exam_in_progress, the reasons of policy_forbidden, 409 connected_elsewhere and exam_refused, and 423 session_closed (with `state`
 * and `words_kept`) would all come out the same. Here every refusal keeps what the contract says it carries, and nothing else: no body is ever kept whole,
 * and no message quotes a token, a code or any words.
 *
 * The policy token (`X-Scribe-Policy`) is given to each call by the caller. This module never stores it, never puts it in a URL and never logs it.
 */
import { normaliseBaseUrl } from "./client"

// ---------------------------------------------------------------- the contract's types
export const EXAM_MODES = ["scribe", "assessment"] as const
export type ExamMode = (typeof EXAM_MODES)[number]
export const EXAM_MODULES = ["maths", "physics", "music", "code", "writing"] as const
export type ExamModule = (typeof EXAM_MODULES)[number]
export const EXAM_STATES = ["draft", "questions_approved", "live", "paused", "time_up", "submitted", "signed_off", "closed"] as const
export type ExamState = (typeof EXAM_STATES)[number]
/** From the start until it is submitted or closed. */
export const OPEN_STATES: readonly ExamState[] = ["live", "paused", "time_up"]
export const OVER_STATES: readonly ExamState[] = ["submitted", "signed_off", "closed"]
export const INTEGRITY_KINDS = ["focus_lost", "focus_regained", "offline", "online", "input_source_changed"] as const
export type IntegrityKind = (typeof INTEGRITY_KINDS)[number]
export type InputLayer = "L1" | "L2" | "L3" | "L4"

export type ExamNotice = { version: string; closed: string; recorded: string[]; not_recorded: string[]; never: string[]; kept: string }
export type ExamLimits = { questions: number; base_minutes: number; total_minutes: number; word_characters: number; hours_after_start: number }
export type ExamListItem = { id: string; role: "examiner" | "candidate"; title: string; mode: ExamMode; state: ExamState; candidate: string | null; joined: boolean; created_at: string; started_at: string | null }
export type ExamStatus = {
  available: boolean
  reason: string | null
  compiler: boolean
  examiner: boolean
  sitting: string | null
  exams: ExamListItem[]
  notice: ExamNotice | null
  modules: ExamModule[]
  modes: ExamMode[]
  limits: ExamLimits
}
export type Timing = { totalMs: number; usedMs: number; remainingMs: number; running: boolean; extra: number; rule: string | null }
export type Paper = { title: string; examiningBody: string; mode: ExamMode; baseMinutes: number; compensatoryMinutes: number; compensatoryRule: string | null }
export type PaperQuestion = { id: string; number: string; text: string; marks: number | null; module: ExamModule; document_id: string; approved?: boolean }
export type Exam = {
  id: string
  role: "examiner" | "candidate"
  mode: ExamMode
  state: ExamState
  paper: Paper
  questions: PaperQuestion[] | null // the candidate has none before the start
  timing: Timing
  awaitingSubmitConfirm: boolean
  candidate: string | null
  joined: boolean
  ready_at: string | null
  started_at: string | null
  closes_at: string | null
  /** Eight signs that the examiner and the candidate both see. As given, as text (a list is joined with spaces). */
  check_mark: string | null
  log: { count: number; head: string | null } | null
  notice: ExamNotice | null
  /** `connect` only: the policy token, kept in memory only, and when it ends (12 h). */
  token: string | null
  expires: string | null
  /** An answer to a question that was added or a repeat of a call with a key. */
  question_id: string | null
  replayed: boolean
}
export type AnswerObject = {
  key: string
  kind: string
  title: string
  description: string
  payload: unknown
  spoken_names: string[]
  source: string | null
  transform: string | null
  actor: string | null
  unread: boolean
  question: string | null
  speech: { brief: string; detailed: string; structural: string } | null
}
export type Expects = { kind: "confirm" | "question"; say: string }
export type Answer = { objects: AnswerObject[]; withheld: number; expects: Expects | null; can_undo: boolean; can_redo: boolean }
export type WordsEntry = { seq: number; ts: string | number | null; kind: "dictation" | "command" | "answer"; text: string; worked: boolean; layer: string; source: string; hash: string }
export type QuestionRead = { question_id: string; state: ExamState; words: WordsEntry[]; head_seq: number; withheld: number; answer: Answer }
export type WordsResult = QuestionRead & {
  seq: number; ts: string | number | null; kind: WordsEntry["kind"]; worked: boolean; changed: boolean
  ok: boolean | null; say: string; result: string | null; code: string | null; hash: string; prevHash: string | null; replayed: boolean
}
export type WordsBody = { text: string; client_seq: number; as_command?: boolean; input_layer?: InputLayer; input_source?: string }
export type SubmitRequested = { awaitingSubmitConfirm: boolean; unanswered: string[]; state: ExamState }
export type Submitted = { state: ExamState; heads: unknown[] }
export type Invite = { code: string; expires_at: string }
export type Logged = { state: ExamState; session: Record<string, unknown>[]; heads: unknown[] | null; problems: string[] }
export type SignedOff = { ok: boolean; problems: string[]; receipt: unknown }
export type ScriptFile = { digest: string | null; problems: string[]; bundle: unknown }
export type NewQuestion = { text: string; module: ExamModule; number?: string; marks?: number }
export type NewExam = { title: string; mode: ExamMode; base_minutes: number; examining_body?: string; compensatory_minutes?: number; candidate?: string; questions?: NewQuestion[] }
export type PaperChanges = { by: string; title?: string; examining_body?: string; base_minutes?: number; compensatory_minutes?: number | null }
export type QuestionChanges = { by: string; text?: string; module?: ExamModule; number?: string; marks?: number }

// ---------------------------------------------------------------- errors
export type ExamErrorKind = "network" | "timeout" | "aborted" | "unauthenticated" | "problem" | "protocol"
const TEXT = (v: unknown, n = 600): string | null => (typeof v === "string" && v.trim() ? v.slice(0, n) : null)
const CODE = /^[a-z][a-z0-9_]{0,60}$/
const code = (v: unknown): string | null => (typeof v === "string" && CODE.test(v) ? v : null)
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

/** A refusal or a failure of one exams call. `message` is never from the server's body, so it cannot carry anyone's words. */
export class ExamError extends Error {
  readonly kind: ExamErrorKind
  readonly status: number | null
  /** The server's `code`: policy_forbidden, exam_in_progress, exam_refused, connected_elsewhere, session_closed, payload_too_large, busy, ... */
  readonly code: string | null
  /** The `reason` of policy_forbidden (token_revoked, not_examiner ...) and of exam_refused (candidate_not_ready, joined ...) and of exams_unavailable. */
  readonly reason: string | null
  /** 423 session_closed: the state the exam is in. */
  readonly state: string | null
  /** 423 and 413: true only when the server says the words are kept in the record (outside the answer). Null when it did not say. */
  readonly wordsKept: boolean | null
  /** 409 stale_notice: the notice as it is now. */
  readonly notice: ExamNotice | null
  /** 422: which fields. */
  readonly fields: { field: string; message: string }[]
  /** The server's own sentence for a 409/422/423 where it is meant for people (bounded; only ever shown as text). */
  readonly detail: string | null
  readonly retryAfter: number | null

  constructor(kind: ExamErrorKind, status: number | null, x: Partial<Pick<ExamError, "code" | "reason" | "state" | "wordsKept" | "notice" | "fields" | "detail" | "retryAfter">> = {}) {
    super(`exam: ${kind}${x.code ? ` ${x.code}` : ""}${x.reason ? ` ${x.reason}` : ""}`)
    this.name = "ExamError"
    this.kind = kind
    this.status = status
    this.code = x.code ?? null
    this.reason = x.reason ?? null
    this.state = x.state ?? null
    this.wordsKept = x.wordsKept ?? null
    this.notice = x.notice ?? null
    this.fields = x.fields ?? []
    this.detail = x.detail ?? null
    this.retryAfter = x.retryAfter ?? null
  }
  /** Whether the call may or may not have been applied: send the very same thing again (same client_seq, same key), never something new. */
  get unknownOutcome(): boolean {
    return this.kind === "network" || this.kind === "timeout" || this.kind === "protocol" || (this.status !== null && this.status >= 500 && this.status !== 501) || this.code === "busy"
  }
  get inProgress(): boolean { return this.status === 403 && this.code === "exam_in_progress" }
  get notExaminer(): boolean { return this.status === 403 && this.reason === "not_examiner" }
  get examsOff(): boolean { return this.code === "exams_unavailable" || (this.status === 503 && this.code !== "busy") }
  is(code: string, reason?: string): boolean { return this.code === code && (reason === undefined || this.reason === reason) }
}

export function noticeOf(v: unknown): ExamNotice | null {
  if (!isRec(v) || typeof v.version !== "string" || v.version.length > 40) return null
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string").slice(0, 20).map((s) => s.slice(0, 600)) : [])
  return { version: v.version, closed: TEXT(v.closed, 1500) ?? "", recorded: list(v.recorded), not_recorded: list(v.not_recorded), never: list(v.never), kept: TEXT(v.kept, 600) ?? "" }
}

/** Maps a status and an already parsed problem+json body (or null) to an ExamError. Keeps only the fields named here. */
export function examErrorFrom(status: number, body: unknown, headers?: { get(name: string): string | null }): ExamError {
  const b = isRec(body) ? body : {}
  const c = code(b.code)
  if (status === 401) return new ExamError("unauthenticated", 401, { code: c })
  const fields: { field: string; message: string }[] = []
  if (Array.isArray(b.errors)) for (const e of b.errors.slice(0, 20)) if (isRec(e) && Array.isArray(e.loc)) fields.push({ field: e.loc.map(String).filter((p) => p !== "body").join("."), message: typeof e.msg === "string" ? e.msg.slice(0, 200) : "not accepted" })
  const after = Number(headers?.get("Retry-After"))
  return new ExamError("problem", status, {
    code: c, reason: code(b.reason), state: code(b.state),
    wordsKept: typeof b.words_kept === "boolean" ? b.words_kept : null,
    notice: noticeOf(b.notice), fields, detail: TEXT(b.detail) ?? TEXT(b.say), retryAfter: Number.isFinite(after) && after > 0 ? Math.min(Math.ceil(after), 86400) : null,
  })
}

// ---------------------------------------------------------------- readers: what comes back is checked, never trusted
const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d)
const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : d)
const strOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null)
const bad = (): never => { throw new ExamError("protocol", null) }
const rec = (v: unknown): Record<string, unknown> => (isRec(v) ? v : bad())
const oneOf = <T extends string>(v: unknown, all: readonly T[]): T => (typeof v === "string" && (all as readonly string[]).includes(v) ? (v as T) : bad())
const when = (v: unknown): string | number | null => (typeof v === "string" || typeof v === "number" ? v : null)

export function readTiming(v: unknown): Timing {
  const t = rec(v)
  return { totalMs: num(t.totalMs), usedMs: num(t.usedMs), remainingMs: Math.max(0, num(t.remainingMs)), running: t.running === true, extra: num(t.extra), rule: strOrNull(t.rule) }
}
export function readExam(v: unknown): Exam {
  const x = rec(v)
  const p = rec(x.paper)
  const questions = Array.isArray(x.questions)
    ? x.questions.map((q): PaperQuestion => {
        const r = rec(q)
        return { id: str(r.id), number: str(r.number), text: str(r.text), marks: typeof r.marks === "number" ? r.marks : null, module: oneOf(r.module, EXAM_MODULES), document_id: str(r.document_id), ...(typeof r.approved === "boolean" ? { approved: r.approved } : {}) }
      })
    : null
  const mark = Array.isArray(x.check_mark) ? x.check_mark.map(String).join(" ") : typeof x.check_mark === "string" ? x.check_mark : null
  const log = isRec(x.log) ? { count: num(x.log.count), head: strOrNull(x.log.head) } : null
  return {
    id: str(x.id) || bad(), role: oneOf(x.role, ["examiner", "candidate"] as const), mode: oneOf(x.mode, EXAM_MODES), state: oneOf(x.state, EXAM_STATES),
    paper: { title: str(p.title), examiningBody: str(p.examiningBody), mode: oneOf(p.mode, EXAM_MODES), baseMinutes: num(p.baseMinutes), compensatoryMinutes: num(p.compensatoryMinutes), compensatoryRule: strOrNull(p.compensatoryRule) },
    questions, timing: readTiming(x.timing), awaitingSubmitConfirm: x.awaitingSubmitConfirm === true,
    candidate: strOrNull(x.candidate), joined: x.joined === true, ready_at: strOrNull(x.ready_at), started_at: strOrNull(x.started_at), closes_at: strOrNull(x.closes_at), check_mark: mark,
    log, notice: noticeOf(x.notice), token: strOrNull(x.token), expires: strOrNull(x.expires), question_id: strOrNull(x.question_id), replayed: x.replayed === true,
  }
}
export function readStatus(v: unknown): ExamStatus {
  const x = rec(v)
  const l = isRec(x.limits) ? x.limits : {}
  const list = (a: unknown): ExamListItem[] =>
    Array.isArray(a)
      ? a.map((i) => {
          const r = rec(i)
          return { id: str(r.id) || bad(), role: oneOf(r.role, ["examiner", "candidate"] as const), title: str(r.title), mode: oneOf(r.mode, EXAM_MODES), state: oneOf(r.state, EXAM_STATES), candidate: strOrNull(r.candidate), joined: r.joined === true, created_at: str(r.created_at), started_at: strOrNull(r.started_at) }
        })
      : []
  return {
    available: x.available === true, reason: strOrNull(x.reason), compiler: x.compiler === true, examiner: x.examiner === true, sitting: typeof x.sitting === "string" ? x.sitting : null,
    exams: list(x.exams), notice: noticeOf(x.notice),
    modules: Array.isArray(x.modules) ? x.modules.filter((m): m is ExamModule => (EXAM_MODULES as readonly unknown[]).includes(m)) : [...EXAM_MODULES],
    modes: Array.isArray(x.modes) ? x.modes.filter((m): m is ExamMode => (EXAM_MODES as readonly unknown[]).includes(m)) : [...EXAM_MODES],
    limits: { questions: num(l.questions, 50), base_minutes: num(l.base_minutes, 600), total_minutes: num(l.total_minutes, 1200), word_characters: num(l.word_characters, 20000), hours_after_start: num(l.hours_after_start, 24) },
  }
}
function readObject(v: unknown): AnswerObject {
  const o = rec(v)
  const s = isRec(o.speech) ? { brief: str(o.speech.brief), detailed: str(o.speech.detailed), structural: str(o.speech.structural) } : null
  return {
    key: str(o.key), kind: str(o.kind), title: str(o.title), description: str(o.description), payload: o.payload, spoken_names: Array.isArray(o.spoken_names) ? o.spoken_names.filter((n): n is string => typeof n === "string").slice(0, 20) : [],
    source: strOrNull(o.source), transform: strOrNull(o.transform), actor: strOrNull(o.actor), unread: o.unread === true, question: strOrNull(o.question), speech: s,
  }
}
export function readAnswer(v: unknown): Answer {
  const a = isRec(v) ? v : {}
  const e = isRec(a.expects) && typeof a.expects.say === "string" ? { kind: a.expects.kind === "question" ? ("question" as const) : ("confirm" as const), say: a.expects.say.slice(0, 600) } : null
  return { objects: Array.isArray(a.objects) ? a.objects.slice(0, 1000).map(readObject) : [], withheld: num(a.withheld), expects: e, can_undo: a.can_undo === true, can_redo: a.can_redo === true }
}
function readEntry(v: unknown): WordsEntry {
  const w = rec(v)
  return { seq: num(w.seq), ts: when(w.ts), kind: oneOf(w.kind, ["dictation", "command", "answer"] as const), text: str(w.text), worked: w.worked !== false, layer: str(w.layer), source: str(w.source), hash: str(w.hash) }
}
export function readQuestion(v: unknown): QuestionRead {
  const q = rec(v)
  return { question_id: str(q.question_id), state: oneOf(q.state, EXAM_STATES), words: Array.isArray(q.words) ? q.words.slice(0, 1100).map(readEntry) : [], head_seq: num(q.head_seq), withheld: num(q.withheld), answer: readAnswer(q.answer) }
}
export function readWordsResult(v: unknown): WordsResult {
  const r = rec(v)
  return {
    ...readQuestion(v), seq: num(r.seq), ts: when(r.ts), kind: oneOf(r.kind, ["dictation", "command", "answer"] as const), worked: r.worked === true, changed: r.changed === true,
    ok: typeof r.ok === "boolean" ? r.ok : null, say: str(r.say).slice(0, 1000), result: strOrNull(r.result), code: strOrNull(r.code), hash: str(r.hash), prevHash: strOrNull(r.prevHash), replayed: r.replayed === true,
  }
}
const strings = (v: unknown, n = 100): string[] => (Array.isArray(v) ? v.slice(0, n).map((s) => String(s).slice(0, 300)) : [])

// ---------------------------------------------------------------- the client
export const EXAM_TIMEOUT_MS = 20_000
/** Making the answer takes about half a second of the server's engine; the page waits longer than that. */
export const WORDS_TIMEOUT_MS = 30_000

export type ExamClientOptions = {
  baseUrl?: string
  /** The sign-in's bearer token, read for every call. */
  getToken: () => Promise<string | null> | string | null
  fetchImpl?: typeof fetch
  /** Called after a 401, so that the page's own session handling can look again (the sign-in may have been renewed). */
  onUnauthenticated?: () => void
}
type Call = { signal?: AbortSignal }
type Req = { body?: unknown; key?: string; policy?: string; signal?: AbortSignal; timeoutMs?: number }
const KEY = /^[ -~]{1,128}$/

export function createExamsApi(options: ExamClientOptions) {
  const base = normaliseBaseUrl(options.baseUrl)
  const doFetch = options.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a))
  const R = "/api/v1/exams"
  const enc = encodeURIComponent

  async function request<T>(method: "GET" | "POST" | "PATCH", path: string, o: Req = {}): Promise<T> {
    if (!path.startsWith("/") || path.includes("://")) throw new Error("API paths are relative to the API address.")
    if (o.signal?.aborted) throw new ExamError("aborted", null)
    const headers: Record<string, string> = { Accept: "application/json, application/problem+json" }
    if (o.key !== undefined) {
      if (!KEY.test(o.key)) throw new Error("An Idempotency-Key is 1 to 128 printable ASCII characters.")
      headers["Idempotency-Key"] = o.key
    }
    const bearer = await options.getToken()
    if (!bearer) { options.onUnauthenticated?.(); throw new ExamError("unauthenticated", null, { reason: "missing" }) }
    headers.Authorization = `Bearer ${bearer}`
    if (o.policy) headers["X-Scribe-Policy"] = o.policy
    let body: string | undefined
    if (o.body !== undefined) { headers["Content-Type"] = "application/json"; body = JSON.stringify(o.body) }
    if (o.signal?.aborted) throw new ExamError("aborted", null)
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(), o.timeoutMs ?? EXAM_TIMEOUT_MS)
    const signal = o.signal ? AbortSignal.any([o.signal, timeout.signal]) : timeout.signal
    const stopped = (): ExamError | null => (o.signal?.aborted ? new ExamError("aborted", null) : timeout.signal.aborted ? new ExamError("timeout", null) : null)
    try {
      let response: Response
      try {
        response = await doFetch(`${base}${path}`, { method, headers, body, signal, credentials: "omit", cache: "no-store" })
      } catch {
        throw stopped() ?? new ExamError("network", null)
      }
      let parsed: unknown = null
      let readable = true
      try {
        const text = await response.text()
        parsed = text ? JSON.parse(text) : null
      } catch {
        const why = stopped()
        if (why) throw why
        readable = false
      }
      if (!response.ok) {
        const error = examErrorFrom(response.status, parsed, response.headers)
        if (error.kind === "unauthenticated") options.onUnauthenticated?.()
        throw error
      }
      if (!readable) throw new ExamError("protocol", response.status)
      return parsed as T
    } finally {
      clearTimeout(timer)
    }
  }

  const ex = (id: string) => `${R}/${enc(id)}`
  const exam = async (p: Promise<unknown>): Promise<Exam> => readExam(await p)

  return {
    request,
    status: async ({ signal }: Call = {}): Promise<ExamStatus> => readStatus(await request("GET", R, { signal })),
    key: async ({ signal }: Call = {}) => { const k = rec(await request("GET", `${R}/key`, { signal })); return { kid: str(k.kid), alg: str(k.alg), public_key: str(k.public_key) } },
    read: (id: string, signal?: AbortSignal): Promise<Exam> => exam(request("GET", ex(id), { signal })),
    // the examiner
    create: (body: NewExam, key: string, { signal }: Call = {}): Promise<Exam> => exam(request("POST", R, { body, key, signal })),
    patchPaper: (id: string, body: PaperChanges, { signal }: Call = {}): Promise<Exam> => exam(request("PATCH", `${ex(id)}/paper`, { body, signal })),
    addQuestion: (id: string, by: string, q: NewQuestion, key: string, { signal }: Call = {}): Promise<Exam> => exam(request("POST", `${ex(id)}/questions`, { body: { by, ...q }, key, signal })),
    editQuestion: (id: string, qid: string, body: QuestionChanges, { signal }: Call = {}): Promise<Exam> => exam(request("PATCH", `${ex(id)}/questions/${enc(qid)}`, { body, signal })),
    removeQuestion: (id: string, qid: string, by: string, { signal }: Call = {}): Promise<Exam> => exam(request("POST", `${ex(id)}/questions/${enc(qid)}/remove`, { body: { by }, signal })),
    approve: (id: string, qid: string, by: string, { signal }: Call = {}): Promise<Exam> => exam(request("POST", `${ex(id)}/questions/${enc(qid)}/approve`, { body: { by }, signal })),
    /** The code comes back once. A new one ends the old one. */
    invite: async (id: string, hours: number, { signal }: Call = {}): Promise<Invite> => { const r = rec(await request("POST", `${ex(id)}/invite`, { body: { hours }, signal })); return { code: str(r.code) || bad(), expires_at: str(r.expires_at) } },
    start: (id: string, by: string, { signal }: Call = {}): Promise<Exam> => exam(request("POST", `${ex(id)}/start`, { body: { by }, signal })),
    pause: (id: string, by: string, reason: string, { signal }: Call = {}): Promise<Exam> => exam(request("POST", `${ex(id)}/pause`, { body: { by, reason }, signal })),
    resume: (id: string, by: string, { signal }: Call = {}): Promise<Exam> => exam(request("POST", `${ex(id)}/resume`, { body: { by }, signal })),
    extend: (id: string, by: string, reason: string, minutes: number, key: string, { signal }: Call = {}): Promise<Exam> => exam(request("POST", `${ex(id)}/extend`, { body: { by, reason, minutes }, key, signal })),
    close: (id: string, by: string, reason: string, { signal }: Call = {}): Promise<Exam> => exam(request("POST", `${ex(id)}/close`, { body: { by, reason }, signal })),
    signOff: async (id: string, by: string, { signal }: Call = {}): Promise<SignedOff> => { const r = rec(await request("POST", `${ex(id)}/sign-off`, { body: { by }, signal })); return { ok: r.ok === true, problems: strings(r.problems), receipt: r.receipt } },
    log: async (id: string, signal?: AbortSignal): Promise<Logged> => {
      const r = rec(await request("GET", `${ex(id)}/log`, { signal }))
      return { state: oneOf(r.state, EXAM_STATES), session: Array.isArray(r.session) ? r.session.slice(0, 20000).filter(isRec) : [], heads: Array.isArray(r.heads) ? r.heads : null, problems: strings(r.problems) }
    },
    /** The signed record as the server made it. Held in memory until saved as a file; never shown. */
    record: async (id: string, signal?: AbortSignal): Promise<unknown> => request("GET", `${ex(id)}/record`, { signal, timeoutMs: 60_000 }),
    script: async (id: string, signal?: AbortSignal): Promise<ScriptFile> => { const r = rec(await request("GET", `${ex(id)}/script`, { signal, timeoutMs: 60_000 })); return { digest: strOrNull(r.digest), problems: strings(r.problems), bundle: r.bundle } },
    // the candidate
    join: (code: string, { signal }: Call = {}): Promise<Exam> => exam(request("POST", `${R}/join`, { body: { code }, signal })),
    ready: (id: string, noticeVersion: string, { signal }: Call = {}): Promise<Exam> => exam(request("POST", `${ex(id)}/ready`, { body: { notice_version: noticeVersion, understood: true }, signal })),
    connect: (id: string, takeOver: boolean, { signal }: Call = {}): Promise<Exam> => exam(request("POST", `${ex(id)}/connect`, { body: takeOver ? { take_over: true } : {}, signal })),
    question: async (id: string, qid: string, policy: string, signal?: AbortSignal): Promise<QuestionRead> => readQuestion(await request("GET", `${ex(id)}/questions/${enc(qid)}`, { policy, signal })),
    words: async (id: string, qid: string, body: WordsBody, policy: string, signal?: AbortSignal): Promise<WordsResult> =>
      readWordsResult(await request("POST", `${ex(id)}/questions/${enc(qid)}/words`, { body, policy, signal, timeoutMs: WORDS_TIMEOUT_MS })),
    submitRequest: async (id: string, policy: string, signal?: AbortSignal): Promise<SubmitRequested> => {
      const r = rec(await request("POST", `${ex(id)}/submit`, { body: { step: "request" }, policy, signal }))
      return { awaitingSubmitConfirm: r.awaitingSubmitConfirm === true, unanswered: strings(r.unanswered, 60), state: oneOf(r.state, EXAM_STATES) }
    },
    submitConfirm: async (id: string, policy: string, signal?: AbortSignal): Promise<Submitted> => {
      const r = rec(await request("POST", `${ex(id)}/submit`, { body: { step: "confirm" }, policy, signal }))
      return { state: oneOf(r.state, EXAM_STATES), heads: Array.isArray(r.heads) ? r.heads : [] }
    },
    submitCancel: async (id: string, policy: string, signal?: AbortSignal): Promise<{ cancelled: boolean; state: ExamState }> => {
      const r = rec(await request("POST", `${ex(id)}/submit`, { body: { step: "cancel" }, policy, signal }))
      return { cancelled: r.cancelled === true, state: oneOf(r.state, EXAM_STATES) }
    },
    integrity: async (id: string, kind: IntegrityKind, detail: string, policy: string, signal?: AbortSignal): Promise<boolean> =>
      rec(await request("POST", `${ex(id)}/integrity`, { body: detail ? { kind, detail } : { kind }, policy, signal })).recorded === true,
  }
}
export type ExamsApi = ReturnType<typeof createExamsApi>

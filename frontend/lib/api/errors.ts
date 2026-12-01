/**
 * The typed errors of the API client. A message here is fixed text written for people: it never contains
 * a token, a URL or any part of a response body.
 */
export type ApiErrorKind =
  | "unauthenticated" // 401: missing, expired or invalid token
  | "account_closed" // 403 account_closed
  | "exam_in_progress" // 403: this account sits an exam, so everything but the sitting and the settings is closed
  | "forbidden" // any other 403
  | "stale_base" // 409: the record changed since it was read (headVersion says what it is now)
  | "in_bin" // 409: the document is in the bin; only restore and delete are allowed
  | "not_in_bin" // 409: permanent delete is only for a document in the bin
  | "nothing_to_undo" // 409
  | "nothing_to_redo" // 409
  | "idempotency_key_reused" // 409: the same Idempotency-Key was sent with a different request
  | "limit_reached" // 422: a stored limit (documents, objects, words, bytes) was reached; `limit` and `max` say which
  | "unavailable" // 502/503/504: accounts not set up, database or sign-in service down, busy
  | "compiler_unavailable" // 503 compiler_unavailable: the engine could not work on the words just now (`compilerReason` says why). Nothing was stored or changed
  | "command_refused" // 422: SCRIBE did not do it; `detail` is in words to read aloud and `refusal` is the reason code. Nothing was stored
  | "confirmation_needed" // 409: ask (`say`), then repeat with a NEW key and confirm: true
  | "ai_unavailable" // 503: no AI is set up, or it gave nothing usable
  | "rate_limited" // 429: too many calls of one kind; `retryAfter` says in seconds when there is room again. Nothing was stored
  | "consent_needed" // 409: the knowledge graph is off, so nothing can be added to it (`noticeVersion` is the notice that would be asked)
  | "stale_notice" // 409: the notice changed since it was shown; `notice` is the new one and nothing was decided
  | "defence_refused" // 422: no questions can be asked (`reasonCode` no_rules, no_questions or compile_first; `detail`; `leftOut`)
  | "unparseable" // 422: an equation cannot become a real one, so DOCX and PDF refuse (`objectIds`)
  | "unsupported_glyphs" // 422: characters no installed font can draw (`characters`)
  | "unsafe_content" // 422: the document cannot be exported safely
  | "export_unavailable" // 503: a tool for the format is missing here (`reasonCode`)
  | "export_timeout" // 504: the export took too long and was stopped
  | "export_failed" // 500: the export failed, nothing was stored
  | "erasing_unavailable" // 503: this server cannot close accounts
  | "network" // the request never got an answer
  | "timeout" // no answer within the time allowed
  | "aborted" // the caller (an unmounted page) cancelled it
  | "validation" // 400/422
  | "not_found"
  | "server" // 5xx otherwise
  | "protocol" // an answer that is not what the contract says

export type TokenReason = "missing" | "expired" | "invalid"
export type FieldProblem = { field: string; message: string }

const MESSAGES: Record<ApiErrorKind, string> = {
  unauthenticated: "Your session has ended. Sign in again to continue.",
  account_closed: "This account is closed.",
  exam_in_progress: "This account is sitting an exam, so this page is closed until the exam is handed in or the examiner closes it (at most 24 hours after the start). Your settings stay open. Nothing here was lost or changed.",
  forbidden: "This is not allowed for your account.",
  stale_base: "This was changed somewhere else since you opened it.",
  in_bin: "This document is in the bin. Restore it first.",
  not_in_bin: "Only a document in the bin can be deleted for good.",
  nothing_to_undo: "There is nothing left to undo.",
  nothing_to_redo: "There is nothing left to redo.",
  idempotency_key_reused: "This request was already used for something different. Try again.",
  limit_reached: "A limit was reached. Nothing was saved.",
  unavailable: "The SCRIBE server is not available right now.",
  compiler_unavailable: "SCRIBE could not work on the words just now. They are kept exactly as given, and nothing was changed.",
  command_refused: "SCRIBE did not do this. Nothing was changed.",
  confirmation_needed: "SCRIBE needs your confirmation first.",
  ai_unavailable: "The AI reading is not available. Everything else works without it.",
  rate_limited: "Too many requests just now. Wait a little, then try again. Nothing was changed.",
  consent_needed: "The knowledge graph is off. Turn it on first, on the Knowledge graph page.",
  stale_notice: "The notice about the knowledge graph was changed. Read the new one, then decide again.",
  defence_refused: "There is nothing to ask for this document.",
  unparseable: "An equation could not be made into a real one, so nothing was exported. Correct it, or choose LaTeX, HTML or Markdown, which show it as typed.",
  unsupported_glyphs: "The file cannot show some of the characters, so nothing was exported.",
  unsafe_content: "Something in this document cannot be exported safely, so nothing was exported.",
  export_unavailable: "This format cannot be made on this server just now.",
  export_timeout: "Making the file took too long, so the server stopped it. Nothing was stored.",
  export_failed: "The file could not be made. Nothing was stored.",
  erasing_unavailable: "Accounts cannot be closed on this server. Nothing was deleted.",
  network: "The SCRIBE server could not be reached. Check your connection.",
  timeout: "The SCRIBE server took too long to answer.",
  aborted: "The request was cancelled.",
  validation: "Some of what you entered is not accepted.",
  not_found: "That could not be found.",
  server: "Something went wrong on the server.",
  protocol: "The server's answer was not understood.",
}

/** A wait in words: "5 seconds", "about 3 minutes". Never a bare number. */
export function waitWords(seconds: number | undefined): string {
  if (seconds === undefined) return "a little while"
  if (seconds < 90) return `${seconds} ${seconds === 1 ? "second" : "seconds"}`
  if (seconds < 5400) return `about ${Math.round(seconds / 60)} minutes`
  return `about ${Math.round(seconds / 3600)} hours`
}
const RATE_WHAT: Record<string, string> = {
  sign_in: "sign-in attempts", edit: "changes", words: "words added", compile: "requests to read or practise", export: "exports", ai: "requests to the AI",
  practice: "knowledge graph requests", data: "downloads of your data", close: "attempts to close the account",
}
function rateWords(kind: string | undefined, seconds: number | undefined): string {
  const what = kind && Object.hasOwn(RATE_WHAT, kind) ? RATE_WHAT[kind] : "requests"
  return `Too many ${what} in a short time. Wait ${waitWords(seconds)}, then try again. Nothing was changed, and what you typed is kept.`
}

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly status: number | null
  /** 401 only: why the token was refused. */
  readonly reason?: TokenReason
  /** 409 only: the version the record has now. */
  readonly headVersion?: number
  /** 400/422 only: which fields, so errors can be tied to inputs. */
  readonly fields?: FieldProblem[]
  /** The server's error code, only if it is one of the known ones. */
  readonly code?: string
  /** limit_reached only: which limit (documents, objects, words, bytes, and from M14 object_bytes, object_text, result_bytes, compiler_input) and its maximum. */
  readonly limit?: string
  readonly max?: number
  /** compiler_unavailable and ai_unavailable: the server's reason code (not_configured, no_node, bundle, timeout, crashed, bad_output, too_much_output, limits, stopped; no_api_key ...). */
  readonly compilerReason?: string
  /** command_refused: the reason code (unparseable, ambiguous_reference, more_than_one, no_change, by_hand, compile_first, no_reader, not_open, not_unread, already_held, too_long, stale_base, failed, or the engine's own). */
  readonly refusal?: string
  /** command_refused and confirmation_needed: what the engine said, in words to read aloud. Bounded; only ever shown as text. */
  readonly detail?: string
  readonly say?: string
  /** rate_limited: seconds until there is room again (the Retry-After header, else the body), whole, 1 to 86400; undefined when the server gave none. */
  readonly retryAfter?: number
  /** rate_limited: which bucket (sign_in, edit, words, compile, export, ai, practice, data, close), only if it is a known one. */
  readonly rateKind?: string
  /** consent_needed: the version of the notice that would be asked. stale_notice: the notice as it is now. */
  readonly noticeVersion?: string
  readonly notice?: { version: string; text: string }
  /** defence_refused (no_rules, no_questions, compile_first), export_unavailable (no_pandoc, no_typst, tool, renderer_...). */
  readonly reasonCode?: string
  readonly leftOut?: { question: string; why: string }[]
  /** unparseable: the objects whose equations could not be made. unsupported_glyphs: the characters. */
  readonly objectIds?: string[]
  readonly characters?: string[]

  constructor(
    kind: ApiErrorKind,
    status: number | null,
    extra: { reason?: TokenReason; headVersion?: number; fields?: FieldProblem[]; code?: string; limit?: string; max?: number; compilerReason?: string; refusal?: string; detail?: string; say?: string
      retryAfter?: number; rateKind?: string; noticeVersion?: string; notice?: { version: string; text: string }; reasonCode?: string; leftOut?: { question: string; why: string }[]; objectIds?: string[]; characters?: string[] } = {},
  ) {
    super(kind === "rate_limited" ? rateWords(extra.rateKind, extra.retryAfter) : MESSAGES[kind])
    this.name = "ApiError"
    this.kind = kind
    this.status = status
    Object.assign(this, extra)
  }

  /** True when waiting and trying again could work: the user's change should stay on screen. */
  get retryable(): boolean {
    return this.kind === "unavailable" || this.kind === "compiler_unavailable" || this.kind === "network" || this.kind === "timeout" || this.kind === "server"
  }
}

const KNOWN_CODES = new Set([
  "unauthenticated", "account_closed", "policy_forbidden", "not_found", "stale_base", "internal_error", "not_configured",
  "not_ready", "database_unavailable", "auth_unavailable", "busy", "validation_error", "in_bin", "not_in_bin", "nothing_to_undo",
  "nothing_to_redo", "idempotency_key_reused", "limit_reached", "command_refused", "confirmation_needed", "compiler_unavailable", "ai_unavailable",
  "rate_limited", "consent_needed", "stale_notice", "defence_refused", "unparseable", "unsupported_glyphs", "unsafe_content", "export_unavailable", "export_timeout",
  "export_failed", "erasing_unavailable", "exam_in_progress",
])
const RATE_KINDS = new Set(Object.keys(RATE_WHAT))
const CONFLICTS: Record<string, ApiErrorKind> = {
  in_bin: "in_bin", not_in_bin: "not_in_bin", nothing_to_undo: "nothing_to_undo", nothing_to_redo: "nothing_to_redo", idempotency_key_reused: "idempotency_key_reused",
}
const LIMITS = new Set([
  "documents", "objects", "words", "bytes", "object_bytes", "object_text", "result_bytes", "compiler_input",
  "export_blocks", "export_bytes", "export_size", "consents", "defence_sessions", "defence_answers", "graph_nodes", "graph_edges", "graph_evidence", "graph_labels", "graph_same_edge",
])
const CODE_LIKE = /^[a-z][a-z0-9_]{0,40}$/
const codeOf = (v: unknown) => (typeof v === "string" && CODE_LIKE.test(v) ? v : undefined)
const wordsOf = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.slice(0, 600) : undefined)
const REASONS: ReadonlySet<string> = new Set(["missing", "expired", "invalid"])

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

function fieldsOf(body: Record<string, unknown>): FieldProblem[] | undefined {
  if (!Array.isArray(body.errors)) return undefined
  const out: FieldProblem[] = []
  for (const e of body.errors.slice(0, 20)) {
    if (!isRecord(e) || !Array.isArray(e.loc)) continue
    const path = e.loc.map(String).filter((p) => p !== "body")
    out.push({ field: path.join("."), message: typeof e.msg === "string" ? e.msg.slice(0, 200) : "not accepted" })
  }
  return out
}

/** Whole seconds from a Retry-After header (seconds or an HTTP date), else from the body's retry_after: 1 to 86400, or undefined. */
function secondsOf(header: string | null | undefined, body: unknown, now: number): number | undefined {
  const clamp = (n: number) => (Number.isFinite(n) ? Math.min(Math.max(Math.ceil(n), 1), 86_400) : undefined)
  const h = header?.trim()
  if (h) {
    if (/^\d{1,9}$/.test(h)) return clamp(Number(h))
    const at = Date.parse(h)
    if (Number.isFinite(at)) return clamp((at - now) / 1000)
  }
  return typeof body === "number" ? clamp(body) : undefined
}
const noticeOf = (v: unknown): { version: string; text: string } | undefined =>
  isRecord(v) && typeof v.version === "string" && v.version.length <= 40 && typeof v.text === "string" ? { version: v.version, text: v.text.slice(0, 4000) } : undefined
const listOf = (v: unknown, max: number): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, max).map((x) => x.slice(0, 120)) : undefined)

/** Maps a status and an already-parsed problem+json body (or null) to a typed error. Never keeps the body. `headers` is read only for Retry-After. */
export function errorFromResponse(status: number, body: unknown, headers?: { get(name: string): string | null }, now: number = Date.now()): ApiError {
  const b = isRecord(body) ? body : {}
  const code = typeof b.code === "string" && KNOWN_CODES.has(b.code) ? b.code : undefined
  if (status === 401) {
    const reason = typeof b.reason === "string" && REASONS.has(b.reason) ? (b.reason as TokenReason) : "invalid"
    return new ApiError("unauthenticated", 401, { reason, code })
  }
  if (status === 403 && code === "exam_in_progress") return new ApiError("exam_in_progress", 403, { code })
  if (status === 403) return new ApiError(code === "account_closed" ? "account_closed" : "forbidden", 403, { code })
  if (status === 404) return new ApiError("not_found", 404, { code })
  if (status === 429) {
    const rateKind = typeof b.kind === "string" && RATE_KINDS.has(b.kind) ? b.kind : undefined
    return new ApiError("rate_limited", 429, { code: "rate_limited", rateKind, retryAfter: secondsOf(headers?.get("Retry-After"), b.retry_after, now) })
  }
  if (status === 409 && code === "consent_needed") return new ApiError("consent_needed", 409, { code, noticeVersion: typeof b.notice_version === "string" ? b.notice_version.slice(0, 40) : undefined })
  if (status === 409 && code === "stale_notice") return new ApiError("stale_notice", 409, { code, notice: noticeOf(b.notice) })
  if (status === 422 && code === "defence_refused") {
    const leftOut = Array.isArray(b.left_out)
      ? b.left_out.flatMap((x) => (isRecord(x) && typeof x.question === "string" ? [{ question: x.question.slice(0, 300), why: typeof x.why === "string" ? x.why.slice(0, 600) : "" }] : [])).slice(0, 20)
      : undefined
    return new ApiError("defence_refused", 422, { code, reasonCode: codeOf(b.reason), detail: wordsOf(b.detail), leftOut })
  }
  if (status === 422 && code === "unparseable") return new ApiError("unparseable", 422, { code, objectIds: listOf(b.object_ids, 50) })
  if (status === 422 && code === "unsupported_glyphs") return new ApiError("unsupported_glyphs", 422, { code, characters: listOf(b.characters, 50) })
  if (status === 422 && code === "unsafe_content") return new ApiError("unsafe_content", 422, { code })
  if (status === 503 && code === "export_unavailable") return new ApiError("export_unavailable", 503, { code, reasonCode: codeOf(b.reason) })
  if (status === 503 && code === "erasing_unavailable") return new ApiError("erasing_unavailable", 503, { code })
  if (status === 504 && code === "export_timeout") return new ApiError("export_timeout", 504, { code })
  if (status === 500 && code === "export_failed") return new ApiError("export_failed", 500, { code })
  if (code === "confirmation_needed" && status === 409) return new ApiError("confirmation_needed", 409, { code, say: wordsOf(b.say) ?? wordsOf(b.detail) })
  if (code === "command_refused" && status === 422) return new ApiError("command_refused", 422, { code, refusal: codeOf(b.reason), detail: wordsOf(b.say) ?? wordsOf(b.detail) })
  if (code === "compiler_unavailable" && status === 503) return new ApiError("compiler_unavailable", 503, { code, compilerReason: codeOf(b.reason) })
  if (code === "ai_unavailable" && (status === 503 || status === 504 || status === 502)) return new ApiError("ai_unavailable", status, { code, compilerReason: codeOf(b.reason) })
  if (status === 409) {
    const specific = code ? CONFLICTS[code] : undefined
    if (specific) return new ApiError(specific, 409, { code })
    const head = b.head_version
    return new ApiError("stale_base", 409, {
      code,
      headVersion: typeof head === "number" && Number.isInteger(head) && head >= 0 ? head : undefined,
    })
  }
  if (status === 422 && code === "limit_reached") {
    const limit = typeof b.limit === "string" && LIMITS.has(b.limit) ? b.limit : undefined
    const max = typeof b.max === "number" && Number.isFinite(b.max) ? b.max : undefined
    return new ApiError("limit_reached", 422, { code, limit, max })
  }
  if (status === 400 || status === 422) return new ApiError("validation", status, { code, fields: fieldsOf(b) })
  if (status === 502 || status === 503 || status === 504) return new ApiError("unavailable", status, { code })
  if (status >= 500) return new ApiError("server", status, { code })
  return new ApiError("protocol", status, { code })
}

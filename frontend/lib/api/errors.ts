/**
 * The typed errors of the API client. A message here is fixed text written for people: it never contains
 * a token, a URL or any part of a response body.
 */
export type ApiErrorKind =
  | "unauthenticated" // 401: missing, expired or invalid token
  | "account_closed" // 403 account_closed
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
  network: "The SCRIBE server could not be reached. Check your connection.",
  timeout: "The SCRIBE server took too long to answer.",
  aborted: "The request was cancelled.",
  validation: "Some of what you entered is not accepted.",
  not_found: "That could not be found.",
  server: "Something went wrong on the server.",
  protocol: "The server's answer was not understood.",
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

  constructor(
    kind: ApiErrorKind,
    status: number | null,
    extra: { reason?: TokenReason; headVersion?: number; fields?: FieldProblem[]; code?: string; limit?: string; max?: number; compilerReason?: string; refusal?: string; detail?: string; say?: string } = {},
  ) {
    super(MESSAGES[kind])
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
])
const CONFLICTS: Record<string, ApiErrorKind> = {
  in_bin: "in_bin", not_in_bin: "not_in_bin", nothing_to_undo: "nothing_to_undo", nothing_to_redo: "nothing_to_redo", idempotency_key_reused: "idempotency_key_reused",
}
const LIMITS = new Set(["documents", "objects", "words", "bytes", "object_bytes", "object_text", "result_bytes", "compiler_input"])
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

/** Maps a status and an already-parsed problem+json body (or null) to a typed error. Never keeps the body. */
export function errorFromResponse(status: number, body: unknown): ApiError {
  const b = isRecord(body) ? body : {}
  const code = typeof b.code === "string" && KNOWN_CODES.has(b.code) ? b.code : undefined
  if (status === 401) {
    const reason = typeof b.reason === "string" && REASONS.has(b.reason) ? (b.reason as TokenReason) : "invalid"
    return new ApiError("unauthenticated", 401, { reason, code })
  }
  if (status === 403) return new ApiError(code === "account_closed" ? "account_closed" : "forbidden", 403, { code })
  if (status === 404) return new ApiError("not_found", 404, { code })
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

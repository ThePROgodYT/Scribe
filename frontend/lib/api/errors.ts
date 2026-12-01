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
  /** limit_reached only: which limit (documents, objects, words, bytes) and its maximum. */
  readonly limit?: "documents" | "objects" | "words" | "bytes"
  readonly max?: number

  constructor(
    kind: ApiErrorKind,
    status: number | null,
    extra: { reason?: TokenReason; headVersion?: number; fields?: FieldProblem[]; code?: string; limit?: ApiError["limit"]; max?: number } = {},
  ) {
    super(MESSAGES[kind])
    this.name = "ApiError"
    this.kind = kind
    this.status = status
    Object.assign(this, extra)
  }

  /** True when waiting and trying again could work: the user's change should stay on screen. */
  get retryable(): boolean {
    return this.kind === "unavailable" || this.kind === "network" || this.kind === "timeout" || this.kind === "server"
  }
}

const KNOWN_CODES = new Set([
  "unauthenticated", "account_closed", "policy_forbidden", "not_found", "stale_base", "internal_error", "not_configured",
  "not_ready", "database_unavailable", "auth_unavailable", "busy", "validation_error", "in_bin", "not_in_bin", "nothing_to_undo",
  "nothing_to_redo", "idempotency_key_reused", "limit_reached",
])
const CONFLICTS: Record<string, ApiErrorKind> = {
  in_bin: "in_bin", not_in_bin: "not_in_bin", nothing_to_undo: "nothing_to_undo", nothing_to_redo: "nothing_to_redo", idempotency_key_reused: "idempotency_key_reused",
}
const LIMITS = new Set(["documents", "objects", "words", "bytes"])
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
    const limit = typeof b.limit === "string" && LIMITS.has(b.limit) ? (b.limit as ApiError["limit"]) : undefined
    const max = typeof b.max === "number" && Number.isFinite(b.max) ? b.max : undefined
    return new ApiError("limit_reached", 422, { code, limit, max })
  }
  if (status === 400 || status === 422) return new ApiError("validation", status, { code, fields: fieldsOf(b) })
  if (status === 502 || status === 503 || status === 504) return new ApiError("unavailable", status, { code })
  if (status >= 500) return new ApiError("server", status, { code })
  return new ApiError("protocol", status, { code })
}

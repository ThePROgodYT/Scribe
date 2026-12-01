import { waitWords } from "@/lib/api/errors"
import { DEFAULT_RETURN_PATH, safeReturnPath } from "./return-path"

/** Sign-up and password recovery, through the same Supabase client as sign-in. Nothing here carries a token, a password or a server message. */
export const MIN_PASSWORD_LENGTH = 8
export const RESEND_WAIT_SECONDS = 60

export type AccountFailure =
  | "email" | "weak_password" | "rate_limited" | "signups_disabled" | "link_expired" | "session_missing" | "network" | "unavailable"

export class AccountError extends Error {
  readonly kind: AccountFailure
  constructor(kind: AccountFailure, retryAfter?: number) {
    super(
      {
        email: "Enter a valid email address.",
        weak_password: `That password was not accepted. Use at least ${MIN_PASSWORD_LENGTH} characters, and avoid a password that is very common or has appeared in a data leak.`,
        rate_limited: `Too many attempts in a short time. Wait ${waitWords(retryAfter)}, then try again. What you typed is kept.`,
        signups_disabled: "New accounts cannot be created on this SCRIBE right now. If you already have an account, sign in. Otherwise ask whoever runs it.",
        link_expired: "That link has expired or was already used. Links work once, for a short time. Ask for a new one.",
        session_missing: "This page needs the link from your email, and it has expired or was already used. Ask for a new one.",
        network: "The service could not be reached. Check your connection and try again. What you typed is kept.",
        unavailable: "This is not available right now. Try again shortly.",
      }[kind],
    )
    this.name = "AccountError"
    this.kind = kind
  }
}

export interface AccountActions {
  /** Resolves the same way whether or not the address already has an account (no account enumeration). */
  signUp(email: string, password: string, redirectTo: string): Promise<void>
  resendConfirmation(email: string, redirectTo: string): Promise<void>
  /** Resolves the same way whether or not the address has an account. */
  requestPasswordReset(email: string, redirectTo: string): Promise<void>
  /** Exchanges the one-time code from an email link for a session. Any session already held here is ended first (`replaced`). */
  completeLink(code: string, purpose: "confirm" | "recovery"): Promise<{ replaced: boolean }>
  /** True only for the session THIS tab made from a recovery link (and it is a one-time-link session, by its token). */
  hasRecoverySession(): Promise<boolean>
  /** Needs a recovery session. Then signs the account out of every device; `everywhere` is false if that could not be done. */
  updatePassword(password: string): Promise<{ everywhere: boolean }>
}

type LibraryError = { name?: string; status?: number; code?: string } | null | undefined

/** Turns a library error into one of ours. `context` decides what a 4xx means. */
export function classify(error: LibraryError, context: "sign_up" | "reset" | "link" | "update"): AccountError {
  const code = error?.code ?? ""
  const status = error?.status
  if (error?.name === "AuthRetryableFetchError") return new AccountError("network")
  if (status === 429 || code.includes("rate_limit")) return new AccountError("rate_limited")
  if (code === "signup_disabled" || code === "email_provider_disabled") return new AccountError("signups_disabled")
  if (code === "weak_password") return new AccountError("weak_password")
  if (code === "email_address_invalid" || (code === "validation_failed" && context === "sign_up")) return new AccountError("email")
  if (error?.name === "AuthSessionMissingError") return new AccountError("session_missing")
  if (status !== undefined && status >= 500) return new AccountError("unavailable")
  if (context === "link" || code === "otp_expired" || code === "flow_state_expired" || code === "flow_state_not_found" || code === "bad_code_verifier") {
    return new AccountError("link_expired")
  }
  if (context === "update" && (status === 401 || status === 403)) return new AccountError("session_missing")
  return new AccountError("unavailable")
}

/** Where an email link must come back to: our own origin and one of our own paths, plus a return path that passed the check. */
export function callbackUrl(origin: string, path: "/sign-up/confirm" | "/reset-password/new", next?: string | null): string {
  const safe = safeReturnPath(next)
  return safe === DEFAULT_RETURN_PATH ? `${origin}${path}` : `${origin}${path}?next=${encodeURIComponent(safe)}`
}

/** The sign-in address to continue to after an email step. `notice` is a fixed word, never user input. */
export function signInAfter(notice: "confirmed" | "reset" | "reset-partial", next?: string | null): string {
  const safe = safeReturnPath(next)
  const params = notice === "reset-partial" ? new URLSearchParams({ reset: "partial" }) : new URLSearchParams({ [notice]: "1" })
  if (safe !== DEFAULT_RETURN_PATH) params.set("next", safe)
  return `/sign-in?${params.toString()}`
}

export type LinkParams = { code: string | null; failed: boolean; next: string }

/**
 * Reads what an email link left in the address (the query, and the hash where a failure may arrive). The caller
 * then removes it from history. Only a plain code is accepted; the failure's text is never shown or kept.
 */
export function readLink(search: string, hash: string): LinkParams {
  const q = new URLSearchParams(search)
  const h = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash)
  const raw = q.get("code")
  const code = raw && /^[A-Za-z0-9._~-]{8,512}$/.test(raw) ? raw : null
  const failed = Boolean(q.get("error") || q.get("error_code") || h.get("error") || h.get("error_code"))
  return { code, failed: failed || (raw !== null && code === null), next: safeReturnPath(q.get("next")) }
}

/** Removes the code, any token and any failure text from the address bar and from history (replaces the entry, adds none). */
export function scrubAddress(pathname: string, next: string): void {
  const keep = next === DEFAULT_RETURN_PATH ? "" : `?next=${encodeURIComponent(next)}`
  try {
    window.history.replaceState(null, "", `${pathname}${keep}`)
  } catch {
    /* the address bar is not essential */
  }
}

const exchanges = new Map<string, Promise<{ replaced: boolean }>>()
/** A code works once: the same code asked for twice (React runs effects twice in development) shares one exchange. */
export function exchangeOnce(code: string, run: () => Promise<{ replaced: boolean }>): Promise<{ replaced: boolean }> {
  const known = exchanges.get(code)
  if (known) return known
  const started = run()
  exchanges.set(code, started)
  return started
}

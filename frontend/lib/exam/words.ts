/** Words for people: what each exam refusal means, what each state means, and how time is said. Nothing here quotes a server body. */
import { ExamError, type ExamState } from "@/lib/api/exams"
import { waitWords } from "@/lib/api/errors"

const REFUSED: Record<string, string> = {
  candidate_not_ready: "The candidate has not joined and said they are ready in the last hour, so the exam cannot start. Ask them to open the exam page and say they are ready, then start again.",
  candidate_busy: "This candidate is sitting another exam. One sitting at a time: start this one after that one ends.",
  joined: "A candidate has already joined with the earlier code, so no new code can be made.",
}
const POLICY: Record<string, string> = {
  not_examiner: "This account is not an examiner. Only an administrator of the server can make an account an examiner.",
  own_exam: "This is your own exam. An examiner cannot join it as the candidate.",
  wrong_role: "This account is not allowed to do that in this exam.",
  token_missing: "This page is not connected to the sitting. Connect again.",
  token_invalid: "This page's connection to the sitting is not valid. Connect again.",
  token_expired: "This page's connection to the sitting ran out. Connect again.",
  token_revoked: "Another page took over this sitting, so this page can no longer send words. Your words below are kept on this page until you decide.",
  token_wrong_session: "This page's connection belongs to another exam. Connect again.",
  token_stale_policy: "The rules of the sitting changed. This page connects again.",
  no_signing_key: "This server cannot sign exam records yet, so it cannot start or hand in an exam. The administrator has to set a signing key.",
}
const UNAVAILABLE: Record<string, string> = {
  not_configured: "Exams are not set up on this server.",
  no_database: "Exams need the database, which is not set up here.",
  no_exam_role: "Exams are off on this server: the database login for exams is not set.",
  no_signing_key: "Exams are off on this server: it has no signing key.",
  disabled: "Exams are switched off on this server.",
}
export const examsOffWords = (reason: string | null | undefined): string =>
  reason && Object.hasOwn(UNAVAILABLE, reason) ? UNAVAILABLE[reason] : "Exams are not available on this server right now. Nothing here can be used until an administrator turns them on."

export const STATE_WORDS: Record<ExamState, string> = {
  draft: "Being written",
  questions_approved: "Ready to start",
  live: "Under way",
  paused: "Paused",
  time_up: "Time is up",
  submitted: "Handed in",
  signed_off: "Signed off",
  closed: "Closed without a submission",
}

/** One error of an exams call in plain words. `what` says what was being done, for the cases where that helps. */
export function examWords(error: unknown, what = "do this"): string {
  if (!(error instanceof ExamError)) return "Something went wrong. Nothing was changed."
  switch (error.kind) {
    case "network": return "The SCRIBE server could not be reached. Check your connection. Nothing you typed is lost."
    case "timeout": return "The SCRIBE server took too long to answer. It may or may not have received it, so the same thing is sent again, never something new."
    case "aborted": return "That was cancelled."
    case "unauthenticated": return "Your sign-in has ended. Sign in again in this tab. Words on this page stay here until then."
    case "protocol": return "The server's answer was not understood. Nothing was assumed."
  }
  const { status, code, reason } = error
  if (code === "exam_in_progress") return "This account is sitting an exam, so everything but settings is closed until it is handed in or closed."
  if (code === "policy_forbidden") return (reason && POLICY[reason]) || "That is not allowed for this account."
  if (code === "exam_refused") return (reason && REFUSED[reason]) || `The exam cannot ${what} now.`
  if (code === "connected_elsewhere") return "This exam is already connected somewhere else: another device, or this page before it was reloaded."
  if (code === "stale_notice") return "The notice changed. Read the new one, then say you understand."
  if (code === "session_closed") {
    const s = error.state
    const why = s === "closed" ? "The sitting was closed, and nothing was submitted." : s === "signed_off" ? "The exam was signed off." : s === "submitted" ? "The exam was handed in." : s === "paused" ? "The exam is paused." : "The sitting is not open for words."
    return `${why}${error.wordsKept === true ? " The words you sent were kept in the record, outside the answer." : error.wordsKept === false ? " These words were not kept by the server. They stay on this page." : ""}`
  }
  if (code === "payload_too_large") return `This answer is full: it holds at most 1000 entries and 200,000 characters.${error.wordsKept === true ? " These words were kept in the record, outside the answer." : ""}`
  if (code === "busy") return "The server was busy at that moment. Nothing was lost; it is sent again."
  if (code === "exams_unavailable" || status === 503) return examsOffWords(reason)
  if (code === "idempotency_key_reused") return "That was already used for something different. Try again."
  if (status === 404) return "That exam cannot be found. Check the code, or ask the examiner for another."
  if (status === 429) return `Too many requests in a short time. Wait ${waitWords(error.retryAfter ?? undefined)}, then try again. Nothing was changed.`
  if (status === 422 || status === 400) return error.fields.length ? `Not accepted: ${error.fields.map((f) => (f.field ? `${f.field}: ${f.message}` : f.message)).join("; ")}.` : "Some of what you entered is not accepted."
  if (status !== null && status >= 500) return "Something went wrong on the server. Nothing was assumed."
  return `The server did not allow it (${status ?? "no answer"}).`
}

// ---------------------------------------------------------------- time
const two = (n: number) => String(n).padStart(2, "0")
/** 1:05:09 or 4:03, from milliseconds, rounded up to the second: the display never says "0:00" while time is left. */
export function clockText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  return h > 0 ? `${h}:${two(m)}:${two(total % 60)}` : `${m}:${two(total % 60)}`
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`
/** In words, for a screen reader: "1 hour 5 minutes", "4 minutes 3 seconds", "30 seconds". */
export function spokenTime(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${plural(h, "hour")}${m ? ` ${plural(m, "minute")}` : ""}`
  if (m >= 10) return plural(m, "minute")
  if (m > 0) return `${plural(m, "minute")}${s ? ` ${plural(s, "second")}` : ""}`
  return plural(s, "second")
}

export type AnnounceMode = "off" | "key" | "five"
export const ANNOUNCE_WORDS: Record<AnnounceMode, string> = { off: "Off: only when I ask", key: "At key moments", five: "Every 5 minutes, and at key moments" }
const KEY_MARKS = [60, 30, 15, 10, 5, 2, 1].map((m) => m * 60_000).concat([30_000])

/** What to say, if anything, as the remaining time went from `before` to `now` (ms). Said once per mark, never twice, never when nothing is crossed. */
export function timeAnnouncement(before: number, now: number, mode: AnnounceMode): string | null {
  if (mode === "off" || now >= before || now <= 0) return null
  let hit: number | null = null
  for (const m of KEY_MARKS) if (before > m && now <= m) hit = m
  if (hit === null && mode === "five") {
    const step = 300_000
    const a = Math.floor(before / step)
    const b = Math.floor(now / step)
    if (b < a && now > 0) hit = (b + 1) * step
  }
  return hit === null ? null : `${spokenTime(hit)} left.`
}

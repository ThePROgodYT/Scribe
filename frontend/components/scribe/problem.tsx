"use client"

import { useEffect, useState } from "react"
import { ApiError, waitWords } from "@/lib/api/errors"
import { errorWords } from "@/lib/documents/messages"
import { ExamInProgressNotice } from "./exam-in-progress"

/**
 * Seconds left of a wait, counted down once a second. Starts from `seconds` when `key` changes. It never does anything when it reaches zero: the person
 * decides whether to try again (no automatic retries anywhere in this client).
 */
export function useWait(seconds: number | undefined, key: unknown): number {
  const [left, setLeft] = useState(seconds ?? 0)
  useEffect(() => {
    let remaining = seconds ?? 0
    setLeft(remaining)
    if (remaining <= 0) return
    const timer = window.setInterval(() => {
      remaining -= 1
      setLeft(Math.max(remaining, 0))
      if (remaining <= 0) window.clearInterval(timer)
    }, 1000)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return left
}

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"

/**
 * What went wrong, in words, in an alert. For a 429 the wait is in words (and counted down for the eye), the person's action is kept by the caller, and the
 * "Try again" button stays off until the wait is over. Nothing here retries by itself; the wait is announced when it ends, not every second.
 */
export function Problem({ error, onRetry, retryLabel = "Try again", children, className = "" }: { error: ApiError | null; onRetry?: () => void; retryLabel?: string; children?: React.ReactNode; className?: string }) {
  const limited = error?.kind === "rate_limited"
  const left = useWait(limited ? error.retryAfter : undefined, error)
  if (!error) return null
  if (error.kind === "exam_in_progress") return <ExamInProgressNotice className={className} />
  const waiting = limited && left > 0
  return (
    <div data-problem={error.kind} className={`rounded-lg border border-[#e3b4b4] bg-[#fbf1f1] p-3 text-xs leading-5 dark:bg-[#3a2323] ${className}`}>
      <p role="alert">{errorWords(error)}</p>
      {children}
      {limited && error.retryAfter !== undefined && <p aria-hidden="true" data-countdown className="mt-1 text-muted-foreground">{waiting ? `You can try again in ${waitWords(left)}.` : "You can try again now."}</p>}
      <span role="status" className="sr-only">{limited && !waiting && error.retryAfter !== undefined ? "You can try again now." : ""}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} disabled={waiting} aria-disabled={waiting || undefined} className={`${BTN} mt-2`}>{waiting ? `${retryLabel} (in ${waitWords(left)})` : retryLabel}</button>
      )}
    </div>
  )
}

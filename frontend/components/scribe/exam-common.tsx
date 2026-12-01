"use client"

import { useEffect, useMemo, useState } from "react"
import { appConfig } from "@/lib/auth/config"
import { createExamsApi, type ExamsApi } from "@/lib/api/exams"
import { useSession } from "@/components/scribe/session-provider"
import { examWords } from "@/lib/exam/words"
import type { Anchor } from "@/lib/exam/sitting"

export const BTN = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
export const BTN_MAIN = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg bg-[#4458d6] px-4 text-xs font-medium text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
export const BTN_DANGER = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg bg-[#b84e4e] px-4 text-xs font-medium text-white hover:bg-[#a23d3d] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
export const INPUT = "min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2"
export const PANEL = "rounded-2xl border border-border bg-card p-4 sm:p-5"

/** The exams client for the signed-in person. The bearer token comes from the sign-in method that holds a session; nothing here keeps it. */
export function useExamsApi(): ExamsApi {
  const { providers, api } = useSession()
  return useMemo(
    () =>
      createExamsApi({
        baseUrl: appConfig.apiUrl ?? undefined,
        getToken: async () => {
          for (const p of providers) {
            const t = await p.getAccessToken()
            if (t) return t
          }
          return null
        },
        // a 401: let the shared session handling look (it ends the session only if the token it holds is the one that was refused)
        onUnauthenticated: () => { void api.getMe().catch(() => undefined) },
      }),
    [providers, api],
  )
}

/** A refusal in words, in an alert, with an optional retry. */
export function Trouble({ error, text, onRetry, retryLabel = "Try again" }: { error?: unknown; text?: string | null; onRetry?: () => void; retryLabel?: string }) {
  const words = text ?? (error ? examWords(error) : null)
  if (!words) return null
  return (
    <div data-exam-problem className="rounded-lg border border-[#e3b4b4] bg-[#fbf1f1] p-3 text-xs leading-5 dark:bg-[#3a2323]">
      <p role="alert">{words}</p>
      {onRetry && <button type="button" onClick={onRetry} className={`${BTN} mt-2`}>{retryLabel}</button>}
    </div>
  )
}

/**
 * The time left, counted down for the eye from the server's last reading with the browser's monotonic clock (never the device's date). When it reaches zero it
 * only says that it is waiting for the server, and asks the server again; nothing is decided here.
 */
export function useRemaining(anchor: Anchor | null, now: () => number = () => performance.now()): number | null {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!anchor?.running) return
    const t = window.setInterval(() => { tick((n) => n + 1) }, 1000)
    return () => window.clearInterval(t)
  }, [anchor])
  if (!anchor) return null
  const left = anchor.running ? Math.max(0, anchor.remainingMs - (now() - anchor.at)) : anchor.remainingMs
  return left
}

export function Field({ label, hint, id, children }: { label: string; hint?: string; id: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs font-medium">{label}</label>
      {children}
      {hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

/** Plain text of a time the server gave, for the eye only: shown as the server wrote it (no decisions are made from it). */
export function whenText(v: string | null | undefined): string {
  if (!v) return "not yet"
  const t = Date.parse(v)
  return Number.isFinite(t) ? new Date(t).toLocaleString() : v
}

/** A file made in memory and handed to the browser to save. Nothing is shown and nothing is kept. */
export function saveFile(name: string, content: unknown): void {
  const blob = new Blob([JSON.stringify(content, null, 2)], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.rel = "noopener"
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

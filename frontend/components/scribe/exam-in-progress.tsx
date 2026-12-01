"use client"

import Link from "next/link"

/** True for the shared client's error (or an ExamError) that says 403 exam_in_progress: this account is sitting an exam. */
export function isExamInProgress(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false
  const e = error as { kind?: unknown; code?: unknown }
  return e.kind === "exam_in_progress" || e.code === "exam_in_progress"
}

export const EXAM_IN_PROGRESS_WORDS =
  "This account is sitting an exam, so this page is closed until the exam is handed in or the examiner closes it (at most 24 hours after the start). Your settings stay open. Nothing here was lost or changed."

/**
 * What every other page shows when it is refused with 403 exam_in_progress: why, and a link to the sitting. /app/exam asks the server first on every load
 * and goes straight to the sitting, so the link needs no id.
 */
export function ExamInProgressNotice({ className = "" }: { className?: string }) {
  return (
    <div role="alert" data-exam-in-progress className={`rounded-xl border border-[#e3c9a0] bg-[#fbf5e9] p-4 text-sm leading-6 dark:bg-[#3a3123] ${className}`}>
      <p className="font-medium">You are sitting an exam.</p>
      <p className="mt-1">{EXAM_IN_PROGRESS_WORDS}</p>
      <Link href="/app/exam" className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-[#4458d6] px-4 text-xs font-medium text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2">Go to your sitting</Link>
    </div>
  )
}

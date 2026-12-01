"use client"

import { BadgeCheck, CircleCheck, CircleDashed, CircleX, TriangleAlert } from "lucide-react"
import type { Where } from "@/lib/api/compiler"
import type { ApiObject } from "@/lib/api/documents"
import { focusObject } from "@/lib/documents/focus"
import { objectLabel } from "@/lib/documents/objects"
import { checkVerdictWord, checkerWords, stateWord, verdictFor } from "@/lib/compiler/words"

const ICON = { verified: BadgeCheck, consistent: CircleCheck, unchecked: CircleDashed, conflict: TriangleAlert, invalid: CircleX } as const
const TONE = { good: "border-[#9cc9b0] text-[#25663f] dark:text-[#8fd1aa]", neutral: "border-border text-foreground", warn: "border-[#e5d79c] text-[#6d5a1e] dark:text-[#e8d58a]", bad: "border-[#e3b4b4] text-[#8a2f2f] dark:text-[#f0b9b9]" } as const

/** The verdict as a word AND an icon AND a border: never colour alone. "Verified" only when the server says verified (and the maker is not an AI). */
export function VerdictBadge({ object, small = false }: { object: Pick<ApiObject, "validation" | "provenance">; small?: boolean }) {
  const v = verdictFor(object)
  const Icon = ICON[v.verdict as keyof typeof ICON] ?? CircleDashed
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium ${small ? "text-[11px]" : "text-xs"} ${TONE[v.tone]}`}>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{v.word}</span>
    </span>
  )
}

export function CheckVerdict({ verdict }: { verdict: string | undefined }) {
  const Icon = (verdict && ICON[verdict as keyof typeof ICON]) || CircleDashed
  return <span className="inline-flex items-center gap-1 whitespace-nowrap font-medium"><Icon className="size-3 shrink-0" aria-hidden="true" />{checkVerdictWord(verdict)}</span>
}

/** The places a check or a question points at: a button that moves focus to the object (and part), or the quoted text. */
export function WhereLinks({ where: all, objects, self }: { where: Where[]; objects: ApiObject[]; self?: string }) {
  const byId = new Map(objects.map((o) => [o.id, o]))
  const where = all.filter((w) => !(self !== undefined && w.object_id === self && w.part === undefined)) // a check on an object always names the object itself: that is not a place to go to
  if (where.length === 0) return null
  return (
    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs"><span>Look at:</span>
      {where.map((w, k) => {
        if (w.object_id === undefined) return <span key={k} className="rounded-md border border-border px-1.5 py-0.5 break-words">“{w.text}”</span>
        const target = byId.get(w.object_id)
        if (!target) return <span key={k} className="rounded-md border border-border px-1.5 py-0.5">an object that is no longer there</span>
        return <button key={k} type="button" onClick={() => focusObject(w.object_id!, w.part)} className="inline-flex min-h-11 items-center rounded-md border border-border px-2 text-xs text-foreground underline hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2">{objectLabel(target)}{w.part ? `, part “${w.part}”` : ""}</button>
      })}
    </p>
  )
}

/** The verdict, what it means, and every check in words with links to the places a check points at. */
export function ObjectChecks({ object, objects }: { object: ApiObject; objects: ApiObject[] }) {
  const v = verdictFor(object)
  const checks = object.validation.checks.slice(0, 20)
  return (
    <div>
      <p className="flex flex-wrap items-center gap-2"><VerdictBadge object={object} /><span className="text-foreground">{stateWord(object.validation.state)}</span></p>
      <p className="mt-1">{v.short}{v.downgraded ? " (The server marked this Verified, but an AI wrote it, so it is shown as not checked.)" : ""}</p>
      {checks.length === 0 ? <p className="mt-1">No check has been run on this object.</p> : (
        <ul className="mt-2 flex flex-col gap-2" aria-label="What was checked">
          {checks.map((c, i) => (
            <li key={i} className="rounded-lg border border-border/70 p-2">
              <p className="break-words"><span className="font-medium text-foreground">{checkerWords(c.checker)}</span>: <CheckVerdict verdict={c.verdict} /></p>
              {c.detail && <p className="mt-0.5 break-words">{c.detail.slice(0, 600)}</p>}
              {c.question && <p className="mt-0.5 break-words font-medium text-foreground">Question: {c.question.slice(0, 400)}</p>}
              {c.where && c.where.length > 0 && <WhereLinks where={c.where} objects={objects} self={object.id} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

"use client"

import { validationChecks } from "@/lib/demo/model"
import { useCompiled, useDemo } from "@/components/demo/demo-provider"
import { Note, StatusBadge } from "@/components/demo/demo-primitives"

/** Every line says what ran. A check that did not run never says it passed; predefined items say "Demonstration data". */
export function DemoValidationPanel({ onTarget }: { onTarget?: (target: string) => void }) {
  const x = useCompiled()
  const { readOnly } = useDemo()
  if (!x) return null
  const checks = validationChecks(x.c, x.doc)
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2 @7xl:grid @7xl:grid-cols-2" aria-label="Validation results">
        {checks.map((k) => (
          <li key={k.id} className="rounded-xl border border-border bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[14px] font-semibold">{k.title}</span>
              <StatusBadge status={k.status} />
            </div>
            <p className="mt-1.5 text-[13px] leading-5 text-foreground/90">{k.detail}</p>
            <p className="mt-1 text-[12px] text-muted-foreground">{k.ran ? "This check ran just now, in this page." : k.status === "demo" ? "Predefined. Not computed from your text." : "This check did not run."}</p>
            {onTarget && k.target && (k.target === "graph" || k.target === "eq") && !readOnly && (
              <button type="button" onClick={() => onTarget(k.target!)} className="demo-optional mt-1 min-h-11 text-[13px] font-medium text-[#3a4ec4] underline underline-offset-2 dark:text-[#b9c1ff]">Show it</button>
            )}
          </li>
        ))}
      </ul>
      <div className="demo-optional"><Note>Statuses are shown in words and an icon, never by colour alone.</Note></div>
    </div>
  )
}

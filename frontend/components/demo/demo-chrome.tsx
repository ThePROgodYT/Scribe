"use client"

import { useEffect, useState, type ReactNode } from "react"
import { STEPS } from "@/lib/demo/steps"
import { SPOT_IDS } from "@/lib/demo/actions"
import { useDemo } from "@/components/demo/demo-provider"
import { StepIntro, StepInput } from "@/components/demo/steps-intro-input"
import { DemoKnowledgeCompiler } from "@/components/demo/demo-knowledge-compiler"
import { DemoRepresentations } from "@/components/demo/demo-representations"
import { DemoConsistency } from "@/components/demo/demo-consistency"
import { DemoSemanticLock } from "@/components/demo/demo-semantic-lock"
import { DemoAmbiguityDialog } from "@/components/demo/demo-ambiguity-dialog"
import { DemoObjectEditor } from "@/components/demo/demo-object-editor"
import { DemoMultilingual } from "@/components/demo/demo-multilingual"
import { DemoEyesFreeWorkspace } from "@/components/demo/demo-eyes-free-workspace"
import { DemoKnowledgeGraph } from "@/components/demo/demo-knowledge-graph"
import { DemoWorkspace } from "@/components/demo/demo-workspace"

const STEP_COMPONENTS = [StepIntro, StepInput, DemoKnowledgeCompiler, DemoRepresentations, DemoConsistency, DemoSemanticLock, DemoAmbiguityDialog, DemoObjectEditor, DemoMultilingual, DemoEyesFreeWorkspace, DemoKnowledgeGraph, DemoWorkspace]

/** The step the state is on. The interactive page and the presentation both render this. */
export function CurrentStep() {
  const { state } = useDemo()
  const C = STEP_COMPONENTS[state.step] ?? StepIntro
  return <C />
}

/** The row of twelve steps. With onJump the numbers are buttons; without it they are a read-only indicator. */
export function DemoProgress({ current, onJump, size = "md" }: { current: number; onJump?: (step: number) => void; size?: "sm" | "md" }) {
  return (
    <nav aria-label="Demo steps">
      <ol className="flex flex-wrap gap-1.5">
        {STEPS.map((s, i) => {
          const base = size === "sm" ? "size-7 text-[12px]" : "size-11 text-[14px]"
          const cls = `${base} grid place-items-center rounded-full border font-semibold ${i === current ? "border-[#4458d6] bg-[#4458d6] text-white" : i < current ? "border-[#4458d6] bg-accent text-accent-foreground" : "border-border bg-card text-foreground/80"}`
          return (
            <li key={s.id}>
              {onJump
                ? <button type="button" aria-current={i === current ? "step" : undefined} aria-label={`Step ${i + 1}: ${s.title}`} title={s.title} onClick={() => onJump(i)} className={`${cls} hover:bg-muted`}>{i + 1}</button>
                : <span aria-current={i === current ? "step" : undefined} aria-label={`Step ${i + 1}: ${s.title}${i === current ? ", current" : ""}`} className={cls}>{i + 1}</span>}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/** The caption bar: the narration as subtitles. */
export function DemoNarration({ text, label }: { text: string; label: string }) {
  return (
    <div role="region" aria-label="Captions" className="flex min-h-full flex-col justify-center">
      <p className="scribe-kicker !text-[12px]">{label}</p>
      <p aria-live="polite" className="mt-0.5 text-[19px] font-medium leading-[1.35] tracking-[-.01em]">{text}</p>
    </div>
  )
}

/** Light or dark follows the system, or ?theme=. It sets a class on its own wrapper and stores nothing. */
export function DemoRoot({ children, theme, spot, capture = false, className = "" }: { children: ReactNode; theme?: "light" | "dark" | "system"; spot?: string | null; capture?: boolean; className?: string }) {
  const [dark, setDark] = useState(false)
  useEffect(() => {
    if (theme === "dark") { setDark(true); return }
    if (theme === "light") { setDark(false); return }
    const mq = window.matchMedia("(prefers-color-scheme: dark)")
    const on = () => setDark(mq.matches)
    on()
    mq.addEventListener?.("change", on)
    return () => mq.removeEventListener?.("change", on)
  }, [theme])
  const safeSpot = spot && (SPOT_IDS as readonly string[]).includes(spot) ? spot : null
  return (
    <div className={`${dark ? "dark" : ""} ${capture ? "demo-capture" : ""} demo-root bg-background text-foreground ${className}`} data-demo-root="">
      {safeSpot && <style>{`[data-spot-id="${safeSpot}"]{outline:4px solid #f59e0b !important;outline-offset:3px;border-radius:12px}`}</style>}
      {children}
    </div>
  )
}

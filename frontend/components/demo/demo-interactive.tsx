"use client"

import Link from "next/link"
import { useEffect, useRef } from "react"
import { ArrowLeft, ArrowRight, LogOut, MonitorPlay, MousePointerClick, RotateCcw } from "lucide-react"
import { Brand } from "@/components/scribe/primitives"
import { STEPS } from "@/lib/demo/steps"
import { STEP_COUNT } from "@/lib/demo/types"
import { keyFor } from "@/lib/demo/storage"
import { DemoProvider, useDemo } from "@/components/demo/demo-provider"
import { CurrentStep, DemoProgress, DemoRoot } from "@/components/demo/demo-chrome"
import { Btn } from "@/components/demo/demo-primitives"

const TRUTH: [string, string][] = [
  ["Real", "The maths core: the parser, the ambiguity test, LaTeX and speech, the unit and equivalence checkers, edits and undo. It is the same tested code the SCRIBE web app uses."],
  ["Rule-based", "Reading your paragraph. A small, fixed set of rules for Newton's second law. There is no AI. Sentences it cannot read are kept and marked unread."],
  ["Simulated or predefined", "Voice input (a labelled simulation), the Tamil sample, the seeded knowledge records and the planted graph error. Each is labelled where it appears."],
]

function Chooser() {
  const { act } = useDemo()
  return (
    <main id="demo-main" className="mx-auto flex w-full max-w-[1000px] flex-col gap-8 px-4 py-10 @3xl:px-8 @3xl:py-16">
      <header>
        <span className="[&_a]:min-h-11"><Brand /></span>
        <h1 className="mt-8 text-[32px] font-semibold leading-tight tracking-[-.045em] @3xl:text-[46px]">Try SCRIBE on one explanation.</h1>
        <p className="mt-3 max-w-[60ch] text-[16px] leading-7 text-muted-foreground">Newton&apos;s second law, from a paragraph to an equation, a graph, a diagram and checks. No account, no network, and it works with the backend stopped.</p>
      </header>
      <div className="grid gap-4 @3xl:grid-cols-2">
        <section className="scribe-panel flex flex-col gap-3 p-5" aria-labelledby="choose-interactive">
          <MousePointerClick className="size-6 text-[#4458d6] dark:text-[#aab4ff]" aria-hidden="true" />
          <h2 id="choose-interactive" className="text-[20px] font-semibold">Interactive Demo</h2>
          <p className="text-[14px] leading-6 text-muted-foreground">Twelve steps you control. Type, compile, edit, undo, break things. Next, Previous or jump to any step in any order.</p>
          <Btn variant="primary" className="mt-auto w-fit" onClick={act.start}>Start the interactive demo <ArrowRight className="size-4" aria-hidden="true" /></Btn>
        </section>
        <section className="scribe-panel flex flex-col gap-3 p-5" aria-labelledby="choose-present">
          <MonitorPlay className="size-6 text-[#4458d6] dark:text-[#aab4ff]" aria-hidden="true" />
          <h2 id="choose-present" className="text-[20px] font-semibold">Presentation Mode</h2>
          <p className="text-[14px] leading-6 text-muted-foreground">The same twelve steps, played in 2 minutes 30 seconds on a fixed 16:9 stage, with captions. It operates the real controls. You can pause, seek and change speed.</p>
          <Link href="/demo/presentation" className="mt-auto inline-flex min-h-11 w-fit items-center gap-2 rounded-xl border border-border bg-card px-4 text-[14px] font-medium hover:bg-muted">Open Presentation Mode <ArrowRight className="size-4" aria-hidden="true" /></Link>
        </section>
      </div>
      <section aria-labelledby="truth-h" className="grid gap-3">
        <h2 id="truth-h" className="text-[16px] font-semibold">What is real in this demo</h2>
        <dl className="grid gap-3 @3xl:grid-cols-3">
          {TRUTH.map(([k, v]) => <div key={k} className="rounded-xl border border-border bg-card p-4"><dt className="text-[14px] font-semibold">{k}</dt><dd className="mt-1 text-[13px] leading-5 text-muted-foreground">{v}</dd></div>)}
        </dl>
      </section>
      <p><Link href="/" className="inline-flex min-h-11 items-center gap-2 text-[14px] font-medium underline underline-offset-4"><LogOut className="size-4" aria-hidden="true" />Exit the demo</Link></p>
    </main>
  )
}

function Body() {
  const { state, act } = useDemo()
  const first = useRef(true)
  // move focus to the new step's heading when the step changes (not on first load)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    document.getElementById("demo-step-heading")?.focus()
  }, [state.step])
  if (!state.started) return <Chooser />
  const go = (n: number) => act.goStep(n)
  const restart = () => { act.reset(); act.start() }
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[1280px] flex-col px-4 @3xl:px-8">
      <a href="#demo-main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2">Skip to the step</a>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-3">
        <div className="flex items-center gap-4"><span className="[&_a]:min-h-11"><Brand /></span><span className="rounded-full border border-border bg-muted px-3 py-1 text-[12px] font-medium">Interactive demo · no account</span></div>
        <div className="flex flex-wrap gap-2">
          <Btn onClick={restart}><RotateCcw className="size-4" aria-hidden="true" />Restart demo</Btn>
          <Link href="/demo/presentation" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-[14px] font-medium hover:bg-muted"><MonitorPlay className="size-4" aria-hidden="true" />Presentation</Link>
          <Link href="/" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-[14px] font-medium hover:bg-muted"><LogOut className="size-4" aria-hidden="true" />Exit demo</Link>
        </div>
      </header>
      <div className="py-3"><DemoProgress current={state.step} onJump={go} /></div>
      <main id="demo-main" className="flex-1 pb-6 pt-2"><CurrentStep /></main>
      <footer className="sticky bottom-0 z-10 flex items-center justify-between gap-3 border-t border-border bg-background/95 py-3 backdrop-blur">
        <Btn disabled={state.step === 0} onClick={() => go(state.step - 1)}><ArrowLeft className="size-4" aria-hidden="true" />Previous</Btn>
        <p className="text-center text-[13px] text-muted-foreground" aria-live="polite"><span className="font-semibold text-foreground">Step {state.step + 1} of {STEP_COUNT}</span><span className="hidden @xl:inline"> · {STEPS[state.step].title}</span></p>
        <Btn variant="primary" disabled={state.step === STEP_COUNT - 1} onClick={() => go(state.step + 1)}>Next<ArrowRight className="size-4" aria-hidden="true" /></Btn>
      </footer>
    </div>
  )
}

export function DemoInteractive() {
  return (
    <DemoProvider storageKey={keyFor("interactive")}>
      <DemoRootWithSpot />
    </DemoProvider>
  )
}
function DemoRootWithSpot() {
  return <DemoRoot className="@container min-h-screen"><Body /></DemoRoot>
}

"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { Captions, CaptionsOff, Pause, Play, RotateCcw, SkipBack, SkipForward, X } from "lucide-react"
import { Brand } from "@/components/scribe/primitives"
import { PresentationClock, SPEEDS } from "@/lib/demo/clock"
import { STEPS } from "@/lib/demo/steps"
import { TIMELINE_STEPS, TOTAL_MS, advance, stateAt, stepAt } from "@/lib/demo/timeline"
import { keyFor } from "@/lib/demo/storage"
import type { DemoState } from "@/lib/demo/types"
import { DemoProvider } from "@/components/demo/demo-provider"
import { CurrentStep, DemoNarration, DemoProgress, DemoRoot } from "@/components/demo/demo-chrome"

export const STAGE_W = 1600
export const STAGE_H = 900 // 16:9. At a 1920 x 1080 viewport the scale is exactly 1.2, so this is the 1920 x 1080 reference stage.
const CAPTION_H = 92
const HEADER_H = 56

/** Per-step content zoom on the stage, chosen so each step fills the space between header and caption without overflow (measured every 250 ms of the step). */
export const STEP_ZOOM: number[] = [1.5, 1.3, 1, 1.1, 1.15, 1, 1.05, 1.15, 1, 1, 1.05, 1.05]
export interface PresentationParams { zoom?: number; chrome: boolean; capture: boolean; autoplay: boolean; captions: boolean; speed: number; theme: "light" | "dark" | "system"; t: number }
export function parseParams(search: string): PresentationParams {
  const q = new URLSearchParams(search)
  const capture = q.get("capture") === "1"
  const chromeParam = q.get("chrome")
  const speed = Number(q.get("speed") ?? 1)
  const th = q.get("theme")
  return {
    capture,
    chrome: chromeParam === "0" ? false : chromeParam === "1" ? true : !capture,
    autoplay: !capture && q.get("autoplay") === "1",
    captions: q.get("captions") !== "0",
    speed: (SPEEDS as readonly number[]).includes(speed) ? speed : 1,
    theme: th === "dark" ? "dark" : th === "system" ? "system" : "light",
    zoom: q.get("zoom") ? Number(q.get("zoom")) || undefined : undefined,
    t: Math.max(0, Math.min(TOTAL_MS, Number(q.get("t") ?? 0) || 0)),
  }
}

/** The timeline state at the clock's time. Moving forward applies only the new actions; any jump or going back recomputes from scratch. Both are pure. */
function useTimelineState(clock: PresentationClock): DemoState {
  const version = useSyncExternalStore(clock.subscribe, clock.getVersion, clock.getVersion)
  const last = useRef<{ t: number; s: DemoState } | null>(null)
  return useMemo(() => {
    void version
    const t = clock.t
    const prev = last.current
    const s = prev && t >= prev.t ? advance(prev.s, prev.t, t) : stateAt(t)
    last.current = { t, s }
    return s
  }, [clock, version])
}

const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`

function useViewport() {
  const [vp, setVp] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener("resize", on)
    return () => window.removeEventListener("resize", on)
  }, [])
  return vp
}

/** Fixed 16:9 stage: always 1600 x 900 inside, scaled to fit the window. Nothing in it depends on the window, so nothing shifts. */
export function DemoPresentationLayout({ reserve, children }: { reserve: number; children: ReactNode }) {
  const vp = useViewport()
  const availH = Math.max(120, vp.h - reserve)
  const k = Math.min(vp.w / STAGE_W, availH / STAGE_H)
  const x = (vp.w - STAGE_W * k) / 2
  const y = (availH - STAGE_H * k) / 2
  return (
    <div className="fixed inset-x-0 top-0 overflow-hidden bg-[#0f1013]" style={{ height: availH }} data-testid="stage-viewport">
      <div data-testid="stage" data-scale={k.toFixed(4)} className="demo-stage @container absolute left-0 top-0 overflow-hidden bg-background text-foreground" style={{ width: STAGE_W, height: STAGE_H, transform: `translate(${x}px, ${y}px) scale(${k})`, transformOrigin: "0 0" }}>
        {children}
      </div>
    </div>
  )
}

const StageContent = memo(function StageContent({ state, captions, narration, caption, stepIndex, zoom }: { state: DemoState; captions: boolean; narration: string; caption: string; stepIndex: number; zoom: number }) {
  return (
    <DemoProvider storageKey="unused" controlledState={state}>
      <div className="flex h-full flex-col">
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border px-8" style={{ height: HEADER_H }}>
          <Brand />
          <p className="text-[14px] font-medium text-muted-foreground">Step {stepIndex + 1} of 12 · {STEPS[stepIndex].title}</p>
          <DemoProgress current={stepIndex} size="sm" />
        </header>
        <div className="demo-stage-body flex min-h-0 flex-1 items-center overflow-hidden px-8 py-3" {...{ inert: true }}>
          <div className="demo-zoom w-full" style={{ zoom }}><CurrentStep /></div>
        </div>
        <div className="shrink-0 border-t border-border bg-card px-8" style={{ height: CAPTION_H }}>
          {captions ? <DemoNarration text={narration} label={caption} /> : <p className="grid h-full place-items-center text-[13px] text-muted-foreground">Captions are off</p>}
        </div>
      </div>
    </DemoProvider>
  )
})

declare global { interface Window { __scribeDemo?: unknown } }

export function DemoPresentation() {
  const [params, setParams] = useState<PresentationParams | null>(null)
  useEffect(() => setParams(parseParams(window.location.search)), [])
  if (!params) return <div className="fixed inset-0 bg-[#0f1013]" />
  return <Inner params={params} />
}

function Inner({ params }: { params: PresentationParams }) {
  const router = useRouter()
  const clock = useMemo(() => {
    const c = new PresentationClock()
    c.speed = params.speed
    let t = params.t
    if (!params.capture && t === 0) {
      try {
        const saved = JSON.parse(window.sessionStorage.getItem(keyFor("presentation")) ?? "null") as { v: number; t: number } | null
        if (saved && saved.v === 1 && typeof saved.t === "number") t = saved.t
      } catch { /* start from the beginning */ }
    }
    c.seek(t)
    if (params.autoplay) c.play()
    return c
  }, [params])
  const [captions, setCaptions] = useState(params.captions)
  const state = useTimelineState(clock)
  const version = useSyncExternalStore(clock.subscribe, clock.getVersion, clock.getVersion)
  const stepIndex = stepAt(clock.t)
  const row = TIMELINE_STEPS[stepIndex]

  // normal playback: wall time enters ONLY here. In capture mode this loop never runs.
  useEffect(() => {
    if (params.capture) return
    let raf = 0
    let last = performance.now()
    const loop = (now: number) => { clock.tick(Math.min(100, now - last)); last = now; raf = requestAnimationFrame(loop) }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [clock, params.capture])

  // refresh survival for the presentation: its own sessionStorage key, nothing else
  useEffect(() => {
    if (params.capture) return
    const save = () => { try { window.sessionStorage.setItem(keyFor("presentation"), JSON.stringify({ v: 1, t: Math.round(clock.t) })) } catch { /* in memory only */ } }
    const id = window.setInterval(save, 1000)
    window.addEventListener("pagehide", save)
    return () => { window.clearInterval(id); window.removeEventListener("pagehide", save); save() }
  }, [clock, params.capture])

  // keyboard
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName) && e.key !== "Escape") return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const k = e.key
      if (k === "ArrowRight") clock.next()
      else if (k === "ArrowLeft") clock.previous()
      else if (k === " ") clock.toggle()
      else if (k === "r" || k === "R") clock.restart()
      else if (k === "Home") clock.jump(0)
      else if (k === "End") clock.jump(11)
      else if (k === "Escape") router.push("/demo")
      else return
      e.preventDefault()
    }
    window.addEventListener("keydown", on)
    return () => window.removeEventListener("keydown", on)
  }, [clock, router])

  // capture API: only with ?capture=1. seek(ms) is idempotent and resolves a few frames after the UI has settled.
  const committed = useRef(-1)
  const waiters = useRef<{ v: number; res: () => void }[]>([])
  // resolve two painted frames after the commit; a timer backs this up so a hidden tab (no animation frames) cannot hang the caller
  const settle = (res: () => void) => {
    let done = false
    const fin = () => { if (!done) { done = true; res() } }
    const go = () => { requestAnimationFrame(() => requestAnimationFrame(fin)); window.setTimeout(fin, 160) }
    if (document.fonts?.ready) void Promise.race([document.fonts.ready, new Promise((r) => window.setTimeout(r, 600))]).then(go)
    else go()
  }
  useLayoutEffect(() => {
    committed.current = version
    waiters.current = waiters.current.filter((w) => { if (w.v <= version) { settle(w.res); return false } return true })
  }, [version])
  useEffect(() => {
    if (!params.capture) return
    const ready = new Promise<void>((res) => settle(res))
    const api = {
      ready,
      duration: TOTAL_MS,
      steps: TIMELINE_STEPS.map((s) => ({ step: s.step, id: s.id, title: s.title, start: s.start, duration: s.duration, caption: s.caption, narration: s.narration })),
      seek: (ms: number) => { clock.pause(); clock.seek(ms); const v = clock.version; return new Promise<void>((res) => { if (committed.current >= v) settle(res); else waiters.current.push({ v, res }) }) },
    }
    window.__scribeDemo = api
    return () => { delete window.__scribeDemo }
  }, [params.capture, clock])

  const reserve = params.chrome ? 84 : 0
  return (
    <DemoRoot theme={params.theme} spot={state.spot} capture={params.capture} className="fixed inset-0 overflow-hidden">
      <a href="/demo" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2">Exit the presentation</a>
      <DemoPresentationLayout reserve={reserve}>
        <StageContent state={state} captions={captions} narration={row.narration} caption={row.caption} stepIndex={stepIndex} zoom={params.zoom ?? STEP_ZOOM[stepIndex]} />
      </DemoPresentationLayout>
      {params.chrome && <DemoController clock={clock} captions={captions} onCaptions={setCaptions} />}
    </DemoRoot>
  )
}

export function DemoController({ clock, captions, onCaptions }: { clock: PresentationClock; captions: boolean; onCaptions: (on: boolean) => void }) {
  useSyncExternalStore(clock.subscribe, clock.getVersion, clock.getVersion)
  const step = stepAt(clock.t)
  const btn = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 text-[14px] font-medium text-white hover:bg-white/20 disabled:opacity-50"
  return (
    <div role="toolbar" aria-label="Presentation controls" className="fixed inset-x-0 bottom-0 z-20 flex flex-wrap items-center gap-2 overflow-y-auto bg-[#171a24] px-3 py-2 text-white" style={{ height: 84 }}>
      <button type="button" className={btn} onClick={() => clock.previous()} aria-label="Previous step"><SkipBack className="size-4" aria-hidden="true" /></button>
      <button type="button" className={`${btn} !bg-[#4458d6] hover:!bg-[#384bbf]`} onClick={() => clock.toggle()} aria-label={clock.playing ? "Pause" : clock.t >= TOTAL_MS ? "Play again" : "Play"}>{clock.playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}<span className="hidden sm:inline">{clock.playing ? "Pause" : "Play"}</span></button>
      <button type="button" className={btn} onClick={() => clock.next()} aria-label="Next step"><SkipForward className="size-4" aria-hidden="true" /></button>
      <button type="button" className={btn} onClick={() => clock.restart()} aria-label="Restart"><RotateCcw className="size-4" aria-hidden="true" /></button>
      <label className="flex items-center gap-1.5 text-[13px]">Speed
        <select value={clock.speed} onChange={(e) => clock.setSpeed(Number(e.target.value))} className="min-h-11 rounded-xl border border-white/20 bg-[#262a38] px-2 text-[14px] text-white">{SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}</select>
      </label>
      <label className="flex min-h-11 items-center gap-2 text-[13px]"><input type="checkbox" className="size-5" checked={clock.autoAdvance} onChange={(e) => clock.setAutoAdvance(e.target.checked)} />Autoplay across steps</label>
      <label className="flex items-center gap-1.5 text-[13px]">Step
        <select value={step} onChange={(e) => clock.jump(Number(e.target.value))} className="min-h-11 max-w-[11rem] rounded-xl border border-white/20 bg-[#262a38] px-2 text-[14px] text-white">{STEPS.map((s, i) => <option key={s.id} value={i}>{i + 1}. {s.title}</option>)}</select>
      </label>
      <label className="flex min-w-[10rem] flex-1 items-center gap-2 text-[13px]"><span className="whitespace-nowrap">{fmt(clock.t)} / {fmt(TOTAL_MS)}</span>
        <input type="range" min={0} max={TOTAL_MS} step={100} value={Math.round(clock.t)} onChange={(e) => clock.seek(Number(e.target.value))} aria-label="Timeline position" aria-valuetext={`${fmt(clock.t)} of ${fmt(TOTAL_MS)}, step ${step + 1}`} className="h-11 w-full accent-[#aab4ff]" />
      </label>
      <button type="button" className={btn} aria-pressed={captions} onClick={() => onCaptions(!captions)}>{captions ? <Captions className="size-4" aria-hidden="true" /> : <CaptionsOff className="size-4" aria-hidden="true" />}<span className="hidden md:inline">Captions {captions ? "on" : "off"}</span></button>
      <Link href="/demo" className={btn}><X className="size-4" aria-hidden="true" />Exit</Link>
    </div>
  )
}

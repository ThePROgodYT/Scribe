"use client"

import { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react"
import { bindActions, type Acts } from "@/lib/demo/actions"
import { compileDemo, type DemoCompiled } from "@/lib/demo/model"
import { initialState, reducer } from "@/lib/demo/state"
import { clearDemoState, loadDemoState, saveDemoState } from "@/lib/demo/storage"
import { STAGE_NAMES } from "@/lib/demo/model"
import type { DemoAction, DemoState, Doc } from "@/lib/demo/types"

interface DemoValue {
  state: DemoState
  act: Acts
  dispatch: (a: DemoAction) => void
  /** kept for the controls that can be disabled; the presentation stage is inert instead, so it is false there */
  readOnly: boolean
  /** true while the presentation drives the state (the stage is inert; nothing may make sound) */
  presenting: boolean
  /** the one reset: forgets the demo and its sessionStorage key. */
  reset: () => void
}
const Ctx = createContext<DemoValue | null>(null)

export function useDemo(): DemoValue {
  const v = useContext(Ctx)
  if (!v) throw new Error("useDemo must be used inside DemoProvider")
  return v
}
/** The compiled text and the live document, or null before the first compile. */
export function useCompiled(): { c: DemoCompiled; doc: Doc } | null {
  const { state } = useDemo()
  return useMemo(() => (state.compiled !== null && state.doc ? { c: compileDemo(state.compiled), doc: state.doc } : null), [state.compiled, state.doc])
}

export const prefersReducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

export function DemoProvider({ children, storageKey, controlledState }: { children: ReactNode; storageKey: string; controlledState?: DemoState }) {
  const controlled = controlledState !== undefined
  const [state, dispatch] = useReducer(reducer, undefined, initialState)
  const [ready, setReady] = useState(controlled)
  const first = useRef(true)

  // refresh survival: restore once, after mount, so the server and the first client render agree
  useEffect(() => {
    if (controlled) return
    const saved = loadDemoState(storageKey)
    if (saved) dispatch({ t: "hydrate", state: saved })
    setReady(true)
  }, [controlled, storageKey])
  useEffect(() => {
    if (controlled || !ready) return
    if (first.current) { first.current = false; return }
    saveDemoState(storageKey, state)
  }, [controlled, ready, state, storageKey])

  // The compiler's six stages are all computed at once; this only paces how they are SHOWN (paced for viewing).
  useEffect(() => {
    if (controlled || !ready || state.compiled === null || state.compileShown >= STAGE_NAMES.length) return
    if (prefersReducedMotion()) { dispatch({ t: "compileStage", shown: STAGE_NAMES.length }); return }
    const id = window.setTimeout(() => dispatch({ t: "compileStage", shown: state.compileShown + 1 }), 550)
    return () => window.clearTimeout(id)
  }, [controlled, ready, state.compiled, state.compileShown])

  const value = useMemo<DemoValue>(() => {
    const live = controlled ? controlledState : state
    const noop = () => {}
    const d = controlled ? noop : dispatch
    return {
      state: live,
      dispatch: d,
      act: bindActions(d),
      readOnly: false,
      presenting: controlled,
      reset: () => { if (!controlled) { clearDemoState(storageKey); dispatch({ t: "reset" }) } },
    }
  }, [controlled, controlledState, state, storageKey])

  if (!ready) return <div role="status" className="grid min-h-[40vh] place-items-center text-sm text-muted-foreground">Loading the demo…</div>
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

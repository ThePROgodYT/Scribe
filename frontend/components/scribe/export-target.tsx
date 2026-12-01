"use client"

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react"

/** The document that is open in the page, as the shell's Export button needs to know it: only which one, and how to open its export section. */
export type ExportTarget = { id: string; title: string; open: () => void }
type Value = { target: ExportTarget | null; set: (t: ExportTarget | null) => void }

const Context = createContext<Value>({ target: null, set: () => {} })

export function ExportTargetProvider({ children }: { children: React.ReactNode }) {
  const [target, set] = useState<ExportTarget | null>(null)
  const value = useMemo(() => ({ target, set }), [target])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export const useExportTarget = () => useContext(Context).target

/** A document page says which document is open for as long as it is shown. `open` is read when the button is pressed, so it may change every render. */
export function useRegisterExportTarget(id: string, title: string, open: () => void) {
  const { set } = useContext(Context)
  const latest = useRef(open)
  latest.current = open
  useEffect(() => {
    set({ id, title, open: () => latest.current() })
    return () => set(null)
  }, [set, id, title])
}

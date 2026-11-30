// The ONLY place the demo touches browser storage: sessionStorage, one versioned key per page.
// It never reads or writes localStorage, cookies, or any key of the main app.
import { STORAGE_KEY, type DemoState } from "@/lib/demo/types"
import { restoreState } from "@/lib/demo/state"

export const keyFor = (name: "interactive" | "presentation") => `${STORAGE_KEY}:${name}`

export function loadDemoState(key: string): DemoState | null {
  try {
    const raw = window.sessionStorage.getItem(key)
    return raw ? restoreState(JSON.parse(raw)) : null
  } catch {
    return null
  }
}
export function saveDemoState(key: string, state: DemoState): void {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(state))
  } catch {
    /* private mode or full: the demo still works in memory */
  }
}
export function clearDemoState(key: string): void {
  try {
    window.sessionStorage.removeItem(key)
  } catch {
    /* nothing to clear */
  }
}

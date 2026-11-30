import { afterEach, vi } from "vitest"
import { cleanup } from "@testing-library/react"
import { clearAllDrafts } from "@/lib/draft-store"

afterEach(() => {
  cleanup()
  clearAllDrafts()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  window.sessionStorage.clear()
  window.localStorage.clear()
  document.documentElement.className = ""
  document.documentElement.removeAttribute("data-density")
})

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false,
  })) as typeof window.matchMedia
}

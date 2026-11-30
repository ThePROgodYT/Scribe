import { vi } from "vitest"
import type { AuthProvider, AuthSession } from "@/lib/auth/types"

export const nav = {
  replace: vi.fn(),
  push: vi.fn(),
  pathname: "/app/settings",
  search: "",
}

export function resetNav(pathname = "/app/settings", search = "") {
  nav.replace.mockReset()
  nav.push.mockReset()
  nav.pathname = pathname
  nav.search = search
  window.history.replaceState(null, "", `${pathname}${search}`)
}

/** A sign-in method that holds a session in memory. */
export function fakeProvider(opts: { id?: AuthProvider["id"]; session?: AuthSession | null; token?: string; needsPassword?: boolean; restoreDelay?: Promise<void> } = {}) {
  let current = opts.session ?? null
  const signIn = vi.fn(async () => {
    current = { userId: "u1", email: "ada@example.test", expiresAt: Date.now() + 3_600_000 }
    return current
  })
  const signOut = vi.fn(async () => {
    current = null
  })
  const provider: AuthProvider = {
    id: opts.id ?? "development",
    label: opts.id === "supabase" ? "Email and password" : "Development sign-in",
    needsPassword: opts.needsPassword ?? opts.id === "supabase",
    signIn,
    restore: async () => {
      await opts.restoreDelay
      return current
    },
    getAccessToken: async () => (current ? opts.token ?? "tok-abc" : null),
    signOut,
  }
  return { provider, signIn, signOut }
}

export const futureSession = (): AuthSession => ({ userId: "u1", email: "ada@example.test", expiresAt: Date.now() + 3_600_000 })

export const ME = { id: "u1", email: "ada@example.test", display_name: "Ada", version: 3, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" }
export const PREFS = {
  appearance: "light", density: "comfortable", high_contrast: false, reduced_motion: false, larger_text: false, spoken_feedback: false,
  speech_rate: 1, input_language: "en", output_language: "en", interface_language: "en", semantic_lock: true, knowledge_graph_visible: true,
  version: 5, updated_at: "2026-01-01T00:00:00Z",
}

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": status >= 400 ? "application/problem+json" : "application/json" } })

type Handler = (req: { method: string; path: string; body: Record<string, unknown> | null; auth: string | null }) => Response | Promise<Response>

/** Replaces fetch with a handler keyed on the request; returns the calls it saw. */
export function stubApi(handler: Handler) {
  const calls: { method: string; path: string; body: Record<string, unknown> | null; auth: string | null }[] = []
  const impl = async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(url))
    const req = {
      method: init?.method ?? "GET",
      path: u.pathname,
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null,
      auth: (init?.headers as Record<string, string> | undefined)?.Authorization ?? null,
    }
    calls.push(req)
    return handler(req)
  }
  vi.stubGlobal("fetch", impl)
  return calls
}

import { vi } from "vitest"
import { createStub, type Stub } from "./documents-stub"

export type Seen = { method: string; path: string; search: string; headers: Record<string, string>; body: any }

/** Replaces fetch with the documents stub. `seen` records every call (with its headers and parsed body). */
export function installStub(): { stub: Stub; seen: Seen[]; token: string; userId: string } {
  const stub = createStub()
  const userId = "11111111-1111-4111-8111-000000000001"
  const token = stub.token(userId)
  const seen: Seen[] = []
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input))
    const headers: Record<string, string> = {}
    for (const [k, v] of Object.entries((init?.headers as Record<string, string>) ?? {})) headers[k.toLowerCase()] = v
    const body = init?.body ? String(init.body) : null
    seen.push({ method: init?.method ?? "GET", path: u.pathname, search: u.search, headers, body: body ? JSON.parse(body) : null })
    const signal = init?.signal
    const res = await Promise.race([
      stub.handle({ method: init?.method ?? "GET", url: `${u.pathname}${u.search}`, headers, body }),
      new Promise<never>((_, reject) => signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
    ])
    return new Response(JSON.stringify(res.body), { status: res.status, headers: { "Content-Type": res.status >= 400 ? "application/problem+json" : "application/json" } })
  })
  return { stub, seen, token, userId }
}

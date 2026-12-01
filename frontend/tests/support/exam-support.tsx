import { render } from "@testing-library/react"
import { vi } from "vitest"
import { ExamApp } from "@/components/scribe/exam-app"
import { SessionProvider } from "@/components/scribe/session-provider"
import { ThemeProvider } from "@/components/scribe/theme-provider"
import { createExamsApi, type ExamsApi } from "@/lib/api/exams"
import { parseConfig } from "@/lib/auth/config"
import { forgetSittings, Sitting, type Env } from "@/lib/exam/sitting"
import { fakeProvider } from "../helpers"
import { createExamStub, type ExamStub, type Req } from "./exam-stub"

export type Seen = { method: string; path: string; search: string; url: string; headers: Record<string, string>; body: any }

/** Replaces fetch with the exams stub. Every call is recorded with its URL, headers and body. A "dropped" call is a network failure. */
export function installExam(opts: { codes?: () => string } = {}) {
  const stub = createExamStub(opts)
  const seen: Seen[] = []
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input))
    const headers: Record<string, string> = {}
    for (const [k, v] of Object.entries((init?.headers as Record<string, string>) ?? {})) headers[k.toLowerCase()] = v
    const body = init?.body ? String(init.body) : null
    seen.push({ method: init?.method ?? "GET", path: u.pathname, search: u.search, url: String(input), headers, body: body ? JSON.parse(body) : null })
    const req: Req = { method: init?.method ?? "GET", url: `${u.pathname}${u.search}`, headers, body }
    const res = await Promise.race([
      stub.handle(req),
      new Promise<never>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
    ])
    if (res.drop) throw new TypeError("network")
    return new Response(JSON.stringify(res.body), { status: res.status, headers: { "Content-Type": res.status >= 400 ? "application/problem+json" : "application/json", ...res.headers } })
  }
  vi.stubGlobal("fetch", impl)
  return { stub, seen, fetch: impl as typeof fetch }
}

export type Person = { id: string; token: string; email: string }
export const person = (stub: ExamStub, name: string): Person => {
  const email = `${name}@example.test`
  const id = stub.userId(email)
  return { id, email, token: stub.token(id, email) }
}
export const apiFor = (fetchImpl: typeof fetch, p: Person, onUnauthenticated?: () => void): ExamsApi => createExamsApi({ baseUrl: "http://stub.test", getToken: () => p.token, fetchImpl, onUnauthenticated })

/** A set of timers that only move when the test says so, and a clock that is not the device's. */
export function manualEnv(): { env: Env; run: (ms: number) => Promise<void>; setOnline: (v: boolean) => void; clock: { now: number }; fire: (type: string) => void; pending: () => number } {
  const timers: { at: number; f: () => void; id: number }[] = []
  const clock = { now: 0 }
  let online = true
  let n = 0
  const listeners: Record<string, (() => void)[]> = {}
  const target = { addEventListener: (t: string, f: () => void) => { (listeners[t] ??= []).push(f) }, removeEventListener: (t: string, f: () => void) => { listeners[t] = (listeners[t] ?? []).filter((x) => x !== f) } }
  const env: Env = {
    now: () => clock.now,
    setTimeout: (f, ms) => { const id = ++n; timers.push({ at: clock.now + ms, f, id }); return id },
    clearTimeout: (h) => { const i = timers.findIndex((t) => t.id === h); if (i >= 0) timers.splice(i, 1) },
    online: () => online,
    win: target as unknown as Env["win"],
    doc: { ...target, visibilityState: "visible" } as unknown as Env["doc"],
  }
  const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve() }
  return {
    env, clock,
    run: async (ms: number) => {
      const end = clock.now + ms
      await settle()
      for (;;) {
        const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0]
        if (!next) break
        timers.splice(timers.indexOf(next), 1)
        clock.now = Math.max(clock.now, next.at)
        next.f()
        await settle()
      }
      clock.now = end
      await settle()
    },
    setOnline: (v) => { online = v },
    fire: (type) => { (listeners[type] ?? []).slice().forEach((f) => f()) },
    pending: () => timers.length,
  }
}

/** An exam as far as joined, ready and started, made through the API as the stub's accounts. */
export async function started(fetchImpl: typeof fetch, stub: ExamStub, o: { mode?: "scribe" | "assessment"; questions?: number; start?: boolean; minutes?: number } = {}) {
  const examiner = person(stub, "examiner")
  const cand = person(stub, "candidate")
  stub.examiners.add(examiner.id)
  const ex = apiFor(fetchImpl, examiner)
  const ca = apiFor(fetchImpl, cand)
  const made = await ex.create({ title: "Paper one", mode: o.mode ?? "scribe", base_minutes: o.minutes ?? 60, candidate: "Roll 17" }, "key-create-1")
  for (let i = 1; i <= (o.questions ?? 2); i++) {
    const added = await ex.addQuestion(made.id, "Dr Rao", { text: `Write the derivative of x^${i}.`, module: "maths" }, `key-q-${i}`)
    await ex.approve(made.id, added.question_id!, "Dr Rao")
  }
  const invite = await ex.invite(made.id, 72)
  await ca.join(invite.code)
  await ca.ready(made.id, "2026-12-exam-1")
  if (o.start !== false) await ex.start(made.id, "Dr Rao")
  return { id: made.id, examiner, cand, ex, ca, invite }
}

export function newSitting(api: ExamsApi, id: string, m = manualEnv()) {
  const s = new Sitting(api, id, m.env)
  return { s, m }
}

export function mountExam(stub: ExamStub, who: Person) {
  const { provider } = fakeProvider({ session: { userId: who.id, email: who.email, expiresAt: Date.now() + 3_600_000 }, token: who.token })
  return render(
    <ThemeProvider>
      <SessionProvider config={parseConfig({})} providers={[provider]}>
        <ExamApp />
      </SessionProvider>
    </ThemeProvider>,
  )
}

export const resetExam = () => forgetSittings()

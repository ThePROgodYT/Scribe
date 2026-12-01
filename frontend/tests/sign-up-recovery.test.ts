import { afterEach, describe, expect, it, vi } from "vitest"
import { createSupabaseProvider } from "@/lib/auth/supabase-provider"

const jwt = (amr: string[]) => `h.${Buffer.from(JSON.stringify({ amr: amr.map((method) => ({ method })) })).toString("base64url")}.s`
type Sess = { access_token: string; user: { id: string } }
const session = (userId: string, amr: string[]): Sess => ({ access_token: jwt(amr), user: { id: userId } })

function lib(opts: { current?: Sess | null; globalFails?: boolean } = {}) {
  const signOutCalls: unknown[] = []
  const updateCalls: unknown[] = []
  let current = opts.current ?? null
  class GoTrueClient {
    getSession = async () => ({ data: { session: current }, error: null })
    exchangeCodeForSession = async () => {
      current = session("u-new", ["otp"])
      return { data: { session: current }, error: null }
    }
    updateUser = async (a: unknown) => { updateCalls.push(a); return { data: {}, error: null } }
    signOut = async (o: { scope: string }) => {
      signOutCalls.push(o.scope)
      if (o.scope === "global" && opts.globalFails) return { error: { status: 500 } }
      current = null
      return { error: null }
    }
  }
  const provider = createSupabaseProvider({ url: "https://p.example.test", publishableKey: "pk" }, (async () => ({ GoTrueClient })) as never)
  return { provider, signOutCalls, updateCalls, setSession: (s: Sess | null) => { current = s } }
}

afterEach(() => {
  window.sessionStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("recovery session rules in the provider", () => {
  it("refuses an ordinary password session in updatePassword itself", async () => {
    const l = lib({ current: session("u1", ["password"]) })
    expect(await l.provider.account!.hasRecoverySession()).toBe(false)
    await expect(l.provider.account!.updatePassword("long enough pw")).rejects.toMatchObject({ kind: "session_missing" })
    expect(l.updateCalls).toHaveLength(0)
  })

  it("refuses an otp-method session when this tab did not complete the exchange", async () => {
    const l = lib({ current: session("u1", ["otp"]) })
    await expect(l.provider.account!.updatePassword("long enough pw")).rejects.toMatchObject({ kind: "session_missing" })
    expect(l.updateCalls).toHaveLength(0)
  })

  it("accepts the session this tab exchanged for a recovery link, saves, and signs out everywhere", async () => {
    const l = lib()
    await l.provider.account!.completeLink("code-12345678", "recovery")
    expect(await l.provider.account!.hasRecoverySession()).toBe(true)
    const r = await l.provider.account!.updatePassword("long enough pw")
    expect(r.everywhere).toBe(true)
    expect(l.updateCalls).toHaveLength(1)
    expect(l.signOutCalls).toEqual(["global", "local"])
    expect(window.sessionStorage.getItem("scribe-recovery")).toBeNull()
  })

  it("does not set the flag for a confirmation link", async () => {
    const l = lib()
    await l.provider.account!.completeLink("code-12345678", "confirm")
    expect(window.sessionStorage.getItem("scribe-recovery")).toBeNull()
    expect(await l.provider.account!.hasRecoverySession()).toBe(false)
  })

  it("still cleans up locally and says so when the global sign-out fails", async () => {
    const l = lib({ globalFails: true })
    await l.provider.account!.completeLink("code-12345678", "recovery")
    const r = await l.provider.account!.updatePassword("long enough pw")
    expect(r.everywhere).toBe(false)
    expect(l.signOutCalls).toEqual(["global", "local"])
  })

  it("lets the flag lapse after 15 minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const l = lib()
    await l.provider.account!.completeLink("code-12345678", "recovery")
    vi.setSystemTime(Date.now() + 16 * 60_000)
    expect(await l.provider.account!.hasRecoverySession()).toBe(false)
  })

  it("does not apply the flag to another user", async () => {
    const l = lib()
    await l.provider.account!.completeLink("code-12345678", "recovery")
    l.setSession(session("someone-else", ["otp"]))
    expect(await l.provider.account!.hasRecoverySession()).toBe(false)
  })

  it("clears the flag on sign-out", async () => {
    const l = lib()
    await l.provider.account!.completeLink("code-12345678", "recovery")
    expect(window.sessionStorage.getItem("scribe-recovery")).not.toBeNull()
    await l.provider.signOut()
    expect(window.sessionStorage.getItem("scribe-recovery")).toBeNull()
  })

  it("ends an existing session before a link is exchanged, and reports it", async () => {
    const l = lib({ current: session("u-old", ["password"]) })
    const r = await l.provider.account!.completeLink("code-12345678", "recovery")
    expect(r.replaced).toBe(true)
    expect(l.signOutCalls).toEqual(["local"])
    expect((await lib().provider.account!.completeLink("code-12345678", "confirm")).replaced).toBe(false)
  })

  it("never logs the token while checking it", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined))
    await lib({ current: session("u1", ["password"]) }).provider.account!.hasRecoverySession()
    for (const s of spies) expect(s).not.toHaveBeenCalled()
  })
})

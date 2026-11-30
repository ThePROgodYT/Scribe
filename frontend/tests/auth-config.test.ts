import { describe, expect, it } from "vitest"
import { parseConfig } from "@/lib/auth/config"
import { createDevProvider } from "@/lib/auth/dev-provider"
import { createSupabaseProvider } from "@/lib/auth/supabase-provider"
import { buildProviders } from "@/components/scribe/session-provider"
import { createApiClient } from "@/lib/api/client"
import { ApiError } from "@/lib/api/errors"

describe("parseConfig", () => {
  it("defaults the API address and offers nothing when nothing is set", () => {
    expect(parseConfig({})).toEqual({ apiUrl: "http://localhost:8000", devAuth: false, supabase: null, problems: [] })
  })
  it("turns development sign-in on only for exactly 1", () => {
    for (const v of ["0", "true", "yes", "", undefined]) expect(parseConfig({ NEXT_PUBLIC_SCRIBE_DEV_AUTH: v }).devAuth).toBe(false)
    expect(parseConfig({ NEXT_PUBLIC_SCRIBE_DEV_AUTH: "1" }).devAuth).toBe(true)
  })
  it("needs both Supabase values, and a web address", () => {
    expect(parseConfig({ NEXT_PUBLIC_SUPABASE_URL: "https://x.test" }).supabase).toBeNull()
    expect(parseConfig({ NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k" }).supabase).toBeNull()
    expect(parseConfig({ NEXT_PUBLIC_SUPABASE_URL: "ftp://x.test", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k" }).supabase).toBeNull()
    expect(parseConfig({ NEXT_PUBLIC_SUPABASE_URL: "https://x.test/", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k" }).supabase).toEqual({ url: "https://x.test", publishableKey: "k" })
  })
  it("allows http only on this computer, for the API and for Supabase", () => {
    for (const host of ["http://localhost:8000", "http://127.0.0.1:8000", "http://[::1]:8000"]) {
      expect(parseConfig({ NEXT_PUBLIC_SCRIBE_API_URL: host }).apiUrl).not.toBeNull()
    }
    const remote = parseConfig({ NEXT_PUBLIC_SCRIBE_API_URL: "http://api.example.test", NEXT_PUBLIC_SCRIBE_DEV_AUTH: "1", NEXT_PUBLIC_SUPABASE_URL: "https://x.test", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k" })
    expect(remote.apiUrl).toBeNull()
    expect(remote.devAuth).toBe(false)
    expect(remote.supabase).toBeNull()
    expect(remote.problems.join(" ")).toMatch(/must be https/i)
    const sb = parseConfig({ NEXT_PUBLIC_SUPABASE_URL: "http://abc.supabase.example", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k" })
    expect(sb.supabase).toBeNull()
    expect(sb.problems.join(" ")).toMatch(/supabase address uses http/i)
    expect(parseConfig({ NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k" }).supabase).not.toBeNull()
    expect(parseConfig({ NEXT_PUBLIC_SCRIBE_API_URL: "https://api.example.test" }).apiUrl).toBe("https://api.example.test")
    expect(parseConfig({ NEXT_PUBLIC_SCRIBE_API_URL: "http://localhost.evil.test" }).apiUrl).toBeNull()
  })
  it("builds providers from the settings", () => {
    const api = createApiClient({ getToken: () => null })
    expect(buildProviders(parseConfig({}), api)).toEqual([])
    expect(buildProviders(parseConfig({ NEXT_PUBLIC_SCRIBE_DEV_AUTH: "1" }), api).map((p) => p.id)).toEqual(["development"])
    const both = parseConfig({ NEXT_PUBLIC_SUPABASE_URL: "https://x.test", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k", NEXT_PUBLIC_SCRIBE_DEV_AUTH: "1" })
    expect(buildProviders(both, api).map((p) => p.id)).toEqual(["supabase", "development"])
  })
})

describe("development provider", () => {
  const out = (seconds: number, now: number) => ({
    access_token: "dev-token", expires_at: Math.floor(now / 1000) + seconds, expires_in: seconds, user: { id: "u1", email: "a@b.co" },
  })

  it("keeps the token in sessionStorage only, and forgets it on sign out", async () => {
    const now = 1_700_000_000_000
    const api = { devSignIn: async () => out(3600, now) }
    const p = createDevProvider(api, window.sessionStorage, () => now)
    const s = await p.signIn({ email: "a@b.co" })
    expect(s.email).toBe("a@b.co")
    expect(window.sessionStorage.getItem("scribe-dev-session")).toContain("dev-token")
    expect(JSON.stringify({ ...window.localStorage })).not.toContain("dev-token")
    expect(await p.getAccessToken()).toBe("dev-token")
    expect((await createDevProvider(api, window.sessionStorage, () => now).restore())?.userId).toBe("u1") // same tab, new page load
    await p.signOut()
    expect(window.sessionStorage.getItem("scribe-dev-session")).toBeNull()
    expect(await p.getAccessToken()).toBeNull()
  })
  it("does not restore or serve an expired token", async () => {
    const now = 1_700_000_000_000
    const api = { devSignIn: async () => out(60, now) }
    await createDevProvider(api, window.sessionStorage, () => now).signIn({ email: "a@b.co" })
    const later = createDevProvider(api, window.sessionStorage, () => now + 61_000)
    expect(await later.restore()).toBeNull()
    expect(window.sessionStorage.getItem("scribe-dev-session")).toBeNull()
  })
  it("turns server failures into sign-in errors without server text", async () => {
    const failing = (kind: ConstructorParameters<typeof ApiError>[0]) =>
      createDevProvider({ devSignIn: async () => { throw new ApiError(kind, null) } }, null)
    await expect(failing("validation").signIn({ email: "x" })).rejects.toMatchObject({ kind: "email" })
    await expect(failing("network").signIn({ email: "x" })).rejects.toMatchObject({ kind: "network" })
    await expect(failing("not_found").signIn({ email: "x" })).rejects.toMatchObject({ kind: "rejected" })
    await expect(failing("unavailable").signIn({ email: "x" })).rejects.toMatchObject({ kind: "unavailable" })
  })
})

describe("supabase provider", () => {
  it("loads the library only when used, and needs a password", async () => {
    let loaded = 0
    const p = createSupabaseProvider({ url: "https://x.test", publishableKey: "k" }, async () => {
      loaded++
      throw new Error("not loaded in tests")
    })
    expect(loaded).toBe(0)
    await expect(p.signIn({ email: "a@b.co" })).rejects.toMatchObject({ kind: "invalid" })
    expect(loaded).toBe(0)
    await expect(p.signIn({ email: "a@b.co", password: "pw" })).rejects.toMatchObject({ kind: "network" })
    expect(await p.restore()).toBeNull()
    expect(await p.getAccessToken()).toBeNull()
  })
})

import { afterEach, describe, expect, it, vi } from "vitest"
import { AccountError, callbackUrl, classify, exchangeOnce, readLink, scrubAddress, signInAfter } from "@/lib/auth/account"
import { createSupabaseProvider } from "@/lib/auth/supabase-provider"

type Reply = { data?: Record<string, unknown>; error?: Record<string, unknown> | null }
function fakeLibrary(replies: Partial<Record<"signUp" | "resend" | "resetPasswordForEmail" | "exchangeCodeForSession" | "updateUser" | "getSession", Reply | (() => never)>> = {}) {
  const calls: { method: string; args: unknown[] }[] = []
  const constructed: Record<string, unknown>[] = []
  const answer = (method: keyof typeof replies) => (...args: unknown[]) => {
    calls.push({ method, args })
    const r = replies[method]
    if (typeof r === "function") return r()
    return Promise.resolve({ data: { session: null, user: null }, error: null, ...(r ?? {}) })
  }
  class GoTrueClient {
    constructor(options: Record<string, unknown>) { constructed.push(options) }
    signUp = answer("signUp")
    resend = answer("resend")
    resetPasswordForEmail = answer("resetPasswordForEmail")
    exchangeCodeForSession = answer("exchangeCodeForSession")
    updateUser = answer("updateUser")
    getSession = answer("getSession")
    signOut = vi.fn(async () => ({ error: null }))
    signInWithPassword = vi.fn()
  }
  const load = (async () => ({ GoTrueClient })) as never
  return { calls, constructed, load, provider: createSupabaseProvider({ url: "https://p.example.test", publishableKey: "pk" }, load) }
}

afterEach(() => vi.restoreAllMocks())

describe("address and links", () => {
  it("builds callbacks on our own origin and our own two paths, with only a checked return path", () => {
    expect(callbackUrl("https://scribe.example", "/sign-up/confirm")).toBe("https://scribe.example/sign-up/confirm")
    expect(callbackUrl("https://scribe.example", "/reset-password/new", "/app/settings?x=1")).toBe("https://scribe.example/reset-password/new?next=%2Fapp%2Fsettings%3Fx%3D1")
    for (const hostile of ["//evil.test", "https://evil.test/app", "/\\evil.test", "/app/..//evil.test", "javascript:alert(1)", "/sign-in", "/app\n/x", "/%2F%2Fevil.test"]) {
      expect(callbackUrl("https://scribe.example", "/sign-up/confirm", hostile)).toBe("https://scribe.example/sign-up/confirm")
    }
  })

  it("keeps a hostile next out of the sign-in address after an email step", () => {
    expect(signInAfter("reset", "https://evil.test")).toBe("/sign-in?reset=1")
    expect(signInAfter("confirmed", "/app/documents")).toBe("/sign-in?confirmed=1&next=%2Fapp%2Fdocuments")
  })

  it("reads a plain code and a failure, in the query or the hash, and refuses odd codes", () => {
    expect(readLink("?code=abc12345-def", "").code).toBe("abc12345-def")
    expect(readLink("?code=abc12345-def&next=%2Fapp%2Fx", "").next).toBe("/app/x")
    expect(readLink("?next=//evil.test", "").next).toBe("/app")
    expect(readLink("", "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid").failed).toBe(true)
    expect(readLink("?error_code=otp_expired", "").failed).toBe(true)
    for (const bad of ["<script>", "a b c d e f g h", "x", "../../etc/passwd", "a".repeat(600)]) {
      const r = readLink(`?code=${encodeURIComponent(bad)}`, "")
      expect(r.code).toBeNull()
      expect(r.failed).toBe(true)
    }
    // A token in the hash (the old way) is never read as a code.
    expect(readLink("", "#access_token=eyJ.a.b&refresh_token=r&type=recovery").code).toBeNull()
  })

  it("removes the code, tokens and failure text from the address and adds no history entry", () => {
    window.history.replaceState(null, "", "/reset-password/new?code=abc12345&next=%2Fapp%2Fx#access_token=eyJ.a.b&error_description=secret")
    const before = window.history.length
    scrubAddress("/reset-password/new", "/app/x")
    expect(window.location.href).toMatch(/\/reset-password\/new\?next=%2Fapp%2Fx$/)
    expect(window.location.hash).toBe("")
    expect(window.history.length).toBe(before)
    scrubAddress("/sign-up/confirm", "/app")
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/sign-up/confirm")
  })

  it("exchanges a code once, however many times it is asked", async () => {
    const run = vi.fn(async () => ({ replaced: false }))
    await Promise.all([exchangeOnce("once-1234", run), exchangeOnce("once-1234", run)])
    expect(run).toHaveBeenCalledTimes(1)
  })
})

describe("errors in words", () => {
  it.each([
    [{ status: 429, code: "over_email_send_rate_limit" }, "sign_up", "rate_limited"],
    [{ status: 422, code: "weak_password" }, "sign_up", "weak_password"],
    [{ status: 422, code: "signup_disabled" }, "sign_up", "signups_disabled"],
    [{ status: 422, code: "email_address_invalid" }, "sign_up", "email"],
    [{ status: 403, code: "otp_expired" }, "link", "link_expired"],
    [{ status: 400, code: "flow_state_not_found" }, "link", "link_expired"],
    [{ status: 400, code: "bad_code_verifier" }, "link", "link_expired"],
    [{ name: "AuthSessionMissingError", status: 400 }, "update", "session_missing"],
    [{ name: "AuthRetryableFetchError", status: 0 }, "sign_up", "network"],
    [{ status: 500, code: "unexpected_failure" }, "link", "unavailable"],
    [{ status: 418 }, "sign_up", "unavailable"],
  ] as const)("%j in %s is %s", (error, context, kind) => {
    const e = classify(error, context)
    expect(e.kind).toBe(kind)
    expect(e.message.length).toBeGreaterThan(20)
  })
})

describe("the Supabase account actions", () => {
  it("uses PKCE and does not let the library read the address itself", async () => {
    const { provider, constructed } = fakeLibrary()
    await provider.restore()
    expect(constructed[0]).toMatchObject({ flowType: "pkce", detectSessionInUrl: false, persistSession: true, storageKey: "scribe-auth" })
  })

  it("answers sign-up the same for a new and an existing address", async () => {
    const fresh = fakeLibrary({ signUp: { data: { user: { id: "u" }, session: null } } })
    const existing = fakeLibrary({ signUp: { data: {}, error: { status: 422, code: "user_already_exists" } } })
    const other = fakeLibrary({ signUp: { data: {}, error: { status: 422, code: "email_exists" } } })
    for (const l of [fresh, existing, other]) await expect(l.provider.account!.signUp(" Ada@Example.test ", "correct horse", "https://s.example/sign-up/confirm")).resolves.toBeUndefined()
    expect(fresh.calls[0].args[0]).toMatchObject({ email: "Ada@Example.test", options: { emailRedirectTo: "https://s.example/sign-up/confirm" } })
  })

  it("ends a session that a project without confirmation hands back, so the answer stays the same", async () => {
    const { provider, calls } = fakeLibrary({ signUp: { data: { user: { id: "u" }, session: { access_token: "t" } } } })
    await provider.account!.signUp("a@b.test", "correct horse", "https://s.example/x")
    expect(calls).toHaveLength(1) // signOut is the library's own, on the same client
  })

  it("still reports what says nothing about the address", async () => {
    await expect(fakeLibrary({ signUp: { error: { status: 429, code: "over_request_rate_limit" } } }).provider.account!.signUp("a@b.test", "correct horse", "https://s.example/x")).rejects.toMatchObject({ kind: "rate_limited" })
    await expect(fakeLibrary({ signUp: { error: { status: 422, code: "weak_password" } } }).provider.account!.signUp("a@b.test", "password", "https://s.example/x")).rejects.toMatchObject({ kind: "weak_password" })
    await expect(fakeLibrary({ signUp: { error: { status: 422, code: "signup_disabled" } } }).provider.account!.signUp("a@b.test", "correct horse", "https://s.example/x")).rejects.toMatchObject({ kind: "signups_disabled" })
    await expect(fakeLibrary({ signUp: (() => { throw new TypeError("fetch failed") }) as never }).provider.account!.signUp("a@b.test", "correct horse", "https://s.example/x")).rejects.toMatchObject({ kind: "network" })
  })

  it("answers a reset request the same for an unknown address, but not a rate limit or an outage", async () => {
    const unknown = fakeLibrary({ resetPasswordForEmail: { error: { status: 400, code: "user_not_found" } } })
    await expect(unknown.provider.account!.requestPasswordReset("nobody@x.test", "https://s.example/reset-password/new")).resolves.toBeUndefined()
    const known = fakeLibrary()
    await expect(known.provider.account!.requestPasswordReset("a@x.test", "https://s.example/reset-password/new")).resolves.toBeUndefined()
    expect(known.calls[0].args[1]).toEqual({ redirectTo: "https://s.example/reset-password/new" })
    await expect(fakeLibrary({ resetPasswordForEmail: { error: { status: 429 } } }).provider.account!.requestPasswordReset("a@x.test", "https://s.example/r")).rejects.toMatchObject({ kind: "rate_limited" })
    await expect(fakeLibrary({ resend: { error: { status: 503 } } }).provider.account!.resendConfirmation("a@x.test", "https://s.example/r")).rejects.toMatchObject({ kind: "unavailable" })
  })

  it("exchanges the code and says plainly when it is used up", async () => {
    const ok = fakeLibrary()
    await expect(ok.provider.account!.completeLink("code-12345678", "confirm")).resolves.toEqual({ replaced: false })
    expect(ok.calls.find((c) => c.method === "exchangeCodeForSession")).toEqual({ method: "exchangeCodeForSession", args: ["code-12345678"] })
    const used = fakeLibrary({ exchangeCodeForSession: { error: { status: 400, code: "flow_state_not_found" } } })
    await expect(used.provider.account!.completeLink("code-12345678", "confirm")).rejects.toMatchObject({ kind: "link_expired" })
  })

  it("needs a session to change the password", async () => {
    const none = fakeLibrary({ updateUser: { error: { name: "AuthSessionMissingError", status: 400 } } })
    await expect(none.provider.account!.updatePassword("long enough pw")).rejects.toBeInstanceOf(AccountError)
    await expect(none.provider.account!.updatePassword("long enough pw")).rejects.toMatchObject({ kind: "session_missing" })
  })

  it("never puts a password, code or token in an error message or the console", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined))
    const secrets = ["pw-Secret-123456", "code-SECRET-9876", "tok-SECRET-abc"]
    const failing = fakeLibrary({
      signUp: { error: { status: 422, code: "weak_password", message: "pw-Secret-123456 tok-SECRET-abc" } },
      exchangeCodeForSession: { error: { status: 400, code: "otp_expired", message: "code-SECRET-9876" } },
    })
    const errors = await Promise.all([
      failing.provider.account!.signUp("a@b.test", secrets[0], "https://s.example/x").catch((e: Error) => e.message),
      failing.provider.account!.completeLink(secrets[1], "confirm").catch((e: Error) => e.message),
    ])
    for (const m of errors) for (const s of secrets) expect(m).not.toContain(s)
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })
})

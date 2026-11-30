import { describe, expect, it, vi } from "vitest"
import { createApiClient, normaliseBaseUrl } from "@/lib/api/client"
import { ApiError, errorFromResponse } from "@/lib/api/errors"

const problem = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/problem+json" } })

const asFetch = (f: unknown) => f as typeof fetch

function client(fetchImpl: typeof fetch, extra: Partial<Parameters<typeof createApiClient>[0]> = {}) {
  return createApiClient({ baseUrl: "http://api.test", getToken: () => "tok-123", fetchImpl, ...extra })
}
const reject = async (p: Promise<unknown>): Promise<ApiError> => {
  try {
    await p
  } catch (e) {
    return e as ApiError
  }
  throw new Error("expected a rejection")
}

describe("error mapping", () => {
  it("maps 401 with each reason, and any other reason to invalid", () => {
    for (const reason of ["missing", "expired", "invalid"] as const) {
      const e = errorFromResponse(401, { code: "unauthenticated", reason })
      expect(e.kind).toBe("unauthenticated")
      expect(e.reason).toBe(reason)
    }
    expect(errorFromResponse(401, { reason: "<script>" }).reason).toBe("invalid")
    expect(errorFromResponse(401, null).reason).toBe("invalid")
  })
  it("maps 403 account_closed apart from other 403", () => {
    expect(errorFromResponse(403, { code: "account_closed" }).kind).toBe("account_closed")
    expect(errorFromResponse(403, { code: "policy_forbidden" }).kind).toBe("forbidden")
  })
  it("maps 409 with the head version", () => {
    const e = errorFromResponse(409, { code: "stale_base", head_version: 7 })
    expect(e.kind).toBe("stale_base")
    expect(e.headVersion).toBe(7)
    expect(errorFromResponse(409, { head_version: "7" }).headVersion).toBeUndefined()
  })
  it("maps the 503 variants and 502/504 to unavailable and other 5xx to server", () => {
    for (const code of ["not_configured", "not_ready", "database_unavailable", "auth_unavailable", "busy"]) {
      const e = errorFromResponse(503, { code })
      expect(e.kind).toBe("unavailable")
      expect(e.code).toBe(code)
      expect(e.retryable).toBe(true)
    }
    expect(errorFromResponse(502, null).kind).toBe("unavailable")
    expect(errorFromResponse(504, null).kind).toBe("unavailable")
    expect(errorFromResponse(500, { code: "internal_error" }).kind).toBe("server")
  })
  it("maps 422 to field problems", () => {
    const e = errorFromResponse(422, { code: "validation_error", errors: [{ loc: ["body", "display_name"], msg: "1 to 100 characters", type: "x" }] })
    expect(e.kind).toBe("validation")
    expect(e.fields).toEqual([{ field: "display_name", message: "1 to 100 characters" }])
  })
  it("never puts server text in the message, and ignores unknown codes", () => {
    const e = errorFromResponse(503, { code: "evil-code", detail: "secret-detail-xyz" })
    expect(e.message).not.toContain("secret-detail-xyz")
    expect(e.code).toBeUndefined()
  })
})

describe("the client", () => {
  it("sends the bearer token on every call, never in the URL", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = []
    const f = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      seen.push({ url: String(url), headers: init!.headers as Record<string, string> })
      return new Response(JSON.stringify({ id: "1" }), { status: 200 })
    })
    const api = client(asFetch(f))
    await api.getMe()
    await api.getPreferences()
    await api.patchMe(1, { display_name: "A" })
    await api.patchPreferences(1, { density: "compact" })
    expect(seen).toHaveLength(4)
    for (const s of seen) {
      expect(s.headers.Authorization).toBe("Bearer tok-123")
      expect(s.url).not.toContain("tok-123")
      expect(s.url.startsWith("http://api.test/api/v1/")).toBe(true)
    }
    const init = f.mock.calls[2][1]!
    expect(JSON.parse(init.body as string)).toEqual({ base_version: 1, display_name: "A" })
    expect(init.credentials).toBe("omit")
  })
  it("sends no token for development sign-in", async () => {
    const f = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ access_token: "a" }), { status: 200 }))
    await client(asFetch(f)).devSignIn("a@b.co")
    const init = f.mock.calls[0][1]!
    expect(init.method).toBe("POST")
    expect(init.headers).not.toHaveProperty("Authorization")
  })
  it("does not call the network without a token, and reports expiry", async () => {
    const f = vi.fn()
    const onUnauthenticated = vi.fn()
    const e = await reject(client(asFetch(f), { getToken: () => null, onUnauthenticated }).getMe())
    expect(e.kind).toBe("unauthenticated")
    expect(e.reason).toBe("missing")
    expect(f).not.toHaveBeenCalled()
    expect(onUnauthenticated).toHaveBeenCalledOnce()
  })
  it("calls onUnauthenticated on a 401 and throws the typed error", async () => {
    const onUnauthenticated = vi.fn()
    const e = await reject(client(asFetch(async () => problem(401, { code: "unauthenticated", reason: "expired" })), { onUnauthenticated }).getMe())
    expect(e.reason).toBe("expired")
    expect(onUnauthenticated).toHaveBeenCalledWith(e, "tok-123")
  })
  it("maps 409 from a patch", async () => {
    const e = await reject(client(asFetch(async () => problem(409, { code: "stale_base", head_version: 4 }))).patchPreferences(2, { density: "compact" }))
    expect(e.kind).toBe("stale_base")
    expect(e.headVersion).toBe(4)
  })
  it("maps a failed fetch to network, without the failure text", async () => {
    const e = await reject(client(asFetch(async () => { throw new TypeError("Failed to fetch http://api.test/?token=tok-123") })).getMe())
    expect(e.kind).toBe("network")
    expect(e.message).not.toContain("tok-123")
  })
  it("times out, and tells that apart from an abort by the caller", async () => {
    const hang = (_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, rej) => init!.signal!.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))))
    expect((await reject(client(asFetch(hang), { timeoutMs: 20 }).getMe())).kind).toBe("timeout")
    const ac = new AbortController()
    const p = reject(client(asFetch(hang), { timeoutMs: 5000 }).getMe(ac.signal))
    setTimeout(() => ac.abort(), 5)
    expect((await p).kind).toBe("aborted")
  })
  it("rejects an already aborted signal without a request", async () => {
    const f = vi.fn()
    const ac = new AbortController()
    ac.abort()
    expect((await reject(client(asFetch(f)).getMe(ac.signal))).kind).toBe("aborted")
    expect(f).not.toHaveBeenCalled()
  })
  it("treats a 200 that is not JSON as a protocol error", async () => {
    expect((await reject(client(asFetch(async () => new Response("<html>hi</html>", { status: 200 }))).getMe())).kind).toBe("protocol")
  })
  it("writes nothing to the console", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
    await reject(client(asFetch(async () => problem(401, { code: "unauthenticated", detail: "body-text" }))).getMe())
    await reject(client(asFetch(async () => { throw new TypeError("x") })).getMe())
    for (const s of spies) expect(s).not.toHaveBeenCalled()
    spies.forEach((s) => s.mockRestore())
  })
  it("refuses paths that leave the API", async () => {
    const api = client(asFetch(vi.fn()))
    await expect(api.request("GET", "//evil.test/x")).rejects.toThrow()
    await expect(api.request("GET", "http://evil.test/x")).rejects.toThrow()
  })
})

describe("base URL", () => {
  it("defaults to localhost:8000, trims a trailing slash and refuses other schemes", () => {
    expect(normaliseBaseUrl(undefined)).toBe("http://localhost:8000")
    expect(normaliseBaseUrl("")).toBe("http://localhost:8000")
    expect(normaliseBaseUrl("https://api.example.test/")).toBe("https://api.example.test")
    expect(() => normaliseBaseUrl("javascript:alert(1)")).toThrow()
    expect(() => normaliseBaseUrl("not a url")).toThrow()
  })
})

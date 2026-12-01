import { afterEach, describe, expect, it, vi } from "vitest"
import { createApiClient } from "@/lib/api/client"
import { listQueryString, readDocument, readPage } from "@/lib/api/documents"
import { ApiError, errorFromResponse } from "@/lib/api/errors"
import { clearIntents, intentFor, newKey, outcomeUnknown, settleIntent } from "@/lib/api/intent"
import { createStub } from "./support/documents-stub"

const ID = "00000000-0000-4000-8000-0000000000aa"
const problem = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/problem+json" } })
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
const asFetch = (f: unknown) => f as typeof fetch
const reject = async (p: Promise<unknown>): Promise<ApiError> => { try { await p } catch (e) { return e as ApiError } throw new Error("expected a rejection") }
const client = (f: unknown) => createApiClient({ baseUrl: "http://api.test", getToken: () => "tok-secret-123", fetchImpl: asFetch(f) })

const summary = { id: ID, title: "T", subject: "physics", language: "en", status: "draft", favourite: false, mode: "practice", excerpt: "", object_count: 0, version: 1, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", deleted_at: null }
const full = { ...summary, words: [], objects: [], history: { number: 1, can_undo: false, can_redo: false } }

afterEach(() => clearIntents())

describe("error codes of the documents API", () => {
  it("maps each 409 code to its own kind, and an unnamed 409 to stale_base", () => {
    for (const code of ["in_bin", "not_in_bin", "nothing_to_undo", "nothing_to_redo", "idempotency_key_reused"] as const) {
      const e = errorFromResponse(409, { code })
      expect(e.kind).toBe(code)
      expect(e.status).toBe(409)
    }
    const stale = errorFromResponse(409, { code: "stale_base", head_version: 9 })
    expect(stale.kind).toBe("stale_base")
    expect(stale.headVersion).toBe(9)
    expect(errorFromResponse(409, { code: "something_new" }).kind).toBe("stale_base")
    expect(errorFromResponse(409, null).kind).toBe("stale_base")
  })
  it("maps limit_reached with its limit and maximum, and ignores unknown limits", () => {
    const e = errorFromResponse(422, { code: "limit_reached", limit: "objects", max: 200 })
    expect(e.kind).toBe("limit_reached")
    expect(e.limit).toBe("objects")
    expect(e.max).toBe(200)
    expect(errorFromResponse(422, { code: "limit_reached", limit: "<b>x</b>", max: "many" }).limit).toBeUndefined()
    expect(errorFromResponse(422, { code: "validation_error", errors: [{ loc: ["body", "title"], msg: "too short" }] }).kind).toBe("validation")
  })
  it("never puts the server's words into a message", () => {
    const e = errorFromResponse(409, { code: "in_bin", detail: "SECRET <script>" })
    expect(e.message).not.toContain("SECRET")
  })
})

describe("the documents client", () => {
  it("sends DELETE with base_version in the query and no body", async () => {
    const f = vi.fn(async () => ok({ deleted: ID }))
    await expect(client(f).documents.remove(ID, 7)).resolves.toEqual({ deleted: ID })
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`http://api.test/api/v1/documents/${ID}?base_version=7`)
    expect(init.method).toBe("DELETE")
    expect(init.body).toBeUndefined()
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok-secret-123")
  })
  it("sends the Idempotency-Key where given, and refuses a key the server would refuse", async () => {
    const f = vi.fn(async () => ok(full, 201))
    await client(f).documents.create({ title: "T", subject: "physics" }, "abc-123")
    expect(((f.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>)["Idempotency-Key"]).toBe("abc-123")
    await expect(client(f).documents.create({ title: "T", subject: "physics" }, "")).rejects.toThrow(/Idempotency-Key/)
    await expect(client(f).documents.create({ title: "T", subject: "physics" }, "é".repeat(3))).rejects.toThrow(/Idempotency-Key/)
    await expect(client(f).documents.create({ title: "T", subject: "physics" }, "x".repeat(129))).rejects.toThrow(/Idempotency-Key/)
    expect(f).toHaveBeenCalledTimes(1)
  })
  it("lets a call add headers but never replace Authorization or the key", async () => {
    const f = vi.fn(async () => ok({ ok: true }))
    await client(f).request("GET", "/api/v1/x", { headers: { "X-Test": "1", Authorization: "Bearer evil", "idempotency-key": "evil" } })
    const h = (f.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>
    expect(h["X-Test"]).toBe("1")
    expect(h.Authorization).toBe("Bearer tok-secret-123")
    expect(h["idempotency-key"]).toBeUndefined()
  })
  it("builds the list query from only what was asked for, with the API's spelling", () => {
    expect(listQueryString({})).toBe("")
    const q = listQueryString({ limit: 20, sort: "updated", subject: "physics", favourite: true, bin: false, q: "a&b=c %", updatedFrom: "2026-01-01T00:00:00.000Z", cursor: "abc" })
    const p = new URLSearchParams(q)
    expect([...p.keys()].sort()).toEqual(["bin", "cursor", "favourite", "limit", "q", "sort", "subject", "updated_from"])
    expect(p.get("q")).toBe("a&b=c %")
    expect(p.get("favourite")).toBe("true")
    expect(p.get("bin")).toBe("false")
    expect(q).not.toContain("favorite")
  })
  it("sends base_version in every write body", async () => {
    const f = vi.fn(async (_u: string, init: RequestInit) => ok(init.method === "PATCH" && !String(_u).includes("/objects/") ? summary : full))
    const c = client(f)
    await c.documents.patch(ID, 3, { favourite: true })
    await c.documents.bin(ID, 4)
    await c.documents.restore(ID, 5)
    await c.documents.duplicate(ID, 6, "k1")
    await c.documents.addWords(ID, 7, "w", "en", "k2")
    await c.documents.addObject(ID, 8, { kind: "label", payload: { text: "x" } }, "k3")
    await c.documents.patchObject(ID, ID, 9, { title: "t" })
    await c.documents.reorder(ID, 10, [ID])
    await c.documents.undo(ID, 11)
    await c.documents.redo(ID, 12)
    await c.documents.restoreVersion(ID, 2, 13)
    await c.documents.removeObject(ID, ID, 14)
    const bases = f.mock.calls.map(([u, init]) => (init.body ? JSON.parse(String(init.body)).base_version : new URL(u).searchParams.get("base_version")))
    expect(bases.map(Number)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
  })
  it("reports an aborted call as aborted, and never as a server problem", async () => {
    const controller = new AbortController()
    const f = vi.fn((_u: string, init: RequestInit) => new Promise<Response>((_res, rej) => init.signal?.addEventListener("abort", () => rej(new DOMException("x", "AbortError")))))
    const p = client(f).documents.list({}, controller.signal)
    controller.abort()
    expect((await reject(p)).kind).toBe("aborted")
  })
  it("turns an answer of the wrong shape into a protocol error", async () => {
    expect((await reject(client(async () => ok({ items: "no" })).documents.list())).kind).toBe("protocol")
    expect((await reject(client(async () => ok({ ...full, objects: "x" })).documents.get(ID))).kind).toBe("protocol")
    expect(() => readPage({ items: [{ id: 1 }], next_cursor: null })).toThrow(ApiError)
  })
  it("logs nothing: not the token, not the body", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
    const f = vi.fn(async () => problem(500, { code: "internal_error", detail: "SECRET-BODY tok-secret-123" }))
    await reject(client(f).documents.addWords(ID, 1, "private words", "en", "k"))
    for (const s of spies) expect(s).not.toHaveBeenCalled()
    spies.forEach((s) => s.mockRestore())
  })
  it("reads a document and keeps the object id of an add", () => {
    const d = readDocument({ ...full, object_id: ID, objects: [{ id: ID, kind: "label", payload: { text: "a" }, provenance: { transform: null, actor: "student", sources: [{ id: 1, span: [0, 2] }] }, validation: { state: "not-validated", verdict: "unchecked", checks: [] } }] })
    expect(d.object_id).toBe(ID)
    expect(d.objects[0].provenance.sources[0].span).toEqual([0, 2])
  })
})

describe("idempotency keys", () => {
  it("keeps the key and the first base version for the same request, and gives a new one when the request or the outcome changes", () => {
    const a = intentFor("u:create", "request A")
    a.base = 4
    expect(intentFor("u:create", "request A")).toBe(a)
    expect(intentFor("u:create", "request A").base).toBe(4)
    const b = intentFor("u:create", "request B")
    expect(b.key).not.toBe(a.key)
    settleIntent("u:create")
    expect(intentFor("u:create", "request B").key).not.toBe(b.key)
  })
  it("keeps scopes apart, and makes keys the API accepts", () => {
    expect(intentFor("u1:create", "x").key).not.toBe(intentFor("u2:create", "x").key)
    expect(newKey()).toMatch(/^[\x20-\x7e]{1,128}$/)
    expect(newKey()).not.toBe(newKey())
  })
  it("knows which failures leave the outcome unknown", () => {
    for (const kind of ["network", "timeout", "unavailable", "server", "protocol"]) expect(outcomeUnknown({ kind })).toBe(true)
    for (const kind of ["validation", "stale_base", "limit_reached", "not_found", "in_bin"]) expect(outcomeUnknown({ kind })).toBe(false)
  })
  it("the stub answers a repeat with 200 and the same thing, and a different request on the same key with 409", async () => {
    const stub = createStub()
    const token = stub.token()
    const call = (body: object, key: string) => stub.handle({ method: "POST", url: "/api/v1/documents", headers: { authorization: `Bearer ${token}`, "idempotency-key": key }, body: JSON.stringify(body) })
    const first = await call({ title: "A", subject: "physics", words: "  hello  " }, "k1")
    const again = await call({ title: "A", subject: "physics", words: "  hello  " }, "k1")
    expect([first.status, again.status]).toEqual([201, 200])
    expect((again.body as { id: string }).id).toBe((first.body as { id: string }).id)
    expect((await call({ title: "B", subject: "physics" }, "k1")).status).toBe(409)
    expect(stub.docs.size).toBe(1)
  })
})

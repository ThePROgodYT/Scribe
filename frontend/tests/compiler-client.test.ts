import { afterEach, describe, expect, it } from "vitest"
import { createApiClient } from "@/lib/api/client"
import { readCompilation, readDone, readProvenance, readSpeech, readStatus, readTransformations } from "@/lib/api/compiler"
import { ApiError, errorFromResponse } from "@/lib/api/errors"
import { clearIntents } from "@/lib/api/intent"
import { diffWords } from "@/lib/compiler/diff"
import { checkerWords, classWords, verdictFor } from "@/lib/compiler/words"
import { describeDone } from "@/lib/documents/use-compiler"
import { errorWords } from "@/lib/documents/messages"
import { createStub } from "./support/documents-stub"

const ID = "00000000-0000-4000-8000-0000000000aa"
const OBJ = "00000000-0000-4000-8000-0000000000bb"
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
const problem = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/problem+json" } })
const asFetch = (f: unknown) => f as typeof fetch
const client = (f: unknown) => createApiClient({ baseUrl: "http://api.test", getToken: () => "tok-secret-123", fetchImpl: asFetch(f) })
const reject = async (p: Promise<unknown>): Promise<ApiError> => { try { await p } catch (e) { return e as ApiError } throw new Error("expected a rejection") }

const summary = { id: ID, title: "T", subject: "physics", language: "en", status: "draft", favourite: false, mode: "practice", excerpt: "", object_count: 0, version: 2, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", deleted_at: null }
const doc = { ...summary, words: [], objects: [], history: { number: 1, can_undo: false, can_redo: false } }
const compilation = { compiled: true, current: true, same_engine: true, reader: true, semantic_lock: true, words: [{ seq: 1, kind: "dictation", given: "words", read_as: null, state: "read", reason: null, say: "Saved." }], questions: [], stale: [], kept_as_edited: [] }
const done = { document: doc, compilation, changed: [OBJ], rechecked: [], took_ms: 7 }

afterEach(() => clearIntents())

describe("compiler calls", () => {
  it("sends exactly what the contract says, with keys only where it says", async () => {
    const calls: { method: string; url: string; body: any; key: string | undefined }[] = []
    const f = async (url: string, init: RequestInit) => {
      const h = init.headers as Record<string, string>
      calls.push({ method: init.method ?? "GET", url: url.replace("http://api.test", ""), body: init.body ? JSON.parse(String(init.body)) : null, key: h["Idempotency-Key"] })
      if (url.endsWith("/compiler")) return ok({ available: true, reason: null, engine: "e1", subjects: ["physics"], stages: [], limits: {}, ai: { available: false, reason: "no_api_key" } })
      if (url.endsWith("/transformations")) return ok({ items: [] })
      if (url.endsWith("/compilation")) return ok(compilation)
      if (url.includes("/speech")) return ok({ object_id: OBJ, level: "brief", text: "x", from: "payload", validation: { state: "not-validated", verdict: "unchecked" } })
      if (url.endsWith("/provenance")) return ok({ object_id: OBJ, transform: null, actor: "student", made_by_hand: true, sources: [], derived_from: [] })
      return ok(done, url.includes("/edit") || url.includes("/answer") || url.includes("/polish") || url.includes("/decision") || url.includes("/ai") ? 201 : 200)
    }
    const api = client(f).compiler
    await api.status()
    await api.compile(ID, 2)
    await api.validate(ID, 3)
    await api.compilation(ID)
    await api.lock(ID, 4, false)
    await api.edit(ID, OBJ, 5, "make it 30", false, "k1")
    await api.edit(ID, OBJ, 5, "make it 30", true, "k2")
    await api.answer(ID, OBJ, 5, { reading: 2 }, "k3")
    await api.answer(ID, OBJ, 5, { text: "the second" }, "k4")
    await api.speech(ID, OBJ, "structural")
    await api.provenance(ID, OBJ)
    await api.transformations(ID)
    await api.polish(ID, 6, "k5")
    await api.decide(ID, "cut-1", 6, "accept", undefined, "k6")
    await api.decide(ID, "ai-9", 6, "accept", 2, "k7")
    await api.askAi(ID, OBJ, 6, "k8")
    const D = `/api/v1/documents/${ID}`
    expect(calls.map((c) => `${c.method} ${c.url.replace(D, "")}`)).toEqual([
      "GET /api/v1/compiler", "POST /compile", "POST /validate", "GET /compilation", "POST /lock", `POST /objects/${OBJ}/edit`, `POST /objects/${OBJ}/edit`, `POST /objects/${OBJ}/answer`, `POST /objects/${OBJ}/answer`,
      `GET /objects/${OBJ}/speech?level=structural`, `GET /objects/${OBJ}/provenance`, "GET /transformations", "POST /polish", "POST /transformations/cut-1/decision", "POST /transformations/ai-9/decision", `POST /objects/${OBJ}/ai`,
    ])
    expect(calls[1]).toMatchObject({ body: { base_version: 2 }, key: undefined })
    expect(calls[4].body).toEqual({ base_version: 4, on: false })
    expect(calls[5]).toMatchObject({ body: { base_version: 5, text: "make it 30" }, key: "k1" })
    expect(calls[6]).toMatchObject({ body: { base_version: 5, text: "make it 30", confirm: true }, key: "k2" })
    expect(calls[7].body).toEqual({ base_version: 5, reading: 2 })
    expect(calls[8].body).toEqual({ base_version: 5, text: "the second" })
    expect(calls[13].body).toEqual({ base_version: 6, decision: "accept" })
    expect(calls[14].body).toEqual({ base_version: 6, decision: "accept", reading: 2 })
    expect(calls[15].body).toEqual({ base_version: 6, send_to_ai: true })
    expect(calls.filter((c) => c.key).map((c) => c.key)).toEqual(["k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8"])
  })

  it("sends the kind of words only for a command", async () => {
    const bodies: any[] = []
    const api = client(async (_u: string, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return ok(doc, 201) })
    await api.documents.addWords(ID, 2, "a", "en", "k1")
    await api.documents.addWords(ID, 2, "b", "en", "k2", {}, "command")
    expect(bodies[0]).toEqual({ base_version: 2, text: "a", language: "en" })
    expect(bodies[1]).toEqual({ base_version: 2, text: "b", language: "en", kind: "command" })
  })

  it("refuses a body that is not the contract's shape, as a protocol error", async () => {
    const api = client(async () => ok({ nonsense: true }))
    expect((await reject(api.compiler.compile(ID, 1))).kind).toBe("protocol")
    expect((await reject(api.compiler.compilation(ID))).kind).toBe("protocol")
    expect((await reject(api.compiler.status())).kind).toBe("protocol")
    expect((await reject(api.compiler.speech(ID, OBJ, "brief"))).kind).toBe("protocol")
    expect(() => readTransformations({ items: [{ id: "x", what: "mystery" }] })).toThrow()
  })
})

describe("compiler errors", () => {
  it("keeps the reason of a 503 compiler_unavailable, and says it in plain words with the words kept", () => {
    const e = errorFromResponse(503, { code: "compiler_unavailable", reason: "timeout", detail: "x" })
    expect(e.kind).toBe("compiler_unavailable")
    expect(e.compilerReason).toBe("timeout")
    expect(errorWords(e)).toMatch(/10 seconds/)
    expect(errorWords(e)).toMatch(/kept exactly as given/)
    for (const reason of ["not_configured", "no_node", "bundle", "crashed", "bad_output", "too_much_output", "limits", "stopped"]) expect(errorWords(errorFromResponse(503, { code: "compiler_unavailable", reason }))).toMatch(/kept exactly as given/)
    expect(errorFromResponse(503, { code: "compiler_unavailable", reason: "<script>" }).compilerReason).toBeUndefined()
  })
  it("reads a refusal aloud as the server worded it, with its reason, and falls back to words of its own", () => {
    const e = errorFromResponse(422, { code: "command_refused", reason: "more_than_one", detail: "That would change two objects.", say: "That would change two objects." })
    expect(e.kind).toBe("command_refused")
    expect(e.refusal).toBe("more_than_one")
    expect(errorWords(e)).toBe("That would change two objects. Nothing was changed.")
    expect(errorWords(errorFromResponse(422, { code: "command_refused", reason: "compile_first" }))).toMatch(/Compile your words first/)
    expect(errorWords(errorFromResponse(422, { code: "command_refused", reason: "odd_new_reason" }))).toMatch(/did not do this/)
  })
  it("tells a confirmation from a stale base: both are 409", () => {
    const c = errorFromResponse(409, { code: "confirmation_needed", say: "Replace the whole equation?" })
    expect(c.kind).toBe("confirmation_needed")
    expect(c.say).toBe("Replace the whole equation?")
    expect(errorFromResponse(409, { code: "stale_base", head_version: 4 }).kind).toBe("stale_base")
  })
  it("knows the AI errors and the new limits, and a busy engine", () => {
    expect(errorWords(errorFromResponse(503, { code: "ai_unavailable", reason: "no_api_key" }))).toMatch(/No AI is set up/)
    const lim = errorFromResponse(422, { code: "limit_reached", limit: "compiler_input", max: 2097152 })
    expect(lim.limit).toBe("compiler_input")
    expect(errorWords(lim)).toMatch(/how much the engine can work on/)
    expect(errorWords(errorFromResponse(503, { code: "busy" }))).toMatch(/busy/)
    expect(errorFromResponse(503, { code: "compiler_unavailable" }).retryable).toBe(true)
  })
  it("shows an error on a real call as the typed kind", async () => {
    const api = client(async () => problem(503, { code: "compiler_unavailable", reason: "no_node" }))
    const e = await reject(api.compiler.compile(ID, 1))
    expect(e.kind).toBe("compiler_unavailable")
    expect(JSON.stringify(e)).not.toContain("tok-secret-123")
  })
})

describe("readers", () => {
  it("reads the status, with stages always empty", () => {
    const s = readStatus({ available: false, reason: "no_node", engine: "e", subjects: ["physics"], stages: ["parse"], limits: { seconds: 10 }, ai: { available: false, reason: "no_api_key" } })
    expect(s.available).toBe(false)
    expect(s.reason).toBe("no_node")
    expect(s.ai.reason).toBe("no_api_key")
  })
  it("reads words, questions with readings and where, stale and kept", () => {
    const c = readCompilation({ ...compilation, words: [{ seq: 1, kind: "answer", given: "button", state: "set-aside", reason: "undone", say: "x" }, { seq: 2, state: "something-new" }], questions: [{ object_id: OBJ, kind: "reading", text: "Which?", why: "5 or 9", readings: [{ number: 1, label: "whole", latex: "\\frac{1}{x}", speech: "one over x" }], where: [{ object_id: OBJ, part: "den" }, { text: "x" }, { nope: 1 }] }], stale: [{ object_id: OBJ, why: "new force" }], kept_as_edited: [OBJ] })
    expect(c.words[0]).toMatchObject({ kind: "answer", given: "button", state: "set-aside" })
    expect(c.words[1].state).toBe("not-compiled")
    expect(c.questions[0].where).toEqual([{ object_id: OBJ, part: "den" }, { text: "x" }])
    expect(c.stale[0].why).toBe("new force")
    expect(c.kept_as_edited).toEqual([OBJ])
  })
  it("reads a done answer, a speech text, a provenance and held changes", () => {
    expect(readDone(done).changed).toEqual([OBJ])
    expect(readSpeech({ object_id: OBJ, level: "brief", text: "t", from: "compiler", validation: { state: "consistent", verdict: "verified" } }).from).toBe("compiler")
    expect(readProvenance({ object_id: OBJ, transform: "T2", actor: "compiler", made_by_hand: false, sources: [{ seq: 1, span: [0, 3], text: "abc", kind: "dictation", given: "words", language: "ta" }, { seq: 2, span: [5, 1] }], derived_from: [{ object_id: OBJ }] }).sources.length).toBe(1)
    const [t] = readTransformations({ items: [{ id: "cut-1", object_id: OBJ, what: "cut", class: "T3", status: "held", actor: "ai_proposal", before: "a", after: "b", reasons: ["r"], decisions: ["accept", "bogus", "reject"], by: "Simulated polish" }] })
    expect(t.decisions).toEqual(["accept", "reject"])
  })
})

describe("words for the compiler", () => {
  it("never shows Verified for what an AI wrote, and shows what the server says otherwise", () => {
    const base = { validation: { state: "consistent", verdict: "verified", checks: [] }, provenance: { transform: "T1", actor: "student", sources: [] } }
    expect(verdictFor(base).word).toBe("Verified")
    expect(verdictFor({ ...base, provenance: { transform: "T4", actor: "ai_proposal", sources: [] } })).toMatchObject({ word: "Not checked", downgraded: true })
    expect(verdictFor({ ...base, validation: { ...base.validation, verdict: "<b>" } }).word).toBe("Not checked")
    expect(verdictFor({ ...base, validation: { ...base.validation, verdict: "consistent" } }).word).toBe("Consistent")
    expect(verdictFor({ ...base, validation: { ...base.validation, verdict: "conflict" } }).word).toBe("Conflict found")
  })
  it("names checks and classes in words, and unknown ones neutrally", () => {
    expect(checkerWords("units.dimensions@1")).toMatch(/units/i)
    expect(checkerWords("brand.new@9")).toBe("Check “brand.new@9”")
    expect(classWords("T2")).toMatch(/closed list/)
    expect(classWords(null)).toBe("Not classified")
  })
  it("names the checkers the real service sends by family, never as a raw quoted id", () => {
    // ids seen on the real service (backend/compiler/golden.json run on 28ad787)
    for (const id of ["cas.du=u′dx@1", "cas.v′=dv@1", "cas.u·dv=integrand@1", "cas.derivative=integrand@1", "fbd.vector-sum=ΣF@1", "graph.slope=a@1", "music.raga-membership@1", "music.meter-rational-sum@1", "music.staff-matches-events@1", "code.cfg-compare@1", "code.tests@1", "code.localise-ochiai@1", "writing.facts@1", "units.table@1", "oral.rubric@1", "ambiguity@1", "parser@1", "notation.wellformed@1"]) {
      expect(checkerWords(id), id).not.toMatch(/^Check “/)
    }
    expect(checkerWords("cas.du=u′dx@1")).toBe("Algebra, worked out again by computation: du=u′dx")
    expect(checkerWords("code.brand-new@3")).toBe("Code: brand-new")
    expect(checkerWords("alien.thing@1")).toBe("Check “alien.thing@1”")
  })
  it("says which objects a command removed, by the name they had", () => {
    const obj = (id: string, position: number) => ({ id, kind: "equation", title: "", description: "", payload: {}, spoken_names: [], position, provenance: { transform: null, actor: "student", sources: [] }, validation: { state: "not-validated", verdict: "unchecked", checks: [] } })
    const text = describeDone({ document: doc as never, compilation: compilation as never, changed: ["gone", "kept"], rechecked: [], took_ms: null }, [obj("kept", 1)], [obj("gone", 2), obj("kept", 1)])
    expect(text).toBe("Changed: Equation 1. Removed: Equation 2.")
  })
  it("finds a readable difference, word by word, and says when texts are too long", () => {
    expect(diffWords("the cat sat", "the dog sat")).toEqual([{ text: "the ", kind: "same" }, { text: "cat", kind: "removed" }, { text: "dog", kind: "added" }, { text: " sat", kind: "same" }])
    expect(diffWords("a", "a")).toEqual([{ text: "a", kind: "same" }])
    expect(diffWords("w ".repeat(500), "x")).toBeNull()
  })
})

describe("the stub, as a stand-in", () => {
  it("answers the same shapes the client reads", async () => {
    const stub = createStub()
    const token = stub.token()
    const api = createApiClient({ baseUrl: "http://api.test", getToken: () => token, fetchImpl: asFetch(async (u: string, init: RequestInit) => { const url = new URL(u); const r = await stub.handle({ method: init.method ?? "GET", url: `${url.pathname}${url.search}`, headers: Object.fromEntries(Object.entries(init.headers as object).map(([k, v]) => [k.toLowerCase(), String(v)])), body: init.body ? String(init.body) : null }); return new Response(JSON.stringify(r.body), { status: r.status }) }) })
    const made = await api.documents.create({ title: "T", subject: "physics", words: "A block" }, "key-1")
    const r = await api.compiler.compile(made.id, made.version)
    expect(r.compilation.compiled).toBe(true)
    expect(r.document.objects.length).toBe(1)
    expect((await api.compiler.compilation(made.id)).words[0].state).toBe("read")
    const e = await reject(api.compiler.compile(made.id, 1))
    expect(e.kind).toBe("stale_base")
  })
})

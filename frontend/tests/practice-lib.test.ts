import { deflateRawSync } from "node:zlib"
import { describe, expect, it, vi } from "vitest"
import { ApiError, errorFromResponse, waitWords } from "@/lib/api/errors"
import { errorWords } from "@/lib/documents/messages"
import { createApiClient } from "@/lib/api/client"
import { filenameFromDisposition, readAbout, readZipEntry, safeFilename, sha256Hex } from "@/lib/files"
import { readClosed, readConsent, readDefenceSession, readGraph } from "@/lib/api/practice"
import { SignInError } from "@/lib/auth/types"

const headers = (o: Record<string, string>) => ({ get: (n: string) => o[n] ?? o[n.toLowerCase()] ?? null })

describe("429 and the other new errors", () => {
  it("reads Retry-After from the header first, then from the body, and clamps it", () => {
    expect(errorFromResponse(429, { code: "rate_limited", kind: "export", retry_after: 30 }, headers({ "Retry-After": "7" })).retryAfter).toBe(7)
    expect(errorFromResponse(429, { code: "rate_limited", kind: "export", retry_after: 30 }).retryAfter).toBe(30)
    expect(errorFromResponse(429, { retry_after: 0 }).retryAfter).toBe(1)
    expect(errorFromResponse(429, {}, headers({ "Retry-After": "999999999" })).retryAfter).toBe(86_400)
    expect(errorFromResponse(429, {}, headers({ "Retry-After": "soon" })).retryAfter).toBeUndefined()
    const now = 1_700_000_000_000
    expect(errorFromResponse(429, {}, headers({ "Retry-After": new Date(now + 12_000).toUTCString() }), now).retryAfter).toBe(12)
  })
  it("says the wait in words, names what was limited, and promises nothing it does not know", () => {
    const e = errorFromResponse(429, { code: "rate_limited", kind: "export", retry_after: 12 }, headers({ "Retry-After": "12" }))
    expect(e.kind).toBe("rate_limited")
    expect(e.status).toBe(429)
    expect(e.rateKind).toBe("export")
    expect(e.message).toMatch(/Too many exports in a short time\. Wait 12 seconds, then try again\. Nothing was changed, and what you typed is kept\./)
    expect(errorWords(e)).toBe(e.message)
    expect(errorFromResponse(429, {}).message).toMatch(/Wait a little while,/)
    expect(errorFromResponse(429, { kind: "<script>" }).rateKind).toBeUndefined()
    expect(e.retryable).toBe(false) // nothing retries it by itself
  })
  it("words a wait", () => {
    expect(waitWords(1)).toBe("1 second")
    expect(waitWords(45)).toBe("45 seconds")
    expect(waitWords(600)).toBe("about 10 minutes")
    expect(waitWords(7200)).toBe("about 2 hours")
    expect(waitWords(undefined)).toBe("a little while")
  })
  it("keeps 409 consent_needed and stale_notice apart from stale_base", () => {
    const c = errorFromResponse(409, { code: "consent_needed", notice_version: "v1" })
    expect([c.kind, c.noticeVersion]).toEqual(["consent_needed", "v1"])
    const n = errorFromResponse(409, { code: "stale_notice", notice: { version: "v2", text: "New words." } })
    expect([n.kind, n.notice]).toEqual(["stale_notice", { version: "v2", text: "New words." }])
    expect(errorFromResponse(409, { code: "stale_base", head_version: 4 }).kind).toBe("stale_base")
  })
  it("gives each export and defence refusal its own kind", () => {
    const d = errorFromResponse(422, { code: "defence_refused", reason: "no_questions", detail: "Nothing raised one.", left_out: [{ question: "q", why: "open" }] })
    expect([d.kind, d.reasonCode, d.detail, d.leftOut]).toEqual(["defence_refused", "no_questions", "Nothing raised one.", [{ question: "q", why: "open" }]])
    expect(errorWords(d)).toMatch(/Nothing in this document raises a question/)
    expect(errorFromResponse(422, { code: "unparseable", object_ids: ["a", "b"] }).objectIds).toEqual(["a", "b"])
    expect(errorWords(errorFromResponse(422, { code: "unparseable", object_ids: ["a"] }))).toMatch(/1 object affected/)
    expect(errorFromResponse(422, { code: "unsupported_glyphs", characters: ["☃"] }).characters).toEqual(["☃"])
    expect(errorFromResponse(422, { code: "unsafe_content" }).kind).toBe("unsafe_content")
    const x = errorFromResponse(503, { code: "export_unavailable", reason: "no_pandoc" })
    expect([x.kind, x.reasonCode]).toEqual(["export_unavailable", "no_pandoc"])
    expect(errorWords(x)).toMatch(/Pandoc is not installed.*LaTeX, HTML and Markdown may still work/)
    expect(errorWords(errorFromResponse(503, { code: "export_unavailable", reason: "renderer_no_node" }))).toMatch(/DOCX and PDF do not need it/)
    expect(errorFromResponse(504, { code: "export_timeout" }).kind).toBe("export_timeout")
    expect(errorFromResponse(500, { code: "export_failed" }).kind).toBe("export_failed")
    expect(errorFromResponse(503, { code: "erasing_unavailable" }).kind).toBe("erasing_unavailable")
    expect(errorFromResponse(503, { code: "busy" }).kind).toBe("unavailable")
    expect(errorWords(errorFromResponse(403, { code: "policy_forbidden" }))).toMatch(/examination sitting is open/)
  })
  it("knows the new limits by name", () => {
    for (const limit of ["export_blocks", "export_bytes", "export_size", "consents", "defence_sessions", "defence_answers", "graph_nodes", "graph_edges", "graph_evidence", "graph_labels", "graph_same_edge"]) {
      const e = errorFromResponse(422, { code: "limit_reached", limit, max: 9 })
      expect(e.limit, limit).toBe(limit)
      expect(errorWords(e), limit).not.toMatch(/what one account may keep/)
    }
  })
  it("makes the sign-in say the wait too", () => {
    expect(new SignInError("rate_limited", 20).message).toMatch(/Wait 20 seconds/)
  })
})

describe("saving files safely", () => {
  it("reads the name from Content-Disposition, preferring the UTF-8 one", () => {
    expect(filenameFromDisposition(`attachment; filename="a.docx"; filename*=UTF-8''My%20paper.docx`)).toBe("My paper.docx")
    expect(filenameFromDisposition(`attachment; filename="plain name.pdf"`)).toBe("plain name.pdf")
    expect(filenameFromDisposition(null)).toBeNull()
  })
  it("never lets a name leave its folder, hide, or become a device, and always ends with the extension asked for", () => {
    expect(safeFilename("../../etc/passwd", "scribe", "md")).toBe("passwd.md")
    expect(safeFilename("C:\\Users\\x\\paper.docx", "scribe", "docx")).toBe("paper.docx")
    expect(safeFilename(".hidden", "scribe", "tex")).toBe("hidden.tex")
    expect(safeFilename("CON", "scribe", "html")).toBe("_CON.html")
    expect(safeFilename("a\u0000b\u202ec<>:\"|?*.pdf", "scribe", "pdf")).toBe("abc_______.pdf")
    expect(safeFilename("", "scribe-export", "pdf")).toBe("scribe-export.pdf")
    expect(safeFilename(null, "scribe-export", "pdf")).toBe("scribe-export.pdf")
    expect(safeFilename("x".repeat(300), "s", "md").length).toBe(103)
    expect(safeFilename("paper.exe", "scribe", "pdf")).toBe("paper.exe.pdf")
  })
  it("computes the SHA-256 that the server states", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
  })
})

function zipOf(files: Record<string, string>, deflate: boolean): Uint8Array {
  const parts: number[][] = []
  const central: number[][] = []
  let offset = 0
  const le = (n: number, bytes: number) => Array.from({ length: bytes }, (_, i) => (n >>> (8 * i)) & 0xff)
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text)
    const data = deflate ? deflateRawSync(raw) : raw
    const n = Buffer.from(name)
    const local = [...le(0x04034b50, 4), ...le(20, 2), ...le(0, 2), ...le(deflate ? 8 : 0, 2), ...le(0, 4), ...le(0, 4), ...le(data.length, 4), ...le(raw.length, 4), ...le(n.length, 2), ...le(0, 2), ...n, ...data]
    central.push([...le(0x02014b50, 4), ...le(20, 2), ...le(20, 2), ...le(0, 2), ...le(deflate ? 8 : 0, 2), ...le(0, 4), ...le(0, 4), ...le(data.length, 4), ...le(raw.length, 4), ...le(n.length, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(offset, 4), ...n])
    parts.push(local)
    offset += local.length
  }
  const dir = central.flat()
  const end = [...le(0x06054b50, 4), ...le(0, 2), ...le(0, 2), ...le(central.length, 2), ...le(central.length, 2), ...le(dir.length, 4), ...le(offset, 4), ...le(0, 2)]
  return Uint8Array.from([...parts.flat(), ...dir, ...end])
}

describe("reading about.json from a part of the data", () => {
  const next = "00000000-0000-4000-8000-000000000abc"
  const about = JSON.stringify({ made_at: "2026-12-01T00:00:00Z", complete: false, next, what: "Everything." })
  it.each([true, false])("reads a ZIP the way Python writes it (deflated: %s)", async (deflate) => {
    const zip = zipOf({ "account.json": "{}".repeat(500), [`documents/${next}.json`]: "{}", "about.json": about }, deflate)
    expect(await readAbout(zip)).toEqual({ complete: false, next })
    expect(new TextDecoder().decode((await readZipEntry(zip, "about.json"))!)).toBe(about)
    expect(await readZipEntry(zip, "missing.json")).toBeNull()
  })
  it("says the last part is the last", async () => {
    expect(await readAbout(zipOf({ "about.json": JSON.stringify({ complete: true, next: null }) }, true))).toEqual({ complete: true, next: null })
  })
  it("returns null, never a guess, when it cannot tell", async () => {
    expect(await readAbout(new Uint8Array([1, 2, 3]))).toBeNull()
    expect(await readAbout(zipOf({ "other.json": "{}" }, false))).toBeNull()
    expect(await readAbout(zipOf({ "about.json": "nope" }, false))).toBeNull()
    expect(await readAbout(zipOf({ "about.json": JSON.stringify({ complete: false, next: "../../x" }) }, false))).toBeNull()
    expect(await readAbout(zipOf({ "about.json": JSON.stringify({ complete: "yes" }) }, false))).toBeNull()
  })
  it("refuses an entry that claims to be huge", async () => {
    await expect(readZipEntry(zipOf({ "about.json": "x".repeat(2000) }, false), "about.json", 1000)).rejects.toThrow()
  })
})

describe("the answers are checked", () => {
  it("reads a graph and turns a wrong shape into a protocol error", () => {
    const notice = { version: "v1", text: "Words." }
    const g = readGraph({ consent: { granted: true, notice_version: "v1", at: "t", notice }, meaning: { encountered: "e" }, nodes: [{ id: "n", label: "L", subject: null, note: "", version: 1, state: "bogus", counts: {}, evidence: [] }], edges: [] })
    expect(g.nodes[0].state).toBeNull()
    expect(g.meaning.encountered).toBe("e")
    expect(() => readGraph({ nodes: 1 })).toThrow(ApiError)
    expect(() => readConsent({ granted: "yes" })).toThrow(ApiError)
    expect(() => readClosed({ closed: false })).toThrow(ApiError)
  })
  it("has no score, no percentage and no pass or fail in a defence session", () => {
    const s = readDefenceSession({ id: "s", document_id: "d", document_version: 2, document_title: "T", subject: "physics", created_at: "t", experimental: true, label: "Experimental", left_out: [], score: 9, passed: true, questions: [], answers: [{ id: "a", question: "q", text: "I said it.", language: "en", created_at: "t", feedback: { read: true, score: 1, points: [{ id: "p", name: "N", present: true, quotes: ["said"], hint: null }, { id: "q", name: "M", present: null, quotes: [], hint: "h" }] } }] })
    expect(JSON.stringify(s)).not.toMatch(/score|passed|percent|grade/i)
    expect(s.answers[0].feedback.points.map((p) => p.present)).toEqual([true, null])
  })
})

describe("the file path of the client", () => {
  it("sends the bearer token in a header, never in the URL, and returns bytes and the readable headers", async () => {
    const seen: { url: string; auth: string | undefined }[] = []
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      seen.push({ url: String(url), auth: (init?.headers as Record<string, string>).Authorization })
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="a.pdf"', "X-Content-SHA256": "ab", "X-Scribe-Typed-Equations": "2" } })
    })
    const api = createApiClient({ baseUrl: "http://localhost:9", getToken: () => "SECRET-TOKEN", fetchImpl: fetchImpl as unknown as typeof fetch })
    const out = await api.exports.document("d1", 3, "pdf", true)
    expect(Array.from(out.bytes)).toEqual([1, 2, 3])
    expect([out.disposition, out.sha256, out.typedEquations]).toEqual(['attachment; filename="a.pdf"', "ab", 2])
    expect(seen[0].url).toBe("http://localhost:9/api/v1/documents/d1/export")
    expect(seen[0].url).not.toMatch(/SECRET/)
    expect(seen[0].auth).toBe("Bearer SECRET-TOKEN")
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toEqual({ base_version: 3, format: "pdf", appendix: true })
  })
  it("reads an error of a file call as the problem it is, with Retry-After", async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ code: "rate_limited", kind: "export", retry_after: 5 }), { status: 429, headers: { "Content-Type": "application/problem+json", "Retry-After": "5" } })
    const api = createApiClient({ baseUrl: "http://localhost:9", getToken: () => "t", fetchImpl: fetchImpl as unknown as typeof fetch })
    await expect(api.exports.document("d1", 3, "docx", false)).rejects.toMatchObject({ kind: "rate_limited", retryAfter: 5, rateKind: "export" })
    await expect(api.account.data("00000000-0000-4000-8000-000000000abc")).rejects.toMatchObject({ kind: "rate_limited" })
  })
})

describe("a file name that the service did not clean (found on the real service)", () => {
  it("prefers the cleaned plain name over a UTF-8 name with slashes and angle brackets, and keeps a clean UTF-8 name (Tamil)", () => {
    const hostile = `attachment; filename="img-src-x-Slope-b-bold.md"; filename*=UTF-8''%3Cimg%20src%3Dx%3ESlope%20%26%20%3Cb%3Ebold%3C/b%3E.md`
    expect(safeFilename(filenameFromDisposition(hostile), "scribe-export", "md")).toBe("img-src-x-Slope-b-bold.md")
    const tamil = `attachment; filename="Tamil-physics.docx"; filename*=UTF-8''${encodeURIComponent("சாய்தளம் Tamil physics.docx")}`
    expect(safeFilename(filenameFromDisposition(tamil), "scribe-export", "docx")).toBe("சாய்தளம் Tamil physics.docx")
    expect(safeFilename(filenameFromDisposition(`attachment; filename*=UTF-8''%3Cb%3E.md`), "scribe-export", "md")).toBe("_b_.md") // no plain name to fall back to
  })
})

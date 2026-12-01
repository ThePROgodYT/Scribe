import { afterEach, describe, expect, it } from "vitest"
import { ExamError, createExamsApi, examErrorFrom, readExam } from "@/lib/api/exams"
import { examWords, timeAnnouncement, clockText, spokenTime, examsOffWords } from "@/lib/exam/words"
import { apiFor, installExam, person, resetExam, started } from "./support/exam-support"

afterEach(resetExam)

describe("what an exam refusal keeps", () => {
  const h = { get: () => null }
  it("keeps the code, reason, state and words_kept that the contract gives, and no body", () => {
    const e = examErrorFrom(423, { code: "session_closed", state: "paused", words_kept: true, detail: "secret words" }, h)
    expect([e.status, e.code, e.state, e.wordsKept]).toEqual([423, "session_closed", "paused", true])
    expect(e.message).not.toMatch(/secret/)
    expect(examErrorFrom(403, { code: "policy_forbidden", reason: "token_revoked" }, h).reason).toBe("token_revoked")
    expect(examErrorFrom(403, { code: "exam_in_progress" }, h).inProgress).toBe(true)
    expect(examErrorFrom(409, { code: "connected_elsewhere" }, h).code).toBe("connected_elsewhere")
    expect(examErrorFrom(409, { code: "exam_refused", reason: "candidate_not_ready" }, h).reason).toBe("candidate_not_ready")
    expect(examErrorFrom(409, { code: "stale_notice", notice: { version: "v9", closed: "c", recorded: ["a"], not_recorded: [], never: [], kept: "k" } }, h).notice?.version).toBe("v9")
    expect(examErrorFrom(403, { code: "policy_forbidden", reason: "not_examiner" }, h).notExaminer).toBe(true)
  })
  it("says when the outcome of a call is unknown", () => {
    expect(new ExamError("network", null).unknownOutcome).toBe(true)
    expect(new ExamError("timeout", null).unknownOutcome).toBe(true)
    expect(examErrorFrom(503, { code: "busy" }, h).unknownOutcome).toBe(true)
    expect(examErrorFrom(500, {}, h).unknownOutcome).toBe(true)
    expect(examErrorFrom(409, { code: "connected_elsewhere" }, h).unknownOutcome).toBe(false)
    expect(examErrorFrom(423, { code: "session_closed", words_kept: false }, h).unknownOutcome).toBe(false)
  })
  it("has words for every refusal of the contract, none of which quote the server", () => {
    const cases: [number, Record<string, unknown>][] = [
      [403, { code: "policy_forbidden", reason: "token_revoked" }], [403, { code: "policy_forbidden", reason: "not_examiner" }], [403, { code: "policy_forbidden", reason: "own_exam" }],
      [403, { code: "exam_in_progress" }], [409, { code: "connected_elsewhere" }], [409, { code: "exam_refused", reason: "candidate_busy" }], [409, { code: "exam_refused", reason: "joined" }],
      [423, { code: "session_closed", state: "closed", words_kept: false }], [423, { code: "session_closed", state: "paused", words_kept: true }], [413, { code: "payload_too_large", words_kept: true }], [404, { code: "not_found" }], [503, { code: "exams_unavailable", reason: "disabled" }],
    ]
    for (const [status, body] of cases) {
      const w = examWords(examErrorFrom(status, { ...body, detail: "LEAK" }, { get: () => null }))
      expect(w.length).toBeGreaterThan(20)
      expect(w).not.toMatch(/LEAK|undefined|\[object/)
    }
    expect(examWords(examErrorFrom(423, { code: "session_closed", state: "closed", words_kept: false }, h))).toMatch(/not kept by the server/)
    expect(examWords(examErrorFrom(403, { code: "policy_forbidden", reason: "not_examiner" }, h))).toMatch(/administrator/)
    expect(examsOffWords("disabled")).toMatch(/switched off/)
  })
})

describe("the exams client", () => {
  it("sends the policy token only as X-Scribe-Policy, never in a URL, and never credentials", async () => {
    const { stub, seen, fetch } = installExam()
    const w = await started(fetch, stub)
    const tok = (await w.ca.connect(w.id, false)).token!
    await w.ca.question(w.id, "q1", tok)
    await w.ca.words(w.id, "q1", { text: "hello", client_seq: 1 }, tok)
    const withToken = seen.filter((s) => s.headers["x-scribe-policy"])
    expect(withToken.length).toBe(2)
    for (const s of seen) {
      expect(s.url).not.toContain(tok)
      expect(JSON.stringify(s.body ?? {})).not.toContain(tok)
      if (!s.headers["x-scribe-policy"]) expect(Object.values(s.headers).join(" ")).not.toContain(tok)
    }
    expect(seen.every((s) => s.path.startsWith("/api/v1/exams"))).toBe(true)
  })
  it("sends Idempotency-Key where the contract asks, and not on a plain read", async () => {
    const { stub, seen, fetch } = installExam()
    const w = await started(fetch, stub, { start: false })
    expect(seen.find((s) => s.method === "POST" && s.path === "/api/v1/exams")?.headers["idempotency-key"]).toBe("key-create-1")
    expect(seen.filter((s) => s.path.endsWith("/questions") && s.method === "POST").every((s) => !!s.headers["idempotency-key"])).toBe(true)
    await w.ex.read(w.id)
    expect(seen.at(-1)?.headers["idempotency-key"]).toBeUndefined()
  })
  it("a repeat of a call with its key does not make a second exam, and a network failure is a typed error", async () => {
    const { stub, fetch } = installExam()
    const examiner = person(stub, "examiner")
    stub.examiners.add(examiner.id)
    const ex = apiFor(fetch, examiner)
    const a = await ex.create({ title: "T", mode: "scribe", base_minutes: 30 }, "same-key")
    const b = await ex.create({ title: "T", mode: "scribe", base_minutes: 30 }, "same-key")
    expect(b.id).toBe(a.id)
    expect(stub.exams.size).toBe(1)
    stub.fault({ test: () => true, when: "before", times: 1, as: "network" })
    await expect(ex.read(a.id)).rejects.toMatchObject({ kind: "network" })
  })
  it("tells an account that is not an examiner, and reads what comes back with care", async () => {
    const { stub, fetch } = installExam()
    const p = person(stub, "plain")
    const api = apiFor(fetch, p)
    await expect(api.create({ title: "T", mode: "scribe", base_minutes: 30 }, "k")).rejects.toMatchObject({ notExaminer: true })
    const s = await api.status()
    expect(s.examiner).toBe(false)
    expect(() => readExam({ id: "x", role: "who", mode: "scribe", state: "live", paper: {}, timing: {} })).toThrow(ExamError)
  })
})

describe("time in words", () => {
  it("counts for the eye and says it in words", () => {
    expect(clockText(65_000)).toBe("1:05")
    expect(clockText(3_725_000)).toBe("1:02:05")
    expect(clockText(100)).toBe("0:01")
    expect(spokenTime(3_600_000 + 5 * 60_000)).toBe("1 hour 5 minutes")
    expect(spokenTime(30_000)).toBe("30 seconds")
  })
  it("announces each key moment once, never when off, and every five minutes only when asked", () => {
    expect(timeAnnouncement(301_000, 299_000, "key")).toBe("5 minutes left.")
    expect(timeAnnouncement(299_000, 298_000, "key")).toBeNull()
    expect(timeAnnouncement(301_000, 299_000, "off")).toBeNull()
    expect(timeAnnouncement(25 * 60_000 + 5, 24 * 60_000 + 59_000, "key")).toBeNull()
    expect(timeAnnouncement(25 * 60_000 + 5, 24 * 60_000 + 59_000, "five")).toBe("25 minutes left.")
    expect(timeAnnouncement(61_000, 59_000, "key")).toBe("1 minute left.")
  })
})

void createExamsApi

/**
 * A STAND-IN for the exams API of M15B (backend/README.md "Exams (M15B)"), written from the contract and nothing else. It is not the real service: it has no
 * database, no compiler, no signatures. What it does keep faithful, because the page depends on it: who may call what (examiner / candidate / neither: 404), the
 * states and what each allows, the invitation code (one use, expiry, the same refusal for unknown/used/expired), `ready` and the notice version, `connect` with
 * `connected_elsewhere` and `take_over`, the policy token (missing / invalid / revoked), server time from a clock of its own (`advance`), `time_up` that submits
 * nothing, words with `client_seq` that repeat as `replayed` and never twice, `worked` false for words it cannot work on, the two-step submit that any other
 * input cancels, 423/413 with `words_kept`, 403 `exam_in_progress` on every other endpoint while an account sits, and no verdict anywhere.
 *
 * Runs under Node's type stripping too (tests/support/exam-stub-server.mjs): no enums, no parameter properties.
 */
export type Req = { method: string; url: string; headers: Record<string, string>; body: string | null }
export type Res = { status: number; body: unknown; headers?: Record<string, string>; drop?: boolean }
type Json = Record<string, any>

export const NOTICE = {
  version: "2026-12-exam-1",
  closed: "While you sit the exam, everything else in this account is closed on every device: documents, oral defence, the knowledge graph, exports, your data and closing the account. It opens again when you submit, when the examiner closes the sitting, or 24 hours after the start. Your settings stay open.",
  recorded: ["Every word you give, exactly, with the time, and how it was given.", "Start, pauses, time, submission and sign-off.", "When this page said that it lost or got back the focus, or the network."],
  not_recorded: ["No camera and no sound.", "No keystrokes and no timing of typing.", "No screen, no other pages or programs."],
  never: ["Nothing is submitted for you. When the time is up, input closes and you can still submit.", "Nothing is checked, corrected, suggested or graded. Questions are about notation only."],
  kept: "The exam's record is kept for the examining body, also after your account is closed.",
}
const OPEN = ["live", "paused", "time_up"]
const MIN = 60_000

export type Fault = { test: (r: { method: string; path: string; body: Json | null }) => boolean; when: "before" | "after"; times: number; as: "network" | "status"; status?: number; body?: Json }

export function createExamStub(opts: { codes?: () => string } = {}) {
  let t = 1_000_000 // the server's own clock, in ms; only `advance` moves it
  let n = 0
  const users = new Map<string, { id: string; email: string }>() // token -> user
  const examiners = new Set<string>()
  const exams = new Map<string, Json>()
  const keys = new Map<string, { hash: string; id: string }>()
  const locks = new Map<string, string>() // user -> exam
  const seen: { method: string; path: string; body: Json | null; headers: Record<string, string> }[] = []
  const hooks = { faults: [] as Fault[], delay: 0, examsOff: null as string | null, noCompiler: false }
  const uid = (email: string) => {
    let h = 0
    for (const c of email) h = (h * 31 + c.charCodeAt(0)) >>> 0
    return `00000000-0000-4000-8000-${h.toString(16).padStart(12, "0")}`
  }
  const problem = (status: number, code: string, extra: Json = {}): Res => ({ status, body: { type: "about:blank", title: code, status, code, ...extra } })
  const forbidden = (reason: string) => problem(403, "policy_forbidden", { reason })
  const notFound = () => problem(404, "not_found")
  const hash = (v: unknown) => JSON.stringify(v)

  function signIn(email: string): { access_token: string; expires_at: number; expires_in: number; user: { id: string; email: string } } {
    const user = { id: uid(email), email }
    const token = `tok-${user.id}`
    users.set(token, user)
    return { access_token: token, expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user }
  }
  const token = (id: string, email = `${id}@example.test`) => { const tk = `tok-${id}`; users.set(tk, { id, email }); return tk }

  // ---- the exam's clock
  function used(e: Json): number { return e.usedMs + (e.running ? t - e.since : 0) }
  function total(e: Json): number { return (e.base + comp(e)) * MIN + e.extra * MIN }
  function comp(e: Json): number { return e.compMinutes ?? (e.base / 60) * 20 }
  function tick(e: Json): void {
    if (e.state === "live" && total(e) - used(e) <= 0) { e.usedMs = total(e); e.running = false; e.state = "time_up"; log(e, "time_up", "system") }
  }
  function timing(e: Json) {
    tick(e)
    return { totalMs: total(e), usedMs: Math.min(used(e), total(e)), remainingMs: Math.max(0, total(e) - used(e)), running: e.running, extra: e.extra, rule: e.compMinutes == null ? "20 minutes an hour of extra time" : `${e.compMinutes} minutes of extra time` }
  }
  function log(e: Json, kind: string, actor: string, more: Json = {}): void { e.log.push({ seq: e.log.length + 1, kind, actor, ...more }) }
  function release(e: Json): void {
    if (e.candidate && locks.get(e.candidate) === e.id) locks.delete(e.candidate)
    e.current = null
  }

  function view(e: Json, role: "examiner" | "candidate"): Json {
    tick(e)
    const started = !["draft", "questions_approved"].includes(e.state)
    const out: Json = {
      id: e.id, role, mode: e.mode, state: e.state, paper: { title: e.title, examiningBody: e.body, mode: e.mode, baseMinutes: e.base, compensatoryMinutes: comp(e), compensatoryRule: e.compMinutes == null ? "20 minutes an hour" : null },
      timing: timing(e), awaitingSubmitConfirm: e.pending, joined: !!e.candidate, ready_at: e.readyAt === null ? null : new Date(e.readyAt).toISOString(), started_at: e.startedAt === null ? null : new Date(e.startedAt).toISOString(),
      closes_at: null, check_mark: e.id.replace(/-/g, "").slice(0, 8).toUpperCase(),
    }
    if (role === "examiner" || started) out.questions = e.questions.map((q: Json) => ({ id: q.id, number: q.number, text: q.text, ...(q.marks != null ? { marks: q.marks } : {}), module: q.module, document_id: `${e.id}.${q.id}`, ...(role === "examiner" ? { approved: q.approved } : {}) }))
    if (role === "examiner") Object.assign(out, { candidate: e.candName, log: { count: e.log.length, head: e.log.length ? `h${e.log.length}` : null } })
    else Object.assign(out, { candidate: e.candName, notice: NOTICE, connected: e.current !== null })
    return out
  }
  const listed = (e: Json, role: string) => ({ id: e.id, role, title: e.title, mode: e.mode, state: (tick(e), e.state), candidate: e.candName || null, joined: !!e.candidate, created_at: new Date(e.created).toISOString(), started_at: e.startedAt === null ? null : new Date(e.startedAt).toISOString() })

  const answerOf = (a: Json) => ({ objects: a.objects, withheld: 0, expects: a.expects, can_undo: a.objects.length > 0, can_redo: false })
  const questionView = (e: Json, qid: string) => { const a = e.answers[qid]; return { question_id: qid, state: e.state, words: a.words, head_seq: a.ops, withheld: 0, answer: answerOf(a) } }

  function bad(field: string, msg: string): Res { return { status: 422, body: { code: "validation_error", title: "validation_error", status: 422, errors: [{ loc: ["body", field], msg }] } } }

  async function handle(r: Req): Promise<Res> {
    const url = new URL(r.url, "http://stub")
    const path = url.pathname
    const body: Json | null = r.body ? JSON.parse(r.body) : null
    seen.push({ method: r.method, path, body, headers: r.headers })
    if (hooks.delay) await new Promise((res) => setTimeout(res, hooks.delay))
    const fault = hooks.faults.find((f) => f.times > 0 && f.test({ method: r.method, path, body }))
    if (fault && fault.when === "before") { fault.times--; return fault.as === "network" ? { status: 0, body: null, drop: true } : { status: fault.status ?? 503, body: fault.body ?? { code: "busy" } } }
    const res = await route(r, path, body)
    if (fault && fault.when === "after") { fault.times--; return fault.as === "network" ? { status: 0, body: null, drop: true } : { status: fault.status ?? 503, body: fault.body ?? { code: "busy" } } }
    return res
  }

  async function route(r: Req, path: string, body: Json | null): Promise<Res> {
    if (path === "/api/v1/ready" || path === "/api/v1/health") return { status: 200, body: { ok: true } }
    if (path === "/api/v1/auth/dev/sign-in" && r.method === "POST") return { status: 200, body: signIn(String(body?.email ?? "")) }
    const bearer = /^Bearer (.+)$/.exec(r.headers.authorization ?? "")?.[1]
    const user = bearer ? users.get(bearer) : undefined
    if (!user) return { status: 401, body: { code: "unauthenticated", reason: "missing" } }
    if (path === "/api/v1/me") return { status: 200, body: { id: user.id, email: user.email, display_name: user.email.split("@")[0], version: 1, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" } }
    if (path === "/api/v1/me/preferences") return { status: 200, body: { appearance: "light", density: "comfortable", high_contrast: false, reduced_motion: false, larger_text: false, spoken_feedback: false, speech_rate: 1, input_language: "en", output_language: "en", interface_language: "en", semantic_lock: true, knowledge_graph_visible: false, version: 1, updated_at: "2026-01-01T00:00:00Z" } }
    const locked = locks.get(user.id)
    if (!path.startsWith("/api/v1/exams")) return locked && tickLocked(locked) ? problem(403, "exam_in_progress") : problem(404, "not_found")
    if (hooks.examsOff) return r.method === "GET" && path === "/api/v1/exams" ? { status: 200, body: { available: false, reason: hooks.examsOff, notice: NOTICE, modules: [], modes: ["scribe", "assessment"], examiner: false, sitting: null, exams: [], limits: {} } } : problem(503, "exams_unavailable", { reason: hooks.examsOff })
    const rest = path.slice("/api/v1/exams".length).split("/").filter(Boolean).map(decodeURIComponent)
    const m = r.method
    if (rest.length === 0 && m === "GET") {
      const mine = [...exams.values()].filter((e) => e.examiner === user.id || e.candidate === user.id).filter((e) => !locked || e.id === locked)
      return { status: 200, body: { available: true, reason: null, compiler: !hooks.noCompiler, examiner: examiners.has(user.id), sitting: locked && tickLocked(locked) ? locked : null, exams: mine.map((e) => listed(e, e.examiner === user.id ? "examiner" : "candidate")), notice: NOTICE, modules: ["maths", "physics", "music", "code", "writing"], modes: ["scribe", "assessment"], limits: { questions: 50, base_minutes: 600, total_minutes: 1200, word_characters: 20000, hours_after_start: 24 } } }
    }
    if (rest[0] === "key") return { status: 200, body: { kid: "k1", alg: "Ed25519", public_key: "AAAA" } }
    if (rest.length === 0 && m === "POST") {
      if (!examiners.has(user.id)) return forbidden("not_examiner")
      const b = body ?? {}
      if (typeof b.title !== "string" || !b.title.trim()) return bad("title", "required")
      if (!(b.base_minutes > 0 && b.base_minutes <= 600)) return bad("base_minutes", "more than 0 and at most 600 minutes")
      if (!["scribe", "assessment"].includes(b.mode)) return bad("mode", "scribe or assessment")
      const key = r.headers["idempotency-key"]
      if (!key) return bad("Idempotency-Key", "required")
      const old = keys.get(`${user.id}:${key}`)
      if (old) return old.hash === hash(b) ? { status: 200, body: view(exams.get(old.id)!, "examiner") } : problem(409, "idempotency_key_reused")
      const id = `e0000000-0000-4000-8000-${String(++n).padStart(12, "0")}`
      const e: Json = { id, examiner: user.id, candidate: null, candName: b.candidate ?? "", title: b.title, body: b.examining_body ?? "", mode: b.mode, base: b.base_minutes, compMinutes: b.compensatory_minutes ?? null, extra: 0, state: "draft", questions: [], code: null, codeExpires: 0, readyAt: null, startedAt: null, usedMs: 0, running: false, since: 0, pending: false, current: null, tokenN: 0, log: [], answers: {}, memo: new Map(), created: t, signed: false, qn: 0 }
      for (const q of b.questions ?? []) addQ(e, q)
      exams.set(id, e)
      keys.set(`${user.id}:${key}`, { hash: hash(b), id })
      return { status: 201, body: view(e, "examiner") }
    }
    if (rest[0] === "join" && m === "POST") {
      const raw = String(body?.code ?? "").replace(/[\s-]/g, "").toUpperCase()
      const e = [...exams.values()].find((x) => x.code && x.code === raw)
      if (!e || (e.codeExpires < t && e.candidate !== user.id)) return problem(404, "not_found")
      if (e.examiner === user.id) return forbidden("own_exam")
      if (e.candidate && e.candidate !== user.id) return problem(404, "not_found")
      e.candidate = user.id
      return { status: 200, body: view(e, "candidate") }
    }
    const e = exams.get(rest[0])
    if (!e) return notFound()
    const asExaminer = e.examiner === user.id
    const asCandidate = e.candidate === user.id
    if (!asExaminer && !asCandidate) return notFound()
    if (rest.length === 1 && m === "GET") return { status: 200, body: view(e, asExaminer ? "examiner" : "candidate") }
    tick(e)
    const act = rest[1]
    if (asExaminer && ["paper", "questions", "invite", "start", "pause", "resume", "extend", "close", "sign-off", "log", "record", "script"].includes(act)) return examiner(e, user.id, r, rest, body)
    if (!asCandidate) return forbidden("wrong_role")
    return candidate(e, user.id, r, rest, body)
  }
  const tickLocked = (id: string) => { const e = exams.get(id); if (e) tick(e); return !!e && OPEN.includes(e.state) }

  function addQ(e: Json, q: Json): string {
    const id = `q${++e.qn}`
    e.questions.push({ id, number: q.number ?? String(e.questions.length + 1), text: q.text, marks: q.marks ?? null, module: q.module, approved: false })
    return id
  }
  function examiner(e: Json, who: string, r: Req, rest: string[], b: Json | null): Res {
    const act = rest[1]
    const by = b?.by
    const needBy = !["invite", "log", "record", "script"].includes(act)
    if (r.method !== "GET" && needBy && !(typeof by === "string" && by.trim())) return bad("by", "required")
    const ok = () => ({ status: 200, body: view(e, "examiner") })
    const editable = ["draft", "questions_approved"].includes(e.state)
    const allApproved = () => e.questions.length > 0 && e.questions.every((q: Json) => q.approved)
    const sync = () => { if (editable) e.state = allApproved() ? "questions_approved" : "draft" }
    if (act === "paper") { if (!editable) return problem(409, "exam_refused", { reason: "started" }); const p = b ?? {}; if (p.title) e.title = p.title; if (p.examining_body !== undefined) e.body = p.examining_body; if (p.base_minutes) e.base = p.base_minutes; if ("compensatory_minutes" in p) e.compMinutes = p.compensatory_minutes; log(e, "paper", "examiner", { by }); return ok() }
    if (act === "questions") {
      if (!editable) return problem(409, "exam_refused", { reason: "started" })
      if (rest.length === 2 && r.method === "POST") {
        if (!b?.text || !b?.module) return bad("text", "required")
        const key = r.headers["idempotency-key"]
        const old = key ? e.memo.get(`q:${key}`) : undefined
        if (old) return { status: 200, body: { ...view(e, "examiner"), question_id: old, replayed: true } }
        const id = addQ(e, b); if (key) e.memo.set(`q:${key}`, id); sync(); log(e, "add_question", "examiner", { by })
        return { status: 201, body: { ...view(e, "examiner"), question_id: id } }
      }
      const q = e.questions.find((x: Json) => x.id === rest[2])
      if (!q) return notFound()
      if (r.method === "PATCH") { for (const k of ["text", "module", "number", "marks"]) if (b && b[k] !== undefined) q[k] = b[k]; q.approved = false; sync(); return ok() }
      if (rest[3] === "remove") { e.questions = e.questions.filter((x: Json) => x !== q); sync(); return ok() }
      if (rest[3] === "approve") { q.approved = true; sync(); return ok() }
      return notFound()
    }
    if (act === "invite") {
      if (e.candidate) return problem(409, "exam_refused", { reason: "joined" })
      const hours = b?.hours ?? 72
      if (!(hours >= 1 && hours <= 336)) return bad("hours", "1 to 336")
      e.code = (opts.codes ? opts.codes() : Array.from({ length: 16 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("")).replace(/[\s-]/g, "").toUpperCase()
      e.codeExpires = t + hours * 3600_000
      return { status: 201, body: { code: e.code.match(/.{1,4}/g)!.join("-"), expires_at: new Date(1_800_000_000_000 + e.codeExpires).toISOString() } }
    }
    if (act === "start") {
      if (e.state !== "questions_approved") return problem(409, "exam_refused", { reason: "not_approved" })
      if (!e.candidate || e.readyAt === null || t - e.readyAt > 3600_000) return problem(409, "exam_refused", { reason: "candidate_not_ready" })
      if (locks.has(e.candidate)) return problem(409, "exam_refused", { reason: "candidate_busy" })
      e.state = "live"; e.running = true; e.since = t; e.startedAt = 1_800_000_000_000 + t; locks.set(e.candidate, e.id); log(e, "start", "examiner", { by })
      for (const q of e.questions) e.answers[q.id] = { words: [], objects: [], ops: 0, expects: null, memo: new Map() }
      return ok()
    }
    if (act === "pause") { if (e.state !== "live") return problem(423, "session_closed", { state: e.state }); e.usedMs = used(e); e.running = false; e.state = "paused"; e.pending = false; log(e, "pause", "examiner", { by, reason: b?.reason }); return ok() }
    if (act === "resume") { if (e.state !== "paused") return problem(423, "session_closed", { state: e.state }); e.running = true; e.since = t; e.state = "live"; log(e, "resume", "examiner", { by }); return ok() }
    if (act === "extend") {
      if (!OPEN.includes(e.state)) return problem(423, "session_closed", { state: e.state })
      const key = r.headers["idempotency-key"]
      if (key && e.memo.has(`x:${key}`)) return { status: 200, body: { ...view(e, "examiner"), replayed: true } }
      const add = Number(b?.minutes)
      if (!(add > 0) || e.extra + add > 1200) return bad("minutes", "more than 0 and at most 600 minutes")
      e.extra += add; if (key) e.memo.set(`x:${key}`, true)
      if (e.state === "time_up") { e.state = "live"; e.running = true; e.since = t }
      log(e, "extend", "examiner", { by, minutes: add, reason: b?.reason })
      return ok()
    }
    if (act === "close") {
      if (["submitted", "signed_off", "closed"].includes(e.state)) return problem(423, "session_closed", { state: e.state })
      e.usedMs = used(e); e.running = false; e.state = "closed"; e.pending = false; release(e); log(e, "close", "examiner", { by, reason: b?.reason }); return ok()
    }
    if (act === "sign-off") {
      if (!["submitted", "closed"].includes(e.state)) return problem(409, "exam_refused", { reason: "not_over" })
      e.state = e.state === "submitted" ? "signed_off" : e.state; e.signed = true; log(e, "sign_off", "examiner", { by })
      return { status: 200, body: { ok: true, problems: [], receipt: { exam: e.id, digest: "d1g3st" } } }
    }
    if (act === "log") return { status: 200, body: { state: e.state, session: e.log.concat(e.late ?? []), heads: e.heads ?? null, problems: [] } }
    if (act === "record") return ["submitted", "signed_off", "closed"].includes(e.state) ? { status: 200, body: { schema: "scribe-server-record@1", exam: e.id } } : problem(409, "exam_refused", { reason: "not_over" })
    if (act === "script") return ["submitted", "signed_off"].includes(e.state) ? { status: 200, body: { digest: "d1g3st", problems: [], bundle: { schema: "scribe-answer-bundle@1" } } } : problem(409, "exam_refused", { reason: "not_over" })
    void who
    return notFound()
  }

  function viaToken(e: Json, r: Req): Res | null {
    const given = r.headers["x-scribe-policy"]
    if (!given) return forbidden("token_missing")
    if (!given.startsWith("pol-")) return forbidden("token_invalid")
    if (e.current !== given) return forbidden(Number(given.split("-")[2]) < e.tokenN ? "token_revoked" : "token_invalid")
    return null
  }
  function candidate(e: Json, who: string, r: Req, rest: string[], b: Json | null): Res {
    const act = rest[1]
    if (act === "ready" && r.method === "POST") {
      if (b?.notice_version !== NOTICE.version) return problem(409, "stale_notice", { notice: NOTICE })
      if (b?.understood !== true) return bad("understood", "must be true")
      e.readyAt = t
      return { status: 200, body: view(e, "candidate") }
    }
    if (act === "connect" && r.method === "POST") {
      if (!OPEN.includes(e.state)) return problem(409, "exam_refused", { reason: "not_open" })
      if (e.current && !b?.take_over) return problem(409, "connected_elsewhere")
      e.tokenN++
      e.current = `pol-${e.id.slice(-4)}-${e.tokenN}`
      log(e, "connect", "system", { takeOver: !!b?.take_over })
      return { status: 200, body: { ...view(e, "candidate"), token: e.current, expires: new Date(1_800_000_000_000 + t + 12 * 3600_000).toISOString() } }
    }
    if (act === "questions" || act === "submit" || act === "integrity") {
      const isWords = act === "questions" && rest[3] === "words" && r.method === "POST"
      if (!OPEN.includes(e.state) && !isWords) return problem(423, "session_closed", { state: e.state })
      if (OPEN.includes(e.state)) { const refused = viaToken(e, r); if (refused) return refused }
      if (act === "integrity") { log(e, String(b?.kind), "system", { detail: b?.detail }); return { status: 200, body: { recorded: true } } }
      if (act === "submit") return submit(e, b)
      const a = e.answers[rest[2]]
      if (!a) return notFound()
      if (r.method === "GET") return { status: 200, body: questionView(e, rest[2]) }
      if (isWords) return words(e, rest[2], a, r, b)
    }
    void who
    return notFound()
  }
  function submit(e: Json, b: Json | null): Res {
    if (!OPEN.includes(e.state)) return problem(423, "session_closed", { state: e.state })
    if (b?.step === "cancel") { const c = e.pending; e.pending = false; return { status: 200, body: { cancelled: c, state: e.state } } }
    if (b?.step === "request") { e.pending = true; return { status: 200, body: { awaitingSubmitConfirm: true, unanswered: e.questions.filter((q: Json) => e.answers[q.id].objects.length === 0).map((q: Json) => q.number), state: e.state, timing: timing(e) } } }
    if (b?.step === "confirm") {
      if (!e.pending) return problem(409, "exam_refused", { reason: "not_requested" })
      e.pending = false; e.usedMs = used(e); e.running = false; e.state = "submitted"; release(e)
      e.heads = e.questions.map((q: Json) => ({ question: q.id, head: `sha-${e.answers[q.id].ops}-${q.id}-abcdef0123456789` }))
      log(e, "submit", "candidate")
      return { status: 200, body: { state: "submitted", heads: e.heads } }
    }
    return bad("step", "request, confirm or cancel")
  }
  function words(e: Json, qid: string, a: Json, r: Req, b: Json | null): Res {
    if (typeof b?.text !== "string" || !b.text.trim()) return bad("text", "something besides spaces")
    if (!(b.client_seq >= 1)) return bad("client_seq", "1 or more")
    if (e.state !== "live") {
      const gone = ["signed_off", "closed"].includes(e.state)
      if (!gone) (e.late ??= []).push({ seq: e.log.length + 1, kind: "late_attempt", actor: "candidate", question: qid, text: b.text })
      return problem(423, "session_closed", { state: e.state, words_kept: !gone })
    }
    e.pending = false
    const key = String(b.client_seq)
    const body = hash({ t: b.text, c: !!b.as_command, l: b.input_layer ?? "L1", s: b.input_source ?? "keyboard text" })
    const old = a.memo.get(key)
    if (old) return old.body === body ? { status: 200, body: { ...old.out, ...questionView(e, qid), replayed: true } } : { status: 422, body: { code: "validation_error", detail: "This key was already used for a different request.", errors: [] } }
    if (a.words.length >= 1000) return problem(413, "payload_too_large", { words_kept: true })
    const command = !!b.as_command || /^\s*scribe\b/i.test(b.text)
    const worked = !/garble/i.test(b.text)
    const seq = a.words.length + 1
    let changed = false
    if (worked) {
      if (command) { if (/undo|delete/i.test(b.text) && a.objects.length) { a.objects.pop(); changed = true } }
      else { a.objects.push({ key: `o${seq}`, kind: "paragraph", title: "", description: "", payload: { text: b.text }, spoken_names: [], source: "words", transform: "T0", actor: "student", unread: false, question: null, speech: { brief: b.text, detailed: b.text, structural: "paragraph" } }); changed = true }
      a.expects = /^question/i.test(b.text) ? { kind: "question", say: "Which one do you mean, the first or the second?" } : null
      if (changed) a.ops++
    }
    a.words.push({ seq, ts: e.log.length, kind: command ? "command" : "dictation", text: b.text, worked, layer: b.input_layer ?? "L1", source: b.input_source ?? "keyboard text", hash: `w${seq}` })
    const out = { seq, ts: seq, kind: command ? "command" : "dictation", worked, changed, ok: worked, say: worked ? "Added." : "SCRIBE could not work on these words.", result: worked ? "ok" : "error", ...(worked ? {} : { code: "not_worked_on" }), hash: `w${seq}`, prevHash: seq > 1 ? `w${seq - 1}` : null }
    a.memo.set(key, { body, out })
    return { status: 200, body: { ...out, ...questionView(e, qid) } }
  }

  return {
    handle,
    signIn,
    token,
    examiners,
    exams,
    seen,
    hooks,
    locks,
    /** The server's own clock moves only here. */
    advance: (ms: number) => { t += ms; for (const e of exams.values()) tick(e) },
    now: () => t,
    exam: (id: string) => exams.get(id)!,
    /** Another page's connection, as if made by the same account elsewhere (for taking over). */
    userId: uid,
    words: (id: string, qid: string) => exams.get(id)!.answers[qid].words as Json[],
    fault: (f: Fault) => { hooks.faults.push(f) },
  }
}
export type ExamStub = ReturnType<typeof createExamStub>

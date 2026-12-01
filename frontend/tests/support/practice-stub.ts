/**
 * The M15A part of the in-memory stand-in for /api/v1: exports, oral defence, the knowledge graph, all of one's data, and closing an account. It follows
 * backend/README.md ("Exports, oral defence, knowledge graph, leaving (M15A)") and the three route files as exactly as one person can read them. It is NOT
 * the backend: nothing here proves the real service behaves this way. Plain, erasable TypeScript with NO imports (not even types), so vitest and `node`
 * (for the headless browser pass) both run it. It plugs into documents-stub.ts through `hooks.routes`.
 *
 * What it keeps from the contract: the exact notice, meaning and label texts (copied from practice.py), the body rules (exact fields, base_version, keys that
 * repeat an answer), the errors with their codes and extras (consent_needed, stale_notice, defence_refused with reason, export_unavailable with reason,
 * rate_limited with Retry-After, account_closed after closing), `Content-Disposition`, `X-Content-SHA256` and `X-Scribe-Typed-Equations` on files, the
 * kinds of evidence being set from the source, the state of a node by the rule of state_of, and a closed account answering 403.
 *
 * Where the contract is silent, the choice made here is marked ASSUMPTION so that it can be checked against the real service:
 *   B1  the four subjects of oral defence are mathematics, physics, computer-science and music (DEFENCE_SUBJECTS); questions are SCRIPTED per subject here
 *       (`questions`), not drawn from the engine's nodes; the number of points and their patterns are scripted too.
 *   B2  a document is "compiled" for oral defence when the compiler stub has a result for it that is current (compile_first otherwise).
 *   B3  the file of a text format is a short text built from the objects, the verdict words and the statement; DOCX and PDF are a few bytes. Only the
 *       headers and the refusals are meant to be faithful.
 *   B4  a part of one's data holds `docsPerPart` documents (the real one stops after about 64 MB); the ZIP is written stored, not deflated (the page's reader
 *       is tested on a deflated one in practice-lib.test.ts).
 *   B5  evidence is cut to 300 characters in the graph and whole in the export (WORDS_SHOWN); a deleted document's evidence and sessions are gone.
 *   B6  GET /me stays what documents-stub.ts says (version 1); closing needs base_version 1.
 *   B8  as on the real service (found there): `filename=` is the title cleaned to letters and hyphens, `filename*=` is the title as it is, plus the extension.
 *   B7  rate limits are not counted here: a test or the browser pass asks for one with `limitNext`.
 */
type Json = Record<string, any>
type Res = { status: number; body: unknown; headers?: Record<string, string>; file?: { data: Uint8Array | string; type: string } }

const NOTICE = {
  version: "2026-12-01",
  text: "The knowledge graph keeps the concepts and connections that you add, and the evidence that you choose to keep: a document, an object, or an answer of an oral defence, with its source and the time. Nothing is kept unless you ask for that one thing. It is stored on this server under your account, it is never used in an exam, for advertising or to grade you, and nobody else is shown it. You can change, export or delete any of it. Turning it off stops everything at once, and you choose then whether what is there is deleted.",
}
const MEANING = {
  encountered: "You kept something of yours in which it occurs.",
  explained: "You kept an answer of yours in which the rules found a point. They are patterns of words: it says nothing of how good the answer is.",
  demonstrated: "You kept an object of yours that a check says is Verified, and something else from another document or session. It is not a grade, and not mastery.",
}
const LABEL = "Experimental and rule-based: patterns of English words are compared with your answer. It is not a grade, and a point it does not find may still be there."
const KEPT = ["The id of your account and the times it was made and closed, so that the account cannot be opened again by a token that is still valid."]
const SIGN_IN = "Your sign-in itself belongs to the sign-in service and was not deleted by this. Signing in again opens nothing here."
const WORDS_SHOWN = 300
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SUBJECTS = ["mathematics", "physics", "chemistry", "biology", "computer-science", "engineering", "music", "humanities", "geography"]
const LANGS = ["en", "ta", "hi", "te", "ml", "kn"]
const FORMATS = ["docx", "pdf", "latex", "html", "markdown"]
const EXT: Record<string, string> = { docx: "docx", pdf: "pdf", latex: "tex", html: "html", markdown: "md" }
const TYPE: Record<string, string> = { docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", pdf: "application/pdf", latex: "application/x-tex", html: "text/html; charset=utf-8", markdown: "text/markdown; charset=utf-8" }

export type Question = { key: string; concept: string; level: "recall" | "explain"; text: string; why: string; points: { id: string; name: string; hint: string; patterns: string[] }[] }

type Session = { id: string; user: string; doc: string; version: number; title: string; subject: string; created: string; questions: Question[]; left_out: Json[]; answers: Json[] }
type Node = { id: string; label: string; subject: string | null; note: string; version: number; added: string; updated: string }
type Edge = { id: string; from: string; to: string; kind: string; note: string; document_id: string | null; object_id: string | null; added: string }
type Evidence = { id: string; node_id: string; kind: string; title: string; words: string; verdict: string | null; document_id: string; object_id: string | null; session_id: string | null; answer_id: string | null; kept: string }
type Graph = { granted: boolean; version: string | null; at: string | null; nodes: Node[]; edges: Edge[]; evidence: Evidence[] }

export type Practice = ReturnType<typeof attachPractice>

const sha = async (data: Uint8Array | string): Promise<string> => {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data
  const digest = new Uint8Array(await (globalThis as any).crypto.subtle.digest("SHA-256", bytes))
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("")
}

const crcTable = (() => {
  const t: number[] = []
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t.push(c >>> 0) }
  return t
})()
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
/** A ZIP of stored (not deflated) entries. */
function zip(files: [string, string][]): Uint8Array {
  const le = (n: number, bytes: number) => Array.from({ length: bytes }, (_, i) => (n >>> (8 * i)) & 0xff)
  const parts: number[] = []
  const dir: number[] = []
  for (const [name, text] of files) {
    const data = new TextEncoder().encode(text)
    const n = new TextEncoder().encode(name)
    const crc = crc32(data)
    const at = parts.length
    parts.push(...le(0x04034b50, 4), ...le(20, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(crc, 4), ...le(data.length, 4), ...le(data.length, 4), ...le(n.length, 2), ...le(0, 2), ...n, ...data)
    dir.push(...le(0x02014b50, 4), ...le(20, 2), ...le(20, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(crc, 4), ...le(data.length, 4), ...le(data.length, 4), ...le(n.length, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(at, 4), ...n)
  }
  const end = [...le(0x06054b50, 4), ...le(0, 2), ...le(0, 2), ...le(files.length, 2), ...le(files.length, 2), ...le(dir.length, 4), ...le(parts.length, 4), ...le(0, 2)]
  return Uint8Array.from([...parts, ...dir, ...end])
}

export function attachPractice(stub: any) {
  const u = stub.util
  const P = {
    /** GET /defence: whether it can be used (the compiler problem as `reason`). */
    available: true as boolean, reason: null as string | null,
    subjects: ["mathematics", "physics", "computer-science", "music"] as string[], // B1
    /** What oral defence asks of a document: scripted. Return [] for "nothing raises a question". */
    questions: ((d: any): Question[] => [
      { key: `${d.subject}.first`, concept: "Friction", level: "explain" as const, text: "Why does the block accelerate more slowly when there is friction?", why: "Your document has a force of friction on an incline.",
        points: [{ id: "opposes", name: "Friction opposes the motion", hint: "Say which way friction acts, compared with the motion.", patterns: ["opposes?", "against the motion", "up the slope"] }, { id: "mu", name: "It depends on the coefficient", hint: "Name what friction depends on.", patterns: ["coefficient", "\\bmu\\b", "normal force"] }] },
      { key: `${d.subject}.second`, concept: "Net force", level: "recall" as const, text: "What is the net force along the slope?", why: "Your document has an equation for the acceleration.",
        points: [{ id: "net", name: "The forces are added along the slope", hint: "Say which forces are added.", patterns: ["net force", "sum of (the )?forces", "resultant"] }] },
    ]) as (d: any) => Question[],
    exportOff: {} as Record<string, string>, // format -> reason (no_pandoc, no_typst, tool, renderer_no_node)
    exports: [] as Json[], // what was asked, for tests
    sitting: false as boolean, // B7: a sitting open on the service
    eraserOff: false as boolean,
    docsPerPart: 1000 as number, // B4
    closed: new Set<string>(),
    notice: { ...NOTICE } as { version: string; text: string },
    graphs: new Map<string, Graph>(),
    sessions: new Map<string, Session>(),
    keys: new Map<string, { fp: string; id: string }>(),
    /** The next call that matches is refused with 429, a Retry-After header and the bucket's kind. B7 */
    limitNext(match: RegExp, kind: string, seconds: number, times = 1) {
      for (let i = 0; i < times; i++) stub.hooks.failNext.push({ match, status: 429, body: { type: "about:blank", title: "Too many calls", status: 429, code: "rate_limited", detail: `Too many calls of this kind. Wait ${seconds} seconds; nothing was stored.`, kind, retry_after: seconds }, headers: { "Retry-After": String(seconds) } })
    },
    /** Makes a document compiled and current, as the compiler stub counts it. B2 */
    markCompiled(docId: string) {
      const d = stub.docs.get(docId)
      const c = stub.compiler.cs(d)
      c.result = { words: {}, questions: [], stale: [], kept: [] }
      c.tok = d.tok
      c.upto = d.words.length
      c.engine = stub.compiler.engine
    },
    /** Puts a concept, an edge or a piece of evidence in someone's graph, as if they had asked for it. */
    graphOf(user: string): Graph {
      let g = P.graphs.get(user)
      if (!g) { g = { granted: false, version: null, at: null, nodes: [], edges: [], evidence: [] }; P.graphs.set(user, g) }
      return g
    },
  }
  const { problem, invalid, iso, uuid } = u as { problem: (s: number, c: string, e?: Json) => Res; invalid: (f: string, m: string) => Res; iso: () => string; uuid: () => string }
  const exact = (b: any, allowed: string[]): Res | null => {
    if (typeof b !== "object" || b === null || Array.isArray(b)) return invalid("body", "an object")
    for (const k of Object.keys(b)) if (!allowed.includes(k)) return invalid(k, "extra fields are not allowed")
    return null
  }
  const mineDoc = (user: string, id: string | undefined) => { const d = id && UUID.test(id) ? stub.docs.get(id) : undefined; return d && d.user === user ? d : null }
  const compiledNow = (d: any) => stub.compiler.current(d)
  const plain = (o: any): string => {
    const p = o.payload
    return o.kind === "equation" ? p.latex : o.kind === "list" ? p.items.join("\n") : o.kind === "diagram" ? p.labels.join(", ") : o.kind === "code" ? p.code : p.text ?? ""
  }
  const WORD: Record<string, string> = { verified: "Verified", consistent: "Consistent", unchecked: "Unchecked", conflict: "Conflict", invalid: "Invalid" }

  // --- exports ---------------------------------------------------------------------------------------------------------------
  async function exportDocument(user: string, id: string, body: any): Promise<Res> {
    const bad = exact(body, ["base_version", "format", "appendix"])
    if (bad) return bad
    if (!Number.isInteger(body.base_version) || body.base_version < 1) return invalid("base_version", "a whole number of 1 or more")
    if (!FORMATS.includes(body.format)) return invalid("format", "one of docx, pdf, latex, html, markdown")
    if (body.appendix !== undefined && typeof body.appendix !== "boolean") return invalid("appendix", "true or false")
    const d = mineDoc(user, id)
    if (!d) return problem(404, "not_found")
    if (d.version !== body.base_version) return problem(409, "stale_base", { head_version: d.version })
    if (d.deleted_at) return problem(409, "in_bin")
    P.exports.push({ id, format: body.format, appendix: body.appendix === true, base: body.base_version })
    const off = P.exportOff[body.format]
    if (off) return problem(503, "export_unavailable", { reason: off })
    const objects = [...d.objects].sort((a: any, b: any) => a.position - b.position)
    const text = [
      d.title, "",
      ...objects.flatMap((o: any) => [plain(o), `[${WORD[o.validation.verdict] ?? "Unchecked"}.]`, ""]),
      "What was checked, and what was not",
      `${objects.length} object(s). Only deterministic checks say Verified or Consistent. A verdict is not a mark. Practice work, not an answer script; nothing was submitted.`,
      ...(body.appendix ? ["", "The original words", ...d.words.map((w: any) => `${w.seq}. ${w.text}`)] : []),
    ].join("\n")
    const data: Uint8Array | string = body.format === "docx" || body.format === "pdf" ? Uint8Array.from([0x50, 0x4b, 3, 4, ...new TextEncoder().encode(text.slice(0, 40))]) : text
    const slug = d.title.replace(/[^A-Za-z0-9 _-]/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "scribe-export"
    const name = `${slug}.${EXT[body.format]}`
    return {
      status: 200, body: null, file: { data, type: TYPE[body.format] },
      headers: { "Content-Disposition": `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(`${d.title.trim()}.${EXT[body.format]}`)}`, "X-Content-SHA256": await sha(data), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Scribe-Typed-Equations": "0" },
    }
  }

  // --- oral defence ----------------------------------------------------------------------------------------------------------
  const head = (s: Session): Json => ({ id: s.id, document_id: s.doc, document_version: s.version, document_title: s.title, subject: s.subject, experimental: true, created_at: s.created })
  const show = (s: Session): Json => ({
    ...head(s), left_out: s.left_out, label: LABEL,
    questions: s.questions.map((q, i) => ({ number: i + 1, key: q.key, concept: q.concept, level: q.level, text: q.text, why: q.why, object_id: null })),
    answers: s.answers,
  })
  const alive = (user: string) => [...P.sessions.values()].filter((s) => s.user === user && stub.docs.has(s.doc))

  function feedback(q: Question, text: string, language: string): Json {
    if (language !== "en") return { read: false, points: q.points.map((p) => ({ id: p.id, name: p.name, present: null, quotes: [], hint: null })) }
    return {
      read: true,
      points: q.points.map((p) => {
        for (const pattern of p.patterns) {
          const m = new RegExp(pattern, "i").exec(text)
          if (m) return { id: p.id, name: p.name, present: true, quotes: [m[0]], hint: null }
        }
        return { id: p.id, name: p.name, present: false, quotes: [], hint: p.hint }
      }),
    }
  }

  function defence(user: string, method: string, parts: string[], body: any, key: string | undefined): Res | null {
    if (parts[0] === "defence" && parts.length === 1 && method === "GET") {
      return { status: 200, body: { available: P.available, reason: P.reason, experimental: true, label: LABEL, subjects: P.subjects, languages: ["en"], limits: { answer_characters: 5000 } } }
    }
    const gated = () => (P.sitting ? problem(403, "policy_forbidden") : null)
    if (parts[0] === "documents" && parts[2] === "defence" && parts.length === 3) {
      const g = gated()
      if (g) return g
      const d = mineDoc(user, parts[1])
      if (method === "GET") return d ? { status: 200, body: { items: alive(user).filter((s) => s.doc === d.id).sort((a, b) => (a.created < b.created ? 1 : -1)).map((s) => ({ ...head(s), question_count: s.questions.length, answered_count: new Set(s.answers.map((a) => a.question)).size })) } } : problem(404, "not_found")
      if (method === "POST") {
        const bad = exact(body, ["base_version"])
        if (bad) return bad
        if (!Number.isInteger(body.base_version) || body.base_version < 1) return invalid("base_version", "a whole number of 1 or more")
        if (!key) return invalid("header.Idempotency-Key", "required")
        if (!d) return problem(404, "not_found")
        const fp = `${parts[1]} ${JSON.stringify(body)}`
        const seen = P.keys.get(`${user}:${key}`)
        if (seen) { if (seen.fp !== fp) return problem(409, "idempotency_key_reused"); const s = P.sessions.get(seen.id); return s ? { status: 200, body: show(s) } : problem(404, "not_found") }
        if (d.version !== body.base_version) return problem(409, "stale_base", { head_version: d.version })
        if (d.deleted_at) return problem(409, "in_bin")
        if (!P.subjects.includes(d.subject)) return problem(422, "defence_refused", { reason: "no_rules", detail: "Oral defence has no rules for this subject.", left_out: [] })
        if (!compiledNow(d)) return problem(422, "defence_refused", { reason: "compile_first", detail: "Compile this document first.", left_out: [] })
        const questions = P.questions(d)
        if (questions.length === 0) return problem(422, "defence_refused", { reason: "no_questions", detail: "Nothing in this document raises a question.", left_out: [{ question: "Why does the block accelerate more slowly when there is friction?", why: "The friction in this document is not read yet." }] })
        const s: Session = { id: uuid(), user, doc: d.id, version: d.version, title: d.title, subject: d.subject, created: iso(), questions, left_out: [], answers: [] }
        P.sessions.set(s.id, s)
        P.keys.set(`${user}:${key}`, { fp, id: s.id })
        return { status: 201, body: show(s) }
      }
      return null
    }
    if (parts[0] === "defence" && parts.length >= 2) {
      const s = UUID.test(parts[1]) ? P.sessions.get(parts[1]) : undefined
      const mine = s && s.user === user && stub.docs.has(s.doc) ? s : null
      if (parts.length === 2 && method === "DELETE") { if (!mine) return problem(404, "not_found"); P.sessions.delete(mine.id); for (const e of P.graphOf(user).evidence.filter((x) => x.session_id === mine.id)) P.graphOf(user).evidence.splice(P.graphOf(user).evidence.indexOf(e), 1); return { status: 200, body: { deleted: mine.id } } }
      const g = gated()
      if (g) return g
      if (parts.length === 2 && method === "GET") return mine ? { status: 200, body: show(mine) } : problem(404, "not_found")
      if (parts.length === 3 && parts[2] === "answers" && method === "POST") {
        const bad = exact(body, ["question", "text", "language"])
        if (bad) return bad
        if (typeof body.question !== "string" || body.question.length < 1 || body.question.length > 100) return invalid("question", "1 to 100 characters")
        if (typeof body.text !== "string" || Array.from(body.text).length < 1 || Array.from(body.text).length > 5000) return invalid("text", "1 to 5000 characters")
        if (!LANGS.includes(body.language)) return invalid("language", "unknown language")
        if (!key) return invalid("header.Idempotency-Key", "required")
        if (!mine) return problem(404, "not_found")
        const q = mine.questions.find((x) => x.key === body.question)
        if (!q) return problem(404, "not_found")
        const fp = `${mine.id} ${JSON.stringify(body)}`
        const seen = P.keys.get(`${user}:${key}`)
        if (seen) { if (seen.fp !== fp) return problem(409, "idempotency_key_reused"); return { status: 200, body: show(mine) } }
        mine.answers.push({ id: uuid(), question: q.key, text: body.text, language: body.language, created_at: iso(), feedback: feedback(q, body.text, body.language) })
        P.keys.set(`${user}:${key}`, { fp, id: mine.id })
        return { status: 201, body: show(mine) }
      }
    }
    return null
  }

  // --- the knowledge graph ---------------------------------------------------------------------------------------------------
  const consentOf = (g: Graph): Json => ({ granted: g.granted, notice_version: g.version, at: g.at, notice: P.notice })
  const stateOf = (ev: Evidence[]): string | null => {
    const kinds = new Set(ev.map((e) => e.kind))
    if (kinds.size === 0) return null
    if (kinds.has("demonstrated") && new Set(ev.map((e) => e.session_id ?? e.document_id)).size >= 2) return "demonstrated"
    return kinds.has("explained") ? "explained" : "encountered"
  }
  function view(user: string, whole = false): Json {
    const g = P.graphOf(user)
    const here = (e: Evidence) => stub.docs.has(e.document_id) && (!e.session_id || P.sessions.has(e.session_id)) // B5
    const ev = g.evidence.filter(here)
    return {
      consent: consentOf(g), meaning: MEANING,
      nodes: g.nodes.map((n) => {
        const mine = ev.filter((e) => e.node_id === n.id)
        return {
          id: n.id, label: n.label, subject: n.subject, note: n.note, version: n.version, added_at: n.added, updated_at: n.updated, state: stateOf(mine),
          counts: { encountered: mine.filter((e) => e.kind === "encountered").length, explained: mine.filter((e) => e.kind === "explained").length, demonstrated: mine.filter((e) => e.kind === "demonstrated").length },
          evidence: mine.map((e) => ({ id: e.id, node_id: e.node_id, kind: e.kind, title: e.title, words: whole ? e.words : e.words.slice(0, WORDS_SHOWN), words_cut: !whole && e.words.length > WORDS_SHOWN, verdict: e.verdict,
            document_id: e.document_id, document_title: stub.docs.get(e.document_id)?.title ?? "", object_id: e.object_id, session_id: e.session_id, answer_id: e.answer_id, kept_at: e.kept })),
        }
      }),
      edges: g.edges.map((e) => ({ id: e.id, from: e.from, to: e.to, kind: e.kind, note: e.note, document_id: e.document_id, object_id: e.object_id, added_at: e.added })),
    }
  }
  const counts = (g: Graph) => ({ nodes: g.nodes.length, edges: g.edges.length, evidence: g.evidence.length })
  const clear = (g: Graph) => { const n = counts(g); g.nodes = []; g.edges = []; g.evidence = []; return n }
  const oneLine = (v: any, max: number) => typeof v === "string" && v.trim().length >= 1 && Array.from(v.trim()).length <= max && !/[\u0000-\u001f\u007f]/.test(v)
  const exactText = (v: any, max: number) => typeof v === "string" && Array.from(v).length <= max && !v.includes("\0")

  function knowledge(user: string, method: string, parts: string[], body: any, key: string | undefined, url: URL): Res | null {
    if (parts[0] !== "me" || parts[1] !== "knowledge") return null
    const g = P.graphOf(user)
    const rest = parts.slice(2)
    const gated = () => (P.sitting ? problem(403, "policy_forbidden") : null)
    const needOn = () => (g.granted ? null : problem(409, "consent_needed", { notice_version: P.notice.version }))
    const found = (list: { id: string }[], id: string | undefined) => (id && UUID.test(id) ? list.find((x) => x.id === id) : undefined)
    const replay = (what: string, make: () => string): Res => {
      if (!key) return invalid("header.Idempotency-Key", "required")
      const fp = `${what} ${JSON.stringify(body)}`
      const seen = P.keys.get(`${user}:${key}`)
      if (seen) { if (seen.fp !== fp) return problem(409, "idempotency_key_reused"); return { status: 200, body: { ...view(user), id: seen.id } } }
      const id = make()
      P.keys.set(`${user}:${key}`, { fp, id })
      return { status: 201, body: { ...view(user), id } }
    }
    if (rest.length === 0) {
      if (method === "GET") return gated() ?? { status: 200, body: view(user) }
      if (method === "DELETE") return { status: 200, body: { deleted: clear(g) } }
      return null
    }
    if (rest[0] === "consent" && rest.length === 1) {
      if (method === "GET") return { status: 200, body: consentOf(g) }
      if (method === "POST") {
        if (typeof body !== "object" || body === null || typeof body.granted !== "boolean") return invalid("granted", "true or false")
        if (body.granted) {
          const bad = exact(body, ["granted", "notice_version"])
          if (bad) return bad
          const s = gated()
          if (s) return s
          if (body.notice_version !== P.notice.version) return problem(409, "stale_notice", { notice: P.notice })
          g.granted = true; g.version = P.notice.version; g.at = iso()
          return { status: 200, body: { ...consentOf(g), deleted: null } }
        }
        const bad = exact(body, ["granted", "delete"])
        if (bad) return bad
        if (typeof body.delete !== "boolean") return invalid("delete", "true or false when it is turned off, and no notice_version")
        if (g.granted) { g.granted = false; g.at = iso() }
        return { status: 200, body: { ...consentOf(g), deleted: body.delete ? clear(g) : null } }
      }
      return null
    }
    if (rest[0] === "export" && method === "GET") {
      const text = JSON.stringify(view(user, true))
      return { status: 200, body: null, file: { data: text, type: "application/json" }, headers: { "Content-Disposition": 'attachment; filename="scribe-knowledge-graph.json"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } }
    }
    const s = gated()
    if (rest[0] === "nodes" && rest.length === 1 && method === "POST") {
      if (s) return s
      const bad = exact(body, ["label", "subject", "note"])
      if (bad) return bad
      if (!oneLine(body.label, 120)) return invalid("label", "1 to 120 characters, on one line")
      if (body.subject != null && !SUBJECTS.includes(body.subject)) return invalid("subject", "unknown subject")
      if (body.note !== undefined && !exactText(body.note, 2000)) return invalid("note", "0 to 2000 characters")
      const on = needOn()
      if (on) return on
      if (g.nodes.some((n) => n.label.toLowerCase() === body.label.trim().toLowerCase())) return problem(422, "limit_reached", { limit: "graph_labels", max: 1 })
      return replay("node", () => { const n: Node = { id: uuid(), label: body.label.trim(), subject: body.subject ?? null, note: body.note ?? "", version: 1, added: iso(), updated: iso() }; g.nodes.push(n); return n.id })
    }
    if (rest[0] === "nodes" && rest.length >= 2) {
      const n = found(g.nodes, rest[1]) as Node | undefined
      if (rest.length === 2 && method === "DELETE") {
        const base = Number(url.searchParams.get("base_version"))
        if (!n) return problem(404, "not_found")
        if (n.version !== base) return problem(409, "stale_base", { head_version: n.version })
        g.nodes = g.nodes.filter((x) => x !== n); g.edges = g.edges.filter((e) => e.from !== n.id && e.to !== n.id); g.evidence = g.evidence.filter((e) => e.node_id !== n.id)
        return { status: 200, body: { deleted: n.id } }
      }
      if (rest.length === 2 && method === "PATCH") {
        if (s) return s
        const bad = exact(body, ["base_version", "label", "subject", "note"])
        if (bad) return bad
        if (!Number.isInteger(body.base_version) || body.base_version < 1) return invalid("base_version", "a whole number of 1 or more")
        if (Object.keys(body).length < 2) return invalid("body", "one or more of label, note, subject")
        if (body.label !== undefined && !oneLine(body.label, 120)) return invalid("label", "1 to 120 characters, on one line")
        if (body.subject != null && !SUBJECTS.includes(body.subject)) return invalid("subject", "unknown subject")
        if (body.note !== undefined && !exactText(body.note, 2000)) return invalid("note", "0 to 2000 characters")
        if (!n) return problem(404, "not_found")
        const on = needOn()
        if (on) return on
        if (n.version !== body.base_version) return problem(409, "stale_base", { head_version: n.version })
        if (body.label !== undefined) n.label = body.label.trim()
        if ("subject" in body) n.subject = body.subject ?? null
        if (body.note !== undefined) n.note = body.note
        n.version++; n.updated = iso()
        return { status: 200, body: view(user) }
      }
      if (rest.length === 3 && rest[2] === "merge" && method === "POST") {
        if (s) return s
        const bad = exact(body, ["base_version", "other", "other_version"])
        if (bad) return bad
        if (!Number.isInteger(body.base_version) || !Number.isInteger(body.other_version) || typeof body.other !== "string") return invalid("base_version", "whole numbers")
        if (body.other === rest[1]) return invalid("other", "another concept")
        const o = found(g.nodes, body.other) as Node | undefined
        if (!n || !o) return problem(404, "not_found")
        const on = needOn()
        if (on) return on
        if (n.version !== body.base_version) return problem(409, "stale_base", { head_version: n.version })
        if (o.version !== body.other_version) return problem(409, "stale_base", { head_version: o.version })
        g.edges = g.edges.filter((e) => !((e.from === n.id && e.to === o.id) || (e.from === o.id && e.to === n.id)))
        for (const e of g.edges) { if (e.from === o.id) e.from = n.id; if (e.to === o.id) e.to = n.id }
        const seen = new Set<string>()
        g.edges = g.edges.filter((e) => { const k = `${e.from}|${e.to}|${e.kind}`; if (seen.has(k)) return false; seen.add(k); return true })
        for (const e of g.evidence) if (e.node_id === o.id) e.node_id = n.id
        g.nodes = g.nodes.filter((x) => x !== o)
        n.version++; n.updated = iso()
        return { status: 200, body: view(user) }
      }
    }
    if (rest[0] === "edges" && rest.length === 1 && method === "POST") {
      if (s) return s
      const bad = exact(body, ["from_node", "to_node", "kind", "note", "document_id", "object_id"])
      if (bad) return bad
      if (!["related", "prerequisite", "same_as"].includes(body.kind)) return invalid("kind", "related, prerequisite or same_as")
      if (body.note !== undefined && !exactText(body.note, 300)) return invalid("note", "0 to 300 characters")
      if (body.from_node === body.to_node) return invalid("to_node", "another concept")
      if (body.object_id && !body.document_id) return invalid("document_id", "the document of the object")
      const a = found(g.nodes, body.from_node)
      const b = found(g.nodes, body.to_node)
      if (!a || !b) return problem(404, "not_found")
      const on = needOn()
      if (on) return on
      if (g.edges.some((e) => e.from === a.id && e.to === b.id && e.kind === body.kind)) return problem(422, "limit_reached", { limit: "graph_same_edge", max: 1 })
      return replay("edge", () => { const e: Edge = { id: uuid(), from: a.id, to: b.id, kind: body.kind, note: body.note ?? "", document_id: body.document_id ?? null, object_id: body.object_id ?? null, added: iso() }; g.edges.push(e); return e.id })
    }
    if (rest[0] === "edges" && rest.length === 2 && method === "DELETE") {
      const e = found(g.edges, rest[1])
      if (!e) return problem(404, "not_found")
      g.edges = g.edges.filter((x) => x !== e)
      return { status: 200, body: { deleted: e.id } }
    }
    if (rest[0] === "evidence" && rest.length === 1 && method === "POST") {
      if (s) return s
      const bad = exact(body, ["node_id", "label", "subject", "document_id", "object_id", "session_id", "answer_id"])
      if (bad) return bad
      if ((body.node_id == null) === (body.label == null)) return invalid("body", "either node_id or label")
      if ((body.session_id == null) !== (body.answer_id == null) || (body.answer_id && body.object_id)) return invalid("body", "an object_id, or a session_id and an answer_id, or neither")
      if (typeof body.document_id !== "string") return invalid("document_id", "required")
      if (body.label != null && !oneLine(body.label, 120)) return invalid("label", "1 to 120 characters, on one line")
      const d = mineDoc(user, body.document_id)
      if (!d) return problem(404, "not_found")
      const obj = body.object_id ? d.objects.find((o: any) => o.id === body.object_id) : null
      if (body.object_id && !obj) return problem(404, "not_found")
      const session = body.session_id ? P.sessions.get(body.session_id) : null
      const answer = session ? session.answers.find((a) => a.id === body.answer_id) : null
      if (body.answer_id && (!session || session.user !== user || session.doc !== d.id || !answer)) return problem(404, "not_found")
      let node = body.node_id ? (found(g.nodes, body.node_id) as Node | undefined) : undefined
      if (body.node_id && !node) return problem(404, "not_found")
      const on = needOn()
      if (on) return on
      return replay("evidence", () => {
        if (!node) {
          node = g.nodes.find((n) => n.label.toLowerCase() === body.label.trim().toLowerCase())
          if (!node) { node = { id: uuid(), label: body.label.trim(), subject: body.subject ?? null, note: "", version: 1, added: iso(), updated: iso() }; g.nodes.push(node) }
        }
        let kind = "encountered"
        let words = d.title
        let title = d.title
        let verdict: string | null = null
        if (obj) { words = plain(obj); title = obj.title || d.title; verdict = obj.validation.verdict; if (obj.validation.verdict === "verified" && obj.provenance.actor !== "ai_proposal") kind = "demonstrated" }
        if (answer) { words = answer.text; kind = answer.feedback.points.some((p: any) => p.present === true) ? "explained" : "encountered" }
        const e: Evidence = { id: uuid(), node_id: node.id, kind, title, words, verdict, document_id: d.id, object_id: body.object_id ?? null, session_id: body.session_id ?? null, answer_id: body.answer_id ?? null, kept: iso() }
        g.evidence.push(e)
        return e.id
      })
    }
    if (rest[0] === "evidence" && rest.length === 2 && method === "DELETE") {
      const e = found(g.evidence, rest[1])
      if (!e) return problem(404, "not_found")
      g.evidence = g.evidence.filter((x) => x !== e)
      return { status: 200, body: { deleted: e.id } }
    }
    return null
  }

  // --- leaving ---------------------------------------------------------------------------------------------------------------
  function myData(user: string, url: URL): Res {
    const after = url.searchParams.get("after")
    for (const k of url.searchParams.keys()) if (k !== "after") return invalid(`query.${k}`, "an unknown parameter")
    if (after !== null && !UUID.test(after)) return invalid("query.after", "not an id")
    const mine = [...stub.docs.values()].filter((d: any) => d.user === user && (after === null || d.id > after)).sort((a: any, b: any) => (a.id < b.id ? -1 : 1))
    const part = mine.slice(0, Math.max(1, P.docsPerPart))
    const more = mine.length > part.length
    const files: [string, string][] = []
    if (after === null) files.push(["account.json", JSON.stringify({ email_of_the_token: "ada@example.test", user: { id: user }, graph: view(user, true) })])
    for (const d of part) files.push([`documents/${d.id}.json`, JSON.stringify({ document: d, defence_sessions: alive(user).filter((s) => s.doc === d.id) })])
    files.push(["about.json", JSON.stringify({ made_at: iso(), complete: !more, next: more ? part[part.length - 1].id : null, what: "Everything that SCRIBE's database holds about this account. Not in it: the sign-in service's own record of you, and backups." })])
    return { status: 200, body: null, file: { data: zip(files), type: "application/zip" }, headers: { "Content-Disposition": 'attachment; filename="scribe-my-data.zip"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } }
  }
  function close(user: string, body: any): Res {
    const bad = exact(body, ["base_version", "confirm", "data_exported"])
    if (bad) return bad
    if (!Number.isInteger(body.base_version) || body.base_version < 1) return invalid("base_version", "a whole number of 1 or more")
    if (body.confirm !== "erase my account") return invalid("confirm", "erase my account")
    if (typeof body.data_exported !== "boolean") return invalid("data_exported", "true or false")
    if (!body.data_exported) return invalid("data_exported", "true, when the user has their data or does not want it")
    if (P.eraserOff) return problem(503, "erasing_unavailable")
    if (body.base_version !== 1) return problem(409, "stale_base", { head_version: 1 }) // B6
    for (const [id, d] of [...stub.docs.entries()]) if ((d as any).user === user) stub.docs.delete(id)
    P.graphs.delete(user)
    for (const [id, s] of [...P.sessions.entries()]) if (s.user === user) P.sessions.delete(id)
    P.closed.add(user)
    return { status: 200, body: { closed: true, kept: KEPT, sign_in: SIGN_IN } }
  }

  stub.hooks.routes.push(async (r: { method: string; path: string; url: URL; body: any; user: string; key: string | undefined }): Promise<Res | null> => {
    if (!r.path.startsWith("/api/v1/")) return null
    if (P.closed.has(r.user)) return problem(403, "account_closed")
    const parts = r.path.slice("/api/v1/".length).split("/").filter(Boolean)
    if (parts[0] === "documents" && parts[2] === "export" && parts.length === 3 && r.method === "POST") return exportDocument(r.user, parts[1], r.body)
    if (parts[0] === "me" && parts[1] === "data" && parts.length === 2 && r.method === "GET") return myData(r.user, r.url)
    if (parts[0] === "me" && parts[1] === "close" && parts.length === 2 && r.method === "POST") return close(r.user, r.body)
    return defence(r.user, r.method, parts, r.body, r.key) ?? knowledge(r.user, r.method, parts, r.body, r.key, r.url)
  })
  return P
}

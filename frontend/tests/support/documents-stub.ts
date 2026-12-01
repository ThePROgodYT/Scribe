/**
 * An in-memory stand-in for /api/v1 that follows backend/README.md ("Documents (M13)") as exactly as one person can
 * read it. It is NOT the backend: nothing here proves the real service behaves this way. Plain, erasable TypeScript with no
 * imports, so vitest and `node` (for the headless browser pass) can both run it.
 */
export type Req = { method: string; url: string; headers: Record<string, string>; body: string | null }
export type Res = { status: number; body: unknown }
type Json = Record<string, any>

const SUBJECTS = ["mathematics", "physics", "chemistry", "biology", "computer-science", "engineering", "music", "humanities", "geography"]
const LANGS = ["en", "ta", "hi", "te", "ml", "kn"]
const STATUSES = ["draft", "ready", "needs-review"]
const KINDS = ["paragraph", "heading", "list", "equation", "diagram", "graph", "code", "music", "label"]
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

let counter = 0
export const uuid = (): string => {
  counter++
  const h = (counter + 0xabc000).toString(16).padStart(12, "0")
  return `00000000-0000-4000-8000-${h}`
}

const problem = (status: number, code: string, extra: Json = {}): Res => ({ status, body: { type: "about:blank", title: code, status, code, detail: code, ...extra } })
const invalid = (field: string, msg: string): Res => problem(422, "validation_error", { errors: [{ loc: ["body", ...field.split(".")], msg, type: "value_error" }] })

type Obj = { id: string; kind: string; title: string; description: string; payload: any; spoken_names: string[]; position: number; provenance: Json; validation: Json }
type Doc = {
  id: string; user: string; title: string; subject: string; language: string; status: string; favourite: boolean; created_at: string; updated_at: string
  deleted_at: string | null; version: number; words: { seq: number; text: string; language: string; received_at: string }[]; objects: Obj[]
  chain: Obj[][]; ptr: number; versions: { number: number; action: string; object_id: string | null; target: number | null; title: string; object_count: number; created_at: string; objects: Obj[] }[]
  ts: number
}

export type Stub = ReturnType<typeof createStub>

export function createStub(opts: { now?: () => number } = {}) {
  let seqNo = 0
  let clock = 1_780_000_000_000
  const now = opts.now ?? (() => (clock += 1000))
  const iso = (t = now()) => new Date(t).toISOString()
  const docs = new Map<string, Doc>()
  const keys = new Map<string, { fp: string; doc: string; kind: string; obj?: string }>()
  const users = new Map<string, string>() // token -> user id
  const hooks = { delay: 0, slow: [] as { match: RegExp; ms: number }[], failNext: [] as { match: RegExp; status: number; body?: unknown }[], log: [] as Req[] }

  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
  const summary = (d: Doc): Json => ({
    id: d.id, title: d.title, subject: d.subject, language: d.language, status: d.status, favourite: d.favourite, mode: "practice", excerpt: (d.words[0]?.text ?? "").slice(0, 200),
    object_count: d.objects.length, version: d.version, created_at: d.created_at, updated_at: d.updated_at, deleted_at: d.deleted_at,
  })
  const full = (d: Doc): Json => ({
    ...summary(d), words: clone(d.words), objects: clone(d.objects.map((o, i) => ({ ...o, position: i + 1 }))),
    history: { number: d.versions.at(-1)?.number ?? 0, can_undo: d.ptr > 0, can_redo: d.ptr < d.chain.length - 1 },
  })
  const touch = (d: Doc) => { d.version++; d.updated_at = iso() }
  const snap = (d: Doc, action: string, object: string | null = null, target: number | null = null, move = true) => {
    d.versions.push({ number: (d.versions.at(-1)?.number ?? 0) + 1, action, object_id: object, target, title: d.title, object_count: d.objects.length, created_at: iso(), objects: clone(d.objects) })
    if (d.versions.length > 100) d.versions.shift()
    if (move) { d.chain = d.chain.slice(0, d.ptr + 1); d.chain.push(clone(d.objects)); d.ptr = d.chain.length - 1 }
  }

  function checkPayload(kind: string, p: any): string | null {
    const isStr = (v: any, max: number, min = 0) => typeof v === "string" && v.length >= min && v.length <= max && !v.includes("\0")
    if (typeof p !== "object" || p === null || Array.isArray(p)) return "payload"
    const only = (...names: string[]) => Object.keys(p).every((k) => names.includes(k))
    switch (kind) {
      case "paragraph": return only("text") && isStr(p.text, 20000) ? null : "payload.text"
      case "label": return only("text") && isStr(p.text, 300) ? null : "payload.text"
      case "heading": return only("text", "level") && isStr(p.text, 300) && [1, 2, 3].includes(p.level) ? null : "payload.text"
      case "list": return only("ordered", "items") && typeof p.ordered === "boolean" && Array.isArray(p.items) && p.items.length <= 200 && p.items.every((i: any) => isStr(i, 2000)) ? null : "payload.items"
      case "equation": return only("latex", "variables") && isStr(p.latex, 5000, 1) && (p.variables === undefined || (Array.isArray(p.variables) && p.variables.length <= 50 && p.variables.every((v: any) => isStr(v?.symbol, 300) && isStr(v?.meaning, 300)))) ? null : "payload.latex"
      case "diagram": return only("labels") && Array.isArray(p.labels) && p.labels.length <= 100 && p.labels.every((l: any) => isStr(l, 300)) ? null : "payload.labels"
      case "graph": return only("x_label", "y_label", "points") && isStr(p.x_label, 300) && isStr(p.y_label, 300) && Array.isArray(p.points) && p.points.length <= 1000 && p.points.every((q: any) => typeof q?.x === "number" && typeof q?.y === "number") ? null : "payload.points"
      case "code": return only("language", "code") && isStr(p.language, 300) && isStr(p.code, 20000) ? null : "payload.code"
      case "music": return only("notation", "text") && isStr(p.notation, 300) && isStr(p.text, 20000) ? null : "payload.text"
    }
    return "kind"
  }
  const oneLine = (v: any, max: number, min = 1) => typeof v === "string" && v.trim().length >= min && v.trim().length <= max && !/[\u0000-\u001f\u007f]/.test(v)

  function exactFields(body: Json, allowed: string[]): Res | null {
    for (const k of Object.keys(body)) if (!allowed.includes(k)) return invalid(k, "extra fields are not allowed")
    return null
  }
  const baseOf = (body: Json): number | Res => (Number.isInteger(body.base_version) && body.base_version >= 1 ? body.base_version : invalid("base_version", "a whole number of 1 or more"))

  async function handle(req: Req): Promise<Res> {
    hooks.log.push(req)
    const slow = hooks.slow.find((x) => x.match.test(`${req.method} ${req.url}`))
    if (slow) { hooks.slow.splice(hooks.slow.indexOf(slow), 1); await new Promise((r) => setTimeout(r, slow.ms)) }
    if (hooks.delay) await new Promise((r) => setTimeout(r, hooks.delay))
    const fail = hooks.failNext.findIndex((f) => f.match.test(`${req.method} ${req.url}`))
    if (fail >= 0) { const f = hooks.failNext.splice(fail, 1)[0]; return { status: f.status, body: f.body ?? { code: "database_unavailable" } } }
    const url = new URL(req.url, "http://stub")
    const path = url.pathname
    const m = req.method
    if (m === "POST" && path === "/api/v1/auth/dev/sign-in") {
      const email = String(JSON.parse(req.body ?? "{}").email ?? "").trim().toLowerCase()
      let hash = 0
      for (const c of email) hash = (hash * 31 + c.charCodeAt(0)) >>> 0
      const id = `11111111-1111-4111-8111-${hash.toString(16).padStart(12, "0")}`
      const token = `tok-${id}-${users.size}`
      users.set(token, id)
      return { status: 200, body: { access_token: token, expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, user: { id, email } } }
    }
    const auth = req.headers["authorization"] ?? ""
    const user = auth.startsWith("Bearer ") ? users.get(auth.slice(7)) : undefined
    if (!user) return problem(401, "unauthenticated", { reason: auth ? "invalid" : "missing" })
    if (path === "/api/v1/me") return { status: 200, body: { id: user, email: "ada@example.test", display_name: "Ada", version: 1, created_at: iso(0), updated_at: iso(0) } }
    if (path === "/api/v1/me/preferences") {
      return { status: 200, body: { appearance: "light", density: "comfortable", high_contrast: false, reduced_motion: false, larger_text: false, spoken_feedback: false, speech_rate: 1, input_language: "en", output_language: "en", interface_language: "en", semantic_lock: true, knowledge_graph_visible: true, version: 1, updated_at: iso(0) } }
    }
    if (!path.startsWith("/api/v1/documents")) return problem(404, "not_found")
    const rest = path.slice("/api/v1/documents".length).split("/").filter(Boolean)
    const body: Json | null = req.body ? JSON.parse(req.body) : null
    const query = (name: string) => url.searchParams.get(name)
    const mine = (id: string | undefined): Doc | null => { const d = id ? docs.get(id) : undefined; return d && d.user === user ? d : null }

    // ---- list and create
    if (rest.length === 0 && m === "GET") {
      const allowed = ["limit", "cursor", "sort", "subject", "favourite", "bin", "updated_from", "updated_to", "q"]
      for (const k of url.searchParams.keys()) if (!allowed.includes(k)) return invalid(`query.${k}`, "an unknown parameter")
      const limit = query("limit") === null ? 20 : Number(query("limit"))
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return invalid("query.limit", "a whole number from 1 to 100")
      const sort = query("sort") ?? "created"
      if (!["created", "updated"].includes(sort)) return invalid("query.sort", "one of created, updated")
      const bin = query("bin") === "true"
      let items = [...docs.values()].filter((d) => d.user === user && (d.deleted_at !== null) === bin)
      if (query("subject")) { if (!SUBJECTS.includes(query("subject")!)) return invalid("query.subject", "unknown"); items = items.filter((d) => d.subject === query("subject")) }
      if (query("favourite")) items = items.filter((d) => d.favourite === (query("favourite") === "true"))
      if (query("updated_from")) items = items.filter((d) => Date.parse(d.updated_at) >= Date.parse(query("updated_from")!))
      if (query("updated_to")) items = items.filter((d) => Date.parse(d.updated_at) < Date.parse(query("updated_to")!))
      if (query("q") !== null) { const q = query("q")!; if (q.length < 1 || q.length > 100) return invalid("query.q", "1 to 100 characters"); items = items.filter((d) => d.title.toLowerCase().includes(q.toLowerCase())) }
      const key = (d: Doc) => (sort === "created" ? `${d.created_at}|${String(d.ts).padStart(8, "0")}` : `${d.updated_at}|${String(d.ts).padStart(8, "0")}`)
      items.sort((a, b) => (key(a) < key(b) ? 1 : -1))
      const cur = query("cursor")
      if (cur) {
        const decoded = (() => { try { return Buffer.from(cur, "base64url").toString() } catch { return "" } })()
        if (!decoded.startsWith(`${sort}:`)) return invalid("query.cursor", "not a cursor")
        const at = decoded.slice(sort.length + 1)
        items = items.filter((d) => key(d) < at)
      }
      const page = items.slice(0, limit)
      const next = items.length > limit ? Buffer.from(`${sort}:${key(page[page.length - 1])}`).toString("base64url") : null
      return { status: 200, body: { items: page.map(summary), next_cursor: next } }
    }
    if (rest.length === 0 && m === "POST") {
      const key = req.headers["idempotency-key"]
      if (!key || key.length > 128) return invalid("header.Idempotency-Key", "required")
      const fp = `${m} ${path} ${req.body}`
      const seen = keys.get(`${user}:${key}`)
      if (seen) { if (seen.fp !== fp) return problem(409, "idempotency_key_reused"); const d = docs.get(seen.doc); return d ? { status: 200, body: full(d) } : problem(404, "not_found") }
      const e = exactFields(body ?? {}, ["title", "subject", "language", "words", "words_language"]); if (e) return e
      const b = body ?? {}
      if (!oneLine(b.title, 200)) return invalid("title", "1 to 200 characters")
      if (!SUBJECTS.includes(b.subject)) return invalid("subject", "unknown subject")
      if (b.language !== undefined && !LANGS.includes(b.language)) return invalid("language", "unknown language")
      if (b.words !== undefined && !(typeof b.words === "string" && Array.from(b.words).length >= 1 && Array.from(b.words).length <= 20000)) return invalid("words", "1 to 20000 characters")
      if (b.words_language && b.words === undefined) return invalid("words_language", "there are no words")
      if ([...docs.values()].filter((d) => d.user === user).length >= 500) return problem(422, "limit_reached", { limit: "documents", max: 500 })
      const t = iso()
      const d: Doc = { id: uuid(), user, title: b.title.trim(), subject: b.subject, language: b.language ?? "en", status: "draft", favourite: false, created_at: t, updated_at: t, deleted_at: null, version: 1, words: [], objects: [], chain: [[]], ptr: 0, versions: [], ts: ++seqNo }
      if (b.words !== undefined) d.words.push({ seq: 1, text: b.words, language: b.words_language ?? b.language ?? "en", received_at: t })
      snap(d, "created", null, null, false)
      docs.set(d.id, d)
      keys.set(`${user}:${key}`, { fp, doc: d.id, kind: "create" })
      return { status: 201, body: full(d) }
    }
    const d = mine(rest[0])
    if (!UUID.test(rest[0] ?? "") || !d) return problem(404, "not_found")
    const sub = rest[1]
    // ---- read
    if (rest.length === 1 && m === "GET") return { status: 200, body: full(d) }
    if (sub === "versions" && m === "GET") {
      if (rest.length === 2) {
        const limit = query("limit") === null ? 20 : Number(query("limit"))
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) return invalid("query.limit", "1 to 100")
        const before = query("before") === null ? Infinity : Number(query("before"))
        const rows = d.versions.filter((v) => v.number < before).sort((a, b) => b.number - a.number)
        const page = rows.slice(0, limit)
        return { status: 200, body: { items: page.map(({ objects, ...v }) => v), next_before: rows.length > limit ? page[page.length - 1].number : null } }
      }
      const v = d.versions.find((x) => String(x.number) === rest[2])
      if (!v) return problem(404, "not_found")
      const { objects, ...row } = v
      return { status: 200, body: { ...row, objects: clone(objects.map((o, i) => ({ ...o, position: i + 1 }))) } }
    }

    // ---- writes: base_version, in_bin
    const writing = m !== "GET"
    const q = new URL(req.url, "http://stub").searchParams
    let base: number | Res
    if (m === "DELETE") base = q.get("base_version") && /^[1-9][0-9]*$/.test(q.get("base_version")!) ? Number(q.get("base_version")) : invalid("query.base_version", "required")
    else base = baseOf(body ?? {})
    if (typeof base !== "number") return base
    const isRestore = sub === "restore" && rest.length === 2
    const isDeleteDoc = m === "DELETE" && rest.length === 1
    const key = req.headers["idempotency-key"]
    const needsKey = (sub === "duplicate" || sub === "words" || (sub === "objects" && rest.length === 2 && m === "POST"))
    if (needsKey) {
      if (!key || key.length > 128) return invalid("header.Idempotency-Key", "required")
      const seen = keys.get(`${user}:${key}`)
      const fp = `${m} ${path} ${req.body}`
      if (seen) {
        if (seen.fp !== fp) return problem(409, "idempotency_key_reused")
        const again = docs.get(seen.doc)
        if (!again) return problem(404, "not_found")
        return { status: 200, body: seen.obj ? { ...full(again), object_id: seen.obj } : full(again) }
      }
    }
    if (base !== d.version) return problem(409, "stale_base", { head_version: d.version })
    if (writing && d.deleted_at && !isRestore && !isDeleteDoc) return problem(409, "in_bin")
    void writing

    if (isDeleteDoc) { if (!d.deleted_at) return problem(409, "not_in_bin"); docs.delete(d.id); return { status: 200, body: { deleted: d.id } } }
    if (m === "PATCH" && rest.length === 1) {
      const b = body!
      const e = exactFields(b, ["base_version", "title", "subject", "language", "status", "favourite"]); if (e) return e
      if (Object.keys(b).length < 2) return invalid("body", "nothing to change")
      if ("title" in b && !oneLine(b.title, 200)) return invalid("title", "1 to 200 characters")
      if ("subject" in b && !SUBJECTS.includes(b.subject)) return invalid("subject", "unknown subject")
      if ("language" in b && !LANGS.includes(b.language)) return invalid("language", "unknown language")
      if ("status" in b && !STATUSES.includes(b.status)) return invalid("status", "unknown status")
      if ("favourite" in b && typeof b.favourite !== "boolean") return invalid("favourite", "true or false")
      for (const k of ["subject", "language", "status", "favourite"]) if (k in b) (d as any)[k] = b[k]
      if ("title" in b) d.title = b.title.trim()
      touch(d)
      return { status: 200, body: summary(d) }
    }
    if (sub === "bin" && m === "POST") { d.deleted_at = iso(); touch(d); return { status: 200, body: summary(d) } }
    if (isRestore) { if (!d.deleted_at) return problem(409, "not_in_bin"); d.deleted_at = null; touch(d); return { status: 200, body: summary(d) } }
    if (sub === "duplicate" && m === "POST") {
      const e = exactFields(body!, ["base_version", "title"]); if (e) return e
      if ([...docs.values()].filter((x) => x.user === user).length >= 500) return problem(422, "limit_reached", { limit: "documents", max: 500 })
      const t = iso()
      const copy: Doc = { ...clone(d), id: uuid(), title: body!.title ?? `${d.title} copy`, favourite: false, created_at: t, updated_at: t, deleted_at: null, version: 1, ts: ++seqNo, versions: [], chain: [clone(d.objects)], ptr: 0 }
      snap(copy, "duplicated", null, null, false)
      docs.set(copy.id, copy)
      keys.set(`${user}:${key}`, { fp: `${m} ${path} ${req.body}`, doc: copy.id, kind: "duplicate" })
      return { status: 201, body: full(copy) }
    }
    if (sub === "words" && m === "POST") {
      const e = exactFields(body!, ["base_version", "text", "language"]); if (e) return e
      if (!(typeof body!.text === "string" && Array.from(body!.text).length >= 1 && Array.from(body!.text).length <= 20000)) return invalid("text", "1 to 20000 characters")
      if (!LANGS.includes(body!.language)) return invalid("language", "unknown language")
      if (d.words.length >= 100) return problem(422, "limit_reached", { limit: "words", max: 100 })
      d.words.push({ seq: d.words.length + 1, text: body!.text, language: body!.language, received_at: iso() })
      touch(d)
      keys.set(`${user}:${key}`, { fp: `${m} ${path} ${req.body}`, doc: d.id, kind: "words" })
      return { status: 201, body: full(d) }
    }
    if (sub === "objects" && rest.length === 2 && m === "POST") {
      const e = exactFields(body!, ["base_version", "kind", "payload", "title", "description", "spoken_names", "after"]); if (e) return e
      if (!KINDS.includes(body!.kind)) return invalid("kind", "unknown kind")
      const bad = checkPayload(body!.kind, body!.payload); if (bad) return invalid(bad, "not accepted")
      if (body!.title !== undefined && !oneLine(body!.title, 200, 0)) return invalid("title", "0 to 200 characters")
      if (body!.spoken_names !== undefined && !(Array.isArray(body!.spoken_names) && body!.spoken_names.length <= 10)) return invalid("spoken_names", "up to 10")
      if (d.objects.length >= 200) return problem(422, "limit_reached", { limit: "objects", max: 200 })
      const o: Obj = { id: uuid(), kind: body!.kind, title: (body!.title ?? "").trim(), description: body!.description ?? "", payload: body!.payload, spoken_names: body!.spoken_names ?? [], position: 0,
        provenance: { transform: null, actor: "student", sources: [] }, validation: { state: "not-validated", verdict: "unchecked", checks: [] } }
      let at = d.objects.length
      if ("after" in body!) { if (body!.after === null) at = 0; else { const i = d.objects.findIndex((x) => x.id === body!.after); if (i < 0) return invalid("after", "not an object of this document"); at = i + 1 } }
      d.objects.splice(at, 0, o)
      touch(d); snap(d, "object_added", o.id)
      keys.set(`${user}:${key}`, { fp: `${m} ${path} ${req.body}`, doc: d.id, kind: "object", obj: o.id })
      return { status: 201, body: { ...full(d), object_id: o.id } }
    }
    if (sub === "objects" && rest[2] === "order" && m === "POST") {
      const e = exactFields(body!, ["base_version", "ids"]); if (e) return e
      const ids: string[] = body!.ids
      if (!Array.isArray(ids) || ids.length !== d.objects.length || new Set(ids).size !== ids.length || !ids.every((i) => d.objects.some((o) => o.id === i))) return invalid("ids", "every object once")
      d.objects = ids.map((i) => d.objects.find((o) => o.id === i)!)
      touch(d); snap(d, "objects_reordered")
      return { status: 200, body: full(d) }
    }
    if (sub === "objects" && rest.length === 3) {
      const i = d.objects.findIndex((o) => o.id === rest[2])
      if (i < 0) return problem(404, "not_found")
      if (m === "DELETE") { const [gone] = d.objects.splice(i, 1); touch(d); snap(d, "object_removed", gone.id); return { status: 200, body: full(d) } }
      if (m === "PATCH") {
        const e = exactFields(body!, ["base_version", "payload", "title", "description", "spoken_names"]); if (e) return e
        if (Object.keys(body!).length < 2) return invalid("body", "nothing to change")
        const o = d.objects[i]
        if ("payload" in body!) { const bad = checkPayload(o.kind, body!.payload); if (bad) return invalid(bad, "not accepted"); o.payload = body!.payload }
        if ("title" in body!) { if (!oneLine(body!.title, 200, 0)) return invalid("title", "0 to 200 characters"); o.title = body!.title.trim() }
        if ("description" in body!) o.description = body!.description
        if ("spoken_names" in body!) o.spoken_names = body!.spoken_names
        o.validation = { state: "not-validated", verdict: "unchecked", checks: [] }
        touch(d); snap(d, "object_changed", o.id)
        return { status: 200, body: full(d) }
      }
    }
    if ((sub === "undo" || sub === "redo") && m === "POST") {
      const redo = sub === "redo"
      if (redo ? d.ptr >= d.chain.length - 1 : d.ptr <= 0) return problem(409, redo ? "nothing_to_redo" : "nothing_to_undo")
      d.ptr += redo ? 1 : -1
      d.objects = clone(d.chain[d.ptr])
      touch(d); snap(d, redo ? "redone" : "undone", null, null, false)
      return { status: 200, body: full(d) }
    }
    if (sub === "versions" && rest[3] === "restore" && m === "POST") {
      const v = d.versions.find((x) => String(x.number) === rest[2])
      if (!v) return problem(404, "not_found")
      d.objects = clone(v.objects).map((o: Obj) => ({ ...o, validation: { state: "not-validated", verdict: "unchecked", checks: [] } }))
      touch(d); snap(d, "restored", null, v.number)
      return { status: 200, body: full(d) }
    }
    return problem(404, "not_found")
  }

  // ---- test helpers (not part of the API)
  const seed = (user: string, input: { id?: string; title: string; subject?: string; words?: string; favourite?: boolean; deleted?: boolean; objects?: { kind: string; payload: unknown; title?: string }[] }): Doc => {
    const t = iso()
    const d: Doc = { id: input.id ?? uuid(), user, title: input.title, subject: input.subject ?? "physics", language: "en", status: "draft", favourite: !!input.favourite, created_at: t, updated_at: t, deleted_at: input.deleted ? t : null, version: 1,
      words: input.words === undefined ? [] : [{ seq: 1, text: input.words, language: "en", received_at: t }], objects: [], chain: [[]], ptr: 0, versions: [], ts: ++seqNo }
    for (const o of input.objects ?? []) d.objects.push({ id: uuid(), kind: o.kind, title: o.title ?? "", description: "", payload: o.payload, spoken_names: [], position: 0, provenance: { transform: null, actor: "student", sources: [] }, validation: { state: "not-validated", verdict: "unchecked", checks: [] } })
    snap(d, "created", null, null, false)
    d.chain = [clone(d.objects)]
    docs.set(d.id, d)
    return d
  }
  /** What another browser would do: changes a document behind the page's back. */
  const external = (id: string, change: (d: Doc) => void) => { const d = docs.get(id)!; change(d); touch(d); snap(d, "object_changed") }
  const token = (userId = "11111111-1111-4111-8111-000000000001") => { const t = `tok-seed-${users.size}`; users.set(t, userId); return t }
  return { handle, docs, seed, external, token, hooks, users, keys }
}

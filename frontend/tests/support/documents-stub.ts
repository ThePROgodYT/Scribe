/**
 * An in-memory stand-in for /api/v1 that follows backend/README.md ("Documents (M13)") as exactly as one person can
 * read it. It is NOT the backend: nothing here proves the real service behaves this way. Plain, erasable TypeScript with no
 * imports, so vitest and `node` (for the headless browser pass) can both run it.
 */
export type Req = { method: string; url: string; headers: Record<string, string>; body: string | null }
/** `headers` are added to the answer (Retry-After ...); `file` makes it a file (bytes and type) instead of JSON. Added with M15A, see practice-stub.ts. */
export type Res = { status: number; body: unknown; headers?: Record<string, string>; file?: { data: Uint8Array | string; type: string } }
/** A route that another part of the stub (practice-stub.ts) adds. It sees every authenticated request first and answers with a Res, or null to pass. */
export type Route = (req: { method: string; path: string; url: URL; headers: Record<string, string>; body: any; user: string; key: string | undefined }) => Res | null | Promise<Res | null>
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
  ts: number; tok?: number; c?: any
}

export type Stub = ReturnType<typeof createStub>

/**
 * A SCRIPTED stand-in for the compiler endpoints of /api/v1, following backend/README.md ("Compiler (M14)") as exactly as one person can
 * read it. It does NOT read words: a test says what "the engine" said (`plan`, `command`, `answer`, `speech`, `polish`, `ai`), and this file keeps
 * only the mechanics the contract states (base_version, Idempotency-Key replays, in_bin, current / not current, states of words, errors with
 * their codes and reasons, confirmation with a new key, a held change decided once). Nothing here proves the real engine behaves this way.
 *
 * Where the contract is silent, the choice made here is marked ASSUMPTION so that it can be checked against the real service:
 *   A1  compile / validate / edit / answer / polish / decide each make one version of the document (`object_changed`); lock only bumps `version`.
 *   A2  a replay of a key answers 200 with `changed` and `rechecked` empty (what compile_routes.py does with seen_before).
 *   A3  `Document.words` stay as in M13 (seq, text, language, received_at): kind and given are in `Compilation.words` only.
 *   A4  validate makes the compilation current again (the README says "after undo ... validate").
 *   A5  an object changed by hand (PATCH or reorder) is not carried by the compiler any more: compile keeps it and lists it in `kept_as_edited`.
 * (This part lives in documents-stub.ts because the file must stay import-free: node runs it directly.)
 */
type Host = {
  docs: Map<string, any>; keys: Map<string, any>; full: (d: any) => Json; touch: (d: any) => void; snap: (d: any, action: string, object?: string | null, target?: number | null, move?: boolean) => void
  iso: () => string; clone: <T>(v: T) => T; uuid: () => string; problem: (status: number, code: string, extra?: Json) => Res; invalid: (field: string, msg: string) => Res
}

export type PlanObject = {
  key: string; kind: string; title?: string; description?: string; payload: any; verdict?: string; state?: string; checks?: Json[]
  transform?: string | null; actor?: string; sources?: { id: number; span: [number, number] }[]; derived?: string[]
}
export type PlanQuestion = { key: string; kind?: "reading" | "conflict"; text: string; why?: string; readings?: { number: number; label: string; latex: string; speech: string }[]; where?: Json[] }
export type PlanChange = {
  id: string; key?: string; what?: "wording" | "cut"; class: string; status: string; before: string; after: string; reasons?: string[]; by?: string; name?: string
  /** what an accept does to the object */ apply?: any; undo?: any
}
export type Plan = {
  objects: PlanObject[]; words?: Record<number, { state: string; read_as?: string; say?: string }>; questions?: PlanQuestion[]
  stale?: { key: string; why: string }[]; changes?: PlanChange[]
}
export type CommandResult = { refuse?: { reason: string; detail: string }; confirm?: string; say?: string; apply?: (ctx: { d: any; obj: any }) => { changed?: string[]; rechecked?: string[] } | void }

export function createCompilerStub(h: Host) {
  const control = {
    available: true, reason: null as string | null, engine: "engine-1", subjects: ["mathematics", "physics", "computer-science", "music", "humanities"],
    ai: { available: false, reason: "no_api_key" as string | null }, tookMs: 12,
    plans: new Map<string, Plan | ((d: any) => Plan)>(),
    commands: [] as { match: RegExp; run: (ctx: { d: any; obj: any; text: string }) => CommandResult }[],
    onAnswer: null as null | ((ctx: { d: any; q: any; obj: any; reading?: number; text?: string }) => { say?: string; apply?: (ctx: { d: any; obj: any }) => { changed?: string[]; rechecked?: string[] } | void }),
    speech: new Map<string, Json>(),
    polish: null as null | ((d: any) => PlanChange[]),
    aiReadings: [] as { number: number; label: string; latex: string; speech: string }[],
    log: [] as string[],
  }
  const READERS = new Set(control.subjects)
  /** Say what the engine reads from this document's words on the next compile. */
  const plan = (docId: string, p: Plan | ((d: any) => Plan)) => { control.plans.set(docId, p) }

  const cs = (d: any) => (d.c ??= { upto: 0, tok: -1, result: null, lock: true, engine: "", made: new Map<string, string>(), hand: new Set<string>(), holds: [] as any[], wordMeta: new Map<number, Json>() })
  const wordMeta = (d: any, seq: number) => cs(d).wordMeta.get(seq) ?? { kind: "dictation", given: "words" }
  const plain = (o: any): string => {
    const p = o.payload
    switch (o.kind) {
      case "equation": return p.latex
      case "list": return p.items.join("\n")
      case "diagram": return p.labels.join(", ")
      case "graph": return o.description || `${p.y_label} against ${p.x_label}`
      case "code": return p.code
    }
    return p.text
  }
  const current = (d: any) => { const c = cs(d); return !!c.result && c.tok === d.tok && c.upto === d.words.length }
  const defaultPlan = (d: any): Plan => {
    const read = READERS.has(d.subject)
    return {
      objects: d.words.map((w: any) => ({ key: `w${w.seq}`, kind: "paragraph", payload: { text: w.text }, state: read ? "needs-review" : "needs-review", sources: [{ id: w.seq, span: [0, w.text.length] }] })),
      words: Object.fromEntries(d.words.map((w: any) => [w.seq, read ? { state: "read", say: "Saved." } : { state: "unread", say: "There is no reader for this subject yet." }])),
    }
  }
  const idOf = (d: any, key: string) => cs(d).made.get(key)
  const where = (d: any, w: Json[]) => w.map((x) => (x.key ? { object_id: idOf(d, x.key), ...(x.part ? { part: x.part } : {}) } : { text: x.text }))

  function view(d: any): Json {
    const c = cs(d)
    const got = c.result ?? { words: {}, questions: [], stale: [], kept: [] }
    const now = current(d)
    return {
      compiled: !!c.result, current: now, same_engine: !!c.result && c.engine === control.engine, reader: READERS.has(d.subject), semantic_lock: c.lock,
      words: d.words.map((w: any) => {
        const x = w.seq <= c.upto ? got.words[w.seq] ?? { state: "read" } : undefined // a word the plan says nothing of was read
        const meta = wordMeta(d, w.seq)
        return { seq: w.seq, kind: meta.kind, given: meta.given, read_as: x?.read_as ?? null, state: x?.state ?? "not-compiled", reason: x && ["unread", "refused", "set-aside"].includes(x.state) ? x.say ?? null : null, say: x?.say ?? null }
      }),
      questions: now ? got.questions : [], stale: now ? got.stale : [], kept_as_edited: now ? got.kept : [],
    }
  }
  const done = (d: any, changed: string[] = [], rechecked: string[] = [], extra: Json = {}): Json => ({ document: h.full(d), compilation: view(d), changed, rechecked, ...extra })

  function adopt(d: any, p: Plan, first: boolean): { changed: string[]; rechecked: string[] } {
    const c = cs(d)
    const before = new Map<string, string>(d.objects.map((o: any) => [o.id, JSON.stringify([o.payload, o.title])]))
    const checks = new Map<string, string>(d.objects.map((o: any) => [o.id, JSON.stringify(o.validation)]))
    const next: any[] = []
    const kept: string[] = []
    for (const po of p.objects) if (!c.made.has(po.key)) c.made.set(po.key, h.uuid())
    for (const po of p.objects) {
      const id = c.made.get(po.key)!
      const old = d.objects.find((o: any) => o.id === id)
      if (old && c.hand.has(id)) { next.push(old); kept.push(id); continue }
      next.push({
        id, kind: po.kind, title: po.title ?? "", description: po.description ?? "", payload: po.payload, spoken_names: old?.spoken_names ?? [], position: 0,
        provenance: { transform: po.transform === undefined ? "T1" : po.transform, actor: po.actor ?? "student", sources: po.sources ?? [] },
        validation: { state: po.state ?? (po.verdict === "verified" || po.verdict === "consistent" ? "consistent" : po.verdict === "conflict" || po.verdict === "invalid" ? "inconsistent" : "not-validated"), verdict: po.verdict ?? "unchecked", checks: (po.checks ?? []).map((k: Json) => ({ ...k, ...(k.where ? { where: where(d, k.where) } : {}) })) },
        // measured on the real service: a check names the object it belongs to among its places (`where`), with no part

      })
    }
    for (const o of d.objects) if (!next.some((n) => n.id === o.id) && c.hand.has(o.id)) next.push(o) // A5: by hand, kept
    d.objects = next
    const ids = (k: string) => idOf(d, k)
    c.result = {
      words: p.words ?? {}, kept,
      questions: (p.questions ?? []).map((q) => ({ object_id: ids(q.key), kind: q.kind ?? "reading", text: q.text, why: q.why ?? "", readings: q.readings ?? [], ...(q.where ? { where: where(d, q.where) } : {}) })),
      stale: (p.stale ?? []).map((s) => ({ object_id: ids(s.key), why: s.why })),
      changes: (p.changes ?? []).map((x) => ({ ...x, object_id: x.key ? ids(x.key) : null })),
    }
    c.upto = d.words.length
    c.engine = control.engine
    const changed = d.objects.filter((o: any) => before.get(o.id) !== JSON.stringify([o.payload, o.title])).map((o: any) => o.id)
    const rechecked = d.objects.filter((o: any) => !changed.includes(o.id) && checks.get(o.id) !== JSON.stringify(o.validation)).map((o: any) => o.id)
    void first
    return { changed, rechecked }
  }
  const settle = (d: any, action: string, objectId: string | null = null) => { h.touch(d); h.snap(d, action, objectId); cs(d).tok = d.tok }

  const addWord = (d: any, text: string, kind: string, given: string) => {
    const seq = d.words.length + 1
    d.words.push({ seq, text, language: d.language, received_at: h.iso() })
    cs(d).wordMeta.set(seq, { kind, given })
    cs(d).upto = Math.max(cs(d).upto, seq) // the engine was given it as part of this very call
    return seq
  }
  const setWordSay = (d: any, seq: number, state: string, say: string) => { cs(d).result.words[seq] = { state, say } }

  const transformations = (d: any): Json[] => {
    const c = cs(d)
    const words = new Map<number, string>(d.words.map((w: any) => [w.seq, w.text]))
    const out: Json[] = d.objects.map((o: any) => ({
      id: `object-${o.id}`, object_id: o.id, what: "object", class: o.provenance.transform, status: "applied", actor: o.provenance.actor,
      before: o.provenance.sources.map((s: any) => (words.get(s.id) ?? "").slice(s.span[0], s.span[1])).join(" ") || null, after: plain(o), reasons: [], decisions: [], by: null,
    }))
    if (c.result && current(d)) {
      for (const x of c.result.changes ?? []) {
        out.push({ id: x.id, object_id: x.object_id, what: x.what ?? (x.id.startsWith("cut-") ? "cut" : "wording"), class: x.class, status: x.status, actor: "ai_proposal", before: x.before, after: x.after, reasons: x.reasons ?? [],
          decisions: x.status === "held" ? ["accept", "reject"] : x.status === "applied" || x.status === "accepted" ? ["restore"] : [], by: x.by ?? "Simulated polish (fixed rules, no AI model)", name: x.name })
      }
    }
    for (const r of c.holds) out.push({ id: `ai-${r.id}`, object_id: r.object_id, what: "reading", class: "T4", status: r.status, actor: "ai_proposal", before: r.words, after: null, readings: r.readings, picked: r.picked ?? null, by: r.by, reasons: ["An AI suggested this. Nothing has checked it, and it is never Verified."], decisions: r.status === "held" ? ["accept", "reject"] : [] })
    return out
  }

  const refuse = (reason: string, detail: string) => h.problem(422, "command_refused", { detail, reason, say: detail })

  /** Returns null when the request is not a compiler route. `ctx` carries what the host already worked out. */
  function handle(ctx: { m: string; rest: string[]; body: Json | null; query: URLSearchParams; key: string | undefined; user: string; d: any; path: string; raw: string | null }): Res | null {
    const { m, rest, body, d, key, user } = ctx
    const sub = rest[1]
    const obj = rest[2] === undefined ? undefined : d.objects.find((o: any) => o.id === rest[2])
    const isObj = sub === "objects" && rest.length === 4 && ["edit", "answer", "speech", "provenance", "ai"].includes(rest[3])
    const isTr = sub === "transformations" && ((rest.length === 2 && m === "GET") || (rest.length === 4 && rest[3] === "decision" && m === "POST"))
    const own = ["compile", "validate", "compilation", "lock", "polish"].includes(sub) && rest.length === 2
    if (!own && !isObj && !isTr) return null
    control.log.push(`${m} ${ctx.path}`)
    const needsKey = (isObj && ["edit", "answer", "ai"].includes(rest[3])) || sub === "polish" || (isTr && m === "POST")
    const fp = `${m} ${ctx.path} ${ctx.raw}`
    if (m === "GET") {
      if (sub === "compilation") return { status: 200, body: view(d) }
      if (sub === "transformations") return { status: 200, body: { items: transformations(d) } }
      if (!obj) return h.problem(404, "not_found")
      if (rest[3] === "speech") {
        const level = ctx.query.get("level") ?? "brief"
        if (!["brief", "detailed", "structural"].includes(level)) return h.invalid("query.level", "one of brief, detailed, structural")
        const said = control.speech.get(obj.id)?.[level]
        return { status: 200, body: { object_id: obj.id, level, text: said ?? plain(obj), from: said !== undefined ? "compiler" : "payload", validation: { state: obj.validation.state, verdict: obj.validation.verdict } } }
      }
      const c = cs(d)
      const byHand = ![...c.made.values()].includes(obj.id) || c.hand.has(obj.id)
      const planned = (typeof control.plans.get(d.id) === "function" ? (control.plans.get(d.id) as any)(d) : control.plans.get(d.id)) as Plan | undefined
      const key2 = [...c.made.entries()].find(([, id]) => id === obj.id)?.[0]
      const derived = (planned?.objects.find((o) => o.key === key2)?.derived ?? []).map((k) => ({ object_id: idOf(d, k) ?? null }))
      return { status: 200, body: { object_id: obj.id, transform: obj.provenance.transform, actor: obj.provenance.actor, made_by_hand: byHand, derived_from: byHand ? [] : derived,
        sources: obj.provenance.sources.filter((s: any) => d.words.some((w: any) => w.seq === s.id)).map((s: any) => { const w = d.words.find((x: any) => x.seq === s.id); const meta = wordMeta(d, s.id); return { seq: s.id, span: s.span, text: w.text.slice(s.span[0], s.span[1]), kind: meta.kind, given: meta.given, language: w.language } }) } }
    }
    // --- writes ------------------------------------------------------------------------------------------------
    if (needsKey) {
      if (!key || key.length > 128) return h.invalid("header.Idempotency-Key", "required")
      const seen = h.keys.get(`${user}:${key}`)
      if (seen) { if (seen.fp !== fp) return h.problem(409, "idempotency_key_reused"); const again = h.docs.get(seen.doc); return again ? { status: 200, body: done(again) } : h.problem(404, "not_found") } // A2
    }
    if (!Number.isInteger(body?.base_version) || body!.base_version < 1) return h.invalid("base_version", "a whole number of 1 or more")
    if (body!.base_version !== d.version) return h.problem(409, "stale_base", { head_version: d.version })
    if (d.deleted_at) return h.problem(409, "in_bin")
    const remember = () => { if (key) h.keys.set(`${user}:${key}`, { fp, doc: d.id, kind: "compiler" }) }
    const unavailable = () => (control.available ? null : h.problem(503, "compiler_unavailable", { reason: control.reason ?? "not_configured" }))
    const c = cs(d)

    if (sub === "lock") {
      for (const k of Object.keys(body!)) if (!["base_version", "on"].includes(k)) return h.invalid(k, "extra fields are not allowed")
      if (typeof body!.on !== "boolean") return h.invalid("on", "true or false")
      c.lock = body!.on
      h.touch(d)
      return { status: 200, body: done(d) }
    }
    const down = unavailable()
    if (down) return down
    if (sub === "compile") {
      const p = control.plans.get(d.id)
      const planned = typeof p === "function" ? p(d) : p ?? defaultPlan(d)
      const r = adopt(d, planned, !c.result)
      settle(d, "object_changed")
      return { status: 200, body: done(d, r.changed, r.rechecked, { took_ms: control.tookMs }) }
    }
    if (sub === "validate") {
      if (!c.result) return refuse("compile_first", "Compile your words first.")
      const p = control.plans.get(d.id)
      const planned = typeof p === "function" ? p(d) : p ?? defaultPlan(d)
      const upto = c.upto
      const r = adopt(d, planned, false)
      c.upto = upto // validate checks the objects only: what words were read does not change
      c.tok = d.tok // A4
      h.touch(d) // measured on the real service: validate bumps `version` and makes no history version
      return { status: 200, body: done(d, [], [...r.changed, ...r.rechecked]) }
    }
    if (sub === "polish") {
      if (d.subject !== "humanities") return refuse("no_reader", "Only writing can be polished.")
      if (!current(d)) return refuse("compile_first", "Compile your words first.")
      const made = control.polish ? control.polish(d) : []
      const changes = made.map((x) => ({ ...x, object_id: x.key ? idOf(d, x.key) : null, status: c.lock && x.status === "applied" ? "held" : x.status }))
      c.result.changes = [...(c.result.changes ?? []).filter((x: any) => !changes.some((y) => y.id === x.id)), ...changes]
      const changed: string[] = []
      for (const x of changes) if (x.status === "applied" && x.apply && x.object_id) { const o = d.objects.find((q: any) => q.id === x.object_id); if (o) { o.payload = x.apply; changed.push(o.id) } }
      const seq = addWord(d, "polish my answer", "command", "button")
      cs(d).wordMeta.set(seq, { kind: "command", given: "button" })
      setWordSay(d, seq, "read", `Simulated polish (fixed rules, no AI model). ${changes.length} changes.`)
      settle(d, "object_changed")
      remember()
      return { status: 201, body: done(d, changed, []) }
    }
    if (isTr) {
      const tid = rest[2]
      if (!current(d)) return refuse("compile_first", "Compile your words first.")
      const p = body!
      for (const k of Object.keys(p)) if (!["base_version", "decision", "reading"].includes(k)) return h.invalid(k, "extra fields are not allowed")
      if (!["accept", "reject", "restore"].includes(p.decision)) return h.invalid("decision", "accept, reject or restore")
      if (tid.startsWith("ai-")) {
        const hold = c.holds.find((x: any) => `ai-${x.id}` === tid)
        if (!hold) return h.problem(404, "not_found")
        if (hold.status !== "held" || !["accept", "reject"].includes(p.decision)) return refuse("not_open", `This reading is ${hold.status}, so it cannot be decided that way.`)
        if (p.decision === "reject") { hold.status = "rejected"; h.touch(d); remember(); return { status: 201, body: done(d) } }
        if (!Number.isInteger(p.reading) || p.reading < 1 || p.reading > hold.readings.length) return h.invalid("reading", `a number from 1 to ${hold.readings.length}`)
        const o = d.objects.find((q: any) => q.id === hold.object_id)
        const rd = hold.readings[p.reading - 1]
        hold.status = "accepted"; hold.picked = p.reading
        if (o) { o.kind = "equation"; o.payload = { latex: rd.latex, variables: [] }; o.provenance = { transform: "T4", actor: "ai_proposal", sources: o.provenance.sources }; o.validation = { state: "needs-review", verdict: "unchecked", checks: [] } }
        addWord(d, p.reading === 1 ? "first" : p.reading === 2 ? "second" : "third", "answer", "button")
        c.result.words[d.words.length] = { state: "read", say: "Got it." }
        settle(d, "object_changed")
        remember()
        return { status: 201, body: done(d, o ? [o.id] : []) }
      }
      if (p.reading !== undefined) return h.invalid("reading", "only for an AI's reading")
      const ch = (c.result.changes ?? []).find((x: any) => x.id === tid)
      if (!ch) return h.problem(404, "not_found")
      const open: string[] = ch.status === "held" ? ["accept", "reject"] : ch.status === "applied" || ch.status === "accepted" ? ["restore"] : []
      if (!open.includes(p.decision)) return refuse("not_open", `This change is ${ch.status}, so it cannot be decided that way.`)
      const o = d.objects.find((q: any) => q.id === ch.object_id)
      const changed: string[] = []
      if (p.decision === "accept") { ch.status = "accepted"; if (o && ch.apply) { o.payload = ch.apply; changed.push(o.id) } }
      else if (p.decision === "reject") ch.status = "rejected"
      else { ch.status = "rejected"; if (o && ch.undo) { o.payload = ch.undo; changed.push(o.id) } }
      const seq = addWord(d, `${p.decision} ${tid}`, "command", "button")
      setWordSay(d, seq, "read", `${p.decision === "accept" ? "Accepted" : p.decision === "reject" ? "Rejected" : "Restored"} ${tid}.`)
      settle(d, "object_changed")
      remember()
      return { status: 201, body: done(d, changed) }
    }
    // --- one object
    if (!obj) return h.problem(404, "not_found")
    const what = rest[3]
    if (what === "ai") {
      for (const k of Object.keys(body!)) if (!["base_version", "send_to_ai"].includes(k)) return h.invalid(k, "extra fields are not allowed")
      if (body!.send_to_ai !== true) return h.invalid("send_to_ai", "true, when the student has said that these words may be sent")
      if (!control.ai.available) return h.problem(503, "ai_unavailable", { reason: "no_api_key", detail: "No AI is set up here. Everything else works without one." })
      if (!current(d)) return refuse("compile_first", "Compile your words first.")
      if (d.subject !== "mathematics" || obj.kind !== "paragraph" || obj.validation.state !== "needs-review") return refuse("not_unread", "An AI is only asked about unread words in mathematics.")
      if (c.holds.some((x: any) => x.object_id === obj.id && x.status === "held")) return refuse("already_held", "Readings of these words are already waiting for your decision.")
      c.holds.push({ id: h.uuid(), object_id: obj.id, words: obj.payload.text, readings: control.aiReadings, status: "held", by: "stand-in model" })
      h.touch(d)
      remember()
      return { status: 201, body: done(d) }
    }
    if (what === "edit" || what === "answer") {
      if (!current(d)) return refuse("compile_first", "Compile your words first, then give the command.")
      if ([...c.made.values()].includes(obj.id) === false || c.hand.has(obj.id)) return refuse("by_hand", "You made or changed this object by hand, so SCRIBE does not read it from your words. Change it directly.")
    }
    if (what === "edit") {
      for (const k of Object.keys(body!)) if (!["base_version", "text", "confirm"].includes(k)) return h.invalid(k, "extra fields are not allowed")
      if (typeof body!.text !== "string" || body!.text.length < 1 || Array.from(body!.text).length > 1000) return h.invalid("text", "1 to 1000 characters")
      const hit = control.commands.find((x) => x.match.test(body!.text))
      const r: CommandResult = hit ? hit.run({ d, obj, text: body!.text }) : { refuse: { reason: "unparseable", detail: "I did not understand that command." } }
      if (r.refuse) return refuse(r.refuse.reason, r.refuse.detail)
      if (r.confirm && body!.confirm !== true) return h.problem(409, "confirmation_needed", { detail: r.confirm, say: r.confirm })
      const out = r.apply?.({ d, obj }) ?? {}
      const seq = addWord(d, body!.text, "command", "words")
      setWordSay(d, seq, "read", r.say ?? "Done.")
      settle(d, "object_changed", obj.id)
      remember()
      return { status: 201, body: done(d, out.changed ?? [], out.rechecked ?? []) }
    }
    if (what === "answer") {
      for (const k of Object.keys(body!)) if (!["base_version", "reading", "text"].includes(k)) return h.invalid(k, "extra fields are not allowed")
      if ((body!.reading === undefined) === (body!.text === undefined)) return h.invalid("body", "either reading or text")
      if (body!.reading !== undefined && ![1, 2].includes(body!.reading)) return h.invalid("reading", "1 or 2")
      if (body!.text !== undefined && !(typeof body!.text === "string" && body!.text.length >= 1 && Array.from(body!.text).length <= 200)) return h.invalid("text", "1 to 200 characters")
      const qi = c.result.questions.findIndex((q: any) => q.object_id === obj.id)
      if (qi < 0) return refuse("not_open", "That question is no longer there.")
      const q = c.result.questions[qi]
      const r = control.onAnswer?.({ d, q, obj, reading: body!.reading, text: body!.text }) ?? {
        say: "Got it.",
        apply: () => { if (body!.reading) { const rd = q.readings[body!.reading - 1]; if (rd) obj.payload = { latex: rd.latex, variables: [] } } },
      }
      const out = r.apply?.({ d, obj }) ?? {}
      c.result.questions.splice(qi, 1)
      const seq = addWord(d, body!.text ?? (body!.reading === 1 ? "first" : "second"), "answer", body!.text !== undefined ? "words" : "button")
      setWordSay(d, seq, "read", r.say ?? "Got it.")
      settle(d, "object_changed", obj.id)
      remember()
      return { status: 201, body: done(d, (out as Json).changed ?? [obj.id], (out as Json).rechecked ?? []) }
    }
    return h.problem(404, "not_found")
  }

  return { control, plan, handle, view, current, cs, status: () => ({
    available: control.available, reason: control.available ? null : control.reason ?? "not_configured", engine: control.engine, subjects: control.subjects, stages: [] as string[],
    limits: { seconds: 10, at_once: 2, input_bytes: 2097152, command_characters: 1000 }, ai: control.ai,
  }) }
}


export function createStub(opts: { now?: () => number } = {}) {
  let seqNo = 0
  let clock = 1_780_000_000_000
  const now = opts.now ?? (() => (clock += 1000))
  const iso = (t = now()) => new Date(t).toISOString()
  const docs = new Map<string, Doc>()
  const keys = new Map<string, { fp: string; doc: string; kind: string; obj?: string }>()
  const users = new Map<string, string>() // token -> user id
  const hooks = { delay: 0, slow: [] as { match: RegExp; ms: number }[], failNext: [] as { match: RegExp; status: number; body?: unknown; headers?: Record<string, string> }[], log: [] as Req[], routes: [] as Route[] }

  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
  // (the compiler is created below, once `full`, `touch` and `snap` exist)
  const summary = (d: Doc): Json => ({
    id: d.id, title: d.title, subject: d.subject, language: d.language, status: d.status, favourite: d.favourite, mode: "practice", excerpt: (d.words[0]?.text ?? "").slice(0, 200),
    object_count: d.objects.length, version: d.version, created_at: d.created_at, updated_at: d.updated_at, deleted_at: d.deleted_at,
  })
  const full = (d: Doc): Json => ({
    ...summary(d), words: d.words.map((w) => ({ seq: w.seq, text: w.text, language: w.language, received_at: w.received_at })), objects: clone(d.objects.map((o, i) => ({ ...o, position: i + 1 }))),
    history: { number: d.versions.at(-1)?.number ?? 0, can_undo: d.ptr > 0, can_redo: d.ptr < d.chain.length - 1 },
  })
  const touch = (d: Doc) => { d.version++; d.updated_at = iso() }
  const snap = (d: Doc, action: string, object: string | null = null, target: number | null = null, move = true) => {
    d.tok = (d.tok ?? 0) + 1
    d.versions.push({ number: (d.versions.at(-1)?.number ?? 0) + 1, action, object_id: object, target, title: d.title, object_count: d.objects.length, created_at: iso(), objects: clone(d.objects) })
    if (d.versions.length > 100) d.versions.shift()
    if (move) { d.chain = d.chain.slice(0, d.ptr + 1); d.chain.push(clone(d.objects)); d.ptr = d.chain.length - 1 }
  }

  const compiler = createCompilerStub({ docs, keys: keys as Map<string, any>, full, touch, snap, iso, clone, uuid, problem, invalid })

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
    if (fail >= 0) { const f = hooks.failNext.splice(fail, 1)[0]; return { status: f.status, body: f.body ?? { code: "database_unavailable" }, headers: f.headers } }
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
    for (const route of hooks.routes) {
      const out = await route({ method: m, path, url, headers: req.headers, body: req.body ? JSON.parse(req.body) : null, user, key: req.headers["idempotency-key"] })
      if (out) return out
    }
    if (path === "/api/v1/compiler" && m === "GET") return { status: 200, body: compiler.status() }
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
    const compiled = compiler.handle({ m, rest, body, query: url.searchParams, key: req.headers["idempotency-key"], user, d, path, raw: req.body })
    if (compiled) return compiled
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
      const lock = d.c?.lock ?? true
      copy.c = undefined // measured on the real service: a copy is not compiled (compiled false, current false), and keeps the lock
      compiler.cs(copy).lock = lock
      snap(copy, "duplicated", null, null, false)
      docs.set(copy.id, copy)
      keys.set(`${user}:${key}`, { fp: `${m} ${path} ${req.body}`, doc: copy.id, kind: "duplicate" })
      return { status: 201, body: full(copy) }
    }
    if (sub === "words" && m === "POST") {
      const e = exactFields(body!, ["base_version", "text", "language", "kind"]); if (e) return e
      if (body!.kind !== undefined && !["dictation", "command"].includes(body!.kind)) return invalid("kind", "dictation or command")
      if (!(typeof body!.text === "string" && Array.from(body!.text).length >= 1 && Array.from(body!.text).length <= 20000)) return invalid("text", "1 to 20000 characters")
      if (!LANGS.includes(body!.language)) return invalid("language", "unknown language")
      if (d.words.length >= 100) return problem(422, "limit_reached", { limit: "words", max: 100 })
      d.words.push({ seq: d.words.length + 1, text: body!.text, language: body!.language, received_at: iso() })
      compiler.cs(d).wordMeta.set(d.words.length, { kind: body!.kind ?? "dictation", given: "words" })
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
        compiler.cs(d).hand.add(o.id) // A5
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
  return { handle, docs, seed, external, token, hooks, users, keys, util: { problem, invalid, iso, uuid, clone, full }, compiler: Object.assign(compiler.control, { plan: compiler.plan, view: compiler.view, cs: compiler.cs, current: compiler.current }) }
}

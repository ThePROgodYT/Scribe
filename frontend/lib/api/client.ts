import { ApiError, errorFromResponse } from "./errors"
import {
  readCompilation, readDone, readProvenance, readSpeech, readStatus, readTransformations,
  type Compilation, type CompilerStatus, type DecisionKind, type Done, type ObjectProvenance, type Speech, type SpeechLevel, type Transformation,
} from "./compiler"
import {
  readClosed, readConsent, readConsentChanged, readDefenceList, readDefenceSession, readDefenceStatus, readDeletedAll, readGraph, readMade,
  type Closed, type Consent, type Deleted, type DefenceListItem, type DefenceSession, type DefenceStatus, type Graph, type Deleted as DeletedCounts,
} from "./practice"
import {
  listQueryString, readDocument, readPage, readSummary, readVersionFull, readVersionPage,
  type DocumentChanges, type DocumentFull, type DocumentPage, type DocumentSummary, type ListQuery, type NewDocument, type NewObject, type ObjectChanges,
  type VersionFull, type VersionPage,
} from "./documents"

export const DEFAULT_API_URL = "http://localhost:8000"
export const DEFAULT_TIMEOUT_MS = 15_000
/** The engine may take up to 10 s, and waiting for a turn up to 5 s: the page waits a little longer than that. */
export const COMPILE_TIMEOUT_MS = 30_000
export const AI_TIMEOUT_MS = 60_000
/** The server makes a file in 50 seconds at the most (Pandoc 20, Typst 30, text formats 10), so the page waits a little longer than that. */
export const EXPORT_TIMEOUT_MS = 65_000
/** A part of one's data is packed from many documents and may be large. */
export const DATA_TIMEOUT_MS = 180_000

export type ApiClientOptions = {
  baseUrl?: string
  /** The bearer token for this call, or null when there is none. Called for every request. */
  getToken: () => Promise<string | null> | string | null
  timeoutMs?: number
  fetchImpl?: typeof fetch
  /** Called when the server says the token is missing, expired or invalid (before the error is thrown), with the token this request used. */
  onUnauthenticated?: (error: ApiError, usedToken: string | null) => void
}

export type RequestOptions = {
  body?: unknown
  signal?: AbortSignal
  /** false for the one call that has no token yet (development sign-in). */
  auth?: boolean
  timeoutMs?: number
  /** Extra headers for this call. Authorization, Content-Type and Idempotency-Key cannot be set here. */
  headers?: Record<string, string>
  /** One per thing the user wants made; the same on a retry of it (see lib/api/intent.ts). 1 to 128 printable ASCII characters. */
  idempotencyKey?: string
  /** The answer is a file: its bytes and the few headers the browser may read, instead of JSON. Errors are still read as problem+json. */
  file?: boolean
}

/** A file from the API. Held in memory only, until the page saves it; never in a URL, storage or a cookie. */
export type FileAnswer = { bytes: Uint8Array; contentType: string; disposition: string | null; sha256: string | null; typedEquations: number | null }
export type ExportFormat = "docx" | "pdf" | "latex" | "html" | "markdown"

const KEY_PATTERN = /^[ -~]{1,128}$/
const RESERVED = new Set(["authorization", "content-type", "idempotency-key", "accept"])

export function normaliseBaseUrl(raw: string | undefined): string {
  const value = (raw ?? "").trim() || DEFAULT_API_URL
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error("The API address is not a valid URL.")
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("The API address must be http or https.")
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`
}

export type Me = {
  id: string
  email: string | null
  display_name: string | null
  version: number
  created_at: string
  updated_at: string
}

export type Appearance = "light" | "dark" | "system"
export type Density = "comfortable" | "compact"
export type Language = "en" | "ta" | "hi" | "te" | "ml" | "kn"
export type SpeechRate = 0.75 | 1 | 1.25 | 1.5

export type Preferences = {
  appearance: Appearance
  density: Density
  high_contrast: boolean
  reduced_motion: boolean
  larger_text: boolean
  spoken_feedback: boolean
  speech_rate: SpeechRate
  input_language: Language
  output_language: Language
  interface_language: Language
  semantic_lock: boolean
  knowledge_graph_visible: boolean
  version: number
  updated_at: string
}
export type PreferenceChanges = Partial<Omit<Preferences, "version" | "updated_at">>

export type DevSignInResult = {
  access_token: string
  expires_at: number // seconds since the epoch
  expires_in: number
  user: { id: string; email: string }
}

export function createApiClient(options: ApiClientOptions) {
  const base = normaliseBaseUrl(options.baseUrl)
  const doFetch = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args))

  async function request<T>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, o: RequestOptions = {}): Promise<T> {
    if (!path.startsWith("/") || path.startsWith("//") || path.includes("://")) throw new Error("API paths are relative to the API address.")
    if (o.signal?.aborted) throw new ApiError("aborted", null)
    const headers: Record<string, string> = { Accept: "application/json, application/problem+json" }
    for (const [name, value] of Object.entries(o.headers ?? {})) if (!RESERVED.has(name.toLowerCase())) headers[name] = value
    if (o.idempotencyKey !== undefined) {
      if (!KEY_PATTERN.test(o.idempotencyKey)) throw new Error("An Idempotency-Key is 1 to 128 printable ASCII characters.")
      headers["Idempotency-Key"] = o.idempotencyKey
    }
    let usedToken: string | null = null
    if (o.auth !== false) {
      const token = await options.getToken()
      if (!token) {
        const error = new ApiError("unauthenticated", null, { reason: "missing" })
        options.onUnauthenticated?.(error, null)
        throw error
      }
      usedToken = token
      headers.Authorization = `Bearer ${token}`
    }
    let body: string | undefined
    if (o.body !== undefined) {
      headers["Content-Type"] = "application/json"
      body = JSON.stringify(o.body)
    }

    if (o.signal?.aborted) throw new ApiError("aborted", null) // cancelled while the token was being read
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(), o.timeoutMs ?? options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    const signal = o.signal ? AbortSignal.any([o.signal, timeout.signal]) : timeout.signal
    const stopped = (): ApiError | null =>
      o.signal?.aborted ? new ApiError("aborted", null) : timeout.signal.aborted ? new ApiError("timeout", null) : null
    try {
      let response: Response
      try {
        response = await doFetch(`${base}${path}`, { method, headers, body, signal, credentials: "omit", cache: "no-store" })
      } catch {
        throw stopped() ?? new ApiError("network", null)
      }
      if (o.file && response.ok) {
        try {
          const typed = Number(response.headers.get("X-Scribe-Typed-Equations"))
          const answer: FileAnswer = {
            bytes: new Uint8Array(await response.arrayBuffer()), contentType: response.headers.get("Content-Type") ?? "", disposition: response.headers.get("Content-Disposition"),
            sha256: response.headers.get("X-Content-SHA256"), typedEquations: response.headers.get("X-Scribe-Typed-Equations") !== null && Number.isInteger(typed) && typed >= 0 ? typed : null,
          }
          return answer as T
        } catch {
          throw stopped() ?? new ApiError("network", null)
        }
      }
      let parsed: unknown = null
      let readable = true
      try {
        const text = await response.text()
        parsed = text ? JSON.parse(text) : null
      } catch {
        const why = stopped()
        if (why) throw why
        readable = false
      }
      if (!response.ok) {
        const error = errorFromResponse(response.status, parsed, response.headers)
        if (error.kind === "unauthenticated") options.onUnauthenticated?.(error, usedToken)
        throw error
      }
      if (!readable) throw new ApiError("protocol", response.status)
      return parsed as T
    } finally {
      clearTimeout(timer)
    }
  }

  const D = "/api/v1/documents"
  const enc = encodeURIComponent
  const doc = (id: string) => `${D}/${enc(id)}`
  type Call = { signal?: AbortSignal }
  const based = (base: number, rest: Record<string, unknown> = {}) => ({ base_version: base, ...rest })

  /** Every documents endpoint, with the answer checked. `base` is the document's `version`, never an object's. Keys are required where the API says so. */
  const documents = {
    list: async (q: ListQuery = {}, signal?: AbortSignal): Promise<DocumentPage> => readPage(await request("GET", `${D}${listQueryString(q)}`, { signal })),
    get: async (id: string, signal?: AbortSignal): Promise<DocumentFull> => readDocument(await request("GET", doc(id), { signal })),
    create: async (body: NewDocument, key: string, { signal }: Call = {}): Promise<DocumentFull> => readDocument(await request("POST", D, { body, idempotencyKey: key, signal })),
    patch: async (id: string, base: number, changes: DocumentChanges, { signal }: Call = {}): Promise<DocumentSummary> =>
      readSummary(await request("PATCH", doc(id), { body: based(base, changes), signal })),
    duplicate: async (id: string, base: number, key: string, title?: string, { signal }: Call = {}): Promise<DocumentFull> =>
      readDocument(await request("POST", `${doc(id)}/duplicate`, { body: based(base, title === undefined ? {} : { title }), idempotencyKey: key, signal })),
    bin: async (id: string, base: number, { signal }: Call = {}): Promise<DocumentSummary> => readSummary(await request("POST", `${doc(id)}/bin`, { body: based(base), signal })),
    restore: async (id: string, base: number, { signal }: Call = {}): Promise<DocumentSummary> => readSummary(await request("POST", `${doc(id)}/restore`, { body: based(base), signal })),
    /** Only from the bin (otherwise 409 not_in_bin). Gone for good. */
    remove: async (id: string, base: number, { signal }: Call = {}): Promise<{ deleted: string }> => {
      const r = await request<{ deleted?: unknown }>("DELETE", `${doc(id)}?base_version=${base}`, { signal })
      if (typeof r?.deleted !== "string") throw new ApiError("protocol", null)
      return { deleted: r.deleted }
    },
    /** `kind` is left out for dictation (the API's default) and sent as "command" for words that are a command. */
    addWords: async (id: string, base: number, text: string, language: string, key: string, { signal }: Call = {}, kind: "dictation" | "command" = "dictation"): Promise<DocumentFull> =>
      readDocument(await request("POST", `${doc(id)}/words`, { body: based(base, kind === "command" ? { text, language, kind } : { text, language }), idempotencyKey: key, signal })),
    addObject: async (id: string, base: number, input: NewObject, key: string, { signal }: Call = {}): Promise<DocumentFull & { object_id?: string }> =>
      readDocument(await request("POST", `${doc(id)}/objects`, { body: based(base, input), idempotencyKey: key, signal })),
    patchObject: async (id: string, objectId: string, base: number, changes: ObjectChanges, { signal }: Call = {}): Promise<DocumentFull> =>
      readDocument(await request("PATCH", `${doc(id)}/objects/${enc(objectId)}`, { body: based(base, changes), signal })),
    removeObject: async (id: string, objectId: string, base: number, { signal }: Call = {}): Promise<DocumentFull> =>
      readDocument(await request("DELETE", `${doc(id)}/objects/${enc(objectId)}?base_version=${base}`, { signal })),
    reorder: async (id: string, base: number, ids: string[], { signal }: Call = {}): Promise<DocumentFull> =>
      readDocument(await request("POST", `${doc(id)}/objects/order`, { body: based(base, { ids }), signal })),
    undo: async (id: string, base: number, { signal }: Call = {}): Promise<DocumentFull> => readDocument(await request("POST", `${doc(id)}/undo`, { body: based(base), signal })),
    redo: async (id: string, base: number, { signal }: Call = {}): Promise<DocumentFull> => readDocument(await request("POST", `${doc(id)}/redo`, { body: based(base), signal })),
    versions: async (id: string, o: { limit?: number; before?: number } = {}, signal?: AbortSignal): Promise<VersionPage> => {
      const p = new URLSearchParams()
      if (o.limit !== undefined) p.set("limit", String(o.limit))
      if (o.before !== undefined) p.set("before", String(o.before))
      const q = p.toString()
      return readVersionPage(await request("GET", `${doc(id)}/versions${q ? `?${q}` : ""}`, { signal }))
    },
    version: async (id: string, n: number, signal?: AbortSignal): Promise<VersionFull> => readVersionFull(await request("GET", `${doc(id)}/versions/${n}`, { signal })),
    restoreVersion: async (id: string, n: number, base: number, { signal }: Call = {}): Promise<DocumentFull> =>
      readDocument(await request("POST", `${doc(id)}/versions/${n}/restore`, { body: based(base), signal })),
  }

  /** The compiler (M14). Every call that makes or changes something answers with `Done`. Calls with a key are retried with the same key only while the answer is unknown. */
  const compiler = {
    status: async (signal?: AbortSignal): Promise<CompilerStatus> => readStatus(await request("GET", "/api/v1/compiler", { signal })),
    compile: async (id: string, base: number, { signal }: Call = {}): Promise<Done> => readDone(await request("POST", `${doc(id)}/compile`, { body: based(base), signal, timeoutMs: COMPILE_TIMEOUT_MS })),
    validate: async (id: string, base: number, { signal }: Call = {}): Promise<Done> => readDone(await request("POST", `${doc(id)}/validate`, { body: based(base), signal, timeoutMs: COMPILE_TIMEOUT_MS })),
    compilation: async (id: string, signal?: AbortSignal): Promise<Compilation> => readCompilation(await request("GET", `${doc(id)}/compilation`, { signal })),
    lock: async (id: string, base: number, on: boolean, { signal }: Call = {}): Promise<Done> => readDone(await request("POST", `${doc(id)}/lock`, { body: based(base, { on }), signal })),
    edit: async (id: string, objectId: string, base: number, text: string, confirm: boolean, key: string, { signal }: Call = {}): Promise<Done> =>
      readDone(await request("POST", `${doc(id)}/objects/${enc(objectId)}/edit`, { body: based(base, confirm ? { text, confirm: true } : { text }), idempotencyKey: key, signal, timeoutMs: COMPILE_TIMEOUT_MS })),
    answer: async (id: string, objectId: string, base: number, answer: { reading: 1 | 2 } | { text: string }, key: string, { signal }: Call = {}): Promise<Done> =>
      readDone(await request("POST", `${doc(id)}/objects/${enc(objectId)}/answer`, { body: based(base, answer), idempotencyKey: key, signal, timeoutMs: COMPILE_TIMEOUT_MS })),
    speech: async (id: string, objectId: string, level: SpeechLevel, signal?: AbortSignal): Promise<Speech> =>
      readSpeech(await request("GET", `${doc(id)}/objects/${enc(objectId)}/speech?level=${level}`, { signal })),
    provenance: async (id: string, objectId: string, signal?: AbortSignal): Promise<ObjectProvenance> =>
      readProvenance(await request("GET", `${doc(id)}/objects/${enc(objectId)}/provenance`, { signal })),
    transformations: async (id: string, signal?: AbortSignal): Promise<Transformation[]> => readTransformations(await request("GET", `${doc(id)}/transformations`, { signal })),
    polish: async (id: string, base: number, key: string, { signal }: Call = {}): Promise<Done> =>
      readDone(await request("POST", `${doc(id)}/polish`, { body: based(base), idempotencyKey: key, signal, timeoutMs: COMPILE_TIMEOUT_MS })),
    decide: async (id: string, tid: string, base: number, decision: DecisionKind, reading: number | undefined, key: string, { signal }: Call = {}): Promise<Done> =>
      readDone(await request("POST", `${doc(id)}/transformations/${enc(tid)}/decision`, { body: based(base, reading === undefined ? { decision } : { decision, reading }), idempotencyKey: key, signal, timeoutMs: COMPILE_TIMEOUT_MS })),
    /** Sends the unread words of one object to an AI. Only ever called after the person said yes for this object, this time. */
    askAi: async (id: string, objectId: string, base: number, key: string, { signal }: Call = {}): Promise<Done> =>
      readDone(await request("POST", `${doc(id)}/objects/${enc(objectId)}/ai`, { body: based(base, { send_to_ai: true }), idempotencyKey: key, signal, timeoutMs: AI_TIMEOUT_MS })),
  }

  const enc2 = encodeURIComponent
  const K = "/api/v1/me/knowledge"
  const km = (id: string) => `${K}/nodes/${enc2(id)}`
  /** One document as a file (M15A). The file is made while the request waits and is stored nowhere. */
  const exports = {
    document: (id: string, base: number, format: ExportFormat, appendix: boolean, { signal }: Call = {}): Promise<FileAnswer> =>
      request<FileAnswer>("POST", `${doc(id)}/export`, { body: based(base, { format, appendix }), signal, timeoutMs: EXPORT_TIMEOUT_MS, file: true }),
  }
  /** Oral defence (M15A): practice only, experimental. Every call that makes something takes a key, and is repeated with the same one only while its answer is unknown. */
  const defence = {
    status: async (signal?: AbortSignal): Promise<DefenceStatus> => readDefenceStatus(await request("GET", "/api/v1/defence", { signal })),
    start: async (id: string, base: number, key: string, { signal }: Call = {}): Promise<DefenceSession> =>
      readDefenceSession(await request("POST", `${doc(id)}/defence`, { body: based(base), idempotencyKey: key, signal, timeoutMs: COMPILE_TIMEOUT_MS })),
    list: async (id: string, signal?: AbortSignal): Promise<DefenceListItem[]> => readDefenceList(await request("GET", `${doc(id)}/defence`, { signal })),
    get: async (sid: string, signal?: AbortSignal): Promise<DefenceSession> => readDefenceSession(await request("GET", `/api/v1/defence/${enc2(sid)}`, { signal })),
    answer: async (sid: string, question: string, text: string, language: string, key: string, { signal }: Call = {}): Promise<DefenceSession> =>
      readDefenceSession(await request("POST", `/api/v1/defence/${enc2(sid)}/answers`, { body: { question, text, language }, idempotencyKey: key, signal, timeoutMs: COMPILE_TIMEOUT_MS })),
    remove: async (sid: string, { signal }: Call = {}): Promise<{ deleted: string }> => {
      const r = await request<{ deleted?: unknown }>("DELETE", `/api/v1/defence/${enc2(sid)}`, { signal })
      if (typeof r?.deleted !== "string") throw new ApiError("protocol", null)
      return { deleted: r.deleted }
    },
  }
  type NewEvidence = { document_id: string; node_id?: string; label?: string; subject?: string; object_id?: string; session_id?: string; answer_id?: string }
  type NewEdge = { from_node: string; to_node: string; kind: "related" | "prerequisite" | "same_as"; note?: string; document_id?: string; object_id?: string }
  /** The knowledge graph (M15A). Off until a yes to the notice. `knowledge_graph_visible` of the preferences is not consent and is not used here. */
  const knowledge = {
    consent: async (signal?: AbortSignal): Promise<Consent> => readConsent(await request("GET", `${K}/consent`, { signal })),
    /** Yes: only with the version of the notice that was shown. A 409 stale_notice carries the new notice and decides nothing. */
    turnOn: async (noticeVersion: string, { signal }: Call = {}): Promise<Consent> =>
      readConsentChanged(await request("POST", `${K}/consent`, { body: { granted: true, notice_version: noticeVersion }, signal })).consent,
    /** No: takes effect at once. `remove` says whether what is there is deleted; the person is asked each time. */
    turnOff: async (remove: boolean, { signal }: Call = {}): Promise<{ consent: Consent; deleted: Deleted | null }> =>
      readConsentChanged(await request("POST", `${K}/consent`, { body: { granted: false, delete: remove }, signal })),
    get: async (signal?: AbortSignal): Promise<Graph> => readGraph(await request("GET", K, { signal })),
    addNode: async (body: { label: string; subject?: string; note?: string }, key: string, { signal }: Call = {}) => readMade(await request("POST", `${K}/nodes`, { body, idempotencyKey: key, signal })),
    patchNode: async (id: string, base: number, changes: { label?: string; subject?: string | null; note?: string }, { signal }: Call = {}): Promise<Graph> =>
      readGraph(await request("PATCH", km(id), { body: based(base, changes), signal })),
    removeNode: async (id: string, base: number, { signal }: Call = {}): Promise<void> => {
      await request("DELETE", `${km(id)}?base_version=${base}`, { signal })
    },
    merge: async (id: string, base: number, other: string, otherVersion: number, { signal }: Call = {}): Promise<Graph> =>
      readGraph(await request("POST", `${km(id)}/merge`, { body: based(base, { other, other_version: otherVersion }), signal })),
    addEdge: async (body: NewEdge, key: string, { signal }: Call = {}) => readMade(await request("POST", `${K}/edges`, { body, idempotencyKey: key, signal })),
    removeEdge: async (id: string, { signal }: Call = {}): Promise<void> => { await request("DELETE", `${K}/edges/${enc2(id)}`, { signal }) },
    keep: async (body: NewEvidence, key: string, { signal }: Call = {}) => readMade(await request("POST", `${K}/evidence`, { body, idempotencyKey: key, signal })),
    removeEvidence: async (id: string, { signal }: Call = {}): Promise<void> => { await request("DELETE", `${K}/evidence/${enc2(id)}`, { signal }) },
    /** The graph with whole words, as a file. */
    export: (signal?: AbortSignal): Promise<FileAnswer> => request<FileAnswer>("GET", `${K}/export`, { signal, file: true }),
    deleteAll: async ({ signal }: Call = {}): Promise<DeletedCounts> => readDeletedAll(await request("DELETE", K, { signal })),
  }
  /** Leaving (M15A): all of one's data, in parts, and closing the account. */
  const account = {
    /** One ZIP part. `after` is the `next` of the part before (from its about.json). */
    data: (after?: string, signal?: AbortSignal): Promise<FileAnswer> =>
      request<FileAnswer>("GET", `/api/v1/me/data${after ? `?after=${enc2(after)}` : ""}`, { signal, timeoutMs: DATA_TIMEOUT_MS, file: true }),
    /** Immediate and final. `dataExported` is true only after the person said they have their data or do not want it. */
    close: async (base: number, dataExported: boolean, { signal }: Call = {}): Promise<Closed> =>
      readClosed(await request("POST", "/api/v1/me/close", { body: based(base, { confirm: "erase my account", data_exported: dataExported }), signal })),
  }

  return {
    request,
    documents,
    compiler,
    exports,
    defence,
    knowledge,
    account,
    getMe: (signal?: AbortSignal) => request<Me>("GET", "/api/v1/me", { signal }),
    patchMe: (baseVersion: number, changes: { display_name: string }, signal?: AbortSignal) =>
      request<Me>("PATCH", "/api/v1/me", { body: { base_version: baseVersion, ...changes }, signal }),
    getPreferences: (signal?: AbortSignal) => request<Preferences>("GET", "/api/v1/me/preferences", { signal }),
    patchPreferences: (baseVersion: number, changes: PreferenceChanges, signal?: AbortSignal) =>
      request<Preferences>("PATCH", "/api/v1/me/preferences", { body: { base_version: baseVersion, ...changes }, signal }),
    devSignIn: (email: string, signal?: AbortSignal) =>
      request<DevSignInResult>("POST", "/api/v1/auth/dev/sign-in", { body: { email }, auth: false, signal }),
  }
}

export type ApiClient = ReturnType<typeof createApiClient>

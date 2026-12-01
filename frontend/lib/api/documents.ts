/**
 * The documents API (/api/v1/documents): types, the exact query string, and a check of what comes back.
 * Spelling follows the API: `favourite`. Payloads are `unknown` here: what is inside is read by lib/documents/objects.ts,
 * which never trusts it.
 */
import { ApiError } from "./errors"
import type { Where } from "./compiler"

export const SUBJECTS = ["mathematics", "physics", "chemistry", "biology", "computer-science", "engineering", "music", "humanities", "geography"] as const
export type SubjectId = (typeof SUBJECTS)[number]
export const DOC_LANGUAGES = ["en", "ta", "hi", "te", "ml", "kn"] as const
export type DocLanguage = (typeof DOC_LANGUAGES)[number]
export const STATUSES = ["draft", "ready", "needs-review"] as const
export type DocStatus = (typeof STATUSES)[number]
export const OBJECT_KINDS = ["paragraph", "heading", "list", "equation", "diagram", "graph", "code", "music", "label"] as const
export type ObjectKind = (typeof OBJECT_KINDS)[number]

export type DocumentSummary = {
  id: string
  title: string
  subject: string
  language: string
  status: string
  favourite: boolean
  mode: string
  excerpt: string
  object_count: number
  version: number
  created_at: string
  updated_at: string
  deleted_at: string | null
}
export type WordsEntry = { seq: number; text: string; language: string; received_at: string }
export type Provenance = { transform: string | null; actor: string; sources: { id: number; span: [number, number] }[] }
export type Check = { checker?: string; verdict?: string; detail?: string; question?: string; where?: Where[] }
export type Validation = { state: string; verdict: string; checks: Check[] }
export type ApiObject = {
  id: string
  kind: string
  title: string
  description: string
  payload: unknown
  spoken_names: string[]
  position: number
  provenance: Provenance
  validation: Validation
}
export type HistoryState = { number: number; can_undo: boolean; can_redo: boolean }
export type DocumentFull = DocumentSummary & { words: WordsEntry[]; objects: ApiObject[]; history: HistoryState }
export type VersionRow = { number: number; action: string; object_id: string | null; target: number | null; title: string; object_count: number; created_at: string }
export type VersionFull = VersionRow & { objects: ApiObject[] }
export type DocumentPage = { items: DocumentSummary[]; next_cursor: string | null }
export type VersionPage = { items: VersionRow[]; next_before: number | null }

export type ListQuery = {
  limit?: number
  cursor?: string | null
  sort?: "created" | "updated"
  subject?: string
  favourite?: boolean
  bin?: boolean
  updatedFrom?: string // ISO 8601 with offset
  updatedTo?: string
  q?: string
}

/** The query string, with only what was asked for. Nothing is trimmed here: the caller decides what a search is. */
export function listQueryString(q: ListQuery): string {
  const p = new URLSearchParams()
  if (q.limit !== undefined) p.set("limit", String(q.limit))
  if (q.cursor) p.set("cursor", q.cursor)
  if (q.sort) p.set("sort", q.sort)
  if (q.subject) p.set("subject", q.subject)
  if (q.favourite !== undefined) p.set("favourite", q.favourite ? "true" : "false")
  if (q.bin !== undefined) p.set("bin", q.bin ? "true" : "false")
  if (q.updatedFrom) p.set("updated_from", q.updatedFrom)
  if (q.updatedTo) p.set("updated_to", q.updatedTo)
  if (q.q) p.set("q", q.q)
  const text = p.toString()
  return text ? `?${text}` : ""
}

export type NewDocument = { title: string; subject: string; language?: string; words?: string; words_language?: string }
export type NewObject = {
  kind: string
  payload: unknown
  title?: string
  description?: string
  spoken_names?: string[]
  /** An object's id, null for the first place; leave out for the last. */
  after?: string | null
}
export type ObjectChanges = { payload?: unknown; title?: string; description?: string; spoken_names?: string[] }
export type DocumentChanges = { title?: string; subject?: string; language?: string; status?: string; favourite?: boolean }

// --- a check of what comes back: a wrong shape is a "protocol" error, not a crash further on ---------------------
const rec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const str = (v: unknown) => typeof v === "string"
const int = (v: unknown) => typeof v === "number" && Number.isInteger(v)
const bad = () => new ApiError("protocol", null)

export function readSummary(v: unknown): DocumentSummary {
  if (!rec(v) || !str(v.id) || !str(v.title) || !str(v.subject) || !str(v.status) || typeof v.favourite !== "boolean" || !int(v.version) || !int(v.object_count) || !str(v.updated_at) || !str(v.created_at)) throw bad()
  return {
    id: v.id, title: v.title, subject: v.subject, language: str(v.language) ? v.language : "en", status: v.status, favourite: v.favourite, mode: str(v.mode) ? v.mode : "practice",
    excerpt: str(v.excerpt) ? v.excerpt : "", object_count: v.object_count as number, version: v.version as number, created_at: v.created_at, updated_at: v.updated_at,
    deleted_at: str(v.deleted_at) ? v.deleted_at : null,
  }
}

/** Only the summary fields of a document (a full one carries its words and objects too). */
export function toSummary(d: DocumentSummary): DocumentSummary {
  const { id, title, subject, language, status, favourite, mode, excerpt, object_count, version, created_at, updated_at, deleted_at } = d
  return { id, title, subject, language, status, favourite, mode, excerpt, object_count, version, created_at, updated_at, deleted_at }
}

/** `where` of a check or a question: an object (and maybe a part of it) or a piece of text. Anything else is dropped. */
export function readWhere(v: unknown[]): Where[] {
  return v.flatMap((w): Where[] => {
    if (!rec(w)) return []
    if (str(w.object_id)) return [{ object_id: w.object_id, ...(str(w.part) ? { part: w.part.slice(0, 200) } : {}) }]
    if (str(w.text)) return [{ text: w.text.slice(0, 300) }]
    return []
  })
}

function readObject(v: unknown): ApiObject {
  if (!rec(v) || !str(v.id) || !str(v.kind)) throw bad()
  const p = rec(v.provenance) ? v.provenance : {}
  const val = rec(v.validation) ? v.validation : {}
  const sources = Array.isArray(p.sources)
    ? p.sources.flatMap((s) => (rec(s) && int(s.id) && Array.isArray(s.span) && int(s.span[0]) && int(s.span[1]) ? [{ id: s.id as number, span: [s.span[0], s.span[1]] as [number, number] }] : []))
    : []
  return {
    id: v.id, kind: v.kind, title: str(v.title) ? v.title : "", description: str(v.description) ? v.description : "", payload: v.payload,
    spoken_names: Array.isArray(v.spoken_names) ? v.spoken_names.filter(str) as string[] : [], position: int(v.position) ? (v.position as number) : 0,
    provenance: { transform: str(p.transform) ? p.transform : null, actor: str(p.actor) ? p.actor : "student", sources },
    validation: {
      state: str(val.state) ? val.state : "not-validated", verdict: str(val.verdict) ? val.verdict : "unchecked",
      checks: Array.isArray(val.checks) ? val.checks.filter(rec).map((c) => ({ checker: str(c.checker) ? c.checker : undefined, verdict: str(c.verdict) ? c.verdict : undefined, detail: str(c.detail) ? c.detail : undefined, ...(str(c.question) ? { question: c.question } : {}), ...(Array.isArray(c.where) ? { where: readWhere(c.where) } : {}) })) : [],
    },
  }
}

export function readDocument(v: unknown): DocumentFull & { object_id?: string } {
  const summary = readSummary(v)
  const r = v as Record<string, unknown>
  if (!Array.isArray(r.words) || !Array.isArray(r.objects) || !rec(r.history)) throw bad()
  const words = r.words.map((w) => {
    if (!rec(w) || !int(w.seq) || !str(w.text)) throw bad()
    return { seq: w.seq as number, text: w.text, language: str(w.language) ? w.language : "en", received_at: str(w.received_at) ? w.received_at : "" }
  })
  const h = r.history
  return {
    ...summary, words, objects: r.objects.map(readObject),
    history: { number: int(h.number) ? (h.number as number) : 0, can_undo: h.can_undo === true, can_redo: h.can_redo === true },
    ...(str(r.object_id) ? { object_id: r.object_id } : {}),
  }
}

function readVersionRow(v: unknown): VersionRow {
  if (!rec(v) || !int(v.number) || !str(v.action)) throw bad()
  return { number: v.number as number, action: v.action, object_id: str(v.object_id) ? v.object_id : null, target: int(v.target) ? (v.target as number) : null, title: str(v.title) ? v.title : "", object_count: int(v.object_count) ? (v.object_count as number) : 0, created_at: str(v.created_at) ? v.created_at : "" }
}

export function readPage(v: unknown): DocumentPage {
  if (!rec(v) || !Array.isArray(v.items)) throw bad()
  return { items: v.items.map(readSummary), next_cursor: str(v.next_cursor) ? v.next_cursor : null }
}
export function readVersionPage(v: unknown): VersionPage {
  if (!rec(v) || !Array.isArray(v.items)) throw bad()
  return { items: v.items.map(readVersionRow), next_before: int(v.next_before) ? (v.next_before as number) : null }
}
export function readVersionFull(v: unknown): VersionFull {
  if (!rec(v) || !Array.isArray(v.objects)) throw bad()
  return { ...readVersionRow(v), objects: v.objects.map(readObject) }
}

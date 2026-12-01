/**
 * The practice API (M15A): oral defence, the knowledge graph, and the answers to them, in ONE file: the types of the contract and the check of every
 * answer. Contract: backend/README.md, "Exports, oral defence, knowledge graph, leaving (M15A)" (working tree when this was written). If the contract
 * changes, it changes here and in tests/support/practice-stub.ts, nowhere else. Readers are tolerant of what the contract calls optional and strict
 * about shape: a wrong shape is a "protocol" error, never a crash further on. Words from the server are only ever shown as text.
 * There is no score, no percentage and no pass or fail anywhere in these types, because the contract has none: do not add one.
 */
import { ApiError } from "./errors"

const rec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const str = (v: unknown): v is string => typeof v === "string"
const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v)
const bad = () => new ApiError("protocol", null)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const orNull = (v: unknown): string | null => (str(v) ? v : null)
const need = (ok: boolean) => {
  if (!ok) throw bad()
}

// --- oral defence ---------------------------------------------------------------------------------------------------------
export type DefenceStatus = { available: boolean; reason: string | null; label: string; subjects: string[]; languages: string[]; answerCharacters: number }
export type DefenceHead = {
  id: string; document_id: string; document_version: number; document_title: string; subject: string; created_at: string
}
export type DefenceListItem = DefenceHead & { question_count: number; answered_count: number }
export type DefenceQuestion = { number: number; key: string; concept: string; level: "recall" | "explain"; text: string; why: string; object_id: string | null }
export type DefencePoint = { id: string; name: string; present: boolean | null; quotes: string[]; hint: string | null }
export type DefenceFeedback = { read: boolean; points: DefencePoint[] }
export type DefenceAnswer = { id: string; question: string; text: string; language: string; created_at: string; feedback: DefenceFeedback }
export type DefenceSession = DefenceHead & { label: string; left_out: { question: string; why: string }[]; questions: DefenceQuestion[]; answers: DefenceAnswer[] }

export function readDefenceStatus(v: unknown): DefenceStatus {
  need(rec(v) && typeof v.available === "boolean")
  const r = v as Record<string, unknown>
  const limits = rec(r.limits) ? r.limits : {}
  return {
    available: r.available as boolean, reason: orNull(r.reason), label: str(r.label) ? r.label : "Experimental",
    subjects: arr(r.subjects).filter(str), languages: arr(r.languages).filter(str),
    answerCharacters: int(limits.answer_characters) && limits.answer_characters > 0 ? limits.answer_characters : 5000,
  }
}

function readHead(v: Record<string, unknown>): DefenceHead {
  need(str(v.id) && str(v.document_id) && int(v.document_version) && str(v.created_at))
  return {
    id: v.id as string, document_id: v.document_id as string, document_version: v.document_version as number,
    document_title: str(v.document_title) ? v.document_title : "", subject: str(v.subject) ? v.subject : "", created_at: v.created_at as string,
  }
}

export function readDefenceList(v: unknown): DefenceListItem[] {
  need(rec(v) && Array.isArray(v.items))
  return arr((v as Record<string, unknown>).items).map((x) => {
    need(rec(x))
    const r = x as Record<string, unknown>
    return { ...readHead(r), question_count: int(r.question_count) ? r.question_count : 0, answered_count: int(r.answered_count) ? r.answered_count : 0 }
  })
}

function readPoint(v: unknown): DefencePoint {
  need(rec(v) && str(v.id))
  const r = v as Record<string, unknown>
  return {
    id: r.id as string, name: str(r.name) ? r.name : "", present: r.present === true ? true : r.present === false ? false : null,
    quotes: arr(r.quotes).filter(str), hint: orNull(r.hint),
  }
}

export function readDefenceSession(v: unknown): DefenceSession {
  need(rec(v))
  const r = v as Record<string, unknown>
  const head = readHead(r)
  return {
    ...head, label: str(r.label) ? r.label : "Experimental",
    left_out: arr(r.left_out).flatMap((x) => (rec(x) && str(x.question) ? [{ question: x.question, why: str(x.why) ? x.why : "" }] : [])),
    questions: arr(r.questions).map((q) => {
      need(rec(q) && int(q.number) && str(q.key) && str(q.text))
      const x = q as Record<string, unknown>
      return { number: x.number as number, key: x.key as string, concept: str(x.concept) ? x.concept : "", level: x.level === "explain" ? "explain" : "recall", text: x.text as string, why: str(x.why) ? x.why : "", object_id: orNull(x.object_id) } as DefenceQuestion
    }),
    answers: arr(r.answers).map((a) => {
      need(rec(a) && str(a.id) && str(a.question) && str(a.text))
      const x = a as Record<string, unknown>
      const f = rec(x.feedback) ? x.feedback : {}
      return {
        id: x.id as string, question: x.question as string, text: x.text as string, language: str(x.language) ? x.language : "en", created_at: str(x.created_at) ? x.created_at : "",
        feedback: { read: f.read === true, points: arr(f.points).map(readPoint) },
      }
    }),
  }
}

// --- the knowledge graph ----------------------------------------------------------------------------------------------------
export const EVIDENCE_KINDS = ["encountered", "explained", "demonstrated"] as const
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number]
export type Notice = { version: string; text: string }
export type Consent = { granted: boolean; notice_version: string | null; at: string | null; notice: Notice }
export type Evidence = {
  id: string; node_id: string; kind: EvidenceKind; title: string; words: string; words_cut: boolean; verdict: string | null
  document_id: string; document_title: string; object_id: string | null; session_id: string | null; answer_id: string | null; kept_at: string
}
export type GraphNode = {
  id: string; label: string; subject: string | null; note: string; version: number; added_at: string; updated_at: string
  state: EvidenceKind | null; counts: Record<EvidenceKind, number>; evidence: Evidence[]
}
export type GraphEdge = { id: string; from: string; to: string; kind: "related" | "prerequisite" | "same_as"; note: string; document_id: string | null; object_id: string | null; added_at: string }
export type Graph = { consent: Consent; meaning: Partial<Record<EvidenceKind, string>>; nodes: GraphNode[]; edges: GraphEdge[] }
export type Deleted = { nodes: number; edges: number; evidence: number }

export function readNotice(v: unknown): Notice {
  need(rec(v) && str(v.version) && str(v.text))
  const r = v as Record<string, unknown>
  return { version: r.version as string, text: r.text as string }
}

export function readConsent(v: unknown): Consent {
  need(rec(v) && typeof v.granted === "boolean")
  const r = v as Record<string, unknown>
  return { granted: r.granted as boolean, notice_version: orNull(r.notice_version), at: orNull(r.at), notice: readNotice(r.notice) }
}

function readEvidence(v: unknown): Evidence {
  need(rec(v) && str(v.id) && str(v.node_id) && str(v.document_id))
  const r = v as Record<string, unknown>
  const kind = (EVIDENCE_KINDS as readonly unknown[]).includes(r.kind) ? (r.kind as EvidenceKind) : "encountered"
  return {
    id: r.id as string, node_id: r.node_id as string, kind, title: str(r.title) ? r.title : "", words: str(r.words) ? r.words : "", words_cut: r.words_cut === true, verdict: orNull(r.verdict),
    document_id: r.document_id as string, document_title: str(r.document_title) ? r.document_title : "", object_id: orNull(r.object_id), session_id: orNull(r.session_id), answer_id: orNull(r.answer_id),
    kept_at: str(r.kept_at) ? r.kept_at : "",
  }
}

export function readGraph(v: unknown): Graph {
  need(rec(v) && Array.isArray(v.nodes) && Array.isArray(v.edges))
  const r = v as Record<string, unknown>
  const meaning: Graph["meaning"] = {}
  if (rec(r.meaning)) for (const k of EVIDENCE_KINDS) if (str(r.meaning[k])) meaning[k] = r.meaning[k] as string
  return {
    consent: readConsent(r.consent), meaning,
    nodes: arr(r.nodes).map((n) => {
      need(rec(n) && str(n.id) && str(n.label) && int(n.version))
      const x = n as Record<string, unknown>
      const c = rec(x.counts) ? x.counts : {}
      const num = (k: string) => (int(c[k]) ? (c[k] as number) : 0)
      const state = (EVIDENCE_KINDS as readonly unknown[]).includes(x.state) ? (x.state as EvidenceKind) : null
      return {
        id: x.id as string, label: x.label as string, subject: orNull(x.subject), note: str(x.note) ? x.note : "", version: x.version as number, added_at: str(x.added_at) ? x.added_at : "", updated_at: str(x.updated_at) ? x.updated_at : "",
        state, counts: { encountered: num("encountered"), explained: num("explained"), demonstrated: num("demonstrated") }, evidence: arr(x.evidence).map(readEvidence),
      }
    }),
    edges: arr(r.edges).map((e) => {
      need(rec(e) && str(e.id) && str(e.from) && str(e.to))
      const x = e as Record<string, unknown>
      const kind = x.kind === "prerequisite" || x.kind === "same_as" ? x.kind : "related"
      return { id: x.id as string, from: x.from as string, to: x.to as string, kind, note: str(x.note) ? x.note : "", document_id: orNull(x.document_id), object_id: orNull(x.object_id), added_at: str(x.added_at) ? x.added_at : "" } as GraphEdge
    }),
  }
}

/** A graph and the id of what was just made (add node, edge or evidence). */
export function readMade(v: unknown): { graph: Graph; id: string } {
  need(rec(v) && str(v.id))
  return { graph: readGraph(v), id: (v as Record<string, unknown>).id as string }
}

export function readDeleted(v: unknown): Deleted | null {
  if (v === null || v === undefined) return null
  need(rec(v))
  const r = v as Record<string, unknown>
  const n = (x: unknown) => (int(x) ? x : 0)
  return { nodes: n(r.nodes), edges: n(r.edges), evidence: n(r.evidence) }
}

export function readConsentChanged(v: unknown): { consent: Consent; deleted: Deleted | null } {
  need(rec(v))
  return { consent: readConsent(v), deleted: readDeleted((v as Record<string, unknown>).deleted) }
}

export function readDeletedAll(v: unknown): Deleted {
  need(rec(v))
  const d = readDeleted((v as Record<string, unknown>).deleted)
  need(d !== null)
  return d as Deleted
}

// --- leaving ----------------------------------------------------------------------------------------------------------------
export type Closed = { closed: true; kept: string[]; sign_in: string }
export function readClosed(v: unknown): Closed {
  need(rec(v) && v.closed === true)
  const r = v as Record<string, unknown>
  return { closed: true, kept: arr(r.kept).filter(str), sign_in: str(r.sign_in) ? r.sign_in : "" }
}

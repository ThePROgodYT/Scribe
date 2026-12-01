/**
 * The compiler API (M14), in ONE file: every type of the contract and the check of every answer.
 * Contract: backend/README.md, section "Compiler (M14)" (working tree when this was written). If the contract changes, it changes here
 * and in tests/support/documents-stub.ts, nowhere else. Readers are tolerant of what the contract calls optional and strict about shape:
 * a wrong shape is a "protocol" error, never a crash further on. Words from the server are only ever shown as text.
 */
import { ApiError } from "./errors"
import { readDocument, readWhere, type DocumentFull } from "./documents"

export type Where = { object_id?: string; part?: string; text?: string }

export type CompilerStatus = {
  available: boolean
  reason: string | null
  engine: string
  subjects: string[]
  /** Always empty by contract: compiling is synchronous and has no stages. Never shown as stages. */
  stages: string[]
  limits: { seconds: number | null; at_once: number | null; input_bytes: number | null; command_characters: number | null }
  ai: { available: boolean; reason: string | null }
}

export const WORD_STATES = ["read", "unread", "refused", "set-aside", "not-compiled"] as const
export type WordState = (typeof WORD_STATES)[number]
export type WordInfo = {
  seq: number
  kind: string // dictation, command, answer
  given: string // "words" (typed or dictated) or "button"
  read_as: string | null
  state: WordState
  reason: string | null
  say: string | null
}
export type Reading = { number: number; label: string; latex: string; speech: string }
export type Question = { object_id: string; kind: "reading" | "conflict"; text: string; why: string; readings: Reading[]; where: Where[] }
export type StaleNote = { object_id: string; why: string }
export type Compilation = {
  compiled: boolean
  current: boolean
  same_engine: boolean
  reader: boolean
  semantic_lock: boolean
  words: WordInfo[]
  questions: Question[]
  stale: StaleNote[]
  kept_as_edited: string[]
}

export type DecisionKind = "accept" | "reject" | "restore"
export type TransformationWhat = "object" | "wording" | "cut" | "reading"
export type Transformation = {
  id: string
  object_id: string | null
  what: TransformationWhat
  class: string | null // T0 to T4
  status: string // applied, held, accepted, rejected, stale
  actor: string
  before: string | null
  after: string | null
  reasons: string[]
  decisions: DecisionKind[]
  by: string | null
  name: string | null
  readings: Reading[]
  picked: number | null
}

export type Done = { document: DocumentFull; compilation: Compilation; changed: string[]; rechecked: string[]; took_ms: number | null }

export const SPEECH_LEVELS = ["brief", "detailed", "structural"] as const
export type SpeechLevel = (typeof SPEECH_LEVELS)[number]
export type Speech = { object_id: string; level: SpeechLevel; text: string; from: "compiler" | "payload"; validation: { state: string; verdict: string } }
export type ProvenanceSource = { seq: number; span: [number, number]; text: string; kind: string; given: string; language: string }
export type ObjectProvenance = { object_id: string; transform: string | null; actor: string; made_by_hand: boolean; sources: ProvenanceSource[]; derived_from: { object_id: string | null }[] }

// --- readers --------------------------------------------------------------------------------------------------------
const rec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const str = (v: unknown): v is string => typeof v === "string"
const int = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v)
const bad = () => new ApiError("protocol", null)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const strs = (v: unknown): string[] => arr(v).filter(str)
const orNull = (v: unknown): string | null => (str(v) ? v : null)
const need = <T,>(ok: boolean, value: T): T => {
  if (!ok) throw bad()
  return value
}

export function readStatus(v: unknown): CompilerStatus {
  if (!rec(v) || typeof v.available !== "boolean") throw bad()
  const l = rec(v.limits) ? v.limits : {}
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null)
  const ai = rec(v.ai) ? v.ai : {}
  return {
    available: v.available, reason: orNull(v.reason), engine: str(v.engine) ? v.engine : "", subjects: strs(v.subjects), stages: strs(v.stages),
    limits: { seconds: num(l.seconds), at_once: num(l.at_once), input_bytes: num(l.input_bytes), command_characters: num(l.command_characters) },
    ai: { available: ai.available === true, reason: orNull(ai.reason) },
  }
}

function readReading(v: unknown): Reading {
  if (!rec(v) || !int(v.number)) throw bad()
  return { number: v.number, label: str(v.label) ? v.label : `Reading ${v.number}`, latex: str(v.latex) ? v.latex : "", speech: str(v.speech) ? v.speech : "" }
}

function readQuestion(v: unknown): Question {
  if (!rec(v) || !str(v.object_id) || !str(v.text)) throw bad()
  return { object_id: v.object_id, kind: v.kind === "conflict" ? "conflict" : "reading", text: v.text, why: str(v.why) ? v.why : "", readings: arr(v.readings).map(readReading), where: readWhere(arr(v.where)) }
}

function readWord(v: unknown): WordInfo {
  if (!rec(v) || !int(v.seq)) throw bad()
  const state = (WORD_STATES as readonly unknown[]).includes(v.state) ? (v.state as WordState) : "not-compiled"
  return { seq: v.seq, kind: str(v.kind) ? v.kind : "dictation", given: str(v.given) ? v.given : "words", read_as: orNull(v.read_as), state, reason: orNull(v.reason), say: orNull(v.say) }
}

export function readCompilation(v: unknown): Compilation {
  if (!rec(v) || typeof v.compiled !== "boolean" || typeof v.current !== "boolean" || !Array.isArray(v.words)) throw bad()
  return {
    compiled: v.compiled, current: v.current, same_engine: v.same_engine === true, reader: v.reader === true, semantic_lock: v.semantic_lock === true,
    words: v.words.map(readWord), questions: arr(v.questions).map(readQuestion),
    stale: arr(v.stale).flatMap((s) => (rec(s) && str(s.object_id) ? [{ object_id: s.object_id, why: str(s.why) ? s.why : "" }] : [])),
    kept_as_edited: strs(v.kept_as_edited),
  }
}

export function readDone(v: unknown): Done {
  if (!rec(v)) throw bad()
  return { document: readDocument(v.document), compilation: readCompilation(v.compilation), changed: strs(v.changed), rechecked: strs(v.rechecked), took_ms: int(v.took_ms) ? v.took_ms : null }
}

export function readTransformations(v: unknown): Transformation[] {
  if (!rec(v) || !Array.isArray(v.items)) throw bad()
  return v.items.map((x) => {
    if (!rec(x) || !str(x.id)) throw bad()
    const what = x.what === "object" || x.what === "wording" || x.what === "cut" || x.what === "reading" ? x.what : need(false, "object" as TransformationWhat)
    return {
      id: x.id, object_id: orNull(x.object_id), what, class: orNull(x.class), status: str(x.status) ? x.status : "applied", actor: str(x.actor) ? x.actor : "student",
      before: orNull(x.before), after: orNull(x.after), reasons: strs(x.reasons), by: orNull(x.by), name: orNull(x.name),
      decisions: strs(x.decisions).filter((d): d is DecisionKind => d === "accept" || d === "reject" || d === "restore"),
      readings: arr(x.readings).map(readReading), picked: int(x.picked) ? x.picked : null,
    }
  })
}

export function readSpeech(v: unknown): Speech {
  if (!rec(v) || !str(v.object_id) || !str(v.text) || !(SPEECH_LEVELS as readonly unknown[]).includes(v.level)) throw bad()
  const val = rec(v.validation) ? v.validation : {}
  return { object_id: v.object_id, level: v.level as SpeechLevel, text: v.text, from: v.from === "compiler" ? "compiler" : "payload", validation: { state: str(val.state) ? val.state : "not-validated", verdict: str(val.verdict) ? val.verdict : "unchecked" } }
}

export function readProvenance(v: unknown): ObjectProvenance {
  if (!rec(v) || !str(v.object_id)) throw bad()
  return {
    object_id: v.object_id, transform: orNull(v.transform), actor: str(v.actor) ? v.actor : "student", made_by_hand: v.made_by_hand === true,
    sources: arr(v.sources).flatMap((s): ProvenanceSource[] => {
      if (!rec(s) || !int(s.seq) || !Array.isArray(s.span) || !int(s.span[0]) || !int(s.span[1]) || !str(s.text)) return []
      return [{ seq: s.seq, span: [s.span[0], s.span[1]], text: s.text, kind: str(s.kind) ? s.kind : "dictation", given: str(s.given) ? s.given : "words", language: str(s.language) ? s.language : "en" }]
    }),
    derived_from: arr(v.derived_from).flatMap((d) => (rec(d) ? [{ object_id: orNull(d.object_id) }] : [])),
  }
}

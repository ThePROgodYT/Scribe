// State and actions of the SCRIBE demo. Everything here is plain data (JSON), so it can be kept in
// sessionStorage, replayed from a timeline, and compared in tests.
import type { MathNode, SpeechLevel } from "@/lib/scribe-core"

export const STATE_VERSION = 1
export const STORAGE_KEY = "scribe-demo-v1"
export const STEP_COUNT = 12

export type ObjectId = "explanation" | "equation" | "graph" | "diagram" | "concepts"
export const OBJECT_IDS: ObjectId[] = ["explanation", "equation", "graph", "diagram", "concepts"]
export type TabId = "explanation" | "equation" | "graph" | "diagram" | "concepts" | "validation"
export const TAB_IDS: TabId[] = ["explanation", "equation", "graph", "diagram", "concepts", "validation"]
export type MassModel = "constant" | "changing"

export interface Doc {
  /** The equation as a core AST, or null when the visitor's text does not state F = ma. */
  eq: MathNode | null
  graph: { massModel: MassModel; mass: number }
  explanationMode: "structured" | "original"
  /** Sentence index to the wording the visitor applied (Semantic Lock approved or lock off). */
  rewrites: Record<number, { text: string; cls: "T2" | "T3" | "T4" }>
  versions: Record<ObjectId, number>
}
export interface Snapshot { doc: Doc; label: string }
export interface Fingerprints { [id: string]: { v: number; h: string } }
export interface LastEdit { label: string; changed: ObjectId[]; unchanged: ObjectId[]; before: Fingerprints; after: Fingerprints }

export interface Held { id: string; sentence: number; text: string; cls: "T3" | "T4"; reasons: string[] }
export interface LockState {
  on: boolean
  view: "original" | "structured" | "compare"
  inspect: string | null
  accepted: string[]
  draft: string
  draftSentence: number
  held: Held[]
  note: string
}
export interface AmbiState { text: string; asked: boolean; choice: 0 | 1 | null }
export interface CmdLogEntry { n: number; source: "editor" | "eyes"; text: string; outcome: "applied" | "refused" | "info"; message: string }
export interface EyesState { cursor: number; level: SpeechLevel; rate: number; curtain: boolean; speakAloud: boolean; log: string[] }
export type VoiceKind = "none" | "simulation" | "microphone"

export interface DemoState {
  v: number
  started: boolean
  step: number
  text: string
  subject: string
  inLang: string
  outLang: string
  voice: { kind: VoiceKind; note: string; consent: boolean }
  /** The text that was compiled, or null before the first compile. */
  compiled: string | null
  compileShown: number
  tab: TabId
  selected: string | null
  focusReq: number
  doc: Doc | null
  past: Snapshot[]
  future: Snapshot[]
  lastEdit: LastEdit | null
  lock: LockState
  ambi: AmbiState
  command: string
  cmdLog: CmdLogEntry[]
  lang: "en" | "ta"
  eyes: EyesState
  kg: { selected: string | null; view: "graph" | "list" }
  lastExport: { kind: string; bytes: number; preview: string } | null
  spot: string | null
  /** step 1: how much of the introduction is shown (0 nothing, 1 first line, 2 both lines, 3 and the six views) */
  intro: number
  /** step 12: the clean end card */
  endCard: boolean
}

export type DemoAction =
  | { t: "start" }
  | { t: "goStep"; step: number }
  | { t: "setText"; text: string }
  | { t: "setField"; field: "subject" | "inLang" | "outLang"; value: string }
  | { t: "voiceSim" }
  | { t: "voiceConsent"; value: boolean }
  | { t: "voiceHeard"; text: string }
  | { t: "compile" }
  | { t: "compileStage"; shown: number }
  | { t: "compileAll" }
  | { t: "tab"; tab: TabId }
  | { t: "select"; id: string | null }
  | { t: "focusGraph" }
  | { t: "graphModel"; model: MassModel }
  | { t: "graphMass"; mass: number }
  | { t: "lockToggle" }
  | { t: "lockView"; view: LockState["view"] }
  | { t: "lockInspect"; id: string | null }
  | { t: "lockAccept"; id: string | "all" }
  | { t: "lockRestore" }
  | { t: "lockDraft"; text: string; sentence?: number }
  | { t: "lockSubmit" }
  | { t: "lockApprove"; id: string }
  | { t: "lockReject"; id: string }
  | { t: "ambiText"; text: string }
  | { t: "ambiAsk" }
  | { t: "ambiPick"; index: 0 | 1 | null }
  | { t: "cmdDraft"; text: string }
  | { t: "cmdRun"; text?: string; source?: "editor" | "eyes" }
  | { t: "undo" }
  | { t: "redo" }
  | { t: "lang"; lang: "en" | "ta" }
  | { t: "eyesMove"; to: number | "next" | "prev" | "first" | "last" }
  | { t: "eyesLevel"; level: SpeechLevel }
  | { t: "eyesRate"; rate: number }
  | { t: "eyesCurtain"; on: boolean }
  | { t: "eyesSpeakAloud"; on: boolean }
  | { t: "eyesRead"; what: "current" | "where" | "review" | "graph" | "equation" | "explanation" }
  | { t: "kgSelect"; id: string | null }
  | { t: "kgView"; view: "graph" | "list" }
  | { t: "exportPrepare"; kind: "markdown" | "html" | "latex" }
  | { t: "spot"; id: string | null }
  | { t: "intro"; n: number }
  | { t: "endCard"; on: boolean }
  | { t: "reset" }
  | { t: "hydrate"; state: DemoState }

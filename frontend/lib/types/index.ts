export type SubjectKey =
  | "mathematics"
  | "physics"
  | "chemistry"
  | "biology"
  | "computer-science"
  | "engineering"
  | "music"
  | "humanities"
  | "geography"

/** Used only by the example pages. */
export type ConceptStatus = "Encountered" | "Explained" | "Demonstrated" | "Needs review"

export interface Concept {
  id: string
  name: string
  definition: string
  relationships: string[]
  status: ConceptStatus
}

export interface ExamQuestion {
  id: string
  prompt: string
  marks: number
}

export interface ExamSession {
  mode: "Accessible Scribe Mode" | "Practice Mode" | "Assessment Mode"
  durationMinutes: number
  activeQuestion: number
  answers: Record<string, string>
  reviewed: string[]
}

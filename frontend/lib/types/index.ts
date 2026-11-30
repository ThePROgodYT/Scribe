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

export type AcademicObjectKind = "paragraph" | "equation" | "diagram" | "code" | "graph" | "label"
export type ValidationStatus = "consistent" | "needs-review" | "inconsistent" | "not-validated"
export type ConceptStatus = "Encountered" | "Explained" | "Demonstrated" | "Needs review"

export interface Subject {
  id: SubjectKey
  name: string
  shortName: string
  accent: string
  icon: string
}

export interface AcademicObject {
  id: string
  kind: AcademicObjectKind
  title: string
  content: string
  description: string
}

export interface Equation {
  id: string
  latex: string
  description: string
  variables: Array<{ symbol: string; meaning: string; unit?: string }>
}

export interface Diagram {
  id: string
  title: string
  description: string
  labels: string[]
}

export interface Graph {
  id: string
  title: string
  description: string
  xLabel: string
  yLabel: string
  points: Array<{ x: number; y: number }>
}

export interface Concept {
  id: string
  name: string
  definition: string
  relationships: string[]
  status: ConceptStatus
}

export interface ValidationFinding {
  id: string
  status: ValidationStatus
  title: string
  detail: string
  objectId: string
}

export interface Transformation {
  id: string
  type: "Grammar formatting" | "Structural formatting" | "Equation conversion" | "AI suggestion" | "User-approved correction"
  before: string
  after: string
  accepted: boolean
}

export interface Version {
  id: string
  number: number
  timestamp: string
  description: string
  changes: string[]
}

export interface ScribeDocument {
  id: string
  title: string
  subject: SubjectKey
  updatedAt: string
  status: "Draft" | "Ready" | "Needs review"
  favorite: boolean
  excerpt: string
}

export interface OralDefenceSession {
  difficulty: "Guided" | "Standard" | "Advanced"
  questionIndex: number
  answers: string[]
  complete: boolean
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

export interface UserPreferences {
  appearance: "light" | "dark" | "system"
  density: "comfortable" | "compact"
  highContrast: boolean
  reducedMotion: boolean
  largerText: boolean
  spokenFeedback: boolean
  speechRate: number
  inputLanguage: string
  outputLanguage: string
  interfaceLanguage: string
  semanticLock: boolean
  knowledgeGraphVisible: boolean
}

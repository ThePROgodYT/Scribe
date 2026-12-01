/**
 * The only sample data left in the frontend. It belongs to pages that are still examples and say so (the knowledge graph, oral defence and
 * the examination workspace): none of it is the person's, none of it is computed, and none of it is saved. When a page gets its backend, delete
 * what it used from here.
 */
import type { Concept, ExamQuestion } from "@/lib/types"

export const projectileConcepts: Concept[] = [
  { id: "projectile", name: "Projectile motion", definition: "Motion in two dimensions where gravity is the only acceleration after launch.", relationships: ["Horizontal motion", "Vertical motion"], status: "Demonstrated" },
  { id: "horizontal", name: "Horizontal motion", definition: "With negligible air resistance, horizontal velocity remains constant.", relationships: ["Projectile motion", "Velocity components"], status: "Explained" },
  { id: "vertical", name: "Vertical motion", definition: "Vertical velocity changes uniformly because gravitational acceleration acts downward.", relationships: ["Projectile motion", "Acceleration due to gravity"], status: "Explained" },
  { id: "range", name: "Range", definition: "The horizontal distance travelled before the projectile returns to its launch height.", relationships: ["Horizontal motion", "Time of flight"], status: "Needs review" },
]

/** Titles for the oral defence example. They are not the person's documents. */
export const sampleDocuments = [
  { id: "projectile-motion", title: "Projectile Motion", subject: "physics" as const },
  { id: "integration-substitution", title: "Integration by Substitution", subject: "mathematics" as const },
  { id: "newtons-second-law", title: "Newton’s Second Law", subject: "physics" as const },
  { id: "binary-search", title: "Binary Search Algorithm", subject: "computer-science" as const },
  { id: "carnatic-tala", title: "Carnatic Tala Structure", subject: "music" as const },
  { id: "cell-membrane", title: "Cell Membrane Transport", subject: "biology" as const },
]

export const oralQuestions = [
  "Why does acceleration increase when force increases, assuming mass remains constant?",
  "How would doubling the launch speed affect the horizontal range in this model?",
  "Which assumption would you revisit for a feather launched outdoors, and why?",
]

export const examQuestions: ExamQuestion[] = [
  { id: "q1", prompt: "A ball is launched horizontally from a 20 m platform at 8 m s⁻¹. Describe how you would determine the time taken to reach the ground.", marks: 3 },
  { id: "q2", prompt: "Explain why the horizontal component of velocity remains constant in the ideal projectile model.", marks: 4 },
  { id: "q3", prompt: "Sketch a velocity–time graph for the vertical motion, taking upward as positive.", marks: 3 },
]

/** The example examination keeps nothing: these only pretend, so that the sample pages can be walked through. */
export const sampleExam = {
  saveAnswer: (questionId: string, answer: string) => Promise.resolve({ questionId, answer, savedAt: new Date().toISOString() }),
  previewExport: (format: "PDF" | "DOCX", title: string) => Promise.resolve({ format, title }),
}

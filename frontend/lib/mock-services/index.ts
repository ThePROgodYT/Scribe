import { academicObjects, documents, oralQuestions, projectileConcepts, validationFindings } from "@/lib/mock-data"
import type { ScribeDocument, SubjectKey } from "@/lib/types"

export const documentService = {
  list: () => Promise.resolve(documents),
  get: (id: string) => Promise.resolve(documents.find((document) => document.id === id) ?? documents[0]),
  create: (title = "Untitled academic document", subject: SubjectKey = "physics"): Promise<ScribeDocument> =>
    Promise.resolve({ id: `local-${Date.now()}`, title, subject, updatedAt: "Just now", status: "Draft", favorite: false, excerpt: "A new frontend demonstration document." }),
}

export const compilerService = {
  // BACKEND INTEGRATION: Replace this deterministic frontend compiler with the independently developed compiler service.
  compile: (input: string, subject: SubjectKey) => Promise.resolve({
    subject,
    input,
    title: subject === "physics" ? "Projectile Motion" : "Structured academic output",
    objects: academicObjects,
    concepts: projectileConcepts,
    stages: ["Understanding explanation", "Identifying concepts", "Structuring academic content", "Generating representations", "Checking consistency", "Preparing editable output"],
  }),
}

export const validationService = {
  // BACKEND INTEGRATION: Replace sample findings with validated results from the future scientific consistency service.
  inspect: () => Promise.resolve(validationFindings),
}

export const voiceService = {
  // BACKEND INTEGRATION: Connect a consent-based speech provider. This mock never requests microphone access.
  transcribeDemo: () => Promise.resolve("The horizontal motion stays constant while gravity changes the vertical motion."),
}

export const knowledgeService = {
  concepts: () => Promise.resolve(projectileConcepts),
  related: (conceptId: string) => Promise.resolve(projectileConcepts.find((concept) => concept.id === conceptId) ?? projectileConcepts[0]),
}

export const examService = {
  // BACKEND INTEGRATION: Keep exam capture, timer persistence, and assessment rules in the future service boundary.
  saveAnswer: (questionId: string, answer: string) => Promise.resolve({ questionId, answer, savedAt: new Date().toISOString() }),
}

export const exportService = {
  // BACKEND INTEGRATION: Replace the local preview with approved PDF/DOCX document generation.
  preview: (format: "PDF" | "DOCX", title: string) => Promise.resolve({ format, title, pages: 2, state: "Frontend preview only" as const }),
}

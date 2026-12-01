import { SUBJECTS, type SubjectId } from "@/lib/api/documents"

export const SUBJECT_NAME: Record<SubjectId, string> = {
  mathematics: "Mathematics", physics: "Physics", chemistry: "Chemistry", biology: "Biology", "computer-science": "Computer science", engineering: "Engineering",
  music: "Music", humanities: "Languages and humanities", geography: "Geography",
}
export const LANGUAGE_NAME: Record<string, string> = { en: "English", ta: "Tamil", hi: "Hindi", te: "Telugu", ml: "Malayalam", kn: "Kannada" }
export const STATUS_NAME: Record<string, string> = { draft: "Draft", ready: "Ready", "needs-review": "Needs review" }

export const isSubject = (s: string): s is SubjectId => (SUBJECTS as readonly string[]).includes(s)
export const subjectName = (s: string) => (isSubject(s) ? SUBJECT_NAME[s] : "Other subject")
export const statusName = (s: string) => (Object.hasOwn(STATUS_NAME, s) ? STATUS_NAME[s] : "Draft")
export const languageName = (l: string) => (Object.hasOwn(LANGUAGE_NAME, l) ? LANGUAGE_NAME[l] : l.slice(0, 12))

/** Counts the way the server does: characters (code points), not UTF-16 units. */
export const countChars = (text: string) => Array.from(text).length

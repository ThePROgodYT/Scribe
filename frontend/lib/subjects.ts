/**
 * What SCRIBE does, and does not do, for each subject, said once. The wording follows backend/README.md ("Compiler (M14)", the table of
 * subjects). Nothing here is computed: the examples are real words from backend/compiler/golden.json (the first dictation of each seeded
 * script), copied word for word; tests/subjects.test.tsx reads that file and fails if a copy has drifted.
 */
import { SUBJECTS, type SubjectId } from "@/lib/api/documents"
import { SUBJECT_NAME, languageName } from "@/lib/documents/labels"

export const subjects = SUBJECTS.map((id) => ({ id, name: SUBJECT_NAME[id] }))

export type SubjectInfo = {
  /** True when the compiler has a reader for the subject. */
  reader: boolean
  /** One line, for lists. */
  short: string
  reads: string
  makes: string
  notRead: string
}

const NO_READER_NOTE = "All of it. Compiling keeps each piece of your words, word for word, as one paragraph: nothing is read, made into anything else, or checked."

/** The subjects oral defence has questions for, as backend/app/api_v1/practice.py (DEFENCE_SUBJECTS) says. The oral defence page uses the list the service gives; this is only for words on the subject pages. */
export const DEFENCE_SUBJECTS: readonly SubjectId[] = ["mathematics", "physics", "computer-science", "music"]

export const SUBJECT_INFO: Record<SubjectId, SubjectInfo> = {
  mathematics: {
    reader: true,
    short: "Read: one equation for each problem, step and equation",
    reads: "Mathematics said or typed in words, such as “integrate x e to the x dx”, and the steps that follow it.",
    makes: "One equation object for each problem, step or equation, each checked as far as SCRIBE can. A sentence that is not read, or one with an open question, becomes a paragraph.",
    notRead: "Sentences that are not mathematics. They are kept word for word, marked as needing your review, with the reason.",
  },
  physics: {
    reader: true,
    short: "Read: a block on an incline (English and Tamil)",
    reads: "A block on an incline: the forces on it, friction, and the acceleration that follows. English, and Tamil as well.",
    makes: "A list of your sentences, equations, a free-body diagram, a graph, and a list of variables and units, checked against each other.",
    notRead: "Physics that is not a block on an incline: it gives empty projections and says that no claim was found. A sentence without a claim stays in the list, and the check names it.",
  },
  chemistry: { reader: false, short: "Words are kept; no reader yet", reads: "Nothing yet. SCRIBE has no reader for chemistry.", makes: "One paragraph for each piece of your words.", notRead: NO_READER_NOTE },
  biology: { reader: false, short: "Words are kept; no reader yet", reads: "Nothing yet. SCRIBE has no reader for biology.", makes: "One paragraph for each piece of your words.", notRead: NO_READER_NOTE },
  "computer-science": {
    reader: true,
    short: "Read: an algorithm said as steps",
    reads: "An algorithm said as steps: inputs, loops, conditions and returns.",
    makes: "A list of the steps as you said them, pseudocode, Python and a flowchart, checked against each other and by running tests in a small interpreter of a subset of Python (not CPython).",
    notRead: "A step it cannot read stays a step, marked. Without any algorithm in your words, one unread paragraph is made.",
  },
  engineering: { reader: false, short: "Words are kept; no reader yet", reads: "Nothing yet. SCRIBE has no reader for engineering.", makes: "One paragraph for each piece of your words.", notRead: NO_READER_NOTE },
  music: {
    reader: true,
    short: "Read: swaras in one raga and one tala",
    reads: "Swaras in a raga and a tala. It knows one raga (Mayamalavagowla) and one tala (Adi).",
    makes: "Swara notation, a grid of the cycle, and a Western staff, checked for the meter and for the raga.",
    notRead: "Other ragas and talas, and anything that is not swaras. These are kept as you said them.",
  },
  humanities: {
    reader: true,
    short: "Read: headings, paragraphs, lists and self-corrections",
    reads: "Writing: headings, paragraphs and lists, and spoken self-corrections such as “no wait”.",
    makes: "Heading, paragraph and list objects. Headings and list numbers come only from the words you said.",
    notRead: "A self-correction that cannot be placed with certainty stays as typed. No fact is ever checked: SCRIBE does not tell you whether what you wrote is true.",
  },
  geography: { reader: false, short: "Words are kept; no reader yet", reads: "Nothing yet. SCRIBE has no reader for geography.", makes: "One paragraph for each piece of your words.", notRead: NO_READER_NOTE },
}

export type SubjectExample = {
  /** The id of the seeded script in backend/compiler/golden.json. */
  golden: string
  title: string
  language: "en"
  words: string
  /** What the compiler said for exactly these words when it was tested. Recorded, never computed by the page. */
  recorded: string
}

export const EXAMPLES: Partial<Record<SubjectId, SubjectExample>> = {
  mathematics: {
    golden: "maths-0",
    title: "Integrating x e to the x by parts",
    language: "en",
    words: "Integrate x e to the x dx. By parts, u equals x, dv equals e to the x dx. So du is dx and v is e to the x. The integral is x e to the x minus the integral of e to the x dx, which is x e to the x minus e to the x plus C.",
    recorded: "Saved. 4 objects: 1 not checked, 3 verified. The derivation has four steps.",
  },
  physics: {
    golden: "physics-6",
    title: "A block sliding down a rough incline",
    language: "en",
    words: "A block of mass m starts from rest and slides down a rough incline at angle theta. Gravity m g acts vertically downwards. Friction acts up the slope and equals mu times the normal force. The normal force N is perpendicular to the slope and equals m g cos theta. So the acceleration is g open bracket sin theta minus mu cos theta close bracket. The angle is 37 degrees, mu is 0.2 and g is 9.8 metres per second squared.",
    recorded: "Saved 6 sentences as 5 linked projections: the prose, equations, free-body diagram, v–t graph and variables table. Checks: units Verified; diagram vs ΣF = ma Verified; graph slope Verified; prose vs claims Consistent.",
  },
  "computer-science": {
    golden: "code-22",
    title: "Binary search",
    language: "en",
    words: "binary search taking items and target low is zero high is length of items minus one till low is less than or equal to high set mid to floor of low plus high by two if the item at mid equals the target return mid otherwise if the item at mid is less than the target set low to mid plus one otherwise set high to mid minus one after the loop return minus one",
    recorded: "Saved the algorithm “binary search” with inputs items and target: 10 steps. The pseudocode, the Python and the flowchart are three views of those same steps. Structure: Verified, the three views agree (they do not say the algorithm is right). Tests: Consistent. 26 tests passed (0 student tests, 26 AI tests). Passing tests do not prove the algorithm is correct. The code was run by an in-browser interpreter of a Python subset, not by CPython. AI tests take their expected answer from a plain linear search: the index of the target in the list, or -1 when it is not there. Their lists are sorted and have no repeats.",
  },
  music: {
    golden: "music-12",
    title: "Sarali varisai 1",
    language: "en",
    words: "Sarali varisai 1, Mayamalavagowla, Adi tala, first speed: Sa Ri Ga Ma Pa Da Ni Sa, then descending.",
    recorded: "Saved 16 swaras in Mayamalavagowla, Adi tala (8 aksharas, 4 + 2 + 2): the swara grid and the Western staff with Sa as C are linked projections of one set of events. 2 avartanas. Checks: meter Verified; raga membership Consistent (membership only, no gamakas); staff Verified.",
  },
  humanities: {
    golden: "writing-26",
    title: "Causes of the Green Revolution",
    language: "en",
    words: "Heading: Causes. Wheat and rice were the main crops, in about 40 percent, no wait, about 60 percent of the irrigated land. New paragraph. There were two reasons. First, new seeds. Second, more water.",
    recorded: "Saved 2 sentences, 1 heading, and 2 list items. Headings and list numbers come only from the words you said. Applied your self-correction (“no wait”): you said “about 40 percent”, then corrected it, so the text keeps only the later wording. The struck words stay visible in the provenance. SCRIBE does not check historical facts.",
  },
}

export const EXAMPLE_IDS = Object.keys(EXAMPLES) as SubjectId[]

/** Whether the compiler reads this language in this subject (the same rule as LANGUAGE_SUPPORT in lib/compiler/words.ts). */
export function readsLanguage(subject: string, language: string): boolean {
  const info = (SUBJECT_INFO as Record<string, SubjectInfo | undefined>)[subject]
  if (!info?.reader) return false
  return language === "en" || (language === "ta" && (subject === "mathematics" || subject === "physics"))
}

/** The words of a language choice for one subject, so the select says what will really happen. */
export const languageOption = (language: string, subject: string) => `${languageName(language)} (${readsLanguage(subject, language) ? "read" : "kept as written, not read"})`

export type Template = {
  id: string
  subject: SubjectId
  title: string
  kind: string
  description: string
  suggestedTitle: string
  /** Questions to think about while writing. They are guidance beside the form: never put into the person's words, never stored. */
  prompts: string[]
}

/** Starting points that promise only what the subject's reader does. */
export const TEMPLATES: Template[] = [
  {
    id: "derivation", subject: "mathematics", title: "A worked derivation", kind: "Steps and equations",
    description: "For a problem solved step by step. SCRIBE reads the problem and each step, and makes an equation for each.",
    suggestedTitle: "A worked derivation",
    prompts: ["What is the problem? Say it as you would read it out, for example “integrate x e to the x dx”.", "Which method do you use, and what do you let each letter stand for?", "What does each step give? Say the result of every step in turn.", "What is the answer, and what constant is left?"],
  },
  {
    id: "incline", subject: "physics", title: "A block on an incline", kind: "Forces and acceleration",
    description: "For a block sliding on a slope. SCRIBE reads the forces, and makes equations, a free-body diagram, a graph and a table of variables. It reads blocks on inclines only.",
    suggestedTitle: "A block on an incline",
    prompts: ["What is the mass, and does it start from rest?", "At what angle is the incline, and is it rough or smooth?", "Which forces act, and in which direction does each one point?", "What is the acceleration, and what values do the angle and friction have?"],
  },
  {
    id: "algorithm", subject: "computer-science", title: "An algorithm in steps", kind: "Steps, code and flowchart",
    description: "For an algorithm said as steps. SCRIBE makes the steps, pseudocode, Python and a flowchart, and runs tests on the code.",
    suggestedTitle: "An algorithm in steps",
    prompts: ["What is the algorithm called, and what does it take in?", "What do the variables start as?", "What is repeated, and for how long?", "Which choice is made inside the loop, and what happens on each side of it?", "What is returned when nothing is found or the loop ends?"],
  },
  {
    id: "sarali", subject: "music", title: "A swara exercise", kind: "Swaras in Mayamalavagowla, Adi tala",
    description: "For a phrase of swaras. SCRIBE knows one raga, Mayamalavagowla, and one tala, Adi, and makes the notation, the cycle grid and a staff.",
    suggestedTitle: "A swara exercise",
    prompts: ["What is the exercise called, and at what speed is it sung?", "Which raga and which tala are they in?", "Which swaras are sung, in order, going up and coming down?"],
  },
  {
    id: "writing", subject: "humanities", title: "Structured writing", kind: "Headings, paragraphs and lists",
    description: "For writing said aloud or typed. SCRIBE makes headings, paragraphs and lists from your words, and applies a self-correction such as “no wait”. It checks no facts.",
    suggestedTitle: "Structured writing",
    prompts: ["What is the heading?", "What are the main points, one paragraph for each?", "Is there a list, such as two reasons? Say “first” and “second”.", "Did you correct yourself? Say “no wait” and the new wording."],
  },
]

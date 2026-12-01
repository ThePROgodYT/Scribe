/**
 * Plain words for what the compiler API says. Nothing here is colour: every state has a word (and the components add an icon).
 * Values the server sends that are not known here fall back to a neutral phrase, never to a stronger claim.
 */
import type { ApiObject } from "@/lib/api/documents"
import type { WordInfo, WordState } from "@/lib/api/compiler"

export type VerdictWord = { verdict: string; word: string; short: string; tone: "good" | "neutral" | "warn" | "bad" }
const VERDICTS: Record<string, VerdictWord> = {
  verified: { verdict: "verified", word: "Verified", short: "A deterministic checker confirmed it.", tone: "good" },
  consistent: { verdict: "consistent", word: "Consistent", short: "Nothing found against it. This is not the same as verified.", tone: "neutral" },
  unchecked: { verdict: "unchecked", word: "Not checked", short: "No checker has confirmed this.", tone: "neutral" },
  conflict: { verdict: "conflict", word: "Conflict found", short: "A check found something that does not agree.", tone: "bad" },
  invalid: { verdict: "invalid", word: "Invalid", short: "The notation or the object is not valid.", tone: "bad" },
}
const STATES: Record<string, string> = { consistent: "Consistent", "needs-review": "Needs review", inconsistent: "Inconsistent", "not-validated": "Not validated" }
export const stateWord = (s: string) => (Object.hasOwn(STATES, s) ? STATES[s] : "Not validated")

/**
 * The verdict to SHOW. "Verified" only when the server says verified, and never for what an AI wrote (T4, or the maker ai_proposal):
 * the server cannot store that pair, so if it ever arrived it would be shown as not checked rather than believed.
 */
export function verdictFor(o: Pick<ApiObject, "validation" | "provenance">): VerdictWord & { downgraded: boolean } {
  const raw = Object.hasOwn(VERDICTS, o.validation.verdict) ? VERDICTS[o.validation.verdict] : VERDICTS.unchecked
  const ai = o.provenance.actor === "ai_proposal" || o.provenance.transform === "T4"
  if (raw.verdict === "verified" && ai) return { ...VERDICTS.unchecked, downgraded: true }
  return { ...raw, downgraded: false }
}
export const checkVerdictWord = (v: string | undefined) => (v && Object.hasOwn(VERDICTS, v) ? VERDICTS[v].word : "No verdict")

const CHECKS: Record<string, string> = {
  "notation.wellformed@1": "The notation is well formed",
  "parser@1": "SCRIBE could read your words as a whole",
  "cas@1": "The algebra was worked out again by computation",
  "units.dimensions@1": "The units on both sides of each equation balance",
  "units.table@1": "The variables and their units",
  "fbd.derived-from-claims@1": "The free-body diagram follows from the forces you described",
  "physics.friction-opposes-motion@1": "Friction opposes the motion",
  "prose.lift-vs-claims@1": "The sentences match the claims found in them",
  "claims.extract@1": "The claims found in your sentences",
  "code.tests@1": "The tests were run on the code",
  "code.cfg-compare@1": "The pseudocode, the Python and the flowchart agree",
  "code.projection@1": "The three views come from the same steps",
  "code.localise-ochiai@1": "Where a failing test points",
  "writing.claimdiff@1": "An edit did not change what a sentence claims",
  "writing.limit@1": "The word limit",
  "writing.wordcount@1": "The number of words",
  "writing.facts@1": "Facts: SCRIBE does not check facts",
  "writing.cuts@1": "The proposed cuts",
  "oral.rubric@1": "Your spoken answer against a fixed rubric",
  "dag.upstream-stale@1": "Something this depends on was changed",
  "ambiguity@1": "Your words could be read in more than one way",
  "ai-reading@1": "An AI's reading, which nothing has checked",
}
const FAMILIES: Record<string, string> = {
  cas: "Algebra, worked out again by computation", fbd: "Free-body diagram", graph: "Graph", music: "Music", code: "Code", writing: "Writing", units: "Units",
  physics: "Physics", prose: "Prose", notation: "Notation", claims: "Claims", oral: "Oral answer", dag: "Dependencies",
}
CHECKS["fbd.vector-sum=ΣF@1"] = "The forces in the free-body diagram add up to the net force ΣF"
CHECKS["graph.slope=a@1"] = "The slope of the v–t graph equals the acceleration"
CHECKS["music.raga-membership@1"] = "Every swara belongs to the raga"
CHECKS["music.meter-rational-sum@1"] = "The notes of each bar add up to the beats of the tala"
CHECKS["music.staff-matches-events@1"] = "The staff shows the same notes as the swara grid"
/** What a check looked at, in words. Known families (cas.*, fbd.*, …) are named by family with what is left of the id; unknown ones are named, not explained. */
export function checkerWords(name: string | undefined): string {
  if (!name) return "A check"
  if (Object.hasOwn(CHECKS, name)) return CHECKS[name]
  const m = /^([a-z]+)\.(.+?)(?:@\d+)?$/.exec(name)
  if (m && Object.hasOwn(FAMILIES, m[1])) return `${FAMILIES[m[1]]}: ${m[2].slice(0, 60)}`
  return `Check “${name.slice(0, 60)}”`
}

const CLASSES: Record<string, string> = {
  T0: "Copied as you said it",
  T1: "Read from your words, with nothing added",
  T2: "Edited in ways that keep the meaning (from a closed list)",
  T3: "A change of meaning or length: needs your decision",
  T4: "Suggested by an AI: needs your decision and is never checked",
}
export const classWords = (c: string | null) => (c && Object.hasOwn(CLASSES, c) ? `${c}: ${CLASSES[c]}` : "Not classified")
export const classShort = (c: string | null) => (c && Object.hasOwn(CLASSES, c) ? CLASSES[c] : "Not classified")

export const MAKER: Record<string, string> = { student: "You (by hand or from your words)", compiler: "SCRIBE, from your words", ai_proposal: "An AI suggestion" }
export const makerWords = (a: string) => (Object.hasOwn(MAKER, a) ? MAKER[a] : `Made by ${a.slice(0, 40)}`)

export const WORD_STATE_WORDS: Record<WordState, { word: string; hint: string }> = {
  read: { word: "Read", hint: "SCRIBE read these words and used them." },
  unread: { word: "Not read", hint: "SCRIBE could not read these words. They are kept as you gave them." },
  refused: { word: "Refused", hint: "SCRIBE did not carry this out." },
  "set-aside": { word: "Set aside", hint: "This was undone, so it is not carried out until it is redone." },
  "not-compiled": { word: "Not compiled yet", hint: "Compile to have these words read." },
}
export const KIND_WORDS: Record<string, string> = { dictation: "Dictation", command: "Command", answer: "Answer to a question" }
export const kindWord = (k: string) => (Object.hasOwn(KIND_WORDS, k) ? KIND_WORDS[k] : "Words")
export const givenWord = (g: string) => (g === "button" ? "by a button" : "typed or dictated")
export const wordSummary = (words: WordInfo[]) => {
  const n = (s: WordState) => words.filter((w) => w.state === s).length
  return { read: n("read"), unread: n("unread"), refused: n("refused"), setAside: n("set-aside"), notCompiled: n("not-compiled") }
}

export const DECISION_WORDS = { accept: "Accept", reject: "Reject", restore: "Restore my wording" } as const
export const STATUS_WORDS: Record<string, string> = { applied: "Applied", held: "Held for your decision", accepted: "Accepted", rejected: "Rejected", stale: "Out of date" }
export const statusWord = (s: string) => (Object.hasOwn(STATUS_WORDS, s) ? STATUS_WORDS[s] : "Unknown")
export const WHAT_WORDS: Record<string, string> = { object: "What was made from your words", wording: "A change of wording", cut: "A cut to fit a limit", reading: "An AI's reading" }

/** What the speech endpoint's `from` says, in words. */
export const speechFrom = (from: string) => (from === "compiler" ? "Worded by SCRIBE's engine" : "Read from the stored object")

/** The languages the readers understand. Said exactly, in one place, for the create page and the settings. */
export const LANGUAGE_SUPPORT =
  "SCRIBE reads English everywhere. It also reads Tamil in mathematics and physics documents. Words in any other language are kept exactly as given and are not read. Nothing is translated."

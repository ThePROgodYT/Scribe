import { ApiError } from "@/lib/api/errors"

const LIMITS: Record<string, string> = {
  documents: "the number of documents (the bin counts). Delete some from the bin first",
  objects: "the number of objects in one document",
  words: "the amount of words kept for one document",
  bytes: "the size of the objects of one document",
  object_bytes: "the size of one object",
  object_text: "the length of the text of one object",
  result_bytes: "the size of what compiling makes",
  compiler_input: "how much the engine can work on at once",
  export_blocks: "the length of one exported file (1900 blocks)",
  export_bytes: "the size of one exported file (20 MB)",
  export_size: "the size of one exported file (20 MB)",
  consents: "the number of times the knowledge graph notice can be answered",
  defence_sessions: "the number of oral defence sessions you can keep. Delete some first",
  defence_answers: "the number of answers you can keep. Delete some first",
  graph_nodes: "the number of concepts in your knowledge graph",
  graph_edges: "the number of connections in your knowledge graph",
  graph_evidence: "the number of pieces of evidence in your knowledge graph",
  graph_labels: "concepts with one name",
  graph_same_edge: "the same connection twice",
}

/** Why a file could not be made on this server, in plain words. DOCX and PDF need different tools from LaTeX, HTML and Markdown. */
const EXPORT_WHY: Record<string, string> = {
  no_pandoc: "Pandoc is not installed on this server, so DOCX and PDF cannot be made. LaTeX, HTML and Markdown may still work.",
  no_typst: "The PDF engine is not installed on this server. DOCX, LaTeX, HTML and Markdown may still work.",
  tool: "The tool for this format could not be started on this server.",
}
const exportWhy = (reason: string | undefined) =>
  reason && Object.hasOwn(EXPORT_WHY, reason) ? EXPORT_WHY[reason] : reason?.startsWith("renderer_") ? "The program that makes LaTeX, HTML and Markdown is not working on this server just now. DOCX and PDF do not need it." : "This format cannot be made on this server just now."

/** Why no oral defence can be started on a document. */
export const DEFENCE_WHY: Record<string, string> = {
  no_rules: "Oral defence has no questions for this subject yet, so it cannot ask any.",
  no_questions: "Nothing in this document raises a question that oral defence can ask yet.",
  compile_first: "Compile this document first. Oral defence asks only about what SCRIBE has read from your words.",
}
export const defenceWhy = (reason: string | undefined) => (reason && Object.hasOwn(DEFENCE_WHY, reason) ? DEFENCE_WHY[reason] : "No questions can be asked for this document.")

/** Why the engine could not work on the words (503 compiler_unavailable), in plain words. The words are always kept. */
const ENGINE: Record<string, string> = {
  not_configured: "Compiling is not set up on this server.",
  no_node: "This server has no engine to compile with (Node.js is missing).",
  bundle: "The engine on this server is not the one it expects, so it was not run.",
  timeout: "Compiling took longer than the 10 seconds allowed. There may be too many words for one run.",
  crashed: "The engine stopped unexpectedly while compiling.",
  bad_output: "The engine gave an answer SCRIBE could not use, so nothing was taken from it.",
  too_much_output: "The engine made more than SCRIBE accepts, so nothing was taken from it.",
  limits: "Your words are more than the engine can work on in one run.",
  stopped: "The engine was stopped before it finished.",
}
export const engineReason = (reason: string | undefined) => (reason && Object.hasOwn(ENGINE, reason) ? ENGINE[reason] : "The engine could not work on the words just now.")

/** Why a command was not carried out, when the server gave no sentence of its own. */
const REFUSALS: Record<string, string> = {
  unparseable: "SCRIBE could not understand that command.",
  ambiguous_reference: "It is not clear which part you mean.",
  more_than_one: "That would change more than one object. Give the command for one object at a time.",
  no_change: "That would not change anything.",
  by_hand: "You made or changed this object by hand, so SCRIBE does not read it from your words. Change it directly.",
  compile_first: "Compile your words first, then give the command.",
  no_reader: "There is no reader for this subject yet.",
  not_open: "That cannot be decided any more.",
  not_unread: "An AI is only asked about words that SCRIBE could not read.",
  already_held: "Readings of these words are already waiting for your decision.",
  too_long: "These words are too long to send.",
  stale_base: "The document changed since you opened it.",
  failed: "The command did not work.",
}

/** What went wrong, in words for the person. Never quotes anything the person wrote or the server sent. */
export function errorWords(error: unknown): string {
  if (!(error instanceof ApiError)) return "Something went wrong."
  switch (error.kind) {
    case "limit_reached":
      if (error.limit === "graph_labels") return "There is a concept with this name already. Nothing was saved."
      if (error.limit === "graph_same_edge") return "These two concepts are connected in this way already. Nothing was saved."
      return `Nothing was saved. You have reached the limit on ${(error.limit && LIMITS[error.limit]) ?? "what one account may keep"}${error.max ? ` (${error.max})` : ""}.`
    case "validation": {
      const first = error.fields?.[0]
      return first?.field ? `Not accepted: ${first.field.replace(/_/g, " ")} (${first.message}).` : error.message
    }
    case "rate_limited": return error.message
    case "consent_needed": return "The knowledge graph is off, so nothing was kept. Turn it on first, on the Knowledge graph page."
    case "stale_notice": return "The notice about the knowledge graph was changed, so nothing was decided. Read the new notice, then decide again."
    case "defence_refused": return `${defenceWhy(error.reasonCode)}${error.detail ? ` ${error.detail}` : ""}`
    case "unparseable": return `${error.message}${error.objectIds?.length ? ` (${error.objectIds.length} ${error.objectIds.length === 1 ? "object" : "objects"} affected.)` : ""}`
    case "unsupported_glyphs": return `${error.message}${error.characters?.length ? ` The characters are: ${error.characters.join(" ")}` : ""}`
    case "export_unavailable": return exportWhy(error.reasonCode)
    case "stale_base": return "It was changed somewhere else, so nothing was saved."
    case "compiler_unavailable": return `${engineReason(error.compilerReason)} Your words are kept exactly as given, and nothing was changed.`
    case "command_refused": return `${error.detail ?? (error.refusal && Object.hasOwn(REFUSALS, error.refusal) ? REFUSALS[error.refusal] : "SCRIBE did not do this.")} Nothing was changed.`
    case "confirmation_needed": return error.say ?? error.message
    case "ai_unavailable": return error.compilerReason === "no_api_key" ? "No AI is set up on this server. Everything else works without one." : "The AI reading is not available right now. Your words are kept as given."
    case "unavailable": return error.code === "busy" ? "SCRIBE is busy with other work. Wait a moment and try again. Nothing was changed." : error.message
    case "not_found": return "That could not be found. It may have been deleted."
    case "forbidden": return error.code === "policy_forbidden" ? "This is not available while an examination sitting is open on this server. Deleting, turning the knowledge graph off and downloading your data still work." : error.message
    default: return error.message
  }
}

export const isAborted = (e: unknown) => e instanceof ApiError && e.kind === "aborted"
export const isSessionError = (e: unknown) => e instanceof ApiError && e.kind === "unauthenticated"

import { ApiError } from "@/lib/api/errors"

const LIMITS: Record<string, string> = {
  documents: "the number of documents (the bin counts). Delete some from the bin first",
  objects: "the number of objects in one document",
  words: "the amount of words kept for one document",
  bytes: "the size of the objects of one document",
}

/** What went wrong, in words for the person. Never quotes anything the person wrote or the server sent. */
export function errorWords(error: unknown): string {
  if (!(error instanceof ApiError)) return "Something went wrong."
  switch (error.kind) {
    case "limit_reached":
      return `Nothing was saved. You have reached the limit on ${(error.limit && LIMITS[error.limit]) ?? "what one account may keep"}${error.max ? ` (${error.max})` : ""}.`
    case "validation": {
      const first = error.fields?.[0]
      return first?.field ? `Not accepted: ${first.field.replace(/_/g, " ")} (${first.message}).` : error.message
    }
    case "stale_base": return "It was changed somewhere else, so nothing was saved."
    case "not_found": return "That document or object no longer exists."
    default: return error.message
  }
}

export const isAborted = (e: unknown) => e instanceof ApiError && e.kind === "aborted"
export const isSessionError = (e: unknown) => e instanceof ApiError && e.kind === "unauthenticated"

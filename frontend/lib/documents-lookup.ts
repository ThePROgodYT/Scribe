import { documents } from "@/lib/mock-data"

/** The sample document with this id, or undefined. There is no fallback: an unknown id is not found. */
export function findDocument(id: string) {
  return documents.find((item) => item.id === id)
}

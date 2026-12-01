import type { DocumentFull } from "@/lib/api/documents"

/** What changed between two copies of one document, in words, for the "changed somewhere else" notice. Titles are the user's text. */
export function describeChanges(before: DocumentFull | null, after: DocumentFull): string[] {
  if (!before) return []
  const out: string[] = []
  if (before.title !== after.title) out.push(`Title: “${before.title}” is now “${after.title}”.`)
  if (before.status !== after.status) out.push(`Status is now ${after.status}.`)
  if (before.subject !== after.subject) out.push(`Subject is now ${after.subject}.`)
  if (before.favourite !== after.favourite) out.push(after.favourite ? "It is now a favourite." : "It is no longer a favourite.")
  if (!!before.deleted_at !== !!after.deleted_at) out.push(after.deleted_at ? "It was moved to the bin." : "It was restored from the bin.")
  const was = new Map(before.objects.map((o) => [o.id, o]))
  const now = new Map(after.objects.map((o) => [o.id, o]))
  const added = after.objects.filter((o) => !was.has(o.id)).length
  const removed = before.objects.filter((o) => !now.has(o.id)).length
  const changed = after.objects.filter((o) => {
    const b = was.get(o.id)
    return b && (JSON.stringify(b.payload) !== JSON.stringify(o.payload) || b.title !== o.title || b.description !== o.description)
  }).length
  const order = (d: DocumentFull) => d.objects.filter((o) => was.has(o.id) && now.has(o.id)).map((o) => o.id).join()
  const reordered = added === 0 && removed === 0 && order(before) !== order(after)
  if (added) out.push(`${added} ${added === 1 ? "object was" : "objects were"} added.`)
  if (removed) out.push(`${removed} ${removed === 1 ? "object was" : "objects were"} deleted.`)
  if (changed) out.push(`${changed} ${changed === 1 ? "object was" : "objects were"} changed.`)
  if (reordered) out.push("The order of the objects changed.")
  if (before.words.length !== after.words.length) out.push(`${after.words.length - before.words.length} piece(s) of words were added.`)
  if (out.length === 0) out.push("Something else about it changed (for example by undo, redo or restoring a version).")
  return out
}

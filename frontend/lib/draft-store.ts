import { clearIntents } from "@/lib/api/intent"
/**
 * Unsaved settings edits, kept in this tab's memory only (never in storage), under a key that starts with the
 * user's id. A session that expires keeps them for the same user to sign in again; another user's key never
 * matches; an explicit sign-out, or closing the tab, drops them all.
 */
const drafts = new Map<string, Record<string, unknown>>()

export const draftKey = (userId: string, slot: string) => `${userId}:${slot}`

export function getDraft(key: string): Record<string, unknown> {
  return { ...(drafts.get(key) ?? {}) }
}

export function setDraft(key: string, edits: Record<string, unknown>): void {
  if (Object.keys(edits).length === 0) drafts.delete(key)
  else drafts.set(key, { ...edits })
}

export function clearAllDrafts(): void {
  drafts.clear()
  clearIntents()
}

/**
 * Idempotency keys. One key stands for one thing the user wants made; a retry of it sends the SAME key (and the same
 * request, including the same base version), a new thing gets a new key.
 *
 * An intent is found by a scope (user id and what it is for) and a signature (the request without its base version).
 * While the signature is the same and the earlier try is not settled, the key is kept, and so is the base version of
 * the first try: the server answers a repeat of the same request with the thing as it is now, even though that base
 * version is old by then. When the try is known not to have been applied (the server said no) or has been applied,
 * the caller settles it, so that the next identical request is a new thing.
 * Kept in this tab's memory only, with the drafts.
 */
export type Intent = { key: string; sig: string; base: number | null }

const intents = new Map<string, Intent>()

export function newKey(): string {
  const c = typeof crypto !== "undefined" ? crypto : undefined
  if (c?.randomUUID) return c.randomUUID()
  const bytes = new Uint8Array(16)
  if (c?.getRandomValues) c.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
}

/** The intent for this request: the earlier one if it is the same and not settled, otherwise a new one. */
export function intentFor(scope: string, sig: string): Intent {
  const have = intents.get(scope)
  if (have && have.sig === sig) return have
  const next: Intent = { key: newKey(), sig, base: null }
  intents.set(scope, next)
  return next
}

export function settleIntent(scope: string): void {
  intents.delete(scope)
}

export function clearIntents(): void {
  intents.clear()
}

/** True when it is not known whether the server applied the request: the same request must then be repeated, not changed. */
export function outcomeUnknown(error: { kind: string } | null | undefined): boolean {
  return !!error && ["network", "timeout", "unavailable", "server", "protocol"].includes(error.kind)
}

export const DEFAULT_RETURN_PATH = "/app"
const ORIGIN = "http://scribe.invalid"

function hasUnsafe(value: string): boolean {
  // backslash (browsers treat it as a slash), control characters and spaces (browsers strip tabs and newlines)
  for (const ch of value) {
    const code = ch.codePointAt(0)!
    if (ch === "\\" || code <= 0x20 || code === 0x7f) return true
  }
  return false
}

/**
 * Where to go after signing in. Only a same-origin relative path is accepted: one that starts with a single "/",
 * has no backslash, no control character, no scheme and no "//" (including once decoded). Anything else, and
 * the sign-in page itself, gives the default.
 */
export function safeReturnPath(raw: string | null | undefined): string {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) return DEFAULT_RETURN_PATH
  if (!raw.startsWith("/") || raw.startsWith("//") || hasUnsafe(raw)) return DEFAULT_RETURN_PATH
  let decoded: string
  try {
    decoded = decodeURIComponent(raw)
  } catch {
    return DEFAULT_RETURN_PATH
  }
  if (decoded.startsWith("//") || hasUnsafe(decoded)) return DEFAULT_RETURN_PATH
  let url: URL
  try {
    url = new URL(raw, ORIGIN)
  } catch {
    return DEFAULT_RETURN_PATH
  }
  // Validate the OUTPUT, not just the input: URL parsing removes "." and ".." segments (also as %2e), which can
  // turn "/.//evil.example" into "//evil.example". Only /app and /app/... are gated, so only they are targets.
  const out = `${url.pathname}${url.search}${url.hash}`
  if (url.origin !== ORIGIN || (url.pathname !== "/app" && !url.pathname.startsWith("/app/"))) return DEFAULT_RETURN_PATH
  if (out.startsWith("//") || out.startsWith("/\\") || hasUnsafe(out)) return DEFAULT_RETURN_PATH
  if (new URL(out, ORIGIN).origin !== ORIGIN) return DEFAULT_RETURN_PATH
  return out
}

/** The sign-in address that brings the user back to `returnTo`. */
export function signInHref(returnTo: string, expired = false): string {
  const params = new URLSearchParams()
  const safe = safeReturnPath(returnTo)
  if (safe !== DEFAULT_RETURN_PATH) params.set("next", safe)
  if (expired) params.set("expired", "1")
  const query = params.toString()
  return query ? `/sign-in?${query}` : "/sign-in"
}

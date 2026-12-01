import { ApiError } from "@/lib/api/errors"
import type { ApiClient } from "@/lib/api/client"
import { SignInError, type AuthProvider, type AuthSession, type Credentials } from "./types"

const KEY = "scribe-dev-session"

type Stored = { accessToken: string; userId: string; email: string; expiresAt: number }

function isStored(v: unknown): v is Stored {
  if (typeof v !== "object" || v === null) return false
  const s = v as Record<string, unknown>
  return typeof s.accessToken === "string" && typeof s.userId === "string" && typeof s.email === "string" && typeof s.expiresAt === "number"
}

/**
 * Development sign-in: the backend issues a token for any email. The token lives in sessionStorage only, so it ends
 * with the tab, and it is never written to localStorage, a cookie or a URL.
 */
export function createDevProvider(
  api: Pick<ApiClient, "devSignIn">,
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null = typeof window === "undefined" ? null : safeSession(),
  now: () => number = Date.now,
): AuthProvider {
  let memory: Stored | null = null

  const read = (): Stored | null => {
    if (memory) return memory.expiresAt > now() ? memory : null
    try {
      const raw = storage?.getItem(KEY)
      const parsed: unknown = raw ? JSON.parse(raw) : null
      if (isStored(parsed) && parsed.expiresAt > now()) {
        memory = parsed
        return parsed
      }
      if (raw) storage?.removeItem(KEY)
    } catch {
      /* storage unavailable: memory only */
    }
    return null
  }
  const view = (s: Stored): AuthSession => ({ userId: s.userId, email: s.email, expiresAt: s.expiresAt })

  return {
    id: "development",
    label: "Development sign-in",
    needsPassword: false,
    async signIn({ email }: Credentials, signal?: AbortSignal) {
      try {
        const out = await api.devSignIn(email.trim(), signal)
        memory = { accessToken: out.access_token, userId: out.user.id, email: out.user.email, expiresAt: out.expires_at * 1000 }
        try {
          storage?.setItem(KEY, JSON.stringify(memory))
        } catch {
          /* memory only */
        }
        return view(memory)
      } catch (e) {
        if (e instanceof ApiError) {
          if (e.kind === "validation") throw new SignInError("email")
          if (e.kind === "network" || e.kind === "timeout") throw new SignInError("network")
          if (e.kind === "not_found" || e.kind === "forbidden") throw new SignInError("rejected")
          if (e.kind === "aborted") throw e
          if (e.kind === "rate_limited") throw new SignInError("rate_limited", e.retryAfter)
          throw new SignInError("unavailable")
        }
        throw e
      }
    },
    async restore() {
      const s = read()
      return s ? view(s) : null
    },
    async getAccessToken() {
      return read()?.accessToken ?? null
    },
    async signOut() {
      memory = null
      try {
        storage?.removeItem(KEY)
      } catch {
        /* nothing to remove */
      }
    },
  }
}

function safeSession(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

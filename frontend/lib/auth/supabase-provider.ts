import type { GoTrueClient } from "@supabase/auth-js"
import { AccountError, classify, type AccountActions } from "./account"
import { SignInError, type AuthProvider, type AuthSession, type Credentials } from "./types"

type Settings = { url: string; publishableKey: string }
type SessionLike = { access_token: string; expires_at?: number; user: { id: string; email?: string } }

function view(s: SessionLike): AuthSession {
  return { userId: s.user.id, email: s.user.email ?? null, expiresAt: (s.expires_at ?? 0) * 1000 }
}

const FLAG = "scribe-recovery"
const FLAG_LIFETIME_MS = 15 * 60_000
function setRecoveryFlag(userId: string) {
  try { window.sessionStorage.setItem(FLAG, JSON.stringify({ userId, at: Date.now() })) } catch { /* no storage: recovery then cannot complete, which is the safe side */ }
}
function clearRecoveryFlag() {
  try { window.sessionStorage.removeItem(FLAG) } catch { /* nothing */ }
}
function readRecoveryFlag(): { userId: string } | null {
  try {
    const raw = window.sessionStorage.getItem(FLAG)
    if (!raw) return null
    const v = JSON.parse(raw) as { userId?: unknown; at?: unknown }
    if (typeof v.userId !== "string" || typeof v.at !== "number" || Date.now() - v.at > FLAG_LIFETIME_MS || v.at > Date.now() + 60_000) {
      clearRecoveryFlag()
      return null
    }
    return { userId: v.userId }
  } catch {
    return null
  }
}
/** The sign-in methods recorded in an access token (decode only; nothing is verified or logged here). */
function amrMethods(token: string): string[] {
  try {
    const part = token.split(".")[1] ?? ""
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="))
    const amr = (JSON.parse(json) as { amr?: unknown }).amr
    return Array.isArray(amr) ? amr.map((m) => (typeof m === "string" ? m : (m as { method?: unknown })?.method)).filter((m): m is string => typeof m === "string") : []
  } catch {
    return []
  }
}

/**
 * Supabase email and password sign-in through the official auth client (@supabase/auth-js, the part of
 * supabase-js that does sign-in, and nothing else). The client keeps and refreshes the session itself.
 * The library is loaded only when this provider is used. Nothing here logs a token, a password or a server message.
 */
export function createSupabaseProvider(settings: Settings, load: () => Promise<typeof import("@supabase/auth-js")> = () => import("@supabase/auth-js")): AuthProvider {
  let client: Promise<GoTrueClient> | null = null
  const auth = () =>
    (client ??= load().then(
      ({ GoTrueClient: Client }) =>
        new Client({
          url: `${settings.url}/auth/v1`,
          headers: { apikey: settings.publishableKey },
          storageKey: "scribe-auth",
          autoRefreshToken: true,
          persistSession: true,
          // PKCE: an email link carries a one-time code, never a token. account.ts reads and removes it, so the library must not.
          flowType: "pkce",
          detectSessionInUrl: false,
        }),
    ))

  const neutral = async (send: (c: GoTrueClient) => Promise<{ error: unknown }>) => {
    try {
      const { error } = await send(await auth())
      if (error) {
        // An unknown address must look like a known one, so only failures that say nothing about the address are shown.
        const e = classify(error as never, "reset")
        const status = (error as { status?: number }).status
        if (e.kind === "rate_limited" || e.kind === "network" || (status !== undefined && status >= 500)) throw e
      }
    } catch (e) {
      throw e instanceof AccountError ? e : new AccountError("network")
    }
  }

  /**
   * A password may be set without the old one only in the session THIS tab made from a recovery link. Two conditions:
   * (1) a flag in sessionStorage naming the user, set when this tab exchanged the code, gone after 15 minutes, a save or a sign-out;
   * (2) the token's `amr` shows a one-time-link method ("recovery" or "otp"), never only "password". The token is decoded here and never logged.
   * The amr method names are not verified against a real GoTrue; the flag is the guard that does not depend on them.
   */
  const hasRecoverySession = async () => {
    const flag = readRecoveryFlag()
    if (!flag) return false
    try {
      const { data } = await (await auth()).getSession()
      const s = data.session
      if (!s || s.user.id !== flag.userId) return false
      const methods = amrMethods(s.access_token)
      return methods.includes("recovery") || methods.includes("otp")
    } catch {
      return false
    }
  }

  const account: AccountActions = {
    async signUp(email, password, redirectTo) {
      try {
        const c = await auth()
        const { data, error } = await c.signUp({ email: email.trim(), password, options: { emailRedirectTo: redirectTo } })
        if (error) {
          const code = (error as { code?: string }).code
          if (code === "user_already_exists" || code === "email_exists") return // an address that has an account must look like a new one
          throw classify(error as never, "sign_up")
        }
        // Confirmation is off in the project and a session came back: the answer stays the same, so end it (the person signs in).
        if (data.session) await c.signOut({ scope: "local" }).catch(() => undefined)
      } catch (e) {
        throw e instanceof AccountError ? e : new AccountError("network")
      }
    },
    resendConfirmation: (email, redirectTo) => neutral((c) => c.resend({ type: "signup", email: email.trim(), options: { emailRedirectTo: redirectTo } })),
    requestPasswordReset: (email, redirectTo) => neutral((c) => c.resetPasswordForEmail(email.trim(), { redirectTo })),
    async completeLink(code, purpose) {
      try {
        const c = await auth()
        clearRecoveryFlag()
        // Following a link must never silently swap accounts: whatever session is here ends first.
        const { data: before } = await c.getSession()
        const replaced = before.session !== null
        if (replaced) await c.signOut({ scope: "local" })
        const { data, error } = await c.exchangeCodeForSession(code)
        if (error) throw classify(error as never, "link")
        if (purpose === "recovery" && data?.session) setRecoveryFlag(data.session.user.id)
        return { replaced }
      } catch (e) {
        throw e instanceof AccountError ? e : new AccountError("network")
      }
    },
    hasRecoverySession,
    async updatePassword(password) {
      if (!(await hasRecoverySession())) throw new AccountError("session_missing")
      let c: GoTrueClient
      try {
        c = await auth()
        const { error } = await c.updateUser({ password })
        if (error) throw classify(error as never, "update")
      } catch (e) {
        throw e instanceof AccountError ? e : new AccountError("network")
      }
      clearRecoveryFlag()
      // Every session of the account ends, on every device; then this browser is cleaned up even if that call failed.
      let everywhere = true
      try {
        const { error } = await c.signOut({ scope: "global" })
        if (error) everywhere = false
      } catch {
        everywhere = false
      }
      try {
        await c.signOut({ scope: "local" })
      } catch {
        /* nothing more can be done here */
      }
      return { everywhere }
    },
  }

  return {
    account,
    id: "supabase",
    label: "Email and password",
    needsPassword: true,
    async signIn({ email, password }: Credentials) {
      if (!password) throw new SignInError("invalid")
      let result
      try {
        result = await (await auth()).signInWithPassword({ email: email.trim(), password })
      } catch {
        throw new SignInError("network")
      }
      const { data, error } = result
      if (error) {
        const status = (error as { status?: number }).status
        if (error.name === "AuthRetryableFetchError") throw new SignInError("network")
        if (status === 429) throw new SignInError("rate_limited")
        if (status === 400 || status === 401 || status === 422) throw new SignInError("invalid")
        throw new SignInError("unavailable")
      }
      if (!data.session) throw new SignInError("rejected")
      return view(data.session)
    },
    async restore() {
      try {
        const { data } = await (await auth()).getSession()
        return data.session ? view(data.session) : null
      } catch {
        return null
      }
    },
    async getAccessToken() {
      try {
        const { data } = await (await auth()).getSession() // refreshes an expiring token
        return data.session?.access_token ?? null
      } catch {
        return null
      }
    },
    async signOut() {
      try {
        clearRecoveryFlag()
        await (await auth()).signOut({ scope: "local" })
      } catch {
        /* the library clears the local session even when the server cannot be reached */
      }
    },
  }
}

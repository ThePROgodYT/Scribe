import type { GoTrueClient } from "@supabase/auth-js"
import { SignInError, type AuthProvider, type AuthSession, type Credentials } from "./types"

type Settings = { url: string; publishableKey: string }
type SessionLike = { access_token: string; expires_at?: number; user: { id: string; email?: string } }

function view(s: SessionLike): AuthSession {
  return { userId: s.user.id, email: s.user.email ?? null, expiresAt: (s.expires_at ?? 0) * 1000 }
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
          detectSessionInUrl: false,
        }),
    ))

  return {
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
        await (await auth()).signOut({ scope: "local" })
      } catch {
        /* the library clears the local session even when the server cannot be reached */
      }
    },
  }
}

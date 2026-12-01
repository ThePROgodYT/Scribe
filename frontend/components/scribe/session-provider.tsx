"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { createApiClient, type ApiClient } from "@/lib/api/client"
import { appConfig, type AppConfig } from "@/lib/auth/config"
import { createDevProvider } from "@/lib/auth/dev-provider"
import { createSupabaseProvider } from "@/lib/auth/supabase-provider"
import { clearAllDrafts } from "@/lib/draft-store"
import type { AuthProvider, AuthSession, Credentials } from "@/lib/auth/types"

export type SessionStatus = "loading" | "signed-out" | "signed-in"
/** Why there is no session: never signed in here, signed out on purpose, the session ran out, or the account was closed. */
export type SignedOutReason = "none" | "signed-out" | "expired" | "closed"

type SessionValue = {
  status: SessionStatus
  reason: SignedOutReason
  session: AuthSession | null
  providers: AuthProvider[]
  api: ApiClient
  signIn: (providerId: AuthProvider["id"], credentials: Credentials, signal?: AbortSignal) => Promise<AuthSession>
  /** `closed` is for the one sign-out that follows closing the account: it sends the person to the closed page, not to sign in. */
  signOut: (options?: { closed?: boolean }) => Promise<void>
  /** Settings that were given but are not safe or valid, in plain words. */
  configProblems: string[]
}

const SessionContext = createContext<SessionValue | null>(null)

const MAX_TIMER = 2 ** 31 - 1

/** The sign-in methods this build offers. Development sign-in only when NEXT_PUBLIC_SCRIBE_DEV_AUTH=1. */
export function buildProviders(config: AppConfig, api: ApiClient): AuthProvider[] {
  const out: AuthProvider[] = []
  if (config.supabase) out.push(createSupabaseProvider(config.supabase))
  if (config.devAuth) out.push(createDevProvider(api))
  return out
}

export function SessionProvider({ children, config = appConfig, providers: injected }: { children: React.ReactNode; config?: AppConfig; providers?: AuthProvider[] }) {
  const [status, setStatus] = useState<SessionStatus>("loading")
  const [reason, setReason] = useState<SignedOutReason>("none")
  const [session, setSession] = useState<AuthSession | null>(null)
  const active = useRef<AuthProvider | null>(null)
  const expireRef = useRef<(usedToken: string | null) => void>(() => {})
  /** Counts sessions: every sign-in, restore, sign-out and expiry starts a new one, so late answers can be told apart. */
  const generation = useRef(0)

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: config.apiUrl ?? undefined, // with no safe address there are no providers, so nothing is ever sent
        getToken: () => active.current?.getAccessToken() ?? null,
        onUnauthenticated: (_error, usedToken) => expireRef.current(usedToken),
      }),
    [config.apiUrl],
  )
  const providers = useMemo(() => injected ?? buildProviders(config, api), [injected, config, api])

  // A refusal ends the session only if it was the CURRENT session's token that was refused. A late 401 from an
  // earlier session (signed out, signed in again meanwhile) must not end the newer one.
  const expire = useCallback(async (usedToken: string | null) => {
    const provider = active.current
    if (!provider) return
    const started = generation.current
    const current = await provider.getAccessToken()
    if (generation.current !== started || active.current !== provider) return
    if (current !== null && usedToken !== current) return
    generation.current++
    active.current = null
    void provider.signOut()
    setSession(null)
    setReason("expired")
    setStatus("signed-out")
  }, [])
  expireRef.current = (usedToken) => void expire(usedToken)

  // restore a session kept from earlier
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      for (const provider of providers) {
        const restored = await provider.restore()
        if (cancelled) return
        if (restored) {
          generation.current++
          active.current = provider
          setSession(restored)
          setStatus("signed-in")
          return
        }
      }
      setStatus("signed-out")
    })()
    return () => {
      cancelled = true
    }
  }, [providers])

  // the clock: when the session should have ended, ask the provider (which may have refreshed it) and expire if not
  useEffect(() => {
    if (status !== "signed-in" || !session) return
    const mine = generation.current
    const wait = Math.min(Math.max(session.expiresAt - Date.now(), 0) + 500, MAX_TIMER)
    const timer = setTimeout(async () => {
      const provider = active.current
      const again = provider ? await provider.restore() : null
      if (generation.current !== mine || active.current !== provider) return // a newer session began meanwhile
      if (!again || again.expiresAt <= Date.now()) {
        generation.current++
        active.current = null
        void provider?.signOut()
        setSession(null)
        setReason("expired")
        setStatus("signed-out")
      } else setSession(again)
    }, wait)
    return () => clearTimeout(timer)
  }, [status, session])

  const signIn = useCallback<SessionValue["signIn"]>(
    async (providerId, credentials, signal) => {
      const provider = providers.find((p) => p.id === providerId)
      if (!provider) throw new Error("That sign-in method is not available.")
      const next = await provider.signIn(credentials, signal)
      generation.current++
      active.current = provider
      setSession(next)
      setReason("none")
      setStatus("signed-in")
      return next
    },
    [providers],
  )

  const signOut = useCallback(async (options?: { closed?: boolean }) => {
    const provider = active.current
    generation.current++
    active.current = null
    clearAllDrafts() // an explicit sign-out leaves nothing of the user's behind in this tab
    setReason(options?.closed === true ? "closed" : "signed-out")
    setSession(null)
    setStatus("signed-out")
    await provider?.signOut()
  }, [])

  const value = useMemo<SessionValue>(() => ({ status, reason, session, providers, api, signIn, signOut, configProblems: config.problems }), [status, reason, session, providers, api, signIn, signOut, config.problems])
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error("useSession must be used within SessionProvider")
  return value
}

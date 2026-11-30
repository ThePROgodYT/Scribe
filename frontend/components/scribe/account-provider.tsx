"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"
import { MotionConfig } from "framer-motion"
import { ApiError } from "@/lib/api/errors"
import type { Me, Preferences } from "@/lib/api/client"
import { applyPresentation, clearPresentation } from "@/lib/preferences"
import { useSession } from "@/components/scribe/session-provider"
import { useTheme } from "@/components/scribe/theme-provider"

type AccountValue = {
  status: "loading" | "ready" | "error"
  error: ApiError | null
  me: Me | null
  preferences: Preferences | null
  reload: () => void
  setMe: (me: Me) => void
  setPreferences: (preferences: Preferences) => void
}

const AccountContext = createContext<AccountValue | null>(null)

/** Loads who the user is and their preferences once, shares them, and puts the presentation preferences on the page. */
export function AccountProvider({ children }: { children: React.ReactNode }) {
  const { api, signOut } = useSession()
  const { setTheme } = useTheme()
  const [status, setStatus] = useState<AccountValue["status"]>("loading")
  const [error, setError] = useState<ApiError | null>(null)
  const [me, setMe] = useState<Me | null>(null)
  const [preferences, setPreferences] = useState<Preferences | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController() // aborted when this provider unmounts
    setStatus("loading")
    Promise.all([api.getMe(controller.signal), api.getPreferences(controller.signal)])
      .then(([m, p]) => {
        setMe(m)
        setPreferences(p)
        setError(null)
        setStatus("ready")
      })
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.kind === "aborted") return
        if (e instanceof ApiError && e.kind === "unauthenticated") return // the session provider is handling it
        setError(e instanceof ApiError ? e : new ApiError("protocol", null))
        setStatus("error")
      })
    return () => controller.abort()
  }, [api, attempt])

  useEffect(() => {
    if (!preferences) return
    applyPresentation(document.documentElement, preferences)
    setTheme(preferences.appearance)
  }, [preferences, setTheme])
  useEffect(() => () => clearPresentation(document.documentElement), [])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  const value = useMemo<AccountValue>(
    () => ({ status, error, me, preferences, reload, setMe, setPreferences }),
    [status, error, me, preferences, reload],
  )

  if (error?.kind === "account_closed") {
    return (
      <div className="grid min-h-screen place-items-center bg-background px-6">
        <div className="max-w-[420px] text-center" role="alert">
          <h1 className="text-lg font-semibold">This account is closed</h1>
          <p className="mt-2 text-sm text-muted-foreground">It cannot be used to sign in. If you think this is a mistake, contact whoever runs this SCRIBE server.</p>
          <button type="button" onClick={() => void signOut()} className="mt-4 inline-flex h-9 items-center rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf]">Sign out</button>
        </div>
      </div>
    )
  }

  return (
    <AccountContext.Provider value={value}>
      <MotionConfig reducedMotion={preferences?.reduced_motion ? "always" : "user"}>{children}</MotionConfig>
    </AccountContext.Provider>
  )
}

export function useAccount(): AccountValue {
  const value = useContext(AccountContext)
  if (!value) throw new Error("useAccount must be used within AccountProvider")
  return value
}

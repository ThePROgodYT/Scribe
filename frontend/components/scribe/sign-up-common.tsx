"use client"

import { forwardRef, useCallback, useEffect, useId, useRef, useState } from "react"
import Link from "next/link"
import { clearAllDrafts } from "@/lib/draft-store"
import { Brand, MiniLabel } from "@/components/scribe/primitives"
import { useSession } from "@/components/scribe/session-provider"
import { AccountError, MIN_PASSWORD_LENGTH, exchangeOnce, readLink, scrubAddress, type AccountActions, type LinkParams } from "@/lib/auth/account"
import type { AuthProvider } from "@/lib/auth/types"

export const inputClass = "h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground aria-[invalid=true]:border-destructive"
export const buttonClass = "inline-flex min-h-11 w-full items-center justify-center rounded-[10px] bg-[#4458d6] px-4 text-sm font-medium text-white hover:bg-[#384bbf] disabled:opacity-60"
export const quietButtonClass = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-[10px] border border-border bg-card px-4 text-sm font-medium hover:bg-muted/60 disabled:opacity-60"
export const linkClass = "inline-flex min-h-11 items-center underline underline-offset-4"

/** The Supabase provider, if this copy of SCRIBE has one that can create accounts. */
export function useAccountProvider(): { provider: AuthProvider | null; ready: boolean; signedIn: boolean } {
  const { providers, status } = useSession()
  const provider = providers.find((p) => p.id === "supabase" && p.account) ?? null
  return { provider, ready: status !== "loading", signedIn: status === "signed-in" }
}

export function AuthFrame({ label, title, titleRef, children }: { label: string; title: string; titleRef?: React.Ref<HTMLHeadingElement>; children: React.ReactNode }) {
  const id = useId()
  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-[400px]">
        <div className="mb-6 flex justify-center"><Brand /></div>
        <section className="scribe-panel p-5 sm:p-6" aria-labelledby={`${id}-title`}>
          <MiniLabel>{label}</MiniLabel>
          <h1 id={`${id}-title`} ref={titleRef} tabIndex={-1} className="mt-2 text-[22px] font-semibold tracking-[-.03em] outline-none">{title}</h1>
          {children}
        </section>
        <p className="mt-5 text-center text-xs text-muted-foreground"><Link href="/" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Back to the start</Link></p>
      </div>
    </main>
  )
}

export function NotSetUp({ what }: { what: string }) {
  return (
    <div className="mt-4 text-sm leading-6" role="status">
      <p className="font-medium">{what} is not set up.</p>
      <p className="mt-2 text-muted-foreground">
        This copy of SCRIBE is not connected to Supabase, so there are no accounts to create or recover here. Whoever runs it needs to set the Supabase address and key.
        {" "}See <code className="text-xs">.env.example</code>. Development sign-in, where it is on, needs no account.
      </p>
      <p className="mt-3"><Link href="/sign-in" className={linkClass}>Go to sign in</Link></p>
    </div>
  )
}

/** Not collecting an age: this says what is true and what is still undecided. */
export function AgeNotice() {
  return (
    <p className="mt-4 rounded-lg bg-muted/60 p-3 text-xs leading-5">
      SCRIBE is not yet for students under 18 unless their school has made an arrangement for it. SCRIBE does not ask your age, so it cannot check; this is for you to
      decide, and the owner has not yet decided how it will work for schools.
    </p>
  )
}

export const EmailField = forwardRef<HTMLInputElement, { value: string; onChange: (v: string) => void; error: string | null; autoFocus?: boolean }>(function EmailField(
  { value, onChange, error, autoFocus },
  ref,
) {
  const id = useId()
  return (
    <div>
      <label htmlFor={`${id}-email`} className="mb-1.5 block text-xs font-medium">Email address</label>
      <input
        ref={ref} id={`${id}-email`} type="email" name="email" autoComplete="email" inputMode="email" required autoFocus={autoFocus}
        value={value} onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-email-error` : undefined}
        className={inputClass}
      />
      {error && <p id={`${id}-email-error`} className="mt-1.5 text-xs text-destructive">{error}</p>}
    </div>
  )
})

/** A new password with a visible minimum, a show/hide switch, and no rule that blocks pasting. */
export const NewPasswordField = forwardRef<HTMLInputElement, { label?: string; value: string; onChange: (v: string) => void; error: string | null }>(function NewPasswordField(
  { label = "Password", value, onChange, error },
  ref,
) {
  const id = useId()
  const [shown, setShown] = useState(false)
  const hintId = `${id}-hint`
  return (
    <div>
      <label htmlFor={`${id}-password`} className="mb-1.5 block text-xs font-medium">{label}</label>
      <div>
        <input
          ref={ref} id={`${id}-password`} type={shown ? "text" : "password"} name="new-password" autoComplete="new-password" required
          autoCapitalize="none" autoCorrect="off" spellCheck={false}
          value={value} onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${hintId} ${id}-password-error` : hintId}
          className={inputClass}
        />
      </div>
      <p id={hintId} className="mt-1.5 text-xs text-muted-foreground">At least {MIN_PASSWORD_LENGTH} characters. A few unrelated words works well. You can paste one from a password manager.</p>
      {error && <p id={`${id}-password-error`} className="mt-1.5 text-xs text-destructive">{error}</p>}
      <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-2 text-xs"><input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} className="size-5" />Show password</label>
    </div>
  )
})

/** Counts down in whole seconds from `seconds`; `start()` begins again. The count is shown, not announced each second. */
export function useCooldown(seconds: number) {
  const [left, setLeft] = useState(0)
  const until = useRef(0)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const stop = () => {
    if (timer.current) clearInterval(timer.current)
    timer.current = null
  }
  useEffect(() => stop, [])
  const start = useCallback(() => {
    stop()
    until.current = Date.now() + seconds * 1000
    setLeft(seconds)
    timer.current = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((until.current - Date.now()) / 1000))
      setLeft(remaining)
      if (remaining === 0) stop()
    }, 1000)
  }, [seconds])
  return { left, start }
}

export const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())

export type LinkState =
  | { phase: "working" }
  | { phase: "ready"; next: string; replaced: boolean }
  | { phase: "failed"; error: AccountError; next: string }

/** Said when following a link ended a session that was already open here. It names no account. */
export const REPLACED_NOTICE = "You were signed in to another account in this browser. That session was ended first, and its unsaved drafts were cleared."

/**
 * Handles the page an email link opens. PKCE: the address holds a one-time code, which is read once, taken out of the address bar and
 * history straight away, and exchanged once. A session already open here is ended BEFORE the exchange (never a silent account swap).
 * With purpose "recovery", a code-less visit counts only if this tab made a recovery session (the provider decides; an ordinary session does not).
 */
export function useEmailLink(account: AccountActions | undefined, pathname: string, purpose: "confirm" | "recovery"): LinkState {
  const [state, setState] = useState<LinkState>({ phase: "working" })
  const link = useRef<LinkParams | null>(null)
  const endedHere = useRef(false)
  const { status, signOut } = useSession()
  useEffect(() => {
    if (!account || status === "loading") return
    let current = true
    link.current ??= readLink(window.location.search, window.location.hash)
    const { code, failed, next } = link.current
    scrubAddress(pathname, next)
    const fail = (kind: ConstructorParameters<typeof AccountError>[0]) => current && setState({ phase: "failed", error: new AccountError(kind), next })
    const run = async () => {
      if (code) {
        if (status === "signed-in") {
          endedHere.current = true
          await signOut()
          clearAllDrafts()
          if (!current) return
        }
        try {
          const result = await exchangeOnce(code, () => account.completeLink(code, purpose))
          if (result.replaced) {
            endedHere.current = true
            clearAllDrafts()
          }
          if (current) setState({ phase: "ready", next, replaced: endedHere.current })
        } catch (e) {
          fail(e instanceof AccountError ? e.kind : "unavailable")
        }
        return
      }
      if (failed) return fail("link_expired")
      if (purpose === "recovery" && (await account.hasRecoverySession())) {
        if (current) setState({ phase: "ready", next, replaced: false })
        return
      }
      fail("session_missing")
    }
    void run()
    return () => { current = false }
  }, [account, pathname, purpose, status, signOut])
  return state
}

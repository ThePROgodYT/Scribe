"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { AccountError, MIN_PASSWORD_LENGTH, signInAfter } from "@/lib/auth/account"
import { AuthFrame, REPLACED_NOTICE, NewPasswordField, NotSetUp, buttonClass, linkClass, useAccountProvider, useEmailLink } from "@/components/scribe/sign-up-common"

/** The page the reset email opens: it needs the recovery session the link made, sets a new password, then asks the person to sign in again. */
export function ResetPasswordNew() {
  const { provider } = useAccountProvider()
  const router = useRouter()
  const state = useEmailLink(provider?.account, "/reset-password/new", "recovery")
  const [password, setPassword] = useState("")
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [problem, setProblem] = useState<AccountError | null>(null)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const alive = useRef(true)
  const passwordRef = useRef<HTMLInputElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])
  useEffect(() => {
    if (state.phase !== "working") titleRef.current?.focus()
  }, [state.phase])

  if (!provider?.account) return <AuthFrame label="Password" title="Choose a new password"><NotSetUp what="Password reset" /></AuthFrame>
  const account = provider.account

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (inFlight.current || state.phase !== "ready") return
    if (password.length < MIN_PASSWORD_LENGTH) {
      setFieldError(`Use at least ${MIN_PASSWORD_LENGTH} characters. You have ${password.length}.`)
      passwordRef.current?.focus()
      return
    }
    setFieldError(null)
    setProblem(null)
    inFlight.current = true
    setBusy(true)
    try {
      const { everywhere } = await account.updatePassword(password)
      await provider.signOut() // the recovery session ends; signing in again is a clear step with the new password
      if (alive.current) router.replace(signInAfter(everywhere ? "reset" : "reset-partial", state.next))
    } catch (e) {
      if (!alive.current) return
      const failure = e instanceof AccountError ? e : new AccountError("unavailable")
      if (failure.kind === "weak_password") {
        setFieldError(failure.message)
        passwordRef.current?.focus()
      } else setProblem(failure)
    } finally {
      inFlight.current = false
      if (alive.current) setBusy(false)
    }
  }

  if (state.phase === "working") return <AuthFrame label="Password" title="Checking your link"><p role="status" className="mt-4 text-sm text-muted-foreground">One moment…</p></AuthFrame>

  const dead = state.phase === "failed" ? state.error : problem?.kind === "session_missing" || problem?.kind === "link_expired" ? problem : null
  if (dead) {
    return (
      <AuthFrame label="Password" title="That link did not work" titleRef={titleRef}>
        <p role="alert" className="mt-3 text-sm leading-6">{dead.message}</p>
        <div className="mt-4 flex flex-col gap-1">
          <Link href="/reset-password" className={buttonClass}>Ask for a new link</Link>
          <Link href="/sign-in" className={`${linkClass} justify-center`}>Back to sign in</Link>
        </div>
      </AuthFrame>
    )
  }

  return (
    <AuthFrame label="Password" title="Choose a new password" titleRef={titleRef}>
      {state.phase === "ready" && state.replaced && <p role="status" className="mt-3 rounded-lg bg-muted/60 p-3 text-xs leading-5">{REPLACED_NOTICE}</p>}
      <form onSubmit={submit} noValidate aria-label="Choose a new password" className="mt-4 flex flex-col gap-3">
        <NewPasswordField ref={passwordRef} label="New password" value={password} onChange={setPassword} error={fieldError} />
        <div aria-live="polite">{problem && <p role="alert" className="text-xs text-destructive">{problem.message}</p>}</div>
        <button type="submit" disabled={busy} className={buttonClass}>{busy ? "Saving…" : "Save the new password"}</button>
      </form>
      <p className="mt-3 text-xs leading-5 text-muted-foreground">The sign-in this link made is short-lived. Saving the new password means every other device is signed out too. Then you sign in again with the new password.</p>
    </AuthFrame>
  )
}

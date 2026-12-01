"use client"

import { useEffect, useId, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { AccountError, MIN_PASSWORD_LENGTH, RESEND_WAIT_SECONDS, callbackUrl } from "@/lib/auth/account"
import { safeReturnPath } from "@/lib/auth/return-path"
import {
  AgeNotice, AuthFrame, EmailField, NewPasswordField, NotSetUp, buttonClass, linkClass, quietButtonClass, useAccountProvider, useCooldown, validEmail,
} from "@/components/scribe/sign-up-common"

export function SignUpForm() {
  const { provider, ready, signedIn } = useAccountProvider()
  const router = useRouter()
  const params = useSearchParams()
  const next = safeReturnPath(params.get("next"))
  const id = useId()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [problem, setProblem] = useState<AccountError | null>(null)
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({})
  const [resendMessage, setResendMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const inFlight = useRef(false)
  const alive = useRef(true)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const cooldown = useCooldown(RESEND_WAIT_SECONDS)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])
  useEffect(() => {
    if (sentTo) titleRef.current?.focus()
  }, [sentTo])

  const account = provider?.account
  const redirect = () => callbackUrl(window.location.origin, "/sign-up/confirm", next)
  const formErrorId = `${id}-form-error`

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (inFlight.current || !account) return
    const errors: { email?: string; password?: string } = {}
    if (!validEmail(email)) errors.email = "Enter a valid email address."
    if (password.length < MIN_PASSWORD_LENGTH) errors.password = `Use at least ${MIN_PASSWORD_LENGTH} characters. You have ${password.length}.`
    setFieldErrors(errors)
    setProblem(null)
    if (errors.email || errors.password) {
      ;(errors.email ? emailRef : passwordRef).current?.focus()
      return
    }
    inFlight.current = true
    setBusy(true)
    try {
      await account.signUp(email, password, redirect())
      if (!alive.current) return
      setSentTo(email.trim())
      setPassword("")
      cooldown.start()
    } catch (e) {
      if (!alive.current) return
      const failure = e instanceof AccountError ? e : new AccountError("unavailable")
      if (failure.kind === "email") {
        setFieldErrors({ email: failure.message })
        emailRef.current?.focus()
      } else if (failure.kind === "weak_password") {
        setFieldErrors({ password: failure.message })
        passwordRef.current?.focus()
      } else setProblem(failure)
    } finally {
      inFlight.current = false
      if (alive.current) setBusy(false)
    }
  }

  const resend = async () => {
    if (inFlight.current || !account || !sentTo || cooldown.left > 0) return
    inFlight.current = true
    setBusy(true)
    setResendMessage(null)
    try {
      await account.resendConfirmation(sentTo, redirect())
      if (!alive.current) return
      cooldown.start()
      setResendMessage({ ok: true, text: "If that address can be used, another message is on its way." })
    } catch (e) {
      if (!alive.current) return
      setResendMessage({ ok: false, text: (e instanceof AccountError ? e : new AccountError("unavailable")).message })
    } finally {
      inFlight.current = false
      if (alive.current) setBusy(false)
    }
  }

  if (!ready) return <AuthFrame label="Create an account" title="Create an account"><p role="status" className="mt-4 text-sm text-muted-foreground">Checking for an existing session…</p></AuthFrame>

  if (!account) return <AuthFrame label="Create an account" title="Create an account"><NotSetUp what="Creating an account" /></AuthFrame>

  if (signedIn) {
    return (
      <AuthFrame label="Create an account" title="You are already signed in">
        <p className="mt-4 text-sm leading-6 text-muted-foreground">To make a different account, sign out first.</p>
        <p className="mt-3"><button type="button" onClick={() => router.push(next)} className={buttonClass}>Continue to SCRIBE</button></p>
      </AuthFrame>
    )
  }

  if (sentTo) {
    return (
      <AuthFrame label="Almost done" title="Check your email" titleRef={titleRef}>
        <div className="mt-3 text-sm leading-6" role="status">
          <p>
            If <strong className="break-all font-medium">{sentTo}</strong> can be used for a new account, we have sent it a message with a link to confirm it. This can take a few minutes.
            Look in your spam folder too. Open the link, then sign in.
          </p>
          <p className="mt-2 text-muted-foreground">If you already have an account with this address, sign in instead, or reset your password. SCRIBE shows this same message either way.</p>
        </div>
        <div className="mt-4 flex flex-col gap-2">
          <button type="button" onClick={resend} disabled={busy || cooldown.left > 0} className={quietButtonClass}>
            {cooldown.left > 0 ? `Send again in ${cooldown.left} s` : "Send the message again"}
          </button>
          <div aria-live="polite" className="min-h-4">
            {resendMessage && <p role={resendMessage.ok ? undefined : "alert"} className={`text-xs ${resendMessage.ok ? "text-muted-foreground" : "text-destructive"}`}>{resendMessage.text}</p>}
          </div>
          <button type="button" onClick={() => { setSentTo(null); setResendMessage(null) }} className={quietButtonClass}>Use a different address</button>
          <Link href="/sign-in" className={`${linkClass} justify-center`}>Go to sign in</Link>
        </div>
      </AuthFrame>
    )
  }

  return (
    <AuthFrame label="Welcome" title="Create an account">
      <AgeNotice />
      <form onSubmit={submit} noValidate aria-label="Create an account" className="mt-4 flex flex-col gap-3">
        <EmailField ref={emailRef} value={email} onChange={setEmail} error={fieldErrors.email ?? null} />
        <NewPasswordField ref={passwordRef} value={password} onChange={setPassword} error={fieldErrors.password ?? null} />
        <div aria-live="polite">{problem && <p id={formErrorId} role="alert" className="text-xs text-destructive">{problem.message}</p>}</div>
        <button type="submit" disabled={busy} className={buttonClass}>{busy ? "Creating…" : "Create account"}</button>
      </form>
      <p className="mt-4 text-center text-xs text-muted-foreground">
        Already have an account? <Link href={next === "/app" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(next)}`} className={linkClass}>Sign in</Link>
      </p>
    </AuthFrame>
  )
}

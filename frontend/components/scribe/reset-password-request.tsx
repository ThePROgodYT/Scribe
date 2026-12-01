"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { AccountError, RESEND_WAIT_SECONDS, callbackUrl } from "@/lib/auth/account"
import { safeReturnPath } from "@/lib/auth/return-path"
import { AuthFrame, EmailField, NotSetUp, buttonClass, linkClass, quietButtonClass, useAccountProvider, useCooldown, validEmail } from "@/components/scribe/sign-up-common"

/** Ask for a password reset email. The answer is the same whether or not the address has an account. */
export function ResetPasswordRequest() {
  const { provider, ready } = useAccountProvider()
  const next = safeReturnPath(useSearchParams().get("next"))
  const [email, setEmail] = useState("")
  const [emailError, setEmailError] = useState<string | null>(null)
  const [problem, setProblem] = useState<AccountError | null>(null)
  const [busy, setBusy] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const inFlight = useRef(false)
  const alive = useRef(true)
  const emailRef = useRef<HTMLInputElement>(null)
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

  const send = async (address: string) => {
    if (inFlight.current || !account) return
    inFlight.current = true
    setBusy(true)
    setProblem(null)
    try {
      await account.requestPasswordReset(address, callbackUrl(window.location.origin, "/reset-password/new", next))
      if (!alive.current) return
      setSentTo(address.trim())
      cooldown.start()
    } catch (e) {
      if (alive.current) setProblem(e instanceof AccountError ? e : new AccountError("unavailable"))
    } finally {
      inFlight.current = false
      if (alive.current) setBusy(false)
    }
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!validEmail(email)) {
      setEmailError("Enter a valid email address.")
      emailRef.current?.focus()
      return
    }
    setEmailError(null)
    void send(email)
  }

  if (!ready) return <AuthFrame label="Password" title="Reset your password"><p role="status" className="mt-4 text-sm text-muted-foreground">Checking for an existing session…</p></AuthFrame>
  if (!account) return <AuthFrame label="Password" title="Reset your password"><NotSetUp what="Password reset" /></AuthFrame>

  if (sentTo) {
    return (
      <AuthFrame label="Almost done" title="Check your email" titleRef={titleRef}>
        <p role="status" className="mt-3 text-sm leading-6">
          If <strong className="break-all font-medium">{sentTo}</strong> has an account, we have sent it a message with a link to choose a new password. The link works once and expires after a short time. Look in your spam folder too.
        </p>
        <div className="mt-4 flex flex-col gap-2">
          <button type="button" onClick={() => void send(sentTo)} disabled={busy || cooldown.left > 0} className={quietButtonClass}>
            {cooldown.left > 0 ? `Send again in ${cooldown.left} s` : "Send the message again"}
          </button>
          <div aria-live="polite" className="min-h-4">{problem && <p role="alert" className="text-xs text-destructive">{problem.message}</p>}</div>
          <button type="button" onClick={() => { setSentTo(null); setProblem(null) }} className={quietButtonClass}>Use a different address</button>
          <Link href="/sign-in" className={`${linkClass} justify-center`}>Back to sign in</Link>
        </div>
      </AuthFrame>
    )
  }

  return (
    <AuthFrame label="Password" title="Reset your password">
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Enter the email address of your account. If it has one, we send a link to choose a new password.</p>
      <form onSubmit={submit} noValidate aria-label="Reset your password" className="mt-4 flex flex-col gap-3">
        <EmailField ref={emailRef} value={email} onChange={setEmail} error={emailError} />
        <div aria-live="polite">{problem && <p role="alert" className="text-xs text-destructive">{problem.message}</p>}</div>
        <button type="submit" disabled={busy} className={buttonClass}>{busy ? "Sending…" : "Send the link"}</button>
      </form>
      <p className="mt-4 text-center text-xs"><Link href="/sign-in" className={linkClass}>Back to sign in</Link></p>
    </AuthFrame>
  )
}

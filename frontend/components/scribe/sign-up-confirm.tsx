"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { signInAfter } from "@/lib/auth/account"
import { AuthFrame, REPLACED_NOTICE, NotSetUp, buttonClass, linkClass, useAccountProvider, useEmailLink } from "@/components/scribe/sign-up-common"

/** The page the confirmation email opens. It confirms the address, then asks the person to sign in (it does not sign them in). */
export function SignUpConfirm() {
  const { provider } = useAccountProvider()
  const state = useEmailLink(provider?.account, "/sign-up/confirm", "confirm")
  const [done, setDone] = useState(false)
  const ended = useRef(false)
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (state.phase !== "ready" || ended.current || !provider) return
    ended.current = true
    // The link also made a session. End it so that signing in is a clear step of its own.
    void provider.signOut().finally(() => setDone(true))
  }, [state, provider])
  useEffect(() => {
    if (done || state.phase === "failed") titleRef.current?.focus()
  }, [done, state.phase])

  if (!provider?.account) return <AuthFrame label="Confirm your email" title="Confirm your email"><NotSetUp what="Email confirmation" /></AuthFrame>

  if (state.phase === "failed") {
    return (
      <AuthFrame label="Confirm your email" title="That link did not work" titleRef={titleRef}>
        <p role="alert" className="mt-3 text-sm leading-6">{state.error.message}</p>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">If you already confirmed it, sign in. Otherwise create the account again to get a new message.</p>
        <div className="mt-3 flex flex-col gap-1">
          <Link href="/sign-up" className={buttonClass}>Create an account</Link>
          <Link href="/sign-in" className={`${linkClass} justify-center`}>Go to sign in</Link>
        </div>
      </AuthFrame>
    )
  }
  if (done && state.phase === "ready") {
    return (
      <AuthFrame label="Confirmed" title="Your email is confirmed" titleRef={titleRef}>
        <p role="status" className="mt-3 text-sm leading-6">Your account is ready. Sign in with your email and password.</p>
        {state.replaced && <p role="status" className="mt-3 rounded-lg bg-muted/60 p-3 text-xs leading-5">{REPLACED_NOTICE}</p>}
        <p className="mt-4"><Link href={signInAfter("confirmed", state.next)} className={buttonClass}>Sign in</Link></p>
      </AuthFrame>
    )
  }
  return <AuthFrame label="Confirm your email" title="Confirming your email"><p role="status" className="mt-4 text-sm text-muted-foreground">One moment…</p></AuthFrame>
}

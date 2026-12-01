"use client"

import { useEffect, useRef } from "react"
import Link from "next/link"
import { Brand } from "@/components/scribe/primitives"
import { KEPT_WORDS, SIGN_IN_WORDS, takeClosure } from "@/lib/account-closure"

/** The page after closing an account. It is outside the signed-in app, so signing out does not send the person anywhere else. */
export function AccountClosed() {
  const heading = useRef<HTMLHeadingElement>(null)
  const said = takeClosure()
  useEffect(() => { heading.current?.focus() }, [])
  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-[520px]">
        <div className="mb-6 flex justify-center"><Brand /></div>
        <section className="scribe-panel p-5 sm:p-6" aria-labelledby="closed-title">
          <h1 id="closed-title" ref={heading} tabIndex={-1} className="text-[22px] font-semibold tracking-[-.03em] outline-none">Your SCRIBE account is closed</h1>
          <p className="mt-3 text-sm leading-6">It was closed at once, and you are signed out. There was no waiting period, and it cannot be undone.</p>
          <h2 className="mt-4 text-sm font-semibold">What was deleted</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Your documents with their words, objects, versions and readings, your oral defence sessions and answers, your knowledge graph and the record of your consent to it, your settings, and your display name.</p>
          <h2 className="mt-4 text-sm font-semibold">What was kept</h2>
          <ul className="mt-1 list-disc pl-5 text-xs leading-5 text-muted-foreground">{(said?.kept.length ? said.kept : KEPT_WORDS).map((k) => <li key={k}>{k}</li>)}</ul>
          <h2 className="mt-4 text-sm font-semibold">What was not done</h2>
          <p data-sign-in className="mt-1 text-xs leading-5 text-muted-foreground">{said?.sign_in || SIGN_IN_WORDS} To have that deleted too, ask whoever runs this SCRIBE server. Backups and the database’s logs keep what they hold until they expire.</p>
          <p className="mt-5 text-xs"><Link href="/" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Back to the start</Link></p>
        </section>
      </div>
    </main>
  )
}

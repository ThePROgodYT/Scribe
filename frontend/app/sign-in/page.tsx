import { Suspense } from "react"
import type { Metadata } from "next"
import { SignInForm } from "@/components/scribe/sign-in-form"

export const metadata: Metadata = { title: "Sign in — SCRIBE" }

export default function SignInPage() {
  return <Suspense fallback={null}><SignInForm /></Suspense>
}

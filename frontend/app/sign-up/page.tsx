import { Suspense } from "react"
import type { Metadata } from "next"
import { SignUpForm } from "@/components/scribe/sign-up-form"

export const metadata: Metadata = { title: "Create an account — SCRIBE" }

export default function SignUpPage() {
  return <Suspense fallback={null}><SignUpForm /></Suspense>
}

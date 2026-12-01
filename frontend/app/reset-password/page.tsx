import { Suspense } from "react"
import type { Metadata } from "next"
import { ResetPasswordRequest } from "@/components/scribe/reset-password-request"

export const metadata: Metadata = { title: "Reset your password — SCRIBE" }

export default function ResetPasswordPage() {
  return <Suspense fallback={null}><ResetPasswordRequest /></Suspense>
}

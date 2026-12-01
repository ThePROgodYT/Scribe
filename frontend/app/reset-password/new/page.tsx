import type { Metadata } from "next"
import { ResetPasswordNew } from "@/components/scribe/reset-password-new"

export const metadata: Metadata = { title: "Choose a new password — SCRIBE", referrer: "no-referrer" }

export default function ResetPasswordNewPage() {
  return <ResetPasswordNew />
}

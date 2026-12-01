import type { Metadata } from "next"
import { SignUpConfirm } from "@/components/scribe/sign-up-confirm"

export const metadata: Metadata = { title: "Confirm your email — SCRIBE", referrer: "no-referrer" }

export default function SignUpConfirmPage() {
  return <SignUpConfirm />
}

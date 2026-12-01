import type { Metadata } from "next"
import { AccountClosed } from "@/components/scribe/account-closed"

export const metadata: Metadata = { title: "Account closed — SCRIBE" }

export default function AccountClosedPage() { return <AccountClosed /> }

import type { Metadata } from "next"
import { DemoInteractive } from "@/components/demo/demo-interactive"

export const metadata: Metadata = { title: "SCRIBE demo: Newton's second law", description: "An interactive demo of SCRIBE. No account, no network." }

export default function Page() {
  return <DemoInteractive />
}

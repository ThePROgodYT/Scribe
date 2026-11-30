import type { Metadata } from "next"
import { DemoPresentation } from "@/components/demo/demo-presentation"

export const metadata: Metadata = { title: "SCRIBE demo: presentation", description: "A 2 minute 30 second presentation of SCRIBE, driven by the real demo controls." }

export default function Page() {
  return <DemoPresentation />
}

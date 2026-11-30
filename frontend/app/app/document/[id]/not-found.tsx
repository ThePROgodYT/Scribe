import Link from "next/link"
import { AppShell } from "@/components/scribe/app-shell"

export default function DocumentNotFound() {
  return <AppShell><div className="mx-auto max-w-[560px] rounded-xl border border-border bg-card p-6 text-center"><h2 className="text-lg font-semibold">Document not found</h2><p className="mt-2 text-sm text-muted-foreground">There is no document with this address. It may have been removed, or the link may be wrong.</p><Link href="/app/documents" className="mt-4 inline-flex h-9 items-center rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf]">Go to your documents</Link></div></AppShell>
}

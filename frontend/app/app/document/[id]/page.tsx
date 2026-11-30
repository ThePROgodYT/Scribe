import { notFound } from "next/navigation"
import { AppShell } from "@/components/scribe/app-shell"
import { CreateWorkspace } from "@/components/scribe/create-workspace"
import { findDocument } from "@/lib/documents-lookup"

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const document = findDocument(id)
  if (!document) notFound()
  return <AppShell><div className="mx-auto mb-4 max-w-[1500px] rounded-xl border border-border bg-card px-4 py-3"><p className="text-[10px] text-muted-foreground">Document editor · local sample</p><h2 className="mt-1 text-sm font-semibold">{document.title}</h2></div><CreateWorkspace initialDocumentId={document.id} /></AppShell>
}

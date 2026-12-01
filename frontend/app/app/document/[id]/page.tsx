"use client"

import { use } from "react"
import { AppShell } from "@/components/scribe/app-shell"
import { DocumentPage } from "@/components/scribe/document-page"

/**
 * A client page: the document is fetched with the person's token in the browser, so the server cannot know whether it
 * exists and cannot answer HTTP 404 for an unknown id. The page shows "Document not found" itself (the same for an
 * id that is someone else's, misspelt or deleted), and `not-found.tsx` stays for the framework's own fallback.
 */
export default function DocumentRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  return <AppShell><DocumentPage key={id} id={id} /></AppShell>
}

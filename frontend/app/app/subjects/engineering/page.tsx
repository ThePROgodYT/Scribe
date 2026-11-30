import { AppShell } from "@/components/scribe/app-shell"
import { SubjectWorkspace } from "@/components/scribe/subject-workspaces"

export default function Page() {
  return <AppShell><SubjectWorkspace subject="engineering"/></AppShell>
}

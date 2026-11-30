import { RequireSession } from "@/components/scribe/require-session"

export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <RequireSession>{children}</RequireSession>
}

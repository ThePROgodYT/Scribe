import { render } from "@testing-library/react"
import { RequireSession } from "@/components/scribe/require-session"
import { SessionProvider } from "@/components/scribe/session-provider"
import { ThemeProvider } from "@/components/scribe/theme-provider"
import { parseConfig } from "@/lib/auth/config"
import { fakeProvider, futureSession } from "../helpers"
import { installStub } from "./stub-fetch"

/** Mounts a screen as a signed-in person against the documents stub. */
export function mountApp(ui: React.ReactNode, o: { userId?: string; token?: string; setup?: (stub: ReturnType<typeof installStub>["stub"], practice: ReturnType<typeof installStub>["practice"]) => void } = {}) {
  const env = installStub()
  o.setup?.(env.stub, env.practice)
  const session = { ...futureSession(), userId: o.userId ?? "u1" }
  const { provider } = fakeProvider({ session, token: o.token ?? env.token })
  const view = render(
    <ThemeProvider>
      <SessionProvider config={parseConfig({})} providers={[provider]}>
        <RequireSession>{ui}</RequireSession>
      </SessionProvider>
    </ThemeProvider>,
  )
  return { ...env, view, provider }
}

export const USER = "11111111-1111-4111-8111-000000000001"

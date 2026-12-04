import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { DemoBox } from "@/components/scribe/sign-in-form"
import { SessionProvider } from "@/components/scribe/session-provider"
import { parseConfig } from "@/lib/auth/config"
import { parseDemo } from "@/lib/auth/demo"
import { fakeProvider, resetNav } from "./helpers"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})

describe("the shared demo account", () => {
  beforeEach(() => resetNav("/sign-in"))

  it("is offered only when both an address and a password of at least 8 characters are set", () => {
    expect(parseDemo(undefined, undefined)).toBeNull()
    expect(parseDemo("demo@scribe-demo.dev", undefined)).toBeNull()
    expect(parseDemo("demo@scribe-demo.dev", "short")).toBeNull()
    expect(parseDemo("not an address", "long enough password")).toBeNull()
    expect(parseDemo(" demo@scribe-demo.dev ", "long enough password")).toEqual({ email: "demo@scribe-demo.dev", password: "long enough password" })
  })

  it("shows its address and password, says it is shared, and signs in with exactly them", async () => {
    const { provider, signIn } = fakeProvider({ id: "supabase" })
    const demo = { email: "demo@scribe-demo.dev", password: "Shared-Demo-2026" }
    render(<SessionProvider config={parseConfig({})} providers={[provider]}><DemoBox demo={demo} provider={provider} /></SessionProvider>)
    expect(screen.getByText(/do not put anything private/i)).toBeTruthy()
    expect(screen.getByText("demo@scribe-demo.dev")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Sign in to the demo account" }))
    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1))
    expect((signIn.mock.calls[0] as unknown[])[0]).toEqual({ email: "demo@scribe-demo.dev", password: "Shared-Demo-2026" })
  })
})

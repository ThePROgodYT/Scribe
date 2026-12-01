import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { CreateDocument } from "@/components/scribe/create-document"
import { resetNav } from "./helpers"
import { mountApp } from "./support/render-app"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

beforeEach(() => resetNav("/app/create"))
const create = async (title: string, words: string, subject = "physics") => {
  fireEvent.change(await screen.findByLabelText("Title"), { target: { value: title } })
  fireEvent.change(screen.getByLabelText("Subject"), { target: { value: subject } })
  fireEvent.change(screen.getByLabelText("Your words"), { target: { value: words } })
  fireEvent.click(screen.getByRole("button", { name: "Create document" }))
  await screen.findByText("Saved as your words.")
}
const compileCalls = (m: { seen: { method: string; path: string }[] }) => m.seen.filter((s) => s.method === "POST" && s.path.endsWith("/compile"))

describe("create: compile", () => {
  it("says exactly which languages work, before anything is typed", async () => {
    mountApp(<CreateDocument />)
    await screen.findByLabelText("Title")
    expect(document.body.textContent).toMatch(/reads English everywhere\. It also reads Tamil in mathematics and physics documents/)
    expect(document.body.textContent).toMatch(/Nothing is translated/)
  })

  it("offers Compile only after the words are saved, and compiles on a click with the document's version", async () => {
    const m = mountApp(<CreateDocument />)
    await create("Velocity", "A block slides.")
    expect(compileCalls(m).length).toBe(0)
    fireEvent.click(screen.getByRole("button", { name: "Compile" }))
    const result = await screen.findByText(/^Compiled in 12 ms: 1 object\./)
    expect(result).toBeTruthy()
    expect(compileCalls(m).length).toBe(1)
    expect(compileCalls(m)[0]).toMatchObject({ body: { base_version: 1 } })
    expect(screen.getByRole("button", { name: "Compile again" })).toBeTruthy()
    expect(screen.getByText("No open questions.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Open the document" })).toBeTruthy()
  })

  it("shows a busy state with a live region and no invented stages, and nothing happens by itself", async () => {
    const m = mountApp(<CreateDocument />, { setup: (s) => s.hooks.slow.push({ match: /POST \/api\/v1\/documents\/[^/]+\/compile/, ms: 60 }) })
    await create("Slow", "words")
    expect(compileCalls(m).length).toBe(0)
    fireEvent.click(screen.getByRole("button", { name: "Compile" }))
    const busy = await waitFor(() => { const el = document.querySelector("[data-working]"); if (!el) throw new Error("not busy yet"); return el })
    expect(busy.getAttribute("role")).toBe("status")
    expect(busy.textContent).toMatch(/can leave this page/i)
    expect((screen.getByRole("button", { name: "Compile" }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByRole("progressbar")).toBeNull()
    expect(document.body.textContent).not.toMatch(/parsing|understanding|stage|step \d of/i)
    await screen.findByText(/^Compiled in /)
    expect(document.querySelector("[data-working]")).toBeNull()
    expect(compileCalls(m).length).toBe(1)
  })

  it("says why the engine is down in plain words, keeps the words, and retries on request", async () => {
    const m = mountApp(<CreateDocument />, { setup: (s) => s.hooks.failNext.push({ match: /POST \/api\/v1\/documents\/[^/]+\/compile/, status: 503, body: { code: "compiler_unavailable", reason: "timeout" } }) })
    await create("Long", "very many words")
    fireEvent.click(screen.getByRole("button", { name: "Compile" }))
    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toMatch(/longer than the 10 seconds allowed/)
    expect(alert.textContent).toMatch(/kept exactly as given/)
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Long") // still on the saved document
    expect([...m.stub.docs.values()][0].words[0].text).toBe("very many words")
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }))
    await screen.findByText(/^Compiled in /)
    expect(compileCalls(m).length).toBe(2)
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("says each reason the engine can give in its own plain words", async () => {
    const reasons: Record<string, RegExp> = { no_node: /Node\.js is missing/, not_configured: /not set up on this server/, bundle: /not the one it expects/, crashed: /stopped unexpectedly/ }
    for (const [reason, words] of Object.entries(reasons)) {
      const m = mountApp(<CreateDocument />, { setup: (s) => s.hooks.failNext.push({ match: /POST \/api\/v1\/documents\/[^/]+\/compile/, status: 503, body: { code: "compiler_unavailable", reason } }) })
      await create("R", "w")
      fireEvent.click(screen.getByRole("button", { name: "Compile" }))
      expect((await screen.findByRole("alert")).textContent).toMatch(words)
      void m
      document.body.innerHTML = ""
    }
  })

  it("says up front that the compiler is off, with the reason, and still lets the person open the saved document", async () => {
    mountApp(<CreateDocument />, { setup: (s) => { s.compiler.available = false; s.compiler.reason = "no_node" } })
    await create("Off", "w")
    const note = await waitFor(() => { const el = document.querySelector("[data-compiler-unavailable]"); if (!el) throw new Error("no note"); return el })
    expect(note.textContent).toMatch(/not available on this server/)
    expect(note.textContent).toMatch(/Node\.js is missing/)
    expect((screen.getByRole("button", { name: "Compile" }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole("link", { name: "Open the document" })).toBeTruthy()
  })

  it("says there is no reader for a subject that has none, before and after compiling, and keeps the words as paragraphs", async () => {
    const m = mountApp(<CreateDocument />)
    await create("Cells", "The nucleus holds the DNA.", "biology")
    const before = await waitFor(() => { const el = document.querySelector("[data-no-reader]"); if (!el) throw new Error("not yet"); return el })
    expect(before.textContent).toMatch(/no reader for this subject yet/i)
    fireEvent.click(screen.getByRole("button", { name: "Compile" }))
    await screen.findByText(/^Compiled in /)
    expect(document.querySelector("[data-no-reader]")!.textContent).toMatch(/no reader for this subject yet/i)
    expect(document.querySelector("[data-no-reader]")!.textContent).toMatch(/word for word as paragraphs/)
    expect(screen.getByText(/0 read, 1 not read/)).toBeTruthy()
    void m
  })

  it("points to the questions it cannot answer for the person, and says the object keeps their words until then", async () => {
    const m = mountApp(<CreateDocument />)
    await create("Q", "open bracket x plus two close bracket squared divided by x minus one", "mathematics")
    const id = [...m.stub.docs.keys()][0]
    m.stub.compiler.plan(id, {
      objects: [{ key: "p", kind: "paragraph", payload: { text: "open bracket x plus two close bracket squared divided by x minus one" }, state: "needs-review" }],
      words: { 1: { state: "read", say: "Divided by the whole of x minus one, or divided by x and then minus one?" } },
      questions: [{ key: "p", text: "Divided by the whole of x minus one, or divided by x and then minus one?", why: "The readings give different numbers.", readings: [{ number: 1, label: "whole", latex: "\frac{(x+2)^2}{x-1}", speech: "x plus two squared over x minus one" }, { number: 2, label: "only x", latex: "\frac{(x+2)^2}{x}-1", speech: "x plus two squared over x, minus one" }] }],
    })
    fireEvent.click(screen.getByRole("button", { name: "Compile" }))
    const result = await screen.findByText(/1 question needs your answer/)
    expect(result.textContent).toMatch(/the object shows your own words/)
  })

  it("stops waiting when the person leaves, and the saved words stay", async () => {
    const m = mountApp(<CreateDocument />, { setup: (s) => s.hooks.slow.push({ match: /POST \/api\/v1\/documents\/[^/]+\/compile/, ms: 80 }) })
    await create("Leave", "stay")
    fireEvent.click(screen.getByRole("button", { name: "Compile" }))
    await waitFor(() => expect(document.querySelector("[data-working]")).toBeTruthy())
    m.view.unmount()
    await act(async () => { await new Promise((r) => setTimeout(r, 120)) })
    expect([...m.stub.docs.values()][0].words[0].text).toBe("stay")
  })
})

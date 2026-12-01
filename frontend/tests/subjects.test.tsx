import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, waitFor } from "@testing-library/react"
import { SubjectWorkspace } from "@/components/scribe/subject-workspaces"
import { SUBJECTS } from "@/lib/api/documents"
import { EXAMPLES, SUBJECT_INFO, TEMPLATES, languageOption, readsLanguage } from "@/lib/subjects"
import { resetNav } from "./helpers"
import { USER, mountApp } from "./support/render-app"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

beforeEach(() => resetNav("/app/subjects/physics"))

const READERS = ["mathematics", "physics", "computer-science", "music", "humanities"]
const NO_READER = ["chemistry", "biology", "engineering", "geography"]

describe("what SCRIBE says about each subject", () => {
  it("has a reader for exactly the five subjects the compiler reads, and none for the other four", () => {
    expect(SUBJECTS.filter((s) => SUBJECT_INFO[s].reader).sort()).toEqual([...READERS].sort())
    expect(SUBJECTS.filter((s) => !SUBJECT_INFO[s].reader).sort()).toEqual([...NO_READER].sort())
  })

  const goldenPath = resolve(process.cwd(), "../backend/compiler/golden.json")
  it.skipIf(!existsSync(goldenPath))("copies its example words and recorded answers word for word from the compiler's golden file", () => {
    const golden = JSON.parse(readFileSync(goldenPath, "utf8")) as { documents: { id: string; subject: string; steps: { kind: string; text: string; say: string }[] }[] }
    expect(Object.keys(EXAMPLES).sort()).toEqual([...READERS].sort())
    for (const [subject, ex] of Object.entries(EXAMPLES)) {
      const doc = golden.documents.find((d) => d.id === ex!.golden)
      expect(doc, ex!.golden).toBeTruthy()
      expect(doc!.subject).toBe(subject)
      expect(doc!.steps[0].kind).toBe("dictation")
      expect(ex!.words).toBe(doc!.steps[0].text)
      expect(ex!.recorded).toBe(doc!.steps[0].say)
    }
  })

  it("offers no example for a subject without a reader, and every template is for a subject with one", () => {
    for (const s of NO_READER) expect(EXAMPLES[s as keyof typeof EXAMPLES]).toBeUndefined()
    for (const t of TEMPLATES) expect(SUBJECT_INFO[t.subject].reader, t.id).toBe(true)
  })

  it("says in each language option whether it is read", () => {
    expect(readsLanguage("mathematics", "ta")).toBe(true)
    expect(readsLanguage("physics", "ta")).toBe(true)
    expect(readsLanguage("music", "ta")).toBe(false)
    expect(readsLanguage("chemistry", "en")).toBe(false)
    expect(languageOption("hi", "physics")).toBe("Hindi (kept as written, not read)")
    expect(languageOption("en", "chemistry")).toBe("English (kept as written, not read)")
    expect(languageOption("en", "physics")).toBe("English (read)")
  })
})

describe.each(SUBJECTS)("the %s page", (subject) => {
  const reader = READERS.includes(subject)

  it("says what SCRIBE reads and does not read, and labels the example as not computed", async () => {
    mountApp(<SubjectWorkspace subject={subject} />)
    await screen.findByRole("heading", { name: /in SCRIBE/ })
    expect(document.querySelector("[data-reads]")!.textContent).toBe(SUBJECT_INFO[subject].reads)
    expect(document.querySelector("[data-not-read]")!.textContent).toBe(SUBJECT_INFO[subject].notRead)
    expect(document.body.textContent).not.toMatch(/Last studied|sample content|illustrative|demonstration|Idealised|Not geographic data/i)
    if (reader) {
      expect(document.querySelector("[data-example-label]")!.textContent).toBe("Example, not computed")
      expect(document.querySelector("[data-example-words]")!.textContent).toBe(EXAMPLES[subject]!.words)
      expect(document.querySelector("[data-recorded]")!.textContent).toBe(EXAMPLES[subject]!.recorded)
      expect(screen.getByRole("link", { name: "Try this example" }).getAttribute("href")).toBe(`/app/create?subject=${subject}&example=1`)
      expect(document.body.textContent).toMatch(/Nothing is created until you press Create document/)
    } else {
      expect(document.querySelector("[data-example-label]")).toBeNull()
      expect(screen.queryByRole("link", { name: "Try this example" })).toBeNull()
      expect(document.querySelector("[data-no-example]")).toBeTruthy()
      expect(document.body.textContent).toMatch(/kept exactly as you write them|word for word/)
      expect(document.querySelector("[data-not-read]")!.textContent).toMatch(/nothing is read, made into anything else, or checked/)
    }
    expect(screen.getByRole("link", { name: /New document in this subject/ }).getAttribute("href")).toBe(`/app/create?subject=${subject}`)
    await waitFor(() => expect(document.querySelector("[data-none]")).toBeTruthy())
  })

  it("only reads: opening it creates, saves and compiles nothing", async () => {
    const m = mountApp(<SubjectWorkspace subject={subject} />)
    await waitFor(() => expect(document.querySelector("[data-none]")).toBeTruthy())
    await waitFor(() => expect(document.querySelector("[data-server-line]")!.textContent).not.toMatch(/Checking/))
    expect(m.seen.filter((s) => s.method !== "GET")).toEqual([])
  })
})

describe("the person's own documents on a subject page", () => {
  it("lists only that subject's live documents, asked of the API with the subject filter, and links to the library", async () => {
    const m = mountApp(<SubjectWorkspace subject="physics" />, {
      setup: (s) => {
        s.seed(USER, { title: "Incline one", subject: "physics" })
        s.seed(USER, { title: "Incline two", subject: "physics" })
        s.seed(USER, { title: "A maths one", subject: "mathematics" })
        s.seed(USER, { title: "Binned physics", subject: "physics", deleted: true })
      },
    })
    expect(await screen.findByText("Incline one")).toBeTruthy()
    expect(screen.getByText("Incline two")).toBeTruthy()
    expect(screen.queryByText("A maths one")).toBeNull()
    expect(screen.queryByText("Binned physics")).toBeNull()
    const list = m.seen.find((s) => s.path === "/api/v1/documents")!
    expect(list.search).toMatch(/subject=physics/)
    expect(list.search).toMatch(/bin=false/)
    expect(screen.getByRole("link", { name: "Open these in the library" }).getAttribute("href")).toBe("/app/documents?subject=physics")
    expect(screen.getByRole("link", { name: /Incline one/ }).getAttribute("href")).toMatch(/^\/app\/document\/[0-9a-f-]{36}$/)
  })

  it("says so when there are none, and when the list cannot be loaded offers to try again", async () => {
    mountApp(<SubjectWorkspace subject="music" />, { setup: (s) => s.hooks.failNext.push({ match: /GET \/api\/v1\/documents\?/, status: 503 }) })
    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toMatch(/could not be loaded/)
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByText(/You have no Music documents yet/)).toBeTruthy()
  })

  it("tells what this server can compile for the subject, from the compiler's own status", async () => {
    mountApp(<SubjectWorkspace subject="chemistry" />)
    await waitFor(() => expect(document.querySelector("[data-server-line]")!.textContent).toMatch(/no reader for Chemistry/))
  })
  it("tells when compiling is off on the server", async () => {
    mountApp(<SubjectWorkspace subject="physics" />, { setup: (s) => { s.compiler.available = false; s.compiler.reason = "no_node" } })
    await waitFor(() => expect(document.querySelector("[data-server-line]")!.textContent).toMatch(/Compiling is not available on this server/))
  })
})

import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { KnowledgeGraph, UNDER_18 } from "@/components/scribe/knowledge-graph"
import { saver } from "@/lib/files"
import { resetNav } from "./helpers"
import { USER, mountApp } from "./support/render-app"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))
// React Flow needs a real layout to draw; here the map is a list of buttons with the same labels, so that what the page gives it can be checked.
vi.mock("@xyflow/react", () => ({
  ReactFlow: ({ nodes, edges, onNodeClick }: { nodes: { id: string; data: { label: string }; ariaLabel?: string; style?: Record<string, unknown> }[]; edges: { id: string; label?: string; ariaLabel?: string }[]; onNodeClick: (e: unknown, n: unknown) => void }) => (
    <div data-testid="flow">
      <ul>{nodes.map((n) => <li key={n.id}><button aria-label={n.ariaLabel} data-border-style={String(n.style?.borderStyle)} data-radius={String(n.style?.borderRadius)} onClick={() => onNodeClick({}, n)}>{n.data.label}</button></li>)}</ul>
      <ul>{edges.map((e) => <li key={e.id} aria-label={e.ariaLabel}>{e.label}</li>)}</ul>
    </div>
  ),
  Background: () => null, Controls: () => null,
}))

let saved: { name: string; bytes: Uint8Array }[] = []
beforeEach(() => {
  resetNav("/app/knowledge")
  saved = []
  vi.spyOn(saver, "save").mockImplementation((bytes, name) => { saved.push({ name, bytes }) })
})

type Env = ReturnType<typeof mountApp>
type Setup = (e: { stub: Env["stub"]; practice: Env["practice"] }) => void
const open = (setup?: Setup) => mountApp(<KnowledgeGraph />, { setup: (stub, practice) => setup?.({ stub, practice }) })
const NOTICE_START = "The knowledge graph keeps the concepts and connections that you add"
/** A graph that is on, with two concepts, one connection and one piece of evidence of each kind. */
function populated({ stub, practice }: { stub: Env["stub"]; practice: Env["practice"] }) {
  const g = practice.graphOf(USER)
  g.granted = true; g.version = practice.notice.version; g.at = "2026-12-01T10:00:00.000Z"
  const d1 = stub.seed(USER, { title: "Slope", subject: "physics", words: "x", objects: [{ kind: "equation", payload: { latex: "F=ma", variables: [] } }] })
  const d2 = stub.seed(USER, { title: "Another document", subject: "physics", words: "y" })
  d1.objects[0].validation = { state: "consistent", verdict: "verified", checks: [] }
  const n = (label: string, id: string) => g.nodes.push({ id, label, subject: "physics", note: label === "Friction" ? "My own note." : "", version: 1, added: "2026-12-01T10:00:00.000Z", updated: "2026-12-01T10:00:00.000Z" })
  n("Friction", "00000000-0000-4000-8000-0000000000a1"); n("Net force", "00000000-0000-4000-8000-0000000000a2"); n("Gravity", "00000000-0000-4000-8000-0000000000a3")
  g.edges.push({ id: "00000000-0000-4000-8000-0000000000b1", from: g.nodes[0].id, to: g.nodes[1].id, kind: "prerequisite", note: "", document_id: null, object_id: null, added: "2026-12-01T10:00:00.000Z" })
  const ev = (id: string, node: string, kind: string, doc: string, extra: object = {}) => g.evidence.push({ id, node_id: node, kind, title: "T", words: "Some words of mine.", verdict: null, document_id: doc, object_id: null, session_id: null, answer_id: null, kept: "2026-12-01T10:00:00.000Z", ...extra })
  ev("00000000-0000-4000-8000-0000000000c1", g.nodes[0].id, "demonstrated", d1.id, { object_id: d1.objects[0].id, verdict: "Verified" })
  ev("00000000-0000-4000-8000-0000000000c2", g.nodes[0].id, "demonstrated", d2.id)
  ev("00000000-0000-4000-8000-0000000000c3", g.nodes[1].id, "explained", d1.id)
  return { d1, d2 }
}
const list = () => document.querySelector("[data-list-section]") as HTMLElement
const concept = (label: string) => Array.from(list().querySelectorAll<HTMLElement>("[data-concept]")).find((c) => c.querySelector("h4")!.textContent === label)!
const showDetails = (label: string) => fireEvent.click(within(concept(label)).getByRole("button", { name: new RegExp(`Show details of ${label}`) }))
const calls = (m: Env, method: string, re: RegExp) => m.seen.filter((s) => s.method === method && re.test(s.path))

describe("the knowledge graph is off until the person says yes", () => {
  it("shows the notice exactly as the API gives it, with its version, and no sample, and nothing is asked of the graph yet to turn on", async () => {
    const m = open()
    const notice = await waitFor(() => { const n = document.querySelector("[data-notice]"); expect(n).toBeTruthy(); return n as HTMLElement })
    expect(notice.textContent).toBe(m.practice.notice.text)
    expect(notice.textContent!.startsWith(NOTICE_START)).toBe(true)
    expect(document.querySelector("[data-consent]")!.textContent).toMatch(/The knowledge graph is off/)
    expect(document.querySelector("[data-consent]")!.textContent).toMatch(/notice \(version 2026-12-01\)/)
    expect(document.body.textContent).not.toMatch(/Sample|sample|Velocity|Projectile|local demonstration|Needs review|Worth revisiting|Concepts encountered/)
    expect(document.querySelector("[data-under-18]")!.textContent).toContain(UNDER_18)
    expect(document.body.textContent).toMatch(/Knowledge graph visibility” in Settings is only about showing it in your workspace\. It is not consent/)
  })

  it("has the plain notice about students under 18, always", async () => {
    open()
    await screen.findByText(/Students under 18 must not use the knowledge graph until the people who run SCRIBE have decided/)
    expect(UNDER_18).toMatch(/does not know anyone’s age/)
  })

  it("does not turn on without the person saying they read the notice, and then sends the version that was shown", async () => {
    const m = open()
    const on = await screen.findByRole("button", { name: "Turn the knowledge graph on" })
    expect((on as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole("checkbox", { name: /I have read this notice, version 2026-12-01/ }))
    fireEvent.click(on)
    await screen.findByRole("button", { name: /Turn the knowledge graph off/ })
    const post = calls(m, "POST", /\/consent$/)[0]
    expect(post.body).toEqual({ granted: true, notice_version: "2026-12-01" })
    expect(m.practice.graphOf(USER).granted).toBe(true)
    expect(document.querySelector("[data-consent]")!.textContent).toMatch(/The knowledge graph is on/)
  })

  it("is not turned on by the preference knowledge_graph_visible", async () => {
    const m = open()
    await screen.findByRole("button", { name: "Turn the knowledge graph on" })
    // the preferences of the stub say knowledge_graph_visible: true, and the graph is still off
    expect(document.querySelector("[data-consent]")!.textContent).toMatch(/The knowledge graph is off/)
    expect(calls(m, "POST", /consent/).length).toBe(0)
    expect(m.practice.graphOf(USER).granted).toBe(false)
  })

  it("shows a changed notice and decides nothing when the notice is stale", async () => {
    const m = open(({ practice }) => { practice.notice.version = "2027-01-01"; practice.notice.text = "New words of the notice." })
    await screen.findByRole("button", { name: "Turn the knowledge graph on" })
    // the page was shown the old notice: change what the service holds, as a newer notice would
    m.practice.notice.version = "2027-02-02"
    m.practice.notice.text = "Even newer words of the notice."
    fireEvent.click(screen.getByRole("checkbox", { name: /I have read this notice/ }))
    fireEvent.click(screen.getByRole("button", { name: "Turn the knowledge graph on" }))
    await waitFor(() => expect(document.querySelector("[data-notice]")!.textContent).toBe("Even newer words of the notice."))
    expect(document.body.textContent).toMatch(/The notice was changed\. Read the new notice, then decide again\. Nothing was decided\./)
    expect(m.practice.graphOf(USER).granted).toBe(false)
    expect((screen.getByRole("button", { name: "Turn the knowledge graph on" }) as HTMLButtonElement).disabled).toBe(true) // asks again
    expect((screen.getByRole("checkbox", { name: /I have read this notice, version 2027-02-02/ }) as HTMLInputElement).checked).toBe(false)
  })

  it("turns off at once, asks each time what to do with what is there, and can keep it or delete it", async () => {
    const m = open(populated)
    const off = await screen.findByRole("button", { name: /Turn the knowledge graph off/ })
    fireEvent.click(off)
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog.textContent).toMatch(/stops everything at once/)
    expect(dialog.textContent).toMatch(/3 concepts, 1 connection and 3 pieces of evidence/)
    fireEvent.click(within(dialog).getByRole("button", { name: "Turn it off" }))
    expect(within(dialog).getByRole("alert").textContent).toMatch(/Choose one/)
    expect(calls(m, "POST", /consent/).length).toBe(0)
    fireEvent.click(within(dialog).getByRole("radio", { name: /Keep it/ }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Turn it off" }))
    await screen.findByRole("button", { name: "Turn the knowledge graph on" })
    expect(calls(m, "POST", /consent/)[0].body).toEqual({ granted: false, delete: false })
    expect(m.practice.graphOf(USER).nodes.length).toBe(3) // kept
    expect(document.body.textContent).toMatch(/What was there is kept, and you can still view, export and delete it/)
    expect(screen.queryByRole("form", { name: /Add a concept/ })).toBeNull()
    expect(screen.queryByRole("button", { name: "Add the concept" })).toBeNull()
  })

  it("can turn off and delete what is there in the same step", async () => {
    const m = open(populated)
    fireEvent.click(await screen.findByRole("button", { name: /Turn the knowledge graph off/ }))
    const dialog = await screen.findByRole("alertdialog")
    fireEvent.click(within(dialog).getByRole("radio", { name: /Delete all of it now/ }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Turn it off" }))
    await screen.findByRole("button", { name: "Turn the knowledge graph on" })
    expect(calls(m, "POST", /consent/)[0].body).toEqual({ granted: false, delete: true })
    expect(m.practice.graphOf(USER).nodes.length).toBe(0)
    expect(document.body.textContent).toMatch(/Deleted: 3 concepts, 1 connection and 3 pieces of evidence/)
  })
})

describe("the map and the list are equals", () => {
  it("has a map and a complete list that hold the same concepts and connections, and says so", async () => {
    open(populated)
    await screen.findByRole("heading", { name: /List of concepts \(3\)/ })
    const mapButtons = within(screen.getByTestId("flow")).getAllByRole("button").map((b) => b.textContent)
    expect(mapButtons.length).toBe(3)
    const listed = Array.from(list().querySelectorAll("[data-concept] h4")).map((h) => h.textContent)
    expect(listed).toEqual(["Friction", "Net force", "Gravity"])
    for (const label of listed) expect(mapButtons.some((t) => t!.includes(label!))).toBe(true)
    expect(screen.getByText(/comes before/, { selector: "li[aria-label]" }).getAttribute("aria-label")).toBe("Friction comes before Net force")
    expect(document.querySelector("[data-map-section]")!.textContent).toMatch(/The list beside it has the same things and every action/)
    expect(screen.getByRole("link", { name: "Skip the map, go to the list" }).getAttribute("href")).toMatch(/^#.+-list$/)
  })

  it("shows each state in words, with a mark and a shape of its own, and never as a grade", async () => {
    open(populated)
    await screen.findByRole("heading", { name: /List of concepts/ })
    const lines = Array.from(list().querySelectorAll("[data-concept]")).map((c) => [c.getAttribute("data-state"), c.querySelector("[data-state-line]")!.textContent])
    expect(lines[0][0]).toBe("demonstrated") // two sources, one of them a Verified object
    expect(lines[0][1]).toMatch(/◇ Demonstrated · shown as a diamond/)
    expect(lines[1][0]).toBe("explained")
    expect(lines[1][1]).toMatch(/□ Explained · shown as a square/)
    expect(lines[2][0]).toBe("none")
    expect(lines[2][1]).toMatch(/◌ No evidence kept yet · dotted outline/)
    const buttons = within(screen.getByTestId("flow")).getAllByRole("button")
    expect(new Set(buttons.map((b) => `${b.getAttribute("data-border-style")}/${b.getAttribute("data-radius")}`)).size).toBe(3) // three shapes for three states
    const legend = document.querySelector("[data-states]")!.textContent!
    expect(legend).toMatch(/None of these states is mastery, a grade, or a prediction/i)
    expect(legend).toContain("You kept something of yours in which it occurs.")
    expect(legend).toMatch(/It does not mean you have mastered the concept/)
    expect(document.body.textContent).not.toMatch(/Needs review|Mastered|Strong|Weak|\d+\s?%|level \d/)
    expect(document.querySelector("[data-states]")!.outerHTML).not.toMatch(/\b(green|red)\b|#54a27b|#d4a352|#7eaa8b/)
  })

  it("opens a concept in the list when it is chosen on the map", async () => {
    open(populated)
    await screen.findByRole("heading", { name: /List of concepts/ })
    fireEvent.click(within(screen.getByTestId("flow")).getByRole("button", { name: /Concept Net force/ }))
    await waitFor(() => expect(concept("Net force").querySelector("[data-state-meaning]")).toBeTruthy())
    await waitFor(() => expect(document.activeElement).toBe(concept("Net force").querySelector("h4")))
  })

  it("is complete with the keyboard alone: every action is a button or a form in the list", async () => {
    open(populated)
    await screen.findByRole("heading", { name: /List of concepts/ })
    showDetails("Friction")
    const c = within(concept("Friction"))
    for (const name of ["Edit", "Connect to another concept", "Merge another into this", "Delete this concept"]) expect(c.getByRole("button", { name })).toBeTruthy()
    expect(c.getAllByRole("button", { name: /Delete this evidence/ }).length).toBe(2)
    expect(c.getByRole("button", { name: /Delete the connection: Friction comes before Net force/ })).toBeTruthy()
    for (const b of c.getAllByRole("button")) expect(b.className, b.textContent ?? "").toMatch(/min-h-11/)
  })
})

describe("evidence, with its sources and what it means", () => {
  it("shows the kind in words and shape, the words kept, the source as a link, and the meaning from the service", async () => {
    const { d1 } = { d1: null as unknown }
    void d1
    const m = open(populated)
    await screen.findByRole("heading", { name: /List of concepts/ })
    showDetails("Friction")
    const c = concept("Friction")
    expect(c.querySelector("[data-state-meaning]")!.textContent).toContain("You kept an object of yours that a check says is Verified, and something else from another document or session. It is not a grade, and not mastery.")
    expect(c.querySelector("[data-state-meaning]")!.textContent).toMatch(/does not mean you have mastered/)
    const ev = c.querySelectorAll("[data-evidence]")
    expect(ev.length).toBe(2)
    expect(ev[0].textContent).toMatch(/◇ Demonstrated: T · verdict Verified/)
    expect(ev[0].textContent).toContain("Some words of mine.")
    const link = within(ev[0] as HTMLElement).getByRole("link", { name: "Open Slope" })
    expect(link.getAttribute("href")).toMatch(/^\/app\/document\/[0-9a-f-]{36}$/)
    expect(c.textContent).toContain("My own note.")
    expect(m.seen.some((s) => s.method !== "GET" && /knowledge/.test(s.path))).toBe(false) // opening a concept changes nothing
  })
  it("says when the words of a piece of evidence were cut, and that the export has all of it", async () => {
    open((e) => { populated(e); e.practice.graphOf(USER).evidence[0].words = "w".repeat(400) })
    await screen.findByRole("heading", { name: /List of concepts/ })
    showDetails("Friction")
    expect(concept("Friction").textContent).toMatch(/… \(cut: the whole is in the export\)/)
  })
})

describe("adding and changing", () => {
  it("adds a concept with a key, shows it in the list and the map, and refuses a name that is there already in words", async () => {
    const m = open((e) => { e.practice.graphOf(USER).granted = true })
    fireEvent.change(await screen.findByLabelText(/Name \(1 to 120 characters\)/), { target: { value: "Torque" } })
    fireEvent.change(screen.getByLabelText("Subject (optional)"), { target: { value: "physics" } })
    fireEvent.click(screen.getByRole("button", { name: "Add the concept" }))
    await screen.findByRole("heading", { name: /List of concepts \(1\)/ })
    const post = calls(m, "POST", /\/nodes$/)[0]
    expect(post.body).toEqual({ label: "Torque", subject: "physics" })
    expect(post.headers["idempotency-key"]).toBeTruthy()
    expect(within(screen.getByTestId("flow")).getByRole("button", { name: /Concept Torque/ })).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Name \(1 to 120 characters\)/), { target: { value: "torque" } })
    fireEvent.click(screen.getByRole("button", { name: "Add the concept" }))
    expect(await screen.findByText("There is a concept with this name already. Nothing was saved.")).toBeTruthy()
  })

  it("needs a name, and says so in words", async () => {
    open((e) => { e.practice.graphOf(USER).granted = true })
    fireEvent.click(await screen.findByRole("button", { name: "Add the concept" }))
    expect(screen.getByRole("alert").textContent).toBe("A concept needs a name.")
  })

  it("edits only what changed, with the concept's version", async () => {
    const m = open(populated)
    await screen.findByRole("heading", { name: /List of concepts/ })
    showDetails("Net force")
    fireEvent.click(within(concept("Net force")).getByRole("button", { name: "Edit" }))
    const form = await screen.findByRole("form", { name: "Edit Net force" })
    fireEvent.change(within(form).getByLabelText("Your note (up to 2000 characters)"), { target: { value: "Sum along the slope." } })
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }))
    await waitFor(() => expect(screen.queryByRole("form", { name: "Edit Net force" })).toBeNull())
    expect(calls(m, "PATCH", /\/nodes\//)[0].body).toEqual({ base_version: 1, note: "Sum along the slope." })
    expect(concept("Net force").textContent).toContain("Sum along the slope.")
  })

  it("keeps what was typed and says it was changed elsewhere, when the version is old", async () => {
    const m = open(populated)
    await screen.findByRole("heading", { name: /List of concepts/ })
    showDetails("Net force")
    fireEvent.click(within(concept("Net force")).getByRole("button", { name: "Edit" }))
    const form = await screen.findByRole("form", { name: "Edit Net force" })
    m.practice.graphOf(USER).nodes[1].version = 5 // another tab changed it
    fireEvent.change(within(form).getByLabelText("Your note (up to 2000 characters)"), { target: { value: "Mine." } })
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }))
    expect(await within(form).findByText(/changed somewhere else, so nothing was saved/)).toBeTruthy()
    expect((within(form).getByLabelText("Your note (up to 2000 characters)") as HTMLTextAreaElement).value).toBe("Mine.")
  })

  it("adds a connection, and says in words when it is there already", async () => {
    const m = open(populated)
    await screen.findByRole("heading", { name: /List of concepts/ })
    showDetails("Gravity")
    fireEvent.click(within(concept("Gravity")).getByRole("button", { name: "Connect to another concept" }))
    const form = await screen.findByRole("form", { name: /Connect Gravity to another concept/ })
    fireEvent.click(within(form).getByRole("button", { name: "Add the connection" }))
    expect(within(form).getByRole("alert").textContent).toBe("Choose the other concept.")
    fireEvent.change(within(form).getByLabelText("The other concept"), { target: { value: "00000000-0000-4000-8000-0000000000a1" } })
    fireEvent.change(within(form).getByLabelText("How they are connected"), { target: { value: "same_as" } })
    fireEvent.click(within(form).getByRole("button", { name: "Add the connection" }))
    await waitFor(() => expect(concept("Gravity").textContent).toMatch(/Gravity is the same as Friction/))
    const post = calls(m, "POST", /\/edges$/)[0]
    expect(post.body).toEqual({ from_node: "00000000-0000-4000-8000-0000000000a3", to_node: "00000000-0000-4000-8000-0000000000a1", kind: "same_as" })
    expect(post.headers["idempotency-key"]).toBeTruthy()
    fireEvent.click(within(concept("Gravity")).getByRole("button", { name: "Connect to another concept" }))
    const again = await screen.findByRole("form", { name: /Connect Gravity to another concept/ })
    fireEvent.change(within(again).getByLabelText("The other concept"), { target: { value: "00000000-0000-4000-8000-0000000000a1" } })
    fireEvent.change(within(again).getByLabelText("How they are connected"), { target: { value: "same_as" } })
    fireEvent.click(within(again).getByRole("button", { name: "Add the connection" }))
    expect(await within(again).findByText("These two concepts are connected in this way already. Nothing was saved.")).toBeTruthy()
  })

  it("asks before merging, says the second name and note are lost, and moves the evidence", async () => {
    const m = open(populated)
    await screen.findByRole("heading", { name: /List of concepts/ })
    showDetails("Friction")
    fireEvent.click(within(concept("Friction")).getByRole("button", { name: "Merge another into this" }))
    const form = await screen.findByRole("form", { name: /Merge another concept into Friction/ })
    fireEvent.change(within(form).getByLabelText(/The concept to merge into/), { target: { value: "00000000-0000-4000-8000-0000000000a2" } })
    fireEvent.click(within(form).getByRole("button", { name: "Continue" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog.textContent).toMatch(/Merge “Net force” into “Friction”\?/)
    expect(dialog.textContent).toMatch(/The name “Net force” are not kept: they are gone|The name “Net force”.* are not kept: they are gone/)
    expect(dialog.textContent).toMatch(/1 piece of evidence/)
    expect(calls(m, "POST", /merge/).length).toBe(0)
    fireEvent.click(within(dialog).getByRole("button", { name: "Merge them" }))
    await waitFor(() => expect(list().querySelectorAll("[data-concept]").length).toBe(2))
    expect(calls(m, "POST", /merge/)[0].body).toEqual({ base_version: 1, other: "00000000-0000-4000-8000-0000000000a2", other_version: 1 })
    expect(concept("Friction").querySelectorAll("[data-evidence]").length).toBe(3) // what was kept under both is under the first now
    expect(m.practice.graphOf(USER).evidence.every((e) => e.node_id === "00000000-0000-4000-8000-0000000000a1")).toBe(true)
  })

  it("deletes a concept only after a question that says what goes with it, and can be cancelled", async () => {
    const m = open(populated)
    await screen.findByRole("heading", { name: /List of concepts/ })
    showDetails("Friction")
    fireEvent.click(within(concept("Friction")).getByRole("button", { name: "Delete this concept" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog.textContent).toMatch(/its 1 connection and the 2 pieces of evidence kept under it/)
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
    expect(calls(m, "DELETE", /nodes/).length).toBe(0)
    fireEvent.click(within(concept("Friction")).getByRole("button", { name: "Delete this concept" }))
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete the concept" }))
    await waitFor(() => expect(list().querySelectorAll("[data-concept]").length).toBe(2))
    expect(calls(m, "DELETE", /nodes\//)[0].search).toBe("?base_version=1")
    expect(m.practice.graphOf(USER).evidence.length).toBe(1)
  })

  it("deletes one piece of evidence, and one connection, each after a question", async () => {
    const m = open(populated)
    await screen.findByRole("heading", { name: /List of concepts/ })
    showDetails("Friction")
    fireEvent.click(within(concept("Friction")).getAllByRole("button", { name: /Delete this evidence/ })[0])
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete the evidence" }))
    await waitFor(() => expect(calls(m, "DELETE", /evidence/).length).toBe(1))
    await waitFor(() => expect(m.practice.graphOf(USER).evidence.length).toBe(2))
    fireEvent.click(await within(concept("Friction")).findByRole("button", { name: /Delete the connection/ }))
    expect((await screen.findByRole("alertdialog")).textContent).toMatch(/Both concepts stay/)
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete the connection" }))
    await waitFor(() => expect(m.practice.graphOf(USER).edges.length).toBe(0))
  })

  it("on a 429 says the wait in words, keeps the form, and does not send again by itself", async () => {
    const m = open((e) => { e.practice.graphOf(USER).granted = true })
    fireEvent.change(await screen.findByLabelText(/Name \(1 to 120 characters\)/), { target: { value: "Torque" } })
    m.practice.limitNext(/\/nodes/, "practice", 2)
    fireEvent.click(screen.getByRole("button", { name: "Add the concept" }))
    expect(await screen.findByText(/Too many knowledge graph requests in a short time\. Wait 2 seconds, then try again/)).toBeTruthy()
    expect((screen.getByLabelText(/Name \(1 to 120 characters\)/) as HTMLInputElement).value).toBe("Torque")
    await new Promise((r) => setTimeout(r, 2300))
    expect(calls(m, "POST", /\/nodes$/).length).toBe(1)
    fireEvent.click(screen.getByRole("button", { name: "Add the concept" }))
    await screen.findByRole("heading", { name: /List of concepts \(1\)/ })
    expect(calls(m, "POST", /\/nodes$/).length).toBe(2)
  })
})

describe("export, delete all, and what a sitting does", () => {
  it("exports the whole graph as a JSON file, saved under a safe name", async () => {
    open(populated)
    fireEvent.click(await screen.findByRole("button", { name: /Export as a JSON file/ }))
    await waitFor(() => expect(saved.length).toBe(1))
    expect(saved[0].name).toBe("scribe-knowledge-graph.json")
    const out = JSON.parse(new TextDecoder().decode(saved[0].bytes))
    expect(out.nodes.length).toBe(3)
    expect(document.body.textContent).toMatch(/Saved as scribe-knowledge-graph\.json\. It holds your whole graph, with the whole words of your evidence\. SCRIBE keeps no copy/)
  })

  it("deletes everything only after naming what is deleted, and leaves it on", async () => {
    const m = open(populated)
    fireEvent.click(await screen.findByRole("button", { name: /Delete everything in the graph/ }))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog.textContent).toMatch(/3 concepts, 1 connection and 3 pieces of evidence.*stays on.*cannot be undone/)
    expect(calls(m, "DELETE", /knowledge$/).length).toBe(0)
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete everything" }))
    await waitFor(() => expect(m.practice.graphOf(USER).nodes.length).toBe(0))
    expect(m.practice.graphOf(USER).granted).toBe(true)
    expect((await screen.findAllByText(/Everything in your knowledge graph was deleted/)).length).toBeGreaterThan(0)
  })

  it("while a sitting is open says that it is not shown, and still lets the person turn it off and export", async () => {
    open(({ practice }) => { practice.graphOf(USER).granted = true; practice.sitting = true })
    expect(await screen.findByText(/not available while an examination sitting is open/)).toBeTruthy()
    expect(screen.getByRole("button", { name: /Turn the knowledge graph off/ })).toBeTruthy()
  })

  it("says in words when consent is needed, if the graph was turned off in another tab", async () => {
    const m = open((e) => { e.practice.graphOf(USER).granted = true })
    fireEvent.change(await screen.findByLabelText(/Name \(1 to 120 characters\)/), { target: { value: "Torque" } })
    m.practice.graphOf(USER).granted = false
    fireEvent.click(screen.getByRole("button", { name: "Add the concept" }))
    expect(await screen.findByText(/The knowledge graph is off, so nothing was kept/)).toBeTruthy()
    await screen.findByRole("button", { name: "Turn the knowledge graph on" })
  })
})

describe("React StrictMode (the development server mounts everything twice)", () => {
  it("still loads and answers", async () => {
    const { StrictMode } = await import("react")
    mountApp(<StrictMode><KnowledgeGraph /></StrictMode>, { setup: (stub, practice) => { populated({ stub, practice }) } })
    expect(await screen.findByRole("heading", { name: /List of concepts \(3\)/ })).toBeTruthy()
    fireEvent.click(await screen.findByRole("button", { name: /Delete everything in the graph/ }))
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete everything" }))
    await waitFor(() => expect(screen.getByRole("heading", { name: /List of concepts \(0\)/ })).toBeTruthy())
  })
})

describe("keeping an object of a document as evidence (how a concept can become demonstrated)", () => {
  async function onDocument(setup: Setup) {
    const { DocumentPage } = await import("@/components/scribe/document-page")
    let id = ""
    let objectId = ""
    const env = mountApp(<Lazy get={() => id} />, {
      setup: (stub, practice) => {
        const d = stub.seed(USER, { title: "Slope", subject: "physics", words: "x", objects: [{ kind: "equation", payload: { latex: "F=ma", variables: [] } }] })
        d.objects[0].validation = { state: "consistent", verdict: "verified", checks: [] }
        id = d.id
        objectId = d.objects[0].id
        setup({ stub, practice })
      },
    })
    function Lazy({ get }: { get: () => string }) { return <DocumentPage id={get()} /> }
    return { ...env, id: () => id, objectId: () => objectId }
  }

  it("says the graph is off and keeps nothing", async () => {
    const m = await onDocument(() => undefined)
    fireEvent.click(await screen.findByRole("button", { name: /as evidence in your knowledge graph/ }))
    const dialog = await screen.findByRole("alertdialog")
    await waitFor(() => expect(dialog.textContent).toMatch(/Your knowledge graph is off, so nothing can be kept/))
    expect((within(dialog).getByRole("button", { name: "Keep this object" }) as HTMLButtonElement).disabled).toBe(true)
    expect(calls(m, "POST", /evidence/).length).toBe(0)
  })

  it("keeps exactly this object, and a Verified one is kept as demonstrated, by the service", async () => {
    const m = await onDocument(({ practice }) => { practice.graphOf(USER).granted = true })
    fireEvent.click(await screen.findByRole("button", { name: /as evidence in your knowledge graph/ }))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog.textContent).toMatch(/with its verdict \(Verified\)/)
    expect(dialog.textContent).toMatch(/demonstrated only when an object that is Verified is kept, together with something from another document or session/)
    const name = await within(dialog).findByLabelText("Name of the concept")
    fireEvent.change(name, { target: { value: "Newton's second law" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep this object" }))
    await waitFor(() => expect(calls(m, "POST", /evidence/).length).toBe(1))
    const post = calls(m, "POST", /evidence/)[0]
    expect(post.body).toEqual({ document_id: m.id(), object_id: m.objectId(), label: "Newton's second law", subject: "physics" })
    expect(post.headers["idempotency-key"]).toBeTruthy()
    expect(m.practice.graphOf(USER).evidence.map((e) => e.kind)).toEqual(["demonstrated"])
  })
})

describe("the graph is turned off in another tab while a form is open (found on the real service)", () => {
  it("an edit that meets consent_needed says so on the page, although the form is gone", async () => {
    const m = open(populated)
    await screen.findByRole("heading", { name: /List of concepts/ })
    showDetails("Net force")
    fireEvent.click(within(concept("Net force")).getByRole("button", { name: "Edit" }))
    const form = await screen.findByRole("form", { name: "Edit Net force" })
    m.practice.graphOf(USER).granted = false
    fireEvent.change(within(form).getByLabelText("Your note (up to 2000 characters)"), { target: { value: "after it was turned off" } })
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }))
    expect(await screen.findByText(/The knowledge graph is off, so nothing was kept/)).toBeTruthy()
    await screen.findByRole("button", { name: "Turn the knowledge graph on" })
  })
})

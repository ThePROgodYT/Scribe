import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { AccountClosed } from "@/components/scribe/account-closed"
import { SettingsWorkspace } from "@/components/scribe/settings-workspace"
import { forgetClosure, rememberClosure } from "@/lib/account-closure"
import { saver } from "@/lib/files"
import { nav, resetNav } from "./helpers"
import { USER, mountApp } from "./support/render-app"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

let saved: { name: string; bytes: Uint8Array }[] = []
beforeEach(() => {
  resetNav("/app/settings")
  forgetClosure()
  saved = []
  vi.spyOn(saver, "save").mockImplementation((bytes, name) => { saved.push({ name, bytes }) })
})

type Env = ReturnType<typeof mountApp>
const open = (setup?: (e: { stub: Env["stub"]; practice: Env["practice"] }) => void) => mountApp(<SettingsWorkspace />, { setup: (stub, practice) => setup?.({ stub, practice }) })
const dataCalls = (m: Env) => m.seen.filter((s) => s.method === "GET" && s.path === "/api/v1/me/data")
const closeCalls = (m: Env) => m.seen.filter((s) => s.method === "POST" && s.path === "/api/v1/me/close")
const downloadPanel = async () => { await screen.findByRole("heading", { name: "Your data" }); return document.querySelector("[data-download]") as HTMLElement }

describe("Your data: download", () => {
  it("says what is in the download and what is not, before it starts anything", async () => {
    const m = open()
    const panel = await downloadPanel()
    expect(panel.textContent).toMatch(/everything SCRIBE’s database holds about your account/)
    expect(panel.textContent).toMatch(/Not in it: your sign-in service’s own record of you.*and backups/)
    expect(panel.textContent).toMatch(/several parts of about 64 MB/)
    expect(dataCalls(m).length).toBe(0)
    expect(screen.getByRole("link", { name: "Your data" }).getAttribute("href")).toBe("#data")
  })

  it("downloads the first part with the token in a header, saves it under a name of its own, and says it was the last", async () => {
    const m = open((e) => { e.stub.seed(USER, { title: "One" }) })
    const panel = await downloadPanel()
    fireEvent.click(within(panel).getByRole("button", { name: "Download my data" }))
    await waitFor(() => expect(saved.length).toBe(1))
    expect(saved[0].name).toBe("scribe-my-data-part-1.zip")
    expect(Array.from(saved[0].bytes.slice(0, 2))).toEqual([0x50, 0x4b])
    const call = dataCalls(m)[0]
    expect(call.search).toBe("")
    expect(call.headers.authorization).toBe(`Bearer ${m.token}`)
    expect(call.path + call.search).not.toContain(m.token)
    await waitFor(() => expect(panel.querySelector("[data-download-status]")!.textContent).toMatch(/Part 1 was saved as scribe-my-data-part-1\.zip\. It was the last part: you have everything\./))
    expect(within(panel).queryByRole("button", { name: /Download/ })).toBeNull()
  })

  it("follows the parts: reads about.json of each, asks for the next from where it says, and stops at the last", async () => {
    const m = open((e) => { e.practice.docsPerPart = 1; for (const t of ["A", "B", "C"]) e.stub.seed(USER, { title: t }) })
    const panel = await downloadPanel()
    fireEvent.click(within(panel).getByRole("button", { name: "Download my data" }))
    await within(panel).findByRole("button", { name: "Download part 2" })
    expect(panel.querySelector("[data-download-status]")!.textContent).toMatch(/Part 1 was saved as scribe-my-data-part-1\.zip\. There is more: download the next part\./)
    fireEvent.click(within(panel).getByRole("button", { name: "Download part 2" }))
    await within(panel).findByRole("button", { name: "Download part 3" })
    fireEvent.click(within(panel).getByRole("button", { name: "Download part 3" }))
    await waitFor(() => expect(panel.querySelector("[data-download-status]")!.textContent).toMatch(/Part 3 was saved.*the last part/))
    expect(saved.map((s) => s.name)).toEqual(["scribe-my-data-part-1.zip", "scribe-my-data-part-2.zip", "scribe-my-data-part-3.zip"])
    const ids = [...m.stub.docs.values()].map((d) => d.id).sort()
    expect(dataCalls(m).map((c) => c.search)).toEqual(["", `?after=${ids[0]}`, `?after=${ids[1]}`])
    expect(panel.querySelectorAll("[data-part]").length).toBe(3)
  })

  it("on 429 keeps the parts already saved, says the wait in words, and asks again for the same part when told to", async () => {
    const m = open((e) => { e.practice.docsPerPart = 1; for (const t of ["A", "B"]) e.stub.seed(USER, { title: t }) })
    const panel = await downloadPanel()
    fireEvent.click(within(panel).getByRole("button", { name: "Download my data" }))
    await within(panel).findByRole("button", { name: "Download part 2" })
    m.practice.limitNext(/me\/data/, "data", 2)
    fireEvent.click(within(panel).getByRole("button", { name: "Download part 2" }))
    expect(await within(panel).findByText(/Too many downloads of your data in a short time\. Wait 2 seconds, then try again/)).toBeTruthy()
    expect(panel.textContent).toMatch(/Part 1 is saved\. Part 2|Parts 1 to 1 are saved\. Part 2 starts where part 1 ended/)
    expect(panel.querySelectorAll("[data-part]").length).toBe(1)
    const retry = within(panel).getByRole("button", { name: /Try part 2 again \(in 2 seconds\)/ }) as HTMLButtonElement
    expect(retry.disabled).toBe(true)
    await waitFor(() => expect((within(panel).getByRole("button", { name: "Try part 2 again" }) as HTMLButtonElement).disabled).toBe(false), { timeout: 4000 })
    expect(dataCalls(m).length).toBe(2) // nothing was asked while it waited
    fireEvent.click(within(panel).getByRole("button", { name: "Try part 2 again" }))
    await waitFor(() => expect(panel.querySelectorAll("[data-part]").length).toBe(2))
    const ids = [...m.stub.docs.values()].map((d) => d.id).sort()
    expect(dataCalls(m).at(-1)!.search).toBe(`?after=${ids[0]}`)
  })

  it("says so, and points to about.json, when it cannot read the end of a part; it never guesses", async () => {
    const m = open()
    const panel = await downloadPanel()
    m.stub.hooks.routes.unshift((r) => (r.path === "/api/v1/me/data" ? { status: 200, body: null, file: { data: Uint8Array.from([1, 2, 3, 4]), type: "application/zip" } } : null))
    fireEvent.click(within(panel).getByRole("button", { name: "Download my data" }))
    expect(await within(panel).findByText(/could not read the end of part 1 to tell whether there are more parts/)).toBeTruthy()
    expect(saved.length).toBe(1)
    expect(within(panel).queryByRole("button", { name: /Download part 2/ })).toBeNull()
  })
})

describe("Your data: closing the account", () => {
  const closePanel = async () => { await screen.findByRole("heading", { name: "Your data" }); return document.querySelector("[data-close]") as HTMLElement }

  it("says what is deleted, what is kept, what is not done, and that it is immediate and final", async () => {
    open()
    const panel = await closePanel()
    const t = panel.textContent!
    expect(t).toMatch(/Closing is immediate and final\. There is no waiting period and no way back\./)
    expect(t).toMatch(/Deleted at once.*documents with their words, objects, versions and readings.*oral defence sessions and answers.*knowledge graph.*settings.*display name/)
    expect(t).toMatch(/Kept.*The id of your account and the times it was made and closed, so that the account cannot be opened again by a token that is still valid/)
    expect(t).toMatch(/Not deleted by this.*sign-in service’s own record of you, with your email, is not deleted.*signing in again opens nothing here/)
    expect(t).toMatch(/Backups and the database’s logs keep what they hold until they expire/)
    expect(t).toMatch(/No password is asked again.*Anyone who is signed in/)
  })

  it("stays off until the data box is ticked and the exact words are typed, and asks nothing before", async () => {
    const m = open()
    const panel = await closePanel()
    const button = within(panel).getByRole("button", { name: "Close my account for good" }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    const words = within(panel).getByLabelText(/Type .erase my account. to confirm/)
    fireEvent.change(words, { target: { value: "erase my account" } })
    expect(button.disabled).toBe(true) // the box is not ticked
    fireEvent.click(within(panel).getByRole("checkbox", { name: /I have downloaded my data, or I do not want it/ }))
    expect(button.disabled).toBe(false)
    for (const wrong of ["Erase my account", "erase my account ", "erase my acount", ""]) { fireEvent.change(words, { target: { value: wrong } }); expect(button.disabled, wrong).toBe(true) }
    expect(closeCalls(m).length).toBe(0)
  })

  it("closes with the version of the account, then signs out and goes to the closed page", async () => {
    const m = open((e) => { e.stub.seed(USER, { title: "Mine" }) })
    const panel = await closePanel()
    fireEvent.click(within(panel).getByRole("checkbox", { name: /I have downloaded my data, or I do not want it/ }))
    fireEvent.change(within(panel).getByLabelText(/Type .erase my account. to confirm/), { target: { value: "erase my account" } })
    fireEvent.click(within(panel).getByRole("button", { name: "Close my account for good" }))
    await waitFor(() => expect(closeCalls(m).length).toBe(1))
    expect(closeCalls(m)[0].body).toEqual({ base_version: 1, confirm: "erase my account", data_exported: true })
    await waitFor(() => expect(m.provider.signOut).toBeDefined())
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/account-closed"))
    expect(nav.replace).not.toHaveBeenCalledWith("/sign-in")
    expect(m.stub.docs.size).toBe(0)
    expect(m.practice.closed.has(USER)).toBe(true)
  })

  it("says when this server cannot close accounts, and the account stays open", async () => {
    const m = open(({ practice }) => { practice.eraserOff = true })
    const panel = await closePanel()
    fireEvent.click(within(panel).getByRole("checkbox", { name: /I have downloaded my data, or I do not want it/ }))
    fireEvent.change(within(panel).getByLabelText(/Type .erase my account. to confirm/), { target: { value: "erase my account" } })
    fireEvent.click(within(panel).getByRole("button", { name: "Close my account for good" }))
    expect(await within(panel).findByText(/Accounts cannot be closed on this server\. Nothing was deleted\./)).toBeTruthy()
    expect(panel.textContent).toMatch(/Your account was not closed\./)
    expect(nav.replace).not.toHaveBeenCalledWith("/account-closed")
    expect(m.practice.closed.size).toBe(0)
  })

  it("on a changed account reads it again and asks to check, and keeps the typed words", async () => {
    const m = open()
    const panel = await closePanel()
    m.stub.hooks.failNext.push({ match: /me\/close/, status: 409, body: { code: "stale_base", head_version: 2 } })
    fireEvent.click(within(panel).getByRole("checkbox", { name: /I have downloaded my data, or I do not want it/ }))
    fireEvent.change(within(panel).getByLabelText(/Type .erase my account. to confirm/), { target: { value: "erase my account" } })
    const before = m.seen.filter((s) => s.path === "/api/v1/me").length
    fireEvent.click(within(panel).getByRole("button", { name: "Close my account for good" }))
    expect(await within(panel).findByText(/Your account details were read again\. Check them, then close the account again\./)).toBeTruthy()
    await waitFor(() => expect(m.seen.filter((s) => s.path === "/api/v1/me").length).toBeGreaterThan(before))
    expect((within(panel).getByLabelText(/Type .erase my account. to confirm/) as HTMLInputElement).value).toBe("erase my account")
  })

  it("on 429 says the wait and does not ask again by itself", async () => {
    const m = open()
    const panel = await closePanel()
    m.practice.limitNext(/me\/close/, "close", 3)
    fireEvent.click(within(panel).getByRole("checkbox", { name: /I have downloaded my data, or I do not want it/ }))
    fireEvent.change(within(panel).getByLabelText(/Type .erase my account. to confirm/), { target: { value: "erase my account" } })
    fireEvent.click(within(panel).getByRole("button", { name: "Close my account for good" }))
    expect(await within(panel).findByText(/Too many attempts to close the account in a short time\. Wait 3 seconds/)).toBeTruthy()
    await new Promise((r) => setTimeout(r, 400))
    expect(closeCalls(m).length).toBe(1)
    expect(nav.replace).not.toHaveBeenCalledWith("/account-closed")
  })
})

describe("the page after closing", () => {
  it("says it is closed, what was deleted, kept and not done, in the service's own words when it has them", () => {
    rememberClosure({ closed: true, kept: ["Kept: an id."], sign_in: "Your sign-in itself was not deleted by this." })
    render(<AccountClosed />)
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your SCRIBE account is closed")
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }))
    expect(document.body.textContent).toMatch(/closed at once.*no waiting period.*cannot be undone/)
    expect(document.body.textContent).toContain("Kept: an id.")
    expect(document.querySelector("[data-sign-in]")!.textContent).toMatch(/^Your sign-in itself was not deleted by this\. To have that deleted too, ask whoever runs this SCRIBE server\. Backups/)
  })
  it("says the same from the contract when opened another way, and takes nothing from storage", () => {
    render(<AccountClosed />)
    expect(document.body.textContent).toMatch(/The id of your account and the times it was made and closed/)
    expect(document.body.textContent).toMatch(/Signing in again opens nothing here/)
    expect(screen.getByRole("link", { name: "Back to the start" }).getAttribute("href")).toBe("/")
  })
})

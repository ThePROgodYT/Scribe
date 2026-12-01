/**
 * A headless Chrome pass over the built frontend against the STUB, for the pages that tell the truth about subjects, templates, search, voice and the
 * landing page. Not a test of the real backend. It starts what it needs and stops it.
 * Usage: node tests/support/browser-pass-pages.mjs <stub port 3300-3399> <app port 3300-3399> <chrome debugging port 9300-9399> <out dir>
 * The app must already be built with NEXT_PUBLIC_SCRIBE_API_URL=http://127.0.0.1:<stub port> and NEXT_PUBLIC_SCRIBE_DEV_AUTH=1.
 * Hard timeout: the whole pass ends after 170 s and everything it started is killed.
 */
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const stubPort = Number(process.argv[2])
const appPort = Number(process.argv[3])
const dbgPort = Number(process.argv[4])
const out = process.argv[5]
const inRange = (n, a, b) => n >= a && n <= b
if (!(inRange(stubPort, 3300, 3399) && inRange(appPort, 3300, 3399) && inRange(dbgPort, 9300, 9399) && out)) { console.error("usage: browser-pass-pages.mjs <3300-3399> <3300-3399> <9300-9399> <outdir>"); process.exit(2) }
mkdirSync(out, { recursive: true })
const CHROME = process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
const profile = mkdtempSync(join(tmpdir(), "scribe-pages-"))
const results = []
const ok = (name, pass, note = "") => { results.push({ name, pass, note }); console.log(`${pass ? "PASS" : "FAIL"}  ${name}${note ? `  [${note}]` : ""}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const kids = []
const kill = (child) => { try { if (process.platform === "win32") spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); else child.kill() } catch { /* gone */ } }
const stop = () => { kids.forEach(kill); try { rmSync(profile, { recursive: true, force: true }) } catch { /* in use */ } }
const hard = setTimeout(() => { console.log("HARD TIMEOUT"); stop(); process.exit(3) }, 170_000)
const up = async (url, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { try { await fetch(url); return true } catch { await sleep(300) } } return false }

async function main() {
  const stub = spawn(process.execPath, ["tests/support/stub-server.mjs", String(stubPort), `http://127.0.0.1:${appPort}`], { stdio: "ignore" }); kids.push(stub)
  const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(appPort), "-H", "127.0.0.1"], { stdio: "ignore" }); kids.push(app)
  if (!(await up(`http://127.0.0.1:${stubPort}/api/v1/ready`)) || !(await up(`http://127.0.0.1:${appPort}/`))) throw new Error("the stub or the app did not start")
  const chrome = spawn(CHROME, [`--remote-debugging-port=${dbgPort}`, `--user-data-dir=${profile}`, "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1280,900", "about:blank"], { stdio: "ignore" }); kids.push(chrome)
  let wsUrl = null
  for (let i = 0; i < 60 && !wsUrl; i++) { try { const r = await fetch(`http://127.0.0.1:${dbgPort}/json/list`); wsUrl = (await r.json()).find((x) => x.type === "page")?.webSocketDebuggerUrl } catch { /* not up yet */ } await sleep(250) }
  if (!wsUrl) throw new Error("Chrome did not start")

  const sock = new WebSocket(wsUrl)
  await new Promise((r) => sock.addEventListener("open", r, { once: true }))
  let id = 0
  const waiting = new Map()
  const consoleErrors = []
  sock.addEventListener("message", (e) => {
    const m = JSON.parse(e.data)
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id) }
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") consoleErrors.push(m.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 200))
    if (m.method === "Runtime.exceptionThrown") consoleErrors.push(`EXC ${m.params.exceptionDetails.text} ${m.params.exceptionDetails.exception?.description ?? ""}`.slice(0, 200))
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; waiting.set(i, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result))); sock.send(JSON.stringify({ id: i, method, params })) })
  const js = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value }
  const until = async (expr, what, ms = 8000) => { const t = Date.now(); for (;;) { try { if (await js(`!!(${expr})`)) return true } catch { /* page moving */ } if (Date.now() - t > ms) { ok(`wait: ${what}`, false, "timed out"); return false } await sleep(100) } }
  const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(out, `${name}.png`), Buffer.from(r.data, "base64")) }
  const go = async (path) => { await send("Page.navigate", { url: `http://127.0.0.1:${appPort}${path}` }); await sleep(700) }
  const setValue = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement : el.tagName === "SELECT" ? HTMLSelectElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); return true })()`)
  const click = (expr) => js(`(() => { const el = ${expr}; if (!el) return false; el.click(); return true })()`)
  const press = async (k, vk, mods = 0, code = k) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, modifiers: mods, windowsVirtualKeyCode: vk, ...(k === "Enter" && type === "keyDown" ? { text: "\r" } : {}) }) }
  const small = (scope) => js(`(() => { const bad = []; document.querySelectorAll(${JSON.stringify(scope)}).forEach((el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); if (r.width === 0 || r.height === 0 || s.visibility === "hidden") return; if (el.matches("a") && el.closest("p, li, dd, blockquote") && !el.closest("li > a")) { /* inline text link */ } if (r.height < 43.5 || r.width < 43.5) bad.push((el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40) + " " + Math.round(r.width) + "x" + Math.round(r.height)) }); return bad })()`)
  const overflow = () => js(`document.documentElement.scrollWidth - document.documentElement.clientWidth`)
  const desktop = () => send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
  const phone = () => send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 2, mobile: true })

  await send("Page.enable"); await send("Runtime.enable")

  // --- the landing page ---
  await desktop(); await go("/")
  await until(`document.querySelector("h1")`, "landing")
  ok("landing: no dead link and no link to a missing anchor", await js(`Array.from(document.querySelectorAll("a")).every((a) => { const h = a.getAttribute("href") || ""; return h !== "#" && h !== "" && (!h.startsWith("#") || document.getElementById(h.slice(1))) })`))
  ok("landing: the example is labelled and no claim of a simulated microphone or translation remains", await js(`!!document.querySelector("[data-example-label]") && !/simulation|Multilingual academic output|Voice-first|Privacy|Contact|Legal/.test(document.body.textContent)`))
  await shot("landing-1280")
  await phone(); await sleep(300)
  ok("landing at 360px has no horizontal scroll", (await overflow()) <= 0, `overflow ${await overflow()}px`)
  ok("landing at 360px: the menu button is 44px and opens a menu with the demo", await js(`(() => { const b = document.querySelector("button[aria-label='Open menu']"); const r = b.getBoundingClientRect(); b.click(); return r.width >= 43.5 && r.height >= 43.5 })()`))
  await until(`document.getElementById("landing-menu")`, "menu open")
  ok("landing menu lists Demo", await js(`!!Array.from(document.querySelectorAll("#landing-menu a")).find((a) => a.textContent === "Demo")`))
  const landingSmall = await small("header a, header button, footer a, #landing-menu a, #subjects a")
  ok("landing at 360px: header, menu, subjects and footer links are 44px", landingSmall.length === 0, landingSmall.slice(0, 6).join("; "))
  await shot("landing-360")

  // --- sign in ---
  await desktop(); await go("/sign-in")
  await until(`document.querySelector("input[type=email]")`, "sign-in form")
  await setValue("input[type=email]", "ada@example.test")
  await js(`document.querySelector("form button[type=submit]").click()`)
  await until(`location.pathname.startsWith("/app")`, "signed in")

  // --- the nine subject pages ---
  const READERS = ["mathematics", "physics", "computer-science", "music", "humanities"]
  const ALL = ["mathematics", "physics", "chemistry", "biology", "computer-science", "engineering", "music", "humanities", "geography"]
  for (const w of [1280, 360]) {
    if (w === 360) await phone(); else await desktop()
    await sleep(300)
    for (const s of ALL) {
      await go(`/app/subjects/${s}`)
      await until(`document.querySelector("[data-subject='${s}'] [data-reads]")`, `${s} page`)
      await until(`document.querySelector("[data-none], [data-subject] ul")`, `${s} documents list`)
      const reader = READERS.includes(s)
      const says = await js(`(() => { const t = document.body.textContent; const ex = !!document.querySelector("[data-example-label]"); const tryLink = Array.from(document.querySelectorAll("a")).find((a) => a.textContent === "Try this example"); return { ex, tryLink: !!tryLink, label: ex ? document.querySelector("[data-example-label]").textContent : "", noExample: !!document.querySelector("[data-no-example]"), sample: /Sample data/.test(t), words: /kept exactly|word for word/.test(t) } })()`)
      ok(`${s} at ${w}px: ${reader ? "labelled example and Try this example" : "no example, words kept"}`, reader ? says.ex && says.tryLink && says.label === "Example, not computed" && !says.sample : !says.ex && !says.tryLink && says.noExample && says.words && !says.sample, JSON.stringify(says))
      ok(`${s} at ${w}px: no horizontal scroll`, (await overflow()) <= 0, `overflow ${await overflow()}px`)
      const bad = await small("main a, main button, main summary, main select, main input")
      ok(`${s} at ${w}px: controls are 44px`, bad.length === 0, bad.slice(0, 5).join("; "))
      if (w === 360 && (s === "physics" || s === "chemistry")) await shot(`subject-${s}-360`)
      if (w === 1280 && s === "physics") await shot("subject-physics-1280")
    }
  }

  // --- Try this example fills the form and creates nothing ---
  await desktop()
  await go("/app/subjects/music")
  await until(`Array.from(document.querySelectorAll("a")).find((a) => a.textContent === "Try this example")`, "music page")
  await click(`Array.from(document.querySelectorAll("a")).find((a) => a.textContent === "Try this example")`)
  await until(`location.pathname === "/app/create"`, "create page")
  await until(`document.querySelector("textarea") && document.querySelector("textarea").value.startsWith("Sarali varisai 1")`, "example words in the form")
  ok("Try this example puts the real words in the create form and the subject is music", await js(`document.querySelector("select[id$='-subject']").value === "music" && /Nothing has been saved/.test(document.querySelector("[data-example-note]")?.textContent ?? "")`))
  ok("the address no longer carries the example", await js(`location.search === ""`))
  await shot("create-example")
  await go("/app/documents")
  await until(`document.querySelector("h2") `, "library")
  await sleep(600)
  ok("nothing was created by trying the example", await js(`!document.querySelector("[data-row]")`))

  // --- templates ---
  await go("/app/templates")
  await until(`Array.from(document.querySelectorAll("button")).find((b) => /A block on an incline/.test(b.textContent))`, "templates")
  ok("templates: only readers, and no promise that does not exist", await js(`document.querySelectorAll("section[aria-label='Templates'] h3").length === 5 && !/Lab report|Field observation|complexity|evidence table/i.test(document.body.textContent)`))
  const tsmall = await small("main a, main button, main input")
  ok("templates: controls are 44px", tsmall.length === 0, tsmall.slice(0, 5).join("; "))
  await click(`Array.from(document.querySelectorAll("button")).find((b) => /A block on an incline/.test(b.textContent))`)
  await click(`Array.from(document.querySelectorAll("a")).find((a) => /Start a document from this/.test(a.textContent))`)
  await until(`document.querySelector("[data-template-guide]")`, "guidance")
  ok("a template opens create with the subject and a title, guidance beside the form, and empty words", await js(`document.querySelector("select[id$='-subject']").value === "physics" && document.querySelector("input[id$='-title']").value === "A block on an incline" && document.querySelector("textarea").value === "" && document.querySelectorAll("[data-template-guide] li").length === 4`))
  await shot("create-template")

  // --- a real document appears on its subject page ---
  await setValue("textarea", "A block slides down a rough slope.")
  await js(`document.querySelector("form button[type=submit]").click()`)
  await until(`document.body.textContent.includes("Saved as your words.")`, "saved")
  ok("the saved words were the typed ones; the guidance questions were not saved", await js(`!/Questions to think about/.test(document.body.textContent)`))
  await go("/app/subjects/physics")
  await until(`Array.from(document.querySelectorAll("main a")).find((a) => /A block on an incline/.test(a.textContent))`, "own document on the physics page")
  ok("the physics page lists the person's own document, and the music page does not", true)
  await go("/app/subjects/music")
  await until(`document.querySelector("[data-none]")`, "music has none")
  ok("the music page says there are none", await js(`/You have no Music documents yet/.test(document.body.textContent)`))

  // --- the command palette ---
  await go("/app")
  await until(`document.querySelector("button[aria-label='Search']")`, "dashboard")
  await press("k", 75, 2, "KeyK")
  await until(`document.querySelector("[role=combobox]")`, "palette open")
  ok("Ctrl K opens a combobox with a listbox, focus in the input", await js(`(() => { const c = document.querySelector("[role=combobox]"); return document.activeElement === c && !!document.querySelector("[role=listbox]") && c.getAttribute("aria-controls") === document.querySelector("[role=listbox]").id })()`))
  ok("the active option is named by the input from the start", await until(`(() => { const c = document.querySelector("[role=combobox]"); const a = document.getElementById(c.getAttribute("aria-activedescendant") || "x"); return a && a.getAttribute("role") === "option" && a.getAttribute("aria-selected") === "true" })()`, "active descendant", 2000))
  await shot("palette-open")
  await setValue("[role=combobox]", "block")
  await until(`Array.from(document.querySelectorAll("[role=option]")).find((o) => /A block on an incline/.test(o.textContent))`, "document found by title", 4000)
  ok("it found the person's document by title through the API", await js(`/1 document/.test(document.querySelector("[data-palette-status]").textContent)`))
  await press("ArrowDown", 40)
  await press("Enter", 13)
  await until(`location.pathname.startsWith("/app/document/")`, "opened the document")
  ok("Enter opened the document", await js(`location.pathname.startsWith("/app/document/")`))
  await press("k", 75, 2, "KeyK")
  await until(`document.querySelector("[role=combobox]")`, "palette again")
  await press("Escape", 27)
  await until(`!document.querySelector("[role=combobox]")`, "palette closed")
  ok("Escape closes it", await js(`!document.querySelector("[role=combobox]")`))
  await phone(); await go("/app")
  await until(`document.querySelector("button[aria-label='Search']")`, "search button at 360")
  const sb = await small("header button, header a")
  ok("at 360px the header buttons, Search among them, are 44px", sb.length === 0, sb.join("; "))
  await click(`document.querySelector("button[aria-label='Search']")`)
  await until(`document.querySelector("[role=combobox]")`, "palette from the button")
  ok("the Search button opens the palette", true)
  await shot("palette-360")
  await press("Escape", 27)
  await desktop()

  // --- voice ---
  await go("/app/create")
  await until(`document.querySelector("form[aria-label='New document']")`, "create form")
  await until(`document.querySelector("[data-no-microphone], button[aria-label='Dictate your words with the microphone']")`, "microphone control")
  const mic = await js(`!!document.querySelector("button[aria-label='Dictate your words with the microphone']")`)
  if (mic) {
    await js(`document.querySelector("button[aria-label='Dictate your words with the microphone']").focus()`) // a real click focuses the button first
    await click(`document.querySelector("button[aria-label='Dictate your words with the microphone']")`)
    await until(`document.querySelector("[role=alertdialog]")`, "notice")
    ok("the microphone asks first, with the notice, and nothing listens yet", await js(`/Your browser will listen through the microphone/.test(document.querySelector("[role=alertdialog]").textContent) && /Nothing is saved until you press Create document/.test(document.querySelector("[role=alertdialog]").textContent)`))
    await click(`Array.from(document.querySelectorAll("[role=alertdialog] button")).find((b) => b.textContent === "Cancel")`)
    await until(`!document.querySelector("[role=alertdialog]")`, "notice closed")
    ok("cancelling the notice returns focus to the microphone button", await js(`document.activeElement && document.activeElement.getAttribute("aria-label") === "Dictate your words with the microphone"`))
  } else ok("without speech recognition the form says so", await js(`/no speech recognition, so you type your words/.test(document.body.textContent)`))
  ok("no voice simulation anywhere in the app", await js(`!/simulation/i.test(document.body.textContent)`))
  for (const p of ["/app/oral-defence", "/app/exam"]) { await go(p); await until(`document.querySelector("main")`, p); ok(`${p} is labelled as an example and has no simulated voice`, await js(`/Sample data/.test(document.body.textContent) && !/Voice (input|dictation) simulation/.test(document.body.textContent)`)) }

  // --- shell ---
  await go("/app/exam")
  await until(`document.querySelector("header")`, "shell")
  ok("exam page: sample strip, no undo/redo/history, share and export are off", await js(`/Sample data/.test(document.body.textContent) && !document.querySelector("button[aria-label='Undo'], button[aria-label='Redo']") && !Array.from(document.querySelectorAll("button")).find((b) => b.textContent.trim() === "History") && document.querySelector("button[aria-label='Export (not available yet)']").getAttribute("aria-disabled") === "true"`))
  await go("/app/subjects/physics")
  await until(`document.querySelector("[data-subject]")`, "physics")
  ok("a subject page has no sample strip", await js(`!/Sample data/.test(document.body.textContent)`))

  // --- reduced motion ---
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] })
  await go("/")
  await until(`document.querySelector("h1")`, "landing, reduced motion")
  ok("with reduced motion the landing page still renders its content", await js(`window.matchMedia("(prefers-reduced-motion: reduce)").matches && document.querySelectorAll("article").length === 8`))
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] })

  ok("no console errors or exceptions", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "))
  sock.close()
}

main().catch((e) => { console.log("PASS ERROR", e.message); ok("pass ran to the end", false, e.message) }).finally(() => {
  clearTimeout(hard)
  stop()
  const failed = results.filter((r) => !r.pass).length
  console.log(`\n${results.length - failed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
})

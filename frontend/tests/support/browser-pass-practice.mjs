/**
 * A headless Chrome pass over the built frontend against the STUB, for the M15A pages: export, oral defence, the knowledge graph, your data and closing the
 * account, and 429. Not a test of the real backend. It starts what it needs and stops it.
 * Usage: node tests/support/browser-pass-practice.mjs <stub port 3300-3399> <app port 3300-3399> <chrome debugging port 9300-9399> <out dir>
 * The app must already be built with NEXT_PUBLIC_SCRIBE_API_URL=http://127.0.0.1:<stub port> and NEXT_PUBLIC_SCRIBE_DEV_AUTH=1.
 * Hard timeout: the whole pass ends after 170 s and everything it started is killed.
 */
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const stubPort = Number(process.argv[2])
const appPort = Number(process.argv[3])
const dbgPort = Number(process.argv[4])
const out = process.argv[5] ? resolve(process.argv[5]) : ""
const inRange = (n, a, b) => n >= a && n <= b
if (!(inRange(stubPort, 3300, 3399) && inRange(appPort, 3300, 3399) && inRange(dbgPort, 9300, 9399) && out)) { console.error("usage: browser-pass-practice.mjs <3300-3399> <3300-3399> <9300-9399> <outdir>"); process.exit(2) }
mkdirSync(out, { recursive: true })
const downloads = join(out, "downloads")
rmSync(downloads, { recursive: true, force: true }) // a file of an earlier run would be taken for this one
mkdirSync(downloads, { recursive: true })
const CHROME = process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
const profile = mkdtempSync(join(tmpdir(), "scribe-practice-"))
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
  const requests = []
  sock.addEventListener("message", (e) => {
    const m = JSON.parse(e.data)
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id) }
    if (m.method === "Network.requestWillBeSent") requests.push(m.params.request.method === "POST" || m.params.request.method === "GET" ? m.params.request.url : "")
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
  const button = (text) => `Array.from(document.querySelectorAll("button")).find((b) => b.textContent.trim() === ${JSON.stringify(text)} || b.getAttribute("aria-label") === ${JSON.stringify(text)})`
  const buttonRe = (re) => `Array.from(document.querySelectorAll("button")).find((b) => ${re}.test(b.textContent.trim()) || ${re}.test(b.getAttribute("aria-label") || ""))`
  const key = async (k, vk, code = k) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, ...(k === "Enter" && type === "keyDown" ? { text: "\r" } : {}) }) }
  const small = (scope) => js(`(() => { const bad = []; document.querySelectorAll(${JSON.stringify(scope)}).forEach((el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); if (r.width === 0 || r.height === 0 || s.visibility === "hidden") return; if (el.closest(".react-flow__controls, .react-flow__panel, .react-flow__node")) return; if (r.height < 43.5 || r.width < 43.5) bad.push((el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40) + " " + Math.round(r.width) + "x" + Math.round(r.height)) }); return bad })()`)
  const overflow = () => js(`document.documentElement.scrollWidth - document.documentElement.clientWidth`)
  const desktop = () => send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
  const phone = () => send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 2, mobile: true })
  const limit = (match, kind, seconds) => fetch(`http://127.0.0.1:${stubPort}/__stub/limit`, { method: "POST", body: JSON.stringify({ match, kind, seconds }) })
  const files = () => { try { return readdirSync(downloads) } catch { return [] } }
  const downloaded = async (name, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (files().includes(name) && !files().some((f) => f.endsWith(".crdownload"))) return true; await sleep(150) } return false }

  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable")
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads })

  // --- sign in, and make one document that is compiled ---
  await desktop(); await go("/sign-in")
  await until(`document.querySelector("input[type=email]")`, "sign-in form")
  await setValue("input[type=email]", "ada@example.test")
  await js(`document.querySelector("form button[type=submit]").click()`)
  await until(`location.pathname.startsWith("/app")`, "signed in")
  const token = await js(`JSON.parse(sessionStorage.getItem("scribe-dev-session")).accessToken`)
  const docId = await js(`fetch("http://127.0.0.1:${stubPort}/api/v1/documents", { method: "POST", headers: { Authorization: "Bearer ${token}", "Content-Type": "application/json", "Idempotency-Key": "pass-doc-1" }, body: JSON.stringify({ title: "Block on a slope", subject: "physics", words: "A block slides down a rough slope. Friction opposes the motion." }) }).then((r) => r.json()).then((d) => d.id)`)
  await go(`/app/document/${docId}`)
  await until(`document.querySelector("[data-compile]")`, "document page")
  await click(`document.querySelector("[data-compile]")`)
  await until(`document.querySelector("[data-obj]")`, "compiled")
  ok("a document was made and compiled against the stub", true)

  // --- export ---
  await desktop()
  await until(`document.querySelector("button[aria-label^='Export Block']")`, "the shell Export names the document")
  ok("the shell's Export button names the open document and is not disabled", await js(`document.querySelector("button[aria-label^='Export Block']").getAttribute("aria-disabled") === null`))
  await click(`document.querySelector("button[aria-label^='Export Block']")`)
  await until(`document.querySelector("[data-export]")`, "export panel")
  ok("pressing the shell's Export opens the export of this document and moves focus to its heading", await js(`document.activeElement && document.activeElement.tagName === "H3" && /Export/.test(document.activeElement.textContent)`))
  ok("before anything is made the panel says what the file states and leaves out", await js(`(() => { const t = document.querySelector("[data-export]").textContent; return /A verdict is not a mark/.test(t) && /No drawing is in the file/.test(t) && /not kept by SCRIBE: there is no link/.test(t) && /not an answer script/.test(t) })()`))
  await shot("export-1280")
  await click(`document.querySelector("[data-export] input[value=markdown]")`)
  await click(`document.querySelector("[data-export] input[type=checkbox]")`)
  await click(`${buttonRe("/Make the file/")}`)
  await until(`document.querySelector("[data-export-done]")`, "export done")
  ok("Markdown was made and the browser saved it under a safe name", await downloaded("Block on a slope.md"), files().join(","))
  const md = existsSync(join(downloads, "Block on a slope.md")) ? readFileSync(join(downloads, "Block on a slope.md"), "utf8") : ""
  ok("the saved file is the document with its verdicts, the statement and the appendix", /Verified|Unchecked|Conflict|Consistent/.test(md) && /What was checked, and what was not/.test(md) && /The original words/.test(md), md.slice(0, 60).replace(/\n/g, " "))
  ok("the token never went in an address", !requests.some((u) => u.includes(token)))
  ok("nothing of the export was stored in the browser", await js(`!Object.keys(localStorage).some((k) => /export|Block/.test(k)) && !JSON.stringify({ ...sessionStorage }).includes("Block on a slope")`))
  await click(`document.querySelector("[data-export] input[value=docx]")`)
  await click(`${buttonRe("/Make the file/")}`)
  await until(`document.querySelector("[data-export-done]") && /\\.docx/.test(document.querySelector("[data-export-done]").textContent)`, "docx done")
  ok("Word was saved too", await downloaded("Block on a slope.docx"))
  // a 429 on the next export: the wait in words, the choices kept, nothing asked again until the person presses the button
  await limit("export", "export", 3)
  const before = requests.filter((u) => /\/export$/.test(u)).length
  await click(`${buttonRe("/Make the file/")}`)
  await until(`document.querySelector("[data-problem=rate_limited]")`, "429 shown")
  ok("429 on export: says it in words with the wait, and keeps Word and nothing else chosen", await js(`(() => { const p = document.querySelector("[data-problem=rate_limited]"); return /Too many exports in a short time\\. Wait 3 seconds, then try again\\. Nothing was changed/.test(p.textContent) && document.querySelector("[data-export] input[value=docx]").checked })()`))
  ok("the Try again button is off during the wait", await js(`Array.from(document.querySelectorAll("[data-problem] button")).every((b) => b.disabled)`))
  await sleep(1200)
  ok("and nothing was sent while it waited", requests.filter((u) => /\/export$/.test(u)).length === before + 1)
  await until(`Array.from(document.querySelectorAll("[data-problem] button")).some((b) => !b.disabled)`, "retry allowed", 6000)
  await click(`Array.from(document.querySelectorAll("[data-problem] button")).find((b) => !b.disabled)`)
  await until(`document.querySelector("[data-export-done]")`, "exported after the wait")
  ok("after the wait the person tried again and it worked", await js(`!!document.querySelector("[data-export-done]")`))
  await phone(); await sleep(400)
  ok("export at 360px: no horizontal scroll", (await overflow()) <= 0, `overflow ${await overflow()}px`)
  const exSmall = await small("[data-export] button, [data-export] label, header button")
  ok("export at 360px: controls are 44px", exSmall.length === 0, exSmall.slice(0, 5).join("; "))
  await shot("export-360")
  await desktop()

  // --- oral defence ---
  await go("/app/oral-defence")
  await until(`document.querySelector("[data-experimental]")`, "oral defence page")
  ok("oral defence: labelled Experimental, the service's label is shown, no sample strip, no score or percent", await js(`(() => { const t = document.body.textContent; return document.querySelector("[data-experimental]").textContent === "Experimental" && /Experimental and rule-based/.test(document.querySelector("[data-service-label]").textContent) && !/Sample data/.test(t) && !/\\d+\\s?%/.test(t) && !document.querySelector("[role=progressbar], meter, progress") })()`))
  await until(`document.querySelector("select[id$='-doc'] option[value='${docId}']")`, "document in the list")
  await setValue("select[id$='-doc']", docId)
  await click(`${buttonRe("/^Start a practice session$/")}`)
  await until(`document.querySelector("[data-session]")`, "session started")
  ok("a session started with questions, the service's label, and no points before an answer", await js(`document.querySelectorAll("[data-question]").length === 2 && !document.querySelector("[data-feedback]") && /^Experimental and rule-based/.test(document.querySelector("[data-service-label]").textContent)`))
  const answer = "  Friction opposes the motion.\\n\\nIt depends on mu.  "
  await setValue("[data-question] textarea", answer.replace(/\\n/g, "\n"))
  await click(`${buttonRe("/^Send this answer$/")}`)
  await until(`document.querySelector("[data-feedback]")`, "feedback")
  ok("feedback quotes the student exactly and says found, not found, in words", await js(`(() => { const f = document.querySelector("[data-feedback]"); return f.querySelector("[data-student-words]").textContent === ${JSON.stringify(answer.replace(/\\n/g, "\n"))} && !!f.querySelector("[data-quote]") && /found in your words/.test(f.textContent) && /not a grade: there is no score and no pass or fail/.test(f.textContent) })()`))
  ok("no colour of a grade in the feedback", await js(`(() => { const f = document.querySelector("[data-feedback]"); return !Array.from(f.querySelectorAll("*")).some((e) => { const c = getComputedStyle(e).color; const m = /rgb\\((\\d+), (\\d+), (\\d+)\\)/.exec(c); if (!m) return false; const [r, g, b] = m.slice(1).map(Number); return (g > r + 40 && g > b + 40) || (r > g + 60 && r > b + 60) }) })()`))
  await shot("defence-1280")
  // the answer to question 2 is kept in memory while the page is left and the person comes back by resuming
  await setValue("[data-question]:nth-child(2) textarea", "unsent words about forces")
  await click(`${buttonRe("/Back to the sessions of this document/")}`)
  await until(`document.querySelector("[data-session-row]")`, "sessions list")
  ok("the session is listed with how many questions were answered", await js(`/1 of 2 questions answered/.test(document.querySelector("[data-session-row]").textContent)`))
  await click(`${buttonRe("/Resume the session started/")}`)
  await until(`document.querySelector("[data-session]")`, "resumed")
  ok("resuming shows the earlier answer and the unsent words that were kept in this tab", await js(`!!document.querySelector("[data-feedback]") && document.querySelectorAll("[data-question] textarea")[1].value === "unsent words about forces"`))
  // keep as evidence: the graph is off, so it says so
  await click(`${buttonRe("/Keep as evidence in your knowledge graph/")}`)
  await until(`document.querySelector("[role=alertdialog]")`, "keep dialog")
  await until(`/Your knowledge graph is off/.test(document.querySelector("[role=alertdialog]").textContent)`, "keep dialog knows the graph is off")
  ok("keeping needs the graph to be on, and says so, with a link and a disabled Keep", await js(`(() => { const d = document.querySelector("[role=alertdialog]"); return /Your knowledge graph is off, so nothing can be kept/.test(d.textContent) && !!d.querySelector("a[href='/app/knowledge']") && Array.from(d.querySelectorAll("button")).find((b) => b.textContent === "Keep this answer").disabled })()`))
  await click(`Array.from(document.querySelectorAll("[role=alertdialog] button")).find((b) => b.textContent === "Cancel")`)
  await until(`!document.querySelector("[role=alertdialog]")`, "dialog closed")
  await phone(); await sleep(400)
  ok("oral defence at 360px: no horizontal scroll", (await overflow()) <= 0, `overflow ${await overflow()}px`)
  const odSmall = await small("main a, main button, main select, main textarea")
  ok("oral defence at 360px: controls are 44px", odSmall.length === 0, odSmall.slice(0, 6).join("; "))
  await shot("defence-360")
  await desktop()
  // delete asks first
  await click(`${buttonRe("/Back to the sessions of this document/")}`)
  await until(`document.querySelector("[data-session-row]")`, "sessions list again")
  await click(`${buttonRe("/Delete the session started/")}`)
  await until(`document.querySelector("[role=alertdialog]")`, "delete question")
  ok("deleting a session asks first and says what goes with it", await js(`/every answer you gave in it.*anything you kept from it in your knowledge graph.*cannot be undone/.test(document.querySelector("[role=alertdialog]").textContent)`))
  await click(`Array.from(document.querySelectorAll("[role=alertdialog] button")).find((b) => b.textContent === "Cancel")`)
  await until(`!document.querySelector("[role=alertdialog]")`, "closed")

  // --- the knowledge graph ---
  await go("/app/knowledge")
  await until(`document.querySelector("[data-notice]")`, "knowledge page")
  ok("knowledge graph: off, the notice is shown with its version, the under-18 notice is plain, no sample", await js(`(() => { const t = document.body.textContent; return /The knowledge graph is off/.test(t) && /Notice|notice \\(version/.test(t) && /Students under 18 must not use the knowledge graph/.test(document.querySelector("[data-under-18]").textContent) && !/Sample data|Velocity|Needs review/.test(t) })()`))
  ok("the Turn on button is off until the notice is read", await js(`Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Turn the knowledge graph on").disabled`))
  await shot("knowledge-off-1280")
  await click(`document.querySelector("[data-consent] input[type=checkbox]")`)
  await click(`${button("Turn the knowledge graph on")}`)
  await until(`Array.from(document.querySelectorAll("button")).find((b) => /Turn the knowledge graph off/.test(b.textContent))`, "on")
  ok("it is on after the person said yes", await js(`/The knowledge graph is on/.test(document.body.textContent)`))
  for (const [name] of [["Friction"], ["Net force"]]) {
    await setValue("input[id$='-label']", name)
    await click(`${button("Add the concept")}`)
    await until(`Array.from(document.querySelectorAll("[data-concept] h4")).some((h) => h.textContent === ${JSON.stringify(name)})`, `${name} added`)
  }
  await click(`Array.from(document.querySelectorAll("[data-concept]")).find((c) => c.querySelector("h4").textContent === "Friction").querySelector("button[aria-expanded]")`)
  await click(`Array.from(document.querySelectorAll("[data-concept]")).find((c) => c.querySelector("h4").textContent === "Friction") && Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Connect to another concept")`)
  await until(`document.querySelector("form[aria-label^='Connect Friction']")`, "connect form")
  await setValue("form[aria-label^='Connect Friction'] select[id$='-t']", await js(`Array.from(document.querySelectorAll("form[aria-label^='Connect Friction'] select[id$='-t'] option")).find((o) => o.textContent === "Net force").value`))
  await setValue("form[aria-label^='Connect Friction'] select[id$='-k']", "prerequisite")
  await click(`Array.from(document.querySelectorAll("form[aria-label^='Connect Friction'] button")).find((b) => b.textContent === "Add the connection")`)
  await until(`document.querySelectorAll(".react-flow__edge").length === 1`, "the edge is on the map", 6000)
  ok("the map really draws two concepts and one connection, and the list has the same", await js(`document.querySelectorAll(".react-flow__node").length === 2 && document.querySelectorAll(".react-flow__edge").length === 1 && document.querySelectorAll("[data-concept]").length === 2 && /comes before/.test(document.querySelector("[data-concept] [data-edge]")?.textContent ?? "")`))
  ok("the map's nodes can be focused and have names for a screen reader", await js(`Array.from(document.querySelectorAll(".react-flow__node")).every((n) => n.getAttribute("tabindex") === "0" && /Concept /.test(n.getAttribute("aria-label") || ""))`))
  ok("the states are in the list in words and by shape, with none of them a grade", await js(`(() => { const t = document.querySelector("[data-states]").textContent; return /None of these states is mastery, a grade, or a prediction/.test(t) && /circle/.test(t) && /square/.test(t) && /diamond/.test(t) })()`))
  await shot("knowledge-on-1280")
  // the list works from the keyboard alone
  await js(`(() => { const b = Array.from(document.querySelectorAll("[data-concept] button[aria-expanded]")).find((x) => (x.getAttribute("aria-label") || "").includes("Net force")); b.focus(); return true })()`)
  await key("Enter", 13)
  await sleep(300)
  ok("Enter on 'Show details' opens a concept from the keyboard", await js(`Array.from(document.querySelectorAll("[data-concept]")).find((c) => c.querySelector("h4").textContent === "Net force").querySelector("[data-concept] button[aria-expanded='true'], button[aria-expanded='true']") !== null`))
  await phone(); await sleep(500)
  ok("knowledge graph at 360px: no horizontal scroll", (await overflow()) <= 0, `overflow ${await overflow()}px`)
  const kgSmall = await small("main a, main button, main select, main input:not([type=checkbox]):not([type=radio]), main textarea")
  ok("knowledge graph at 360px: controls are 44px", kgSmall.length === 0, kgSmall.slice(0, 6).join("; "))
  await shot("knowledge-on-360")
  await desktop()
  // export of the graph as a file
  await click(`${buttonRe("/Export as a JSON file/")}`)
  ok("the graph was exported as a JSON file", await downloaded("scribe-knowledge-graph.json"))
  // turning off asks what to do with what is there
  await click(`${buttonRe("/Turn the knowledge graph off/")}`)
  await until(`document.querySelector("[role=alertdialog]")`, "off question")
  ok("turning off asks each time, with the counts, and needs a choice", await js(`(() => { const d = document.querySelector("[role=alertdialog]"); return /stops everything at once/.test(d.textContent) && /2 concepts, 1 connection and 0 pieces of evidence/.test(d.textContent) && d.querySelectorAll("input[type=radio]").length === 2 && !d.querySelector("input[type=radio]:checked") })()`))
  await click(`Array.from(document.querySelectorAll("[role=alertdialog] input[type=radio]"))[0]`)
  await click(`Array.from(document.querySelectorAll("[role=alertdialog] button")).find((b) => b.textContent === "Turn it off")`)
  await until(`Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Turn the knowledge graph on")`, "off again")
  ok("it is off and what was there is kept and can still be seen", await js(`/What was there is kept/.test(document.body.textContent) && document.querySelectorAll("[data-concept]").length === 2 && !Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Add the concept")`))

  // --- your data, and closing the account ---
  await go("/app/settings")
  await until(`document.querySelector("[data-download]")`, "settings")
  ok("settings: Your data says what is in the download and what is not", await js(`/Not in it:/.test(document.querySelector("[data-download]").textContent) && /sign-in service/.test(document.querySelector("[data-download]").textContent)`))
  await click(`${button("Download my data")}`)
  await until(`document.querySelector("[data-part]")`, "part saved")
  ok("the data was downloaded as part 1 and the page read that it was the last", (await downloaded("scribe-my-data-part-1.zip")) && await js(`/the last part/.test(document.querySelector("[data-part]").textContent)`))
  ok("the ZIP is a ZIP with about.json", (() => { const b = readFileSync(join(downloads, "scribe-my-data-part-1.zip")); return b[0] === 0x50 && b[1] === 0x4b && b.includes(Buffer.from("about.json")) })())
  await limit("me/close", "close", 2)
  await click(`document.querySelector("[data-close] input[type=checkbox]")`)
  await setValue("[data-close] input[type=text], [data-close] input:not([type=checkbox])", "erase my account")
  await click(`${button("Close my account for good")}`)
  await until(`document.querySelector("[data-close] [data-problem=rate_limited]")`, "close 429")
  ok("429 on closing: the wait in words, the account was not closed, the typed words are still there", await js(`/Wait 2 seconds/.test(document.querySelector("[data-close] [data-problem]").textContent) && /Your account was not closed/.test(document.querySelector("[data-close]").textContent) && document.querySelector("[data-close] input:not([type=checkbox])").value === "erase my account" && location.pathname === "/app/settings"`))
  await sleep(2400)
  await click(`${button("Close my account for good")}`)
  await until(`location.pathname === "/account-closed"`, "closed page", 10000)
  ok("closing signs out and lands on the closed page, outside the app", await js(`document.querySelector("h1").textContent === "Your SCRIBE account is closed" && document.activeElement === document.querySelector("h1")`))
  ok("the closed page says what was deleted, kept and not done", await js(`(() => { const t = document.body.textContent; return /closed at once/.test(t) && /What was deleted/.test(t) && /What was kept/.test(t) && /Your sign-in itself/.test(document.querySelector("[data-sign-in]").textContent) })()`))
  ok("the session is gone from the browser", await js(`!sessionStorage.getItem("scribe-dev-session")`))
  await shot("closed-1280")
  await phone(); await sleep(300)
  ok("the closed page at 360px has no horizontal scroll and 44px links", (await overflow()) <= 0 && (await small("main a, main button")).length === 0)
  await desktop()
  await go("/app")
  await until(`location.pathname === "/sign-in"`, "back to sign-in", 8000)
  ok("after closing, the app sends the person to sign in", await js(`location.pathname === "/sign-in"`))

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

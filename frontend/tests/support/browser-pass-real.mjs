/**
 * A headless Chrome pass over a BUILT frontend against a REAL SCRIBE service (not the stub). It makes its own users through the development sign-in,
 * so it needs `NEXT_PUBLIC_SCRIBE_DEV_AUTH=1` in the build and the service's development sign-in on.
 * Usage: node tests/support/browser-pass-real.mjs <api url> <site url> <chrome debugging port 9300-9399> <out dir> [examiner secret]
 * It never starts or stops the service or the site. Hard timeout 900 s. With an examiner secret it also opens a sitting (and ends it).
 */
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const API = process.argv[2]?.replace(/\/$/, "")
const SITE = process.argv[3]?.replace(/\/$/, "")
const dbgPort = Number(process.argv[4])
const out = process.argv[5] ? resolve(process.argv[5]) : ""
const SECRET = process.argv[6]
if (!(API && SITE && dbgPort >= 9300 && dbgPort <= 9399 && out)) { console.error("usage: browser-pass-real.mjs <api> <site> <9300-9399> <outdir> [examiner secret]"); process.exit(2) }
mkdirSync(out, { recursive: true })
const downloads = join(out, "downloads")
rmSync(downloads, { recursive: true, force: true })
mkdirSync(downloads, { recursive: true })
const CHROME = process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
const profile = mkdtempSync(join(tmpdir(), "scribe-real-"))
const results = []
const ok = (name, pass, note = "") => { results.push({ name, pass, note }); console.log(`${pass ? "PASS" : "FAIL"}  ${name}${note ? `  [${note}]` : ""}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let chrome
const kill = (child) => { try { if (process.platform === "win32") spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); else child.kill() } catch { /* gone */ } }
const stop = () => { if (chrome) kill(chrome); try { rmSync(profile, { recursive: true, force: true }) } catch { /* in use */ } }
const hard = setTimeout(() => { console.log("HARD TIMEOUT"); stop(); process.exit(3) }, 900_000)

// --- the service, by API (setup and cross-checks) --------------------------------------------------------------------------
let n = 0
const key = () => `real-${Date.now()}-${++n}-${Math.random().toString(36).slice(2)}`
const signIn = async (email) => (await (await fetch(`${API}/api/v1/auth/dev/sign-in`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) })).json())
async function call(token, method, path, body, k) {
  const r = await fetch(`${API}/api/v1${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(k ? { "Idempotency-Key": k } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined })
  let json = null; try { json = await r.json() } catch { /* a file */ }
  return { status: r.status, json }
}
const V1 = async (method, path, body, headers = {}) => { const r = await fetch(`${API}/v1${path}`, { method, headers: { "Content-Type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined }); let json = null; try { json = await r.json() } catch { /* */ } return { status: r.status, json } }

const XSS = `<img src=x onerror="window.__xss=(window.__xss||0)+1">`
const WORDS = {
  physics: "A block of mass m starts from rest and slides down a rough incline at angle theta. Gravity m g acts vertically downwards. Friction acts up the slope and equals mu times the normal force. The normal force N is perpendicular to the slope and equals m g cos theta. So the acceleration is g open bracket sin theta minus mu cos theta close bracket. The angle is 37 degrees, mu is 0.2 and g is 9.8 metres per second squared.",
  mathematics: "Integrate x e to the x dx. By parts, u equals x, dv equals e to the x dx. So du is dx and v is e to the x. The integral is x e to the x minus the integral of e to the x dx, which is x e to the x minus e to the x plus C.",
  "computer-science": "binary search taking items and target low is zero high is length of items minus one till low is less than or equal to high set mid to floor of low plus high by two if the item at mid equals the target return mid otherwise if the item at mid is less than the target set low to mid plus one otherwise set high to mid minus one after the loop return minus one",
  music: "Sarali varisai 1, Mayamalavagowla, Adi tala, first speed: Sa Ri Ga Ma Pa Da Ni Sa, then descending.",
}
const RIGHT = {
  physics: "Friction opposes the motion and acts up the slope. It equals mu times the normal force N, which is m g cos theta.",
  mathematics: "By parts, u equals x and dv equals e to the x dx. I can check it by differentiating the answer.",
  "computer-science": "The list must be sorted, and the loop ends when low passes high.",
  music: "Adi tala has a laghu of four aksharas and two drutams of two aksharas each.",
}

async function main() {
  const stamp = Date.now().toString(36)
  const email = `realpass-ui-${stamp}@example.test`
  const U = await signIn(email); const tok = U.access_token
  const O = await signIn(`realpass-oth-${stamp}@example.test`)
  // documents of the UI user: one per subject, the physics one with a hostile title; answers by API so that every page can be looked at
  const docs = {}
  for (const [subject, words] of Object.entries(WORDS)) {
    const title = subject === "physics" ? `${XSS}Slope & <b>bold</b>` : `Doc ${subject}`
    const d = await call(tok, "POST", "/documents", { title, subject, words }, key())
    const c = await call(tok, "POST", `/documents/${d.json.id}/compile`, { base_version: d.json.version })
    docs[subject] = { id: d.json.id, version: c.json.document.version }
    await sleep(500)
  }
  const sessions = {}
  for (const subject of Object.keys(WORDS)) {
    const s = await call(tok, "POST", `/documents/${docs[subject].id}/defence`, { base_version: docs[subject].version }, key())
    sessions[subject] = s.json
    const q = s.json.questions[0].key
    for (const [text, language] of [[RIGHT[subject], "en"], ["I think it is about cooking pasta.", "en"], ["உராய்வு இயக்கத்தை எதிர்க்கிறது", "ta"], ["ok", "en"]]) { await sleep(1500); await call(tok, "POST", `/defence/${s.json.id}/answers`, { question: q, text, language }, key()) }
  }
  const odoc = await call(O.access_token, "POST", "/documents", { title: "OTHER USER SECRET", subject: "physics", words: WORDS.physics }, key())
  ok("setup: four compiled documents, four sessions with four answers each, and another user's document", Object.keys(sessions).length === 4 && !!odoc.json?.id)

  chrome = spawn(CHROME, [`--remote-debugging-port=${dbgPort}`, `--user-data-dir=${profile}`, "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1280,900", "about:blank"], { stdio: "ignore" })
  let wsUrl = null
  for (let i = 0; i < 60 && !wsUrl; i++) { try { const r = await fetch(`http://127.0.0.1:${dbgPort}/json/list`); wsUrl = (await r.json()).find((x) => x.type === "page")?.webSocketDebuggerUrl } catch { /* not up yet */ } await sleep(250) }
  if (!wsUrl) throw new Error("Chrome did not start")
  const sock = new WebSocket(wsUrl)
  await new Promise((r) => sock.addEventListener("open", r, { once: true }))
  let id = 0
  const waiting = new Map()
  const consoleErrors = []
  const urls = []
  sock.addEventListener("message", (e) => {
    const m = JSON.parse(e.data)
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id) }
    if (m.method === "Network.requestWillBeSent") urls.push(m.params.request.url)
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") consoleErrors.push(m.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 220))
    if (m.method === "Runtime.exceptionThrown") consoleErrors.push(`EXC ${m.params.exceptionDetails.text} ${m.params.exceptionDetails.exception?.description ?? ""}`.slice(0, 220))
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error") consoleErrors.push(`LOG ${m.params.entry.text} ${m.params.entry.url ?? ""}`.slice(0, 220))
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; waiting.set(i, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result))); sock.send(JSON.stringify({ id: i, method, params })) })
  const js = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value }
  const until = async (expr, what, ms = 10000) => { const t = Date.now(); for (;;) { try { if (await js(`!!(${expr})`)) return true } catch { /* page moving */ } if (Date.now() - t > ms) { ok(`wait: ${what}`, false, "timed out"); return false } await sleep(120) } }
  const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(out, `${name}.png`), Buffer.from(r.data, "base64")) }
  const go = async (path) => { await send("Page.navigate", { url: `${SITE}${path}` }); await sleep(900) }
  const click = (expr) => js(`(() => { const el = ${expr}; if (!el) return false; el.click(); return true })()`)
  const btn = (re) => `Array.from(document.querySelectorAll("button")).find((b) => ${re}.test(b.textContent.trim()) || ${re}.test(b.getAttribute("aria-label") || ""))`
  const setValue = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement : el.tagName === "SELECT" ? HTMLSelectElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); return true })()`)
  const small = (scope) => js(`(() => { const bad = []; document.querySelectorAll(${JSON.stringify(scope)}).forEach((el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); if (r.width === 0 || r.height === 0 || s.visibility === "hidden") return; if (el.closest(".react-flow__controls, .react-flow__panel, .react-flow__node, .react-flow__attribution")) return; if (r.height < 43.5 || r.width < 43.5) bad.push((el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40) + " " + Math.round(r.width) + "x" + Math.round(r.height)) }); return bad })()`)
  const overflow = () => js(`document.documentElement.scrollWidth - document.documentElement.clientWidth`)
  const desktop = () => send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
  const phone = () => send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 2, mobile: true })
  const TARGETS = "main a, main button, main select, main summary, main textarea, main input:not([type=checkbox]):not([type=radio]), main label:has(input[type=checkbox]), main label:has(input[type=radio])"
  /** the page at the current width: no horizontal scroll, every target 44px */
  const sweep = async (name, scope = TARGETS) => {
    const w = await js(`window.innerWidth`)
    const o = await overflow(); const s = await small(scope)
    ok(`${name} at ${w}px: no horizontal scroll and every target 44px`, o <= 0 && s.length === 0, `overflow ${o}px ${s.slice(0, 5).join("; ")}`)
  }
  const key_ = async (k, vk, code = k, text) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, ...(text && type === "keyDown" ? { text } : {}) }) }
  const tab = () => key_("Tab", 9)
  const enter = () => key_("Enter", 13, "Enter", "\r")
  const space = () => key_(" ", 32, "Space", " ")
  const arrow = (d) => key_(d === "down" ? "ArrowDown" : "ArrowUp", d === "down" ? 40 : 38)
  const typeText = (t) => send("Input.insertText", { text: t })
  /** Tab until the focused element matches; fails (and says so) after `max` presses. Nothing but the keyboard is used. */
  const tabTo = async (expr, what, max = 140) => {
    for (let i = 0; i < max; i++) { if (await js(`(() => { const el = document.activeElement; return !!el && el !== document.body && (${expr}) })()`)) return i; await tab(); await sleep(15) }
    ok(`keyboard: reach ${what}`, false, `not reached in ${max} Tab presses`); return -1
  }
  const files = () => { try { return readdirSync(downloads) } catch { return [] } }
  const downloaded = async (name, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (files().includes(name) && !files().some((f) => f.endsWith(".crdownload"))) return true; await sleep(150) } return false }
  const pageText = () => js(`document.body.innerText`)
  const noGrade = (text) => {
    const cleaned = text.replace(/There is no score and no pass or fail/g, "").replace(/It is not a grade[^.]*\./g, "").replace(/not a grade: there is no score and no pass or fail/g, "").replace(/This is not a grade/g, "")
    return !/\d+\s?%|\b\d+\s*\/\s*\d+\b|\bscore[sd]?\b|\bpass(ed)?\b|\bfail(ed)?\b|\bgrade[sd]?\b|\bmarks?\b|\bpoints? (found|earned)\b|\bout of\b/i.test(cleaned)
  }

  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Log.enable")
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads })

  // --- sign in through the page ---
  await desktop(); await go("/sign-in")
  await until(`document.querySelector("input[type=email]")`, "sign-in form")
  await setValue("input[type=email]", email)
  await js(`document.querySelector("form button[type=submit]").click()`)
  await until(`location.pathname.startsWith("/app")`, "signed in")
  ok("signed in through the page against the real service", true)

  // =========================== EXPORT ===========================
  for (const width of [1280, 360]) {
    if (width === 360) await phone(); else await desktop()
    await go(`/app/document/${docs.physics.id}`)
    await until(`document.querySelector("[data-obj]")`, `document page at ${width}`)
    ok(`XSS in a title: shown as text and nothing ran (${width}px)`, await js(`window.__xss === undefined && document.querySelector("h2").textContent.includes("<img src=x") && !document.querySelector("main img[src='x']")`))
    await click(btn(/^Export$/).replace('b.textContent.trim()', 'b.textContent.trim()') + ` && Array.from(document.querySelectorAll("button")).find((b) => b.textContent.trim() === "Export" && !b.getAttribute("aria-label"))`)
    await until(`document.querySelector("[data-export]")`, "export panel")
    await sweep(`export panel`)
    if (width === 1280) {
      for (const [fmt, ext, appendix] of [["docx", "docx", true], ["pdf", "pdf", true], ["latex", "tex", false], ["html", "html", false], ["markdown", "md", true]]) {
        await click(`document.querySelector("[data-export] input[value=${fmt}]")`)
        const cb = await js(`document.querySelector("[data-export] input[type=checkbox]").checked`)
        if (cb !== appendix) await click(`document.querySelector("[data-export] input[type=checkbox]")`)
        const had = files().filter((f) => f.endsWith(`.${ext}`)).length
        await click(btn(/Make the file/))
        await until(`document.querySelector("[data-export-done]") && document.querySelector("[data-export-done]").textContent.includes(".${ext}")`, `${fmt} done`, 60000)
        for (let i = 0; i < 60 && files().filter((f) => f.endsWith(`.${ext}`)).length <= had; i++) await sleep(150)
        const names = files().filter((f) => f.endsWith(`.${ext}`) && !f.endsWith(".crdownload"))
        ok(`export ${fmt}${appendix ? " with appendix" : ""} saved through the page`, names.length > 0 && !(await js(`!!document.querySelector("[data-export-integrity]")`)), names.join(","))
        await sleep(6500) // the export limit is 10 a minute
      }
      ok("the page's export did not put the token in any address", !urls.some((u) => u.includes(tok)))
      await shot("export-1280")
    }
  }
  await desktop()

  // --- the same export, keyboard only ---
  await go(`/app/document/${docs.mathematics.id}`)
  await until(`document.querySelector("[data-obj]")`, "maths document")
  const before = files().length
  await tabTo(`el.tagName === "BUTTON" && /^Export /.test(el.getAttribute("aria-label") || "")`, "the shell's Export button")
  await enter()
  await until(`document.activeElement && document.activeElement.tagName === "H3"`, "focus on the export heading")
  await tabTo(`el.type === "radio"`, "the format radios")
  for (let i = 0; i < 4; i++) { await arrow("down"); await sleep(40) }
  ok("keyboard: the arrow keys chose Markdown", await js(`document.querySelector("[data-export] input[value=markdown]").checked`))
  await tabTo(`el.type === "checkbox"`, "the appendix box"); await space()
  await tabTo(`el.tagName === "BUTTON" && /Make the file/.test(el.textContent)`, "Make the file"); await enter()
  await until(`document.querySelector("[data-export-done]")`, "keyboard export done", 60000)
  for (let i = 0; i < 60 && files().length <= before; i++) await sleep(150)
  ok("keyboard only: one export, from the shell button to a saved file", files().length > before && files().some((f) => f.endsWith(".md")), files().join(","))

  // --- 429 on export: provoke it, then see it in words ---
  await sleep(2000)
  for (let i = 0; i < 11; i++) await call(tok, "POST", `/documents/${docs.physics.id}/export`, { base_version: docs.physics.version, format: "markdown", appendix: false }) // another tab, using up the minute
  const tryAgain = async () => { for (let i = 0; i < 12; i++) { await click(btn(/^(Make the file|Try again)$/)); await sleep(350); if (await js(`!!document.querySelector("[data-problem=rate_limited]")`)) return true } return false }
  const limited = await tryAgain()
  ok("429 on export (provoked): the wait is in words, Retry-After was readable, Try again is off", limited && await js(`(() => { const p = document.querySelector("[data-problem=rate_limited]"); return /Too many exports in a short time\\. Wait \\d+ seconds?/.test(p.textContent) && Array.from(p.querySelectorAll("button")).every((b) => b.disabled) && /try again in/.test(p.textContent) })()`), limited ? await js(`document.querySelector("[data-problem=rate_limited]").textContent.slice(0, 160)`) : "no 429 came")
  await phone(); await sleep(300); await sweep("export with a 429"); await shot("export-429-360"); await desktop()
  await sleep(61000)

  // =========================== ORAL DEFENCE ===========================
  for (const width of [1280, 360]) {
    if (width === 360) await phone(); else await desktop()
    await go("/app/oral-defence")
    await until(`document.querySelector("[data-experimental]")`, "oral defence")
    await until(`document.querySelectorAll("select[id$='-doc'] option").length > 4`, "document list")
    ok(`oral defence chooser lists the person's documents, the hostile title as text (${width}px)`, await js(`window.__xss === undefined && Array.from(document.querySelectorAll("select[id$='-doc'] option")).some((o) => o.textContent.includes("<img src=x"))`))
    await sweep("oral defence chooser")
    for (const subject of Object.keys(WORDS)) {
      await setValue("select[id$='-doc']", docs[subject].id)
      await until(`document.querySelector("[data-session-row]")`, `sessions of ${subject}`)
      await click(btn(/Resume the session started/))
      await until(`document.querySelector("[data-feedback]")`, `${subject} session`)
      const text = await pageText()
      const kinds = await js(`Array.from(document.querySelectorAll("[data-answer]")).map((a) => ({ read: !a.querySelector("[data-not-read]"), found: a.querySelectorAll("[data-present=true]").length, notFound: a.querySelectorAll("[data-present=false]").length }))`)
      ok(`${subject} (${width}px): four answers shown (right, wrong, Tamil, empty-ish), no number or grade in the page text`, kinds.length === 4 && kinds[0].found > 0 && kinds[1].found === 0 && kinds[2].read === false && noGrade(text), JSON.stringify(kinds))
      ok(`${subject} (${width}px): every quoted point is in the student's own words`, await js(`Array.from(document.querySelectorAll("[data-answer]")).every((a) => { const w = a.querySelector("[data-student-words]").textContent; return Array.from(a.querySelectorAll("[data-quote]")).every((q) => w.includes(q.textContent.replace(/^You wrote: “/, "").replace(/”$/, ""))) })`))
      if (subject === "physics") { await sweep("oral defence session"); await shot(`defence-${width}`) }
      await click(btn(/Back to the sessions of this document/))
      await until(`document.querySelector("[data-session-row]")`, "back to sessions")
    }
  }
  await desktop()
  // XSS in an answer, and an answer sent through the page
  await go("/app/oral-defence")
  await until(`document.querySelectorAll("select[id$='-doc'] option").length > 4`, "list")
  await setValue("select[id$='-doc']", docs.physics.id)
  await until(`document.querySelector("[data-session-row]")`, "rows")
  await click(btn(/Resume the session started/))
  await until(`document.querySelector("[data-session]")`, "resumed")
  await setValue("[data-question] textarea", `${XSS} Friction opposes the motion. <script>window.__xss=77</script>`)
  await click(btn(/^Send this answer$/))
  await until(`document.querySelectorAll("[data-answer]").length === 5`, "fifth answer")
  ok("XSS in an answer: stored and shown as text, nothing ran", await js(`window.__xss === undefined && Array.from(document.querySelectorAll("[data-student-words]")).some((e) => e.textContent.includes("<img src=x") && e.textContent.includes("<script>"))`))

  // --- keyboard only: a defence from the chooser to feedback ---
  await go("/app/oral-defence")
  await until(`document.querySelectorAll("select[id$='-doc'] option").length > 4`, "list for the keyboard")
  await tabTo(`el.tagName === "SELECT" && /-doc$/.test(el.id)`, "the document select")
  const idx = await js(`Array.from(document.querySelectorAll("select[id$='-doc'] option")).findIndex((o) => o.value === ${JSON.stringify(docs["computer-science"].id)})`)
  for (let i = 0; i < idx; i++) { await arrow("down"); await sleep(30) }
  await tabTo(`el.tagName === "BUTTON" && /Start a practice session/.test(el.textContent)`, "Start a practice session")
  await enter()
  await until(`document.querySelectorAll("[data-question]").length > 0`, "new session", 30000)
  ok("keyboard: the session started", true)
  await tabTo(`el.tagName === "TEXTAREA"`, "the answer box")
  await typeText("The list must be sorted so that one comparison with the middle halves the range.")
  await tabTo(`el.tagName === "BUTTON" && /^Send this answer$/.test(el.textContent)`, "Send this answer"); await enter()
  await until(`document.querySelector("[data-feedback]")`, "feedback by keyboard", 30000)
  ok("keyboard only: one defence from choosing the document to the feedback", true)
  await sweep("oral defence session after a keyboard answer")

  // --- delete a session with its confirmation (after keeping one answer as evidence, see the graph below) ---

  // =========================== KNOWLEDGE GRAPH ===========================
  for (const width of [1280, 360]) {
    if (width === 360) await phone(); else await desktop()
    await go("/app/knowledge")
    await until(`document.querySelector("[data-notice]")`, "knowledge page")
    if (width === 1280) {
      ok("knowledge: off, notice exactly as the service has it, under-18 notice", await js(`/The knowledge graph is off/.test(document.body.textContent) && document.querySelector("[data-notice]").textContent.startsWith("The knowledge graph keeps the concepts") && /Students under 18/.test(document.querySelector("[data-under-18]").textContent)`))
    }
    await sweep("knowledge graph (off)")
    if (width === 1280) {
      await click(`document.querySelector("[data-consent] input[type=checkbox]")`); await click(btn(/^Turn the knowledge graph on$/))
      await until(`Array.from(document.querySelectorAll("button")).find((b) => /Turn the knowledge graph off/.test(b.textContent))`, "on")
      for (const [name, note] of [[`${XSS}Friction`, `<script>window.__xss=5</script> a note`], ["Net force", ""]]) {
        await setValue("input[id$='-label']", name); if (note) await setValue("textarea[id$='-note']", note)
        await click(btn(/^Add the concept$/)); await until(`document.querySelectorAll("[data-concept]").length >= ${name === "Net force" ? 2 : 1}`, `${name} added`)
        await sleep(300)
      }
      ok("XSS in a concept name and note: shown as text, nothing ran", await js(`window.__xss === undefined && Array.from(document.querySelectorAll("[data-concept] h4")).some((h) => h.textContent.includes("<img src=x"))`))
    }
    await sweep("knowledge graph (on)")
  }
  await desktop(); await go("/app/knowledge")
  await until(`document.querySelectorAll("[data-concept]").length === 2`, "two concepts")
  // keep an answer of the physics session, an object of the physics document
  await go("/app/oral-defence")
  await until(`document.querySelectorAll("select[id$='-doc'] option").length > 4`, "list")
  await setValue("select[id$='-doc']", docs.physics.id); await until(`document.querySelector("[data-session-row]")`, "rows")
  await click(btn(/Resume the session started/)); await until(`document.querySelector("[data-feedback]")`, "feedback")
  await click(btn(/Keep as evidence in your knowledge graph/)); await until(`document.querySelector("[role=alertdialog] select")`, "keep dialog")
  await sweep("keep evidence dialog")
  await click(`Array.from(document.querySelectorAll("[role=alertdialog] button")).find((b) => b.textContent === "Keep this answer")`)
  await until(`!document.querySelector("[role=alertdialog]")`, "kept")
  await go(`/app/document/${docs.mathematics.id}`); await until(`document.querySelector("[data-obj]")`, "maths doc")
  await click(`Array.from(document.querySelectorAll("[data-obj]")).find((c) => /Verified/.test(c.textContent)).querySelector("button[aria-label*='as evidence']")`); await until(`document.querySelector("[role=alertdialog] select")`, "keep object dialog")
  await js(`(() => { const i = document.querySelector("[role=alertdialog] input[id$='-label']"); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(i, "Integration by parts"); i.dispatchEvent(new Event("input", { bubbles: true })) })()`)
  await click(`Array.from(document.querySelectorAll("[role=alertdialog] button")).find((b) => b.textContent === "Keep this object")`)
  await until(`!document.querySelector("[role=alertdialog]")`, "object kept")
  const g = (await call(tok, "GET", "/me/knowledge")).json
  const kinds = g.nodes.flatMap((x) => x.evidence.map((e) => `${x.label.slice(0, 20)}:${e.kind}`))
  ok("evidence kinds as the database set them from the page's two keeps (answer with a found point: explained, Verified object: demonstrated)", kinds.some((k) => k.endsWith(":explained")) && kinds.some((k) => k.endsWith(":demonstrated")), kinds.join(" | "))
  await go("/app/knowledge"); await until(`document.querySelectorAll("[data-concept]").length === 4`, "four concepts")
  const states = await js(`Array.from(document.querySelectorAll("[data-concept]")).map((c) => c.querySelector("h4").textContent.slice(0, 25) + "=" + c.getAttribute("data-state"))`)
  ok("the list shows the states the service gave (words and shape)", await js(`Array.from(document.querySelectorAll("[data-concept]")).every((c) => /[◌○□◇]/.test(c.querySelector("[data-state-line]").textContent))`), states.join(", "))
  ok("the map really draws the concepts", await js(`document.querySelectorAll(".react-flow__node").length === 4`))
  await shot("knowledge-1280")
  await phone(); await sleep(400); await click(`document.querySelector("[data-concept] button[aria-expanded]")`); await sleep(300); await sweep("knowledge graph with a concept open"); await shot("knowledge-360"); await desktop()

  // --- keyboard only: add, connect, delete ---
  await go("/app/knowledge"); await until(`document.querySelectorAll("[data-concept]").length === 4`, "graph for the keyboard")
  await tabTo(`el.tagName === "INPUT" && /-label$/.test(el.id)`, "the concept name box")
  await typeText("Torque")
  await tabTo(`el.tagName === "BUTTON" && /^Add the concept$/.test(el.textContent)`, "Add the concept"); await enter()
  await until(`Array.from(document.querySelectorAll("[data-concept] h4")).some((h) => h.textContent === "Torque")`, "Torque added by keyboard")
  await tabTo(`el.tagName === "BUTTON" && /^(Show|Hide) details of Torque$/.test(el.getAttribute("aria-label") || "")`, "Torque's details button")
  if (await js(`/^Show/.test(document.activeElement.getAttribute("aria-label"))`)) await enter() // a concept that was just added is already open
  await tabTo(`el.tagName === "BUTTON" && /^Connect to another concept$/.test(el.textContent)`, "Connect"); await enter()
  await until(`document.querySelector("form[aria-label^='Connect Torque']")`, "connect form")
  await tabTo(`el.tagName === "SELECT" && /-k$/.test(el.id)`, "kind select"); await arrow("down"); await sleep(40)
  await tabTo(`el.tagName === "SELECT" && /-t$/.test(el.id)`, "other concept select"); await arrow("down"); await sleep(40)
  await tabTo(`el.tagName === "BUTTON" && /^Add the connection$/.test(el.textContent)`, "Add the connection"); await enter()
  await until(`document.querySelector("[data-concept] [data-edge]") && /Torque/.test(Array.from(document.querySelectorAll("[data-edge]")).map((e) => e.textContent).join())`, "connection made by keyboard")
  ok("keyboard: a concept was added and connected", true)
  await tabTo(`el.tagName === "BUTTON" && /^Delete this concept$/.test(el.textContent)`, "Delete this concept"); await enter()
  await until(`document.querySelector("[role=alertdialog]")`, "delete question")
  ok("keyboard: the delete question has focus on Cancel (the safe choice)", await js(`document.activeElement.textContent === "Cancel"`))
  await tab(); await sleep(40); await enter()
  await until(`!Array.from(document.querySelectorAll("[data-concept] h4")).some((h) => h.textContent === "Torque")`, "Torque deleted by keyboard")
  ok("keyboard only: add, connect and delete (with its question) on the knowledge graph", true)

  // --- consent races: two tabs (the second is the API with the same token) ---
  await click(btn(/Show details of Net force/)); await sleep(200)
  await call(tok, "POST", "/me/knowledge/consent", { granted: false, delete: false })
  await click(`Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Edit")`)
  await until(`document.querySelector("form[aria-label^='Edit']")`, "edit form")
  await setValue("form[aria-label^='Edit'] textarea", "written after it was turned off elsewhere")
  await click(`Array.from(document.querySelectorAll("form[aria-label^='Edit'] button")).find((b) => b.textContent === "Save changes")`)
  await until(`/The knowledge graph is off, so nothing was kept|Turn it on first/.test(document.body.textContent)`, "consent_needed in words")
  ok("a second tab turned the graph off: the first says so in words, keeps nothing, and shows it off", await js(`/The knowledge graph is off, so nothing was kept/.test(document.body.textContent) && !!Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Turn the knowledge graph on")`))
  await call(tok, "POST", "/me/knowledge/consent", { granted: true, notice_version: g.consent.notice.version })

  // =========================== SETTINGS: data and closing ===========================
  for (const width of [1280, 360]) {
    if (width === 360) await phone(); else await desktop()
    await go("/app/settings"); await until(`document.querySelector("[data-download]")`, "settings")
    await sweep("settings: Your data (download and close)", "[data-download] button, [data-download] a, [data-close] button, [data-close] a, [data-close] input:not([type=checkbox]), [data-close] label:has(input[type=checkbox])")
  }
  await desktop()
  await click(btn(/^Download my data$/)); await until(`document.querySelector("[data-part]")`, "part saved", 60000)
  ok("the data was downloaded and the page read about.json (last part)", (await downloaded("scribe-my-data-part-1.zip")) && await js(`/the last part/.test(document.querySelector("[data-part]").textContent)`))

  // =========================== A SITTING ===========================
  if (SECRET) {
    const mk = await V1("POST", "/exam-sessions", { title: "Browser check", mode: "scribe", baseMinutes: 60, candidate: "cand-1", questions: [{ text: "Write y as a square.", module: "maths", marks: 2 }] }, { "X-Scribe-Examiner": SECRET })
    if (mk.status !== 201) ok("a sitting could be created through /v1", false, `${mk.status} ${JSON.stringify(mk.json).slice(0, 120)}`)
    else {
      const sid = mk.json.id; const ex = { "X-Scribe-Policy": mk.json.examiner_token }
      for (const q of mk.json.questions) await V1("POST", `/exam-sessions/${sid}/questions/${q.id}:approve`, { by: "browser" }, ex)
      const st = await V1("POST", `/exam-sessions/${sid}:start`, { by: "browser" }, ex)
      ok("a sitting is open on the service", st.status === 200, String(st.status))
      for (const width of [1280, 360]) {
        if (width === 360) await phone(); else await desktop()
        await go("/app/knowledge"); await until(`document.querySelector("[data-consent]") && document.body.textContent.includes("sitting")`, "policy words on the graph", 15000)
        ok(`graph with a sitting open (${width}px): the policy words, and Turn off and Export still there`, await js(`/not available while an examination sitting is open/.test(document.body.textContent) && !!Array.from(document.querySelectorAll("button")).find((b) => /Export as a JSON file|Turn the knowledge graph/.test(b.textContent))`))
        await sweep("graph with a sitting open")
        await go("/app/oral-defence"); await until(`document.querySelector("select[id$='-doc']")`, "defence chooser")
        await until(`document.querySelectorAll("select[id$='-doc'] option").length > 4`, "list")
        await setValue("select[id$='-doc']", docs.physics.id)
        await until(`document.body.textContent.includes("sitting")`, "policy words on defence", 15000)
        ok(`oral defence with a sitting open (${width}px): the policy words`, await js(`/not available while an examination sitting is open/.test(document.body.textContent)`))
        await sweep("oral defence with a sitting open")
      }
      await desktop()
      // end the sitting: the candidate submits, the examiner signs off
      const ct = (await V1("POST", `/exam-sessions/${sid}/tokens`, { role: "candidate" }, { "X-Scribe-Examiner": SECRET })).json?.token
      const c = { "X-Scribe-Policy": ct }
      await V1("POST", `/exam-sessions/${sid}:submit`, { step: "request" }, c); const sub = await V1("POST", `/exam-sessions/${sid}:submit`, { step: "confirm" }, c)
      const so = await V1("POST", `/exam-sessions/${sid}:sign-off`, { by: "browser" }, ex)
      const again = await call(tok, "GET", "/me/knowledge")
      ok("the sitting was ended (submit and sign-off) and the graph works again", again.status === 200, `submit ${sub.status} sign-off ${so.status} graph ${again.status}`)
    }
  }

  // =========================== CLOSING ===========================
  await go("/app/settings"); await until(`document.querySelector("[data-close]")`, "close section")
  await click(`document.querySelector("[data-close] input[type=checkbox]")`)
  await setValue("[data-close] input:not([type=checkbox])", "erase my account")
  await click(btn(/^Close my account for good$/))
  await until(`location.pathname === "/account-closed"`, "closed page", 20000)
  ok("closing: signed out and on the closed page", await js(`document.querySelector("h1").textContent === "Your SCRIBE account is closed"`))
  await phone(); await sweep("the closed page"); await shot("closed-360"); await desktop()
  const closedApi = await call(tok, "GET", "/documents"); ok("after closing the token is refused with account_closed", closedApi.status === 403 && closedApi.json.code === "account_closed", `${closedApi.status} ${closedApi.json?.code}`)
  const again = await signIn(email); const me = await call(again.access_token, "GET", "/me"); ok("signing in again: the account is closed", me.status === 403 && me.json.code === "account_closed")
  const oth = await call(O.access_token, "GET", `/documents/${odoc.json.id}`); ok("the other user is untouched", oth.status === 200 && oth.json.title === "OTHER USER SECRET")
  await go("/sign-in"); await until(`document.querySelector("input[type=email]")`, "sign-in")
  await setValue("input[type=email]", email); await js(`document.querySelector("form button[type=submit]").click()`)
  await until(`/This account is closed/.test(document.body.textContent)`, "closed account says so", 15000)
  ok("signing in again through the page shows that the account is closed", await js(`/This account is closed/.test(document.body.textContent)`))

  // --- whole-run checks ---
  ok("no access token in any request address", !urls.some((u) => u.includes(tok) || u.includes(again.access_token)))
  const provoked = (e) => /429|Too Many Requests|403|409|422|404|503|Failed to load resource/.test(e)
  const bad = consoleErrors.filter((e) => !provoked(e))
  ok("no console errors beyond provoked responses", bad.length === 0, `${consoleErrors.length} in all; unexplained: ${bad.slice(0, 3).join(" | ")}`)
  console.log("console (all):", JSON.stringify(consoleErrors.slice(0, 12)))
  sock.close()
}

main().catch((e) => { console.log("PASS ERROR", e.message); ok("pass ran to the end", false, e.message) }).finally(() => {
  clearTimeout(hard)
  stop()
  const failed = results.filter((r) => !r.pass).length
  console.log(`\n${results.length - failed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
})

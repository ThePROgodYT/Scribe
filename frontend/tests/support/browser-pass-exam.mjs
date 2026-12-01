/**
 * A headless Chrome pass over the built frontend for the exam pages (M15B), against the exam STUB (exam-stub.ts), with TWO browsers: an examiner and a candidate,
 * each with a profile of its own. Not a test of the real service. It starts what it needs and stops it.
 * Usage: node tests/support/browser-pass-exam.mjs <stub port 3400-3499> <app port 3400-3499> <chrome port A 9400-9499> <chrome port B 9400-9499> <out dir>
 * The app must already be built with NEXT_PUBLIC_SCRIBE_API_URL=http://127.0.0.1:<stub port> and NEXT_PUBLIC_SCRIBE_DEV_AUTH=1.
 * Hard timeout: the whole pass ends after 200 s and everything it started is killed.
 */
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const [stubPort, appPort, portA, portB] = process.argv.slice(2, 6).map(Number)
const out = process.argv[6]
const inR = (n, a, b) => n >= a && n <= b
if (!(inR(stubPort, 3400, 3499) && inR(appPort, 3400, 3499) && inR(portA, 9400, 9499) && inR(portB, 9400, 9499) && out)) { console.error("usage: browser-pass-exam.mjs <3400-3499> <3400-3499> <9400-9499> <9400-9499> <outdir>"); process.exit(2) }
mkdirSync(out, { recursive: true })
const CHROME = process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
const profiles = [mkdtempSync(join(tmpdir(), "scribe-exam-a-")), mkdtempSync(join(tmpdir(), "scribe-exam-b-"))]
const results = []
const ok = (name, pass, note = "") => { results.push({ name, pass, note }); console.log(`${pass ? "PASS" : "FAIL"}  ${name}${note ? `  [${note}]` : ""}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const kids = []
const kill = (child) => { try { if (process.platform === "win32") spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); else child.kill() } catch { /* gone */ } }
const stop = () => { kids.forEach(kill); for (const p of profiles) try { rmSync(p, { recursive: true, force: true }) } catch { /* in use */ } }
const hard = setTimeout(() => { console.log("HARD TIMEOUT"); stop(); process.exit(3) }, 200_000)
const up = async (url, ms = 40000) => { const t = Date.now(); while (Date.now() - t < ms) { try { await fetch(url); return true } catch { await sleep(300) } } return false }
const base = `http://127.0.0.1:${appPort}`
const stubUrl = `http://127.0.0.1:${stubPort}`

async function browser(name, dbg, profile) {
  const chrome = spawn(CHROME, [`--remote-debugging-port=${dbg}`, `--user-data-dir=${profile}`, "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1280,900", "about:blank"], { stdio: "ignore" }); kids.push(chrome)
  let wsUrl = null
  for (let i = 0; i < 60 && !wsUrl; i++) { try { const r = await fetch(`http://127.0.0.1:${dbg}/json/list`); wsUrl = (await r.json()).find((x) => x.type === "page")?.webSocketDebuggerUrl } catch { /* not up */ } await sleep(250) }
  if (!wsUrl) throw new Error(`Chrome ${name} did not start`)
  const sock = new WebSocket(wsUrl)
  await new Promise((r) => sock.addEventListener("open", r, { once: true }))
  let id = 0
  const waiting = new Map()
  const errors = []
  sock.addEventListener("message", (e) => {
    const m = JSON.parse(e.data)
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id) }
    if (m.method === "Runtime.exceptionThrown") errors.push(`EXC ${m.params.exceptionDetails.text} ${m.params.exceptionDetails.exception?.description ?? ""}`.slice(0, 200))
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; waiting.set(i, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result))); sock.send(JSON.stringify({ id: i, method, params })) })
  const js = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value }
  const until = async (expr, what, ms = 10000) => { const t = Date.now(); for (;;) { try { if (await js(`!!(${expr})`)) return true } catch { /* moving */ } if (Date.now() - t > ms) { ok(`${name} waits: ${what}`, false, "timed out"); return false } await sleep(100) } }
  const b = {
    name, send, js, until, errors,
    shot: async (n) => { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(out, `${name}-${n}.png`), Buffer.from(r.data, "base64")) },
    go: async (path) => { await send("Page.navigate", { url: `${base}${path}` }); await sleep(800) },
    setValue: (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement : el.tagName === "SELECT" ? HTMLSelectElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); return true })()`),
    clickText: (text, scope = "document") => js(`(() => { const el = Array.from(${scope}.querySelectorAll("button, [role=tab], a")).find((x) => (x.getAttribute("aria-label") || x.textContent || "").trim() === ${JSON.stringify(text)} || (x.getAttribute("aria-label") || x.textContent || "").trim().startsWith(${JSON.stringify(text)})); if (!el || el.disabled) return false; el.click(); return true })()`),
    key: async (k, vk, mods = 0) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code: k, modifiers: mods, windowsVirtualKeyCode: vk }) },
    phone: () => send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 2, mobile: true }),
    desktop: () => send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }),
    text: () => js("document.body.innerText"),
    small: (scope) => js(`(() => { const bad = []; document.querySelectorAll(${JSON.stringify(scope)}).forEach((el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); if (r.width === 0 || r.height === 0 || s.visibility === "hidden") return; if (el.type === "checkbox") { const l = el.closest("label") || document.querySelector("label[for='" + el.id + "']"); const lr = l && l.getBoundingClientRect(); if (lr && lr.height >= 43.5) return } if (r.height < 43.5 || r.width < 43.5) bad.push((el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40) + " " + Math.round(r.width) + "x" + Math.round(r.height)) }); return bad })()`),
    overflow: () => js("document.documentElement.scrollWidth - document.documentElement.clientWidth"),
  }
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable")
  return b
}

async function signIn(b, email) {
  await b.go("/sign-in")
  await b.until(`document.querySelector("input[type=email]")`, "sign-in form")
  await b.setValue("input[type=email]", email)
  await b.js(`document.querySelector("form button[type=submit]").click()`)
  await b.until(`location.pathname.startsWith("/app")`, "signed in")
}

async function main() {
  const stub = spawn(process.execPath, ["tests/support/exam-stub-server.mjs", String(stubPort), base], { stdio: "ignore" }); kids.push(stub)
  const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(appPort), "-H", "127.0.0.1"], { stdio: "ignore" }); kids.push(app)
  if (!(await up(`${stubUrl}/api/v1/ready`)) || !(await up(`${base}/`))) throw new Error("the stub or the app did not start")
  const post = (path, body) => fetch(`${stubUrl}${path}`, { method: "POST", body: JSON.stringify(body) })
  await post("/__stub/examiner", { email: "examiner@example.test" })
  const A = await browser("examiner", portA, profiles[0])
  const B = await browser("candidate", portB, profiles[1])
  await A.desktop(); await B.desktop()

  // --- the examiner makes the paper and the code
  await signIn(A, "examiner@example.test")
  await A.go("/app/exam")
  await A.until(`document.querySelector("[role=tab]")`, "the exam page")
  ok("examiner: the page has no shell and no sample strip", !/Sample data/.test(await A.text()))
  await A.clickText("Examiner")
  await A.until(`document.getElementById("x-title")`, "the new exam form")
  await A.setValue("#x-title", "Mock paper"); await A.setValue("#x-min", "60")
  await A.clickText("Make the exam")
  await A.until(`document.getElementById("by")`, "the exam page")
  await A.setValue("#by", "Dr Rao")
  for (const q of ["Differentiate x squared.", "Integrate x."]) {
    await A.setValue("#aq-text", q)
    await A.clickText("Add the question")
    await A.until(`document.body.innerText.includes(${JSON.stringify(q)})`, `question ${q}`)
  }
  await A.js(`Array.from(document.querySelectorAll("button")).filter((b) => /^Approve question/.test(b.getAttribute("aria-label") || "")).forEach((b) => b.click())`)
  await A.until(`document.body.innerText.includes("Ready to start") `, "approved")
  await sleep(300)
  await A.js(`Array.from(document.querySelectorAll("button")).filter((b) => /^Approve question/.test(b.getAttribute("aria-label") || "")).forEach((b) => b.click())`)
  await A.until(`!Array.from(document.querySelectorAll("button")).some((b) => /^Approve question/.test(b.getAttribute("aria-label") || ""))`, "both approved")
  await A.clickText("Make a code")
  await A.until(`document.querySelector("[data-exam-code]")`, "the code")
  const code = await A.js(`document.querySelector("[data-exam-code]").textContent`)
  ok("examiner: the code is shown once, then it is gone from the page", code === "PASS-CODE-0042-ABCD" && (await A.clickText("I have noted it")) && !(await A.text()).includes("PASS-CODE"))
  await A.shot("examiner-paper")

  // --- the candidate joins, reads the notice, says ready
  await signIn(B, "cand@example.test")
  await B.go("/app/exam")
  await B.until(`document.getElementById("exam-code")`, "the join form")
  await B.setValue("#exam-code", "WRONG-CODE")
  await B.clickText("Join")
  await B.until(`document.querySelector("[data-exam-code-refused]")`, "the refusal")
  ok("candidate: a wrong code is refused in the one set of words", (await B.js(`document.querySelector("[data-exam-code-refused]").textContent`)) === "This code cannot be used. Ask the examiner for another.")
  await B.setValue("#exam-code", code.toLowerCase().replace(/-/g, " "))
  await B.clickText("Join")
  await B.until(`document.getElementById("understood")`, "the notice")
  ok("candidate: the notice says what is and is not recorded", /What is not recorded/.test(await B.text()) && /No camera and no sound/.test(await B.text()))
  ok("candidate: ready is off until the explicit I understand", await B.js(`Array.from(document.querySelectorAll("button")).find((b) => /I understand: I am ready/.test(b.textContent)).disabled`))
  await B.js(`document.getElementById("understood").click()`)
  await B.clickText("I understand: I am ready")
  await B.until(`document.body.innerText.includes("Waiting for the examiner to start")`, "waiting")
  ok("candidate: the check mark is shown", /Check mark/.test(await B.text()))
  await B.shot("candidate-ready")

  // --- the examiner starts it
  await A.clickText("Refresh")
  await A.until(`/Start…/.test(document.body.innerText) && !Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Start…").disabled`, "start enabled")
  await A.clickText("Start…")
  await A.until(`document.querySelector("[role=alertdialog]")`, "start dialog")
  ok("examiner: starting is confirmed first and says what it closes", /closes everything else in the candidate's account/.test(await A.text()))
  await A.js(`Array.from(document.querySelectorAll("[role=alertdialog] button")).find((b) => b.textContent === "Start the exam").click()`)
  await A.until(`document.body.innerText.includes("Under way")`, "live")

  // --- the candidate: a page that connects, a reload that must ask, a take over
  await B.js(`document.dispatchEvent(new Event("visibilitychange"))`)
  await B.until(`document.getElementById("words")`, "the sitting")
  ok("candidate: the questions come after the start", /Differentiate x squared\./.test(await B.text()))
  await B.go("/app/exam")
  await B.until(`document.querySelector("[data-exam-elsewhere]")`, "connected elsewhere after a reload")
  ok("candidate: after a reload it asks, and explains why", /on this page before it was reloaded/.test(await B.text()))
  await B.clickText("Take over the sitting here")
  await B.until(`document.getElementById("words")`, "the sitting again")

  // --- words, by keyboard, with the token nowhere
  await B.js(`document.getElementById("words").focus()`)
  await B.setValue("#words", "the derivative is two x")
  await B.key("Enter", 13, 2) // Control+Enter
  await B.until(`document.body.innerText.includes("the derivative is two x") && document.querySelector("[data-exam-last]")`, "the answer")
  ok("candidate: Control+Enter sends, the answer is shown, and worked is in words only", /SCRIBE worked on your last words\./.test(await B.text()) && !/Added\./.test(await B.text()))
  await B.setValue("#words", "garble garble")
  await B.js(`document.getElementById("words").focus()`)
  await B.key("Tab", 9)
  ok("candidate: Tab leaves the box (no focus trap) and reaches the send button", await B.js(`document.activeElement && /Send as words/.test(document.activeElement.textContent)`))
  await B.clickText("Send as words")
  await B.until(`/could not work on your last words/.test(document.body.innerText)`, "not worked")
  const stored = await B.js(`JSON.stringify([localStorage, sessionStorage]) + document.cookie + location.href + JSON.stringify(history.state)`)
  ok("candidate: no token, code or words in storage, cookies, address or history", !/pol-|garble|two x|PASS-CODE|PASSCODE/.test(stored), stored.slice(0, 80))
  await B.shot("candidate-sitting")

  // --- offline: words kept, then sent once
  await B.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  await B.js(`window.dispatchEvent(new Event("offline"))`)
  await B.until(`document.querySelector("[data-exam-offline]")`, "offline banner")
  await B.setValue("#words", "written while offline")
  await B.clickText("Send as words")
  await B.until(`document.querySelector("[data-exam-outbox]")`, "the outbox")
  ok("candidate offline: the words are kept on the page with a plain state", /written while offline/.test(await B.text()) && /not yet acknowledged/.test(await B.text()))
  await B.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  await B.js(`window.dispatchEvent(new Event("online"))`)
  await B.until(`!document.querySelector("[data-exam-outbox]")`, "the outbox empties", 20000)
  await B.until(`document.body.innerText.includes("Everything you have given for this question (3)")`, "three entries")
  await B.js(`document.querySelectorAll("details").forEach((d) => { d.open = true })`)
  ok("candidate offline: after the network is back the words arrived once, in order", /3\. Words: written while offline/.test(await B.text()))

  // --- phone width
  await B.phone(); await sleep(400)
  ok("candidate at 360px: no horizontal scroll", (await B.overflow()) <= 0, `overflow ${await B.overflow()}px`)
  const small = await B.small("main button, main select, main textarea, main input[type=text]")
  ok("candidate at 360px: every control is 44px", small.length === 0, small.slice(0, 5).join("; "))
  await B.shot("candidate-360")
  await B.desktop()

  // --- the examiner pauses; the candidate's words go to the late record, truthfully
  await A.clickText("Pause…")
  await A.until(`document.querySelector("[role=alertdialog]")`, "pause dialog")
  await A.setValue("#why", "fire drill")
  await A.js(`Array.from(document.querySelectorAll("[role=alertdialog] button")).find((b) => b.textContent === "Pause the exam").click()`)
  await A.until(`document.body.innerText.includes("Paused")`, "paused")
  await B.js(`document.dispatchEvent(new Event("visibilitychange"))`)
  await B.until(`document.getElementById("words").disabled`, "box closed while paused")
  ok("candidate: paused says so and closes the box", /The exam is paused/.test(await B.text()))
  await A.clickText("Resume…")
  await A.until(`document.querySelector("[role=alertdialog]")`, "resume dialog")
  await A.js(`Array.from(document.querySelectorAll("[role=alertdialog] button")).find((b) => b.textContent === "Resume the exam").click()`)
  await A.until(`document.body.innerText.includes("Under way")`, "live again")

  // --- time runs out on the server: nothing submits itself
  await post("/__stub/advance", { ms: 90 * 60_000 })
  await B.js(`document.dispatchEvent(new Event("visibilitychange"))`)
  await B.until(`/Time is up\\./.test(document.querySelector("[data-exam-assertive]").textContent)`, "time up announced")
  ok("candidate: time_up is announced once, assertively, and the box closes", await B.js(`document.getElementById("words").disabled`))
  ok("candidate: nothing was handed in by itself", !/Your answers are handed in/.test(await B.text()))
  await B.shot("candidate-timeup")

  // --- hand in: two steps, typed
  await B.clickText("Hand in my answers")
  await B.until(`document.querySelector("[role=alertdialog]")`, "hand-in dialog")
  ok("candidate: the hand-in is confirmed by typing, and says which questions are empty", /You have not answered: 2/.test(await B.text()) && await B.js(`Array.from(document.querySelectorAll("[role=alertdialog] button")).find((b) => b.textContent === "Hand in now").disabled`))
  await B.setValue("#hand-typed", "hand in")
  await B.js(`Array.from(document.querySelectorAll("[role=alertdialog] button")).find((b) => b.textContent === "Hand in now").click()`)
  await B.until(`document.querySelector("[data-exam-receipt]")`, "receipt")
  ok("candidate: the receipt is shown after the server says handed in", /Your answers are handed in/.test(await B.text()))
  await B.shot("candidate-receipt")
  await B.go("/app/exam")
  await B.until(`document.getElementById("exam-code") || document.querySelector("[data-exam-receipt]")`, "back at the page")
  ok("candidate: after the hand-in the page is not a sitting any more", await B.js(`!!document.getElementById("exam-code")`))

  // --- the examiner sees no answer, and signs off
  await A.clickText("Refresh")
  await A.until(`document.body.innerText.includes("Handed in")`, "examiner sees handed in")
  await A.setValue("#by", "Dr Rao")
  await A.clickText("Show the log")
  await A.until(`/entries\\./.test(document.body.innerText)`, "the log")
  const exText = await A.text()
  ok("examiner: no answer and no candidate word on the page", !/two x|written while offline|garble/.test(exText))
  await A.clickText("Sign off…")
  await A.until(`document.querySelector("[role=alertdialog]")`, "sign-off dialog")
  await A.js(`Array.from(document.querySelectorAll("[role=alertdialog] button")).find((b) => b.textContent === "Sign off").click()`)
  await A.until(`document.body.innerText.includes("Signed off.")`, "signed off")
  ok("examiner: signed off", true)
  await A.shot("examiner-signed")
  ok("no exceptions in either page", A.errors.length + B.errors.length === 0, [...A.errors, ...B.errors].slice(0, 2).join(" | "))
}

try { await main() } catch (e) { ok("the pass ran to its end", false, String(e.message ?? e).slice(0, 200)) } finally { clearTimeout(hard); stop() }
const failed = results.filter((r) => !r.pass)
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`)
process.exit(failed.length ? 1 : 0)

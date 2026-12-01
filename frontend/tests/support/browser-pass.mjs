/**
 * A headless Chrome pass over the built frontend against the STUB (tests/support/stub-server.mjs). Not a test of the real backend.
 * Usage: node tests/support/browser-pass.mjs <app port 3300-3399> <chrome debugging port 9300-9399> <out dir>
 * Hard timeout: the whole pass ends after 150 s and everything it started is killed.
 */
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const appPort = Number(process.argv[2])
const dbgPort = Number(process.argv[3])
const out = process.argv[4]
if (!(appPort >= 3300 && appPort <= 3399 && dbgPort >= 9300 && dbgPort <= 9399 && out)) { console.error("usage: browser-pass.mjs <3300-3399> <9300-9399> <outdir>"); process.exit(2) }
mkdirSync(out, { recursive: true })
const CHROME = process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
const profile = mkdtempSync(join(tmpdir(), "scribe-pass-"))
const results = []
const ok = (name, pass, note = "") => { results.push({ name, pass, note }); console.log(`${pass ? "PASS" : "FAIL"}  ${name}${note ? `  [${note}]` : ""}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const chrome = spawn(CHROME, [`--remote-debugging-port=${dbgPort}`, `--user-data-dir=${profile}`, "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1280,900", "about:blank"], { stdio: "ignore" })
const stop = () => { try { if (process.platform === "win32") spawn("taskkill", ["/PID", String(chrome.pid), "/T", "/F"], { stdio: "ignore" }); else chrome.kill() } catch { /* gone */ } try { rmSync(profile, { recursive: true, force: true }) } catch { /* in use */ } }
const hard = setTimeout(() => { console.log("HARD TIMEOUT"); stop(); process.exit(3) }, 150_000)

async function ws() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${dbgPort}/json/list`)
      const t = (await r.json()).find((x) => x.type === "page")
      if (t) return t.webSocketDebuggerUrl
    } catch { /* not up yet */ }
    await sleep(250)
  }
  throw new Error("Chrome did not start")
}

async function main() {
  const sock = new WebSocket(await ws())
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
  const go = async (path) => { await send("Page.navigate", { url: `http://127.0.0.1:${appPort}${path}` }); await sleep(600) }
  const setValue = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement : el.tagName === "SELECT" ? HTMLSelectElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); return true })()`)
  const click = (expr) => js(`(() => { const el = ${expr}; if (!el) return false; el.click(); return true })()`)
  const byText = (sel, text) => `Array.from(document.querySelectorAll(${JSON.stringify(sel)})).find((e) => e.textContent.trim() === ${JSON.stringify(text)} || e.getAttribute("aria-label") === ${JSON.stringify(text)})`
  const key = async (k, mods = 0, code = k) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, modifiers: mods, windowsVirtualKeyCode: k === "ArrowDown" ? 40 : k === "ArrowUp" ? 38 : k === "Escape" ? 27 : 0 }) }

  await send("Page.enable"); await send("Runtime.enable")
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })

  // --- sign in (development sign-in against the stub) ---
  await go("/sign-in")
  await until(`document.querySelector("input[type=email]")`, "sign-in form")
  await setValue("input[type=email]", "ada@example.test")
  await js(`document.querySelector("form button[type=submit]").click()`)
  await until(`location.pathname.startsWith("/app")`, "signed in")
  ok("signs in against the stub", (await js("location.pathname")).startsWith("/app"))

  // --- create, then compile with a visible busy state ---
  await go("/app/create")
  await until(`document.querySelector("form[aria-label='New document']")`, "create form")
  const lang = await js(`document.body.textContent.includes("It also reads Tamil in mathematics and physics documents")`)
  ok("create page says which languages work", lang)
  await setValue("input[id$='-title']", "Block on a slope")
  await setValue("select[id$='-subject']", "physics")
  await setValue("textarea", "Force equals mass times acceleration. A block slides down a slope.")
  await js(`document.querySelector("form button[type=submit]").click()`)
  await until(`document.body.textContent.includes("Saved as your words.")`, "saved")
  ok("saved as words, no compile by itself", await js(`!document.body.textContent.includes("Compiled in")`))
  await js(`document.querySelector("[data-compile]").click()`)
  const sawBusy = await until(`document.querySelector("[data-working]")`, "busy state", 3000)
  ok("busy state shows (live region, no stages)", sawBusy && (await js(`document.querySelector("[data-working]").getAttribute("role") === "status" && !/stage|parsing/i.test(document.body.textContent)`)))
  await until(`document.querySelector("[data-compile-result]")`, "compile result")
  ok("compile result in words", (await js(`document.querySelector("[data-compile-result]").textContent`)).includes("Compiled in"))
  await shot("create-compiled")
  await js(`document.querySelector("a[href^='/app/document/']").click()`)
  await until(`location.pathname.startsWith("/app/document/")`, "document page")
  await until(`document.querySelectorAll("[data-obj]").length >= 2`, "objects")

  // --- the document page ---
  await until(`document.querySelector("[data-word='1'] [data-word-state]")?.textContent === "Read"`, "word state loaded")
  ok("words list shows state, kind and way of giving", await js(`(() => { const w = document.querySelector("[data-word='1']"); return !!w && w.querySelector("[data-word-state]").textContent === "Read" && /Dictation/.test(w.querySelector("[data-word-kind]").textContent) })()`))
  ok("verdict as word and icon, conflict check in words with links", await js(`(() => { const c = document.querySelectorAll("[data-obj]"); return /Verified/.test(c[0].textContent) && !!c[0].querySelector("svg") && /Conflict found/.test(c[1].textContent) && /Friction is drawn down the slope/.test(c[1].textContent) })()`))
  ok("a check's link moves focus to the object", (await click(`Array.from(document.querySelectorAll("[data-obj]")[1].querySelectorAll("button")).find((b) => /Equation 1, part/.test(b.textContent))`)) && (await js(`document.activeElement === document.querySelector("[data-obj] [data-focus]")`)))
  // Speak-to-Edit
  const box = `[data-obj] textarea[aria-label^="Type a command for"]`
  await setValue(box, "make it 30")
  await click(`document.querySelector("[data-obj] button[aria-label^='Send command to']")`)
  await until(`document.querySelector("[data-mark='changed']")`, "changed mark")
  ok("command done: changed object marked in words, box cleared", await js(`/Changed by your last action/.test(document.querySelector("[data-mark='changed']").textContent) && document.querySelector(${JSON.stringify(box)}).value === ""`))
  await setValue(box, "change both of them")
  await click(`document.querySelector("[data-obj] button[aria-label^='Send command to']")`)
  await until(`document.querySelector("[data-obj] [role=alert]")`, "refusal")
  ok("refusal read out, command kept", await js(`/That would change two objects/.test(document.querySelector("[data-obj] [role=alert]").textContent) && document.querySelector(${JSON.stringify(box)}).value === "change both of them"`))
  await setValue(box, "replace it with G")
  await click(`document.querySelector("[data-obj] button[aria-label^='Send command to']")`)
  await until(`document.querySelector("[role=alertdialog]")`, "confirmation dialog")
  ok("confirmation dialog traps focus and names the question", await js(`/replaces the whole equation/.test(document.querySelector("[role=alertdialog]").textContent) && document.querySelector("[role=alertdialog]").contains(document.activeElement)`))
  await key("Escape")
  await until(`!document.querySelector("[role=alertdialog]")`, "dialog closed by Escape")
  ok("Escape cancels and focus returns", await js(`!document.querySelector("[role=alertdialog]") && document.querySelector(${JSON.stringify(box)}).value === "replace it with G"`))
  await click(`document.querySelector("[data-obj] button[aria-label^='Send command to']")`)
  await until(`document.querySelector("[role=alertdialog]")`, "dialog again")
  await click(`Array.from(document.querySelectorAll("[role=alertdialog] button")).find((b) => b.textContent === "Yes, do it")`)
  await until(`!document.querySelector("[role=alertdialog]") && /G = 1/.test(document.querySelector("[data-obj]").textContent)`, "confirmed command done")
  ok("confirmed command carried out", await js(`/G = 1/.test(document.querySelector("[data-obj]").textContent)`))
  // microphone
  ok("no microphone claim unless the browser has recognition", await js(`(() => { const has = "SpeechRecognition" in window || "webkitSpeechRecognition" in window; const btn = document.querySelector("button[aria-label$='with the microphone']"); return has ? !!btn : !btn })()`), await js(`"webkitSpeechRecognition" in window ? "this Chrome has recognition: button shown, not clicked" : "no recognition here"`))
  // provenance and speech
  await click(`Array.from(document.querySelectorAll("[data-obj]")[1].querySelectorAll("button")).find((b) => b.textContent === "Where it came from")`)
  await until(`document.querySelector("[data-marked] mark")`, "provenance mark")
  ok("provenance shows the exact span of the words", await js(`document.querySelector("[data-marked] mark").textContent.includes("Force equals mass times")`))
  await click(`document.querySelector("[data-obj] button[aria-label^='Read detailed of']")`)
  await until(`document.querySelector("[data-spoken]")`, "spoken text")
  ok("speech text is visible (reading aloud only on the click)", await js(`document.querySelector("[data-spoken]").textContent.length > 0`))
  // keyboard
  await js(`document.activeElement && document.activeElement.blur()`)
  await key("ArrowDown", 1, "ArrowDown")
  await sleep(150)
  ok("Alt+ArrowDown moves to the first object or question", await js(`!!document.activeElement && !!document.activeElement.closest("[data-nav]")`))
  await click(`document.querySelector("[aria-label='Move around the document'] button:nth-of-type(3)")`)
  await until(`/You are on /.test(document.body.textContent)`, "where am I")
  ok("Where am I answers", await js(`/You are on Equation 1 of 2/.test(document.body.textContent)`))
  await shot("document-1280")

  // --- a mathematics question ---
  await go("/app/create")
  await until(`document.querySelector("form[aria-label='New document']")`, "create form 2")
  await setValue("input[id$='-title']", "Fraction")
  await setValue("select[id$='-subject']", "mathematics")
  await setValue("textarea", "open bracket x plus two close bracket squared divided by x minus one")
  await js(`document.querySelector("form button[type=submit]").click()`)
  await until(`document.querySelector("[data-compile]")`, "saved 2")
  await js(`document.querySelector("[data-compile]").click()`)
  await until(`document.querySelector("[data-compile-result]")`, "compile 2")
  ok("create page says a question needs an answer", await js(`/1 question needs your answer/.test(document.querySelector("[data-compile-result]").textContent)`))
  await js(`document.querySelector("a[href^='/app/document/']").click()`)
  await until(`document.querySelector("[data-question]")`, "question on page")
  ok("question shows two readings as maths with MathML", await js(`(() => { const q = document.querySelector("[data-question]"); return q.querySelectorAll(".katex").length >= 2 && q.querySelectorAll("math").length >= 2 && /Spoken:/.test(q.textContent) && /9 and 8 at x = 2/.test(q.textContent) })()`))
  await shot("question-1280")
  await click(`document.querySelector("[data-question] button[aria-label^='Choose reading 1']")`)
  await until(`!document.querySelector("[data-question]")`, "question answered")
  ok("choosing a reading answers it", await js(`!document.querySelector("[data-question]") && document.activeElement && document.activeElement.id === "objects-title"`))

  // --- narrow screen: shell targets and overflow ---
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 2, mobile: true })
  await sleep(400)
  await go("/app/documents")
  await until(`document.querySelector("header")`, "shell at 360")
  const small = await js(`(() => {
    const bad = []
    const check = (el, label) => { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5)) bad.push(label + " " + Math.round(r.width) + "x" + Math.round(r.height)) }
    document.querySelectorAll("a[aria-label='SCRIBE home']").forEach((e) => check(e, "SCRIBE home"))
    const open = document.querySelector("button[aria-label='Open navigation']"); if (open) check(open, "Open navigation")
    return bad
  })()`)
  ok("SCRIBE home and the open-navigation button are 44px", small.length === 0, small.join("; "))
  await click(`document.querySelector("button[aria-label='Open navigation']")`)
  await sleep(500)
  const nav = await js(`(() => {
    const bad = []
    const side = document.querySelector("aside[aria-label='Main navigation']")
    const check = (el, label) => { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5)) bad.push(label + " " + Math.round(r.width) + "x" + Math.round(r.height)) }
    check(side.querySelector("button[aria-label='Close navigation']"), "Close navigation")
    check(side.querySelector("a[aria-label='SCRIBE home']"), "SCRIBE home")
    side.querySelectorAll("a, button").forEach((a) => check(a, (a.getAttribute("aria-label") || a.textContent).trim().slice(0, 30)))
    return bad
  })()`)
  ok("Close navigation, SCRIBE home and every sidebar link are 44px high at 360px", nav.length === 0, nav.join("; "))
  await shot("shell-360")
  await click(`document.querySelector("button[aria-label='Close navigation']")`)
  const doc = await js(`document.querySelector("a[href^='/app/document/']") && document.querySelector("a[href^='/app/document/']").getAttribute("href")`)
  if (doc) {
    await go(doc)
    await until(`document.querySelector("[data-obj]")`, "document at 360")
    const over = await js(`document.documentElement.scrollWidth - document.documentElement.clientWidth`)
    ok("document page has no horizontal scroll at 360px", over <= 0, `overflow ${over}px`)
    const targets = await js(`(() => {
      const bad = []
      document.querySelectorAll("main a, main button, main select, main textarea, main input:not([type=radio]):not([type=checkbox]), main summary, main [role=switch]").forEach((el) => {
        const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) return
        if (r.height < 43.5 || r.width < 43.5) bad.push((el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40) + " " + Math.round(r.width) + "x" + Math.round(r.height))
      })
      return bad
    })()`)
    ok("controls of the document page at 360px (new and old) are 44px", targets.length === 0, targets.slice(0, 8).join("; "))
    await shot("document-360")
  }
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

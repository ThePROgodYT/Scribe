/**
 * Serves the documents + compiler STUB over HTTP for the headless browser pass (tests/support/browser-pass.mjs). It is a stand-in: see the
 * header of documents-stub.ts. Usage: node tests/support/stub-server.mjs <port> <allowed origin> [--ai] [--delay=ms]
 * Runs under Node's built-in type stripping. Binds to 127.0.0.1 only.
 */
import http from "node:http"
import { createStub } from "./documents-stub.ts"
import { attachPractice } from "./practice-stub.ts"

const port = Number(process.argv[2])
const origin = process.argv[3]
const ai = process.argv.includes("--ai")
const delay = Number((process.argv.find((a) => a.startsWith("--delay=")) ?? "--delay=0").slice(8))
if (!Number.isInteger(port) || port < 3300 || port > 3399 || !origin) { console.error("usage: stub-server.mjs <port 3300-3399> <origin>"); process.exit(2) }

const stub = createStub()
const practice = attachPractice(stub)
if (process.argv.includes("--no-pandoc")) practice.exportOff.docx = practice.exportOff.pdf = "no_pandoc"
stub.hooks.delay = delay
stub.compiler.ai = ai ? { available: true, reason: null } : { available: false, reason: "no_api_key" }
stub.compiler.aiReadings = [{ number: 1, label: "a over b", latex: "\\frac{a}{b}", speech: "a over b" }, { number: 2, label: "a times 1 over b", latex: "a \\cdot \\frac{1}{b}", speech: "a times one over b" }]

const planFor = (d) => {
  const first = d.words[0]?.text ?? ""
  if (d.subject === "mathematics" && /divided by/.test(first)) {
    return {
      objects: [{ key: "p", kind: "paragraph", payload: { text: first }, state: "needs-review", sources: [{ id: 1, span: [0, first.length] }] }],
      words: { 1: { state: "read", say: "Divided by the whole of x minus one, or divided by x and then minus one?" } },
      questions: [{ key: "p", text: "Divided by the whole of x minus one, or divided by x and then minus one?", why: "The readings give different numbers: 9 and 8 at x = 2.",
        readings: [{ number: 1, label: "divided by the whole", latex: "\\frac{(x+2)^2}{x-1}", speech: "x plus two, squared, over x minus one" }, { number: 2, label: "divided by x only", latex: "\\frac{(x+2)^2}{x}-1", speech: "x plus two, squared, over x, minus one" }] }],
    }
  }
  if (d.subject === "humanities") {
    return {
      objects: [{ key: "s", kind: "paragraph", title: "Answer", payload: { text: "The scheme was very big. It was nice." }, state: "needs-review", sources: [{ id: 1, span: [0, first.length] }] }],
      words: { 1: { state: "read", say: "Saved 2 sentences." } },
      changes: [{ id: "cut-1", key: "s", what: "cut", class: "T3", status: "held", before: "It was nice.", after: "", reasons: ["12 words over the limit"], by: "Simulated polish (fixed rules, no AI model)" }],
    }
  }
  return {
    objects: [
      { key: "eq", kind: "equation", payload: { latex: "F = m a", variables: [] }, verdict: "verified", state: "consistent", transform: "T1", actor: "student", sources: [{ id: 1, span: [0, Math.min(first.length, 20)] }],
        checks: [{ checker: "units.dimensions@1", verdict: "verified", detail: "kg m/s^2 is N" }] },
      { key: "p", kind: "paragraph", payload: { text: "A block slides down a slope." }, verdict: "conflict", state: "inconsistent", sources: [{ id: 1, span: [0, first.length] }],
        checks: [{ checker: "fbd.derived-from-claims@1", verdict: "conflict", detail: "Friction is drawn down the slope.", where: [{ key: "eq", part: "friction" }, { text: "friction acts down" }] }] },
    ],
    words: { 1: { state: "read", say: "Saved 2 objects." } },
  }
}
class DefaultPlans extends Map { get(id) { return super.get(id) ?? planFor } }
stub.compiler.plans = new DefaultPlans()
stub.compiler.commands.push(
  { match: /30/, run: () => ({ say: "The angle is now 30 degrees.", apply: ({ obj }) => { obj.payload = { latex: "F = 30", variables: [] }; return { changed: [obj.id] } } }) },
  { match: /replace/, run: () => ({ confirm: "This replaces the whole equation. Go ahead?", say: "Replaced.", apply: ({ obj }) => { obj.payload = { latex: "G = 1", variables: [] }; return { changed: [obj.id] } } }) },
  { match: /both/, run: () => ({ refuse: { reason: "more_than_one", detail: "That would change two objects. Say it for one." } }) },
)
stub.compiler.polish = () => [{ id: "w-1", key: "s", what: "wording", class: "T2", status: "applied", before: "very big", after: "big", reasons: ["a closed rule that keeps the meaning"], by: "Simulated polish (fixed rules, no AI model)" }]

const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type, Idempotency-Key, Accept", "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS", "Access-Control-Expose-Headers": "Content-Disposition, Retry-After, X-Content-SHA256", "Vary": "Origin" }
http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, cors); res.end(); return }
  // Not part of the API: lets the browser pass ask the stub to refuse the next matching call with 429 (the stub does not count calls, see practice-stub.ts B7).
  if (req.method === "POST" && req.url === "/__stub/limit") {
    let raw = ""
    for await (const chunk of req) raw += chunk
    const { match, kind, seconds } = JSON.parse(raw)
    practice.limitNext(new RegExp(match), kind, seconds)
    res.writeHead(204); res.end(); return
  }
  let body = ""
  for await (const chunk of req) body += chunk
  const headers = {}
  for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = String(v)
  const r = await stub.handle({ method: req.method, url: req.url, headers, body: body || null })
  if (r.file) { res.writeHead(r.status, { ...cors, "Content-Type": r.file.type, ...r.headers }); res.end(typeof r.file.data === "string" ? r.file.data : Buffer.from(r.file.data)); return }
  res.writeHead(r.status, { ...cors, "Content-Type": r.status >= 400 ? "application/problem+json" : "application/json", ...r.headers })
  res.end(JSON.stringify(r.body))
}).listen(port, "127.0.0.1", () => console.log(`stub api on ${port}`))

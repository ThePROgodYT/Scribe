/**
 * Serves the exams STUB (exam-stub.ts) over HTTP for the headless browser pass (browser-pass-exam.mjs). A stand-in: see the header of exam-stub.ts.
 * Usage: node tests/support/exam-stub-server.mjs <port 3400-3499> <allowed origin> [--examiner=email]...
 * Binds to 127.0.0.1 only. Besides the API it has two doors that are not part of it, for the pass: POST /__stub/advance {ms} moves the server's clock,
 * and POST /__stub/examiner {email} makes an account an examiner (what `python -m app.api_v1.examiners grant` does on the real service).
 */
import http from "node:http"
import { createExamStub } from "./exam-stub.ts"

const port = Number(process.argv[2])
const origin = process.argv[3]
if (!Number.isInteger(port) || port < 3400 || port > 3499 || !origin) { console.error("usage: exam-stub-server.mjs <port 3400-3499> <origin>"); process.exit(2) }
const stub = createExamStub({ codes: () => "PASS-CODE-0042-ABCD" })
const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type, Idempotency-Key, Accept, X-Scribe-Policy", "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS", "Access-Control-Max-Age": "60" }
http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, cors); res.end(); return }
  let body = ""
  for await (const chunk of req) body += chunk
  if (req.method === "POST" && req.url === "/__stub/advance") { stub.advance(Number(JSON.parse(body).ms)); res.writeHead(204, cors); res.end(); return }
  if (req.method === "POST" && req.url === "/__stub/examiner") { stub.examiners.add(stub.userId(JSON.parse(body).email)); res.writeHead(204, cors); res.end(); return }
  const headers = {}
  for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = String(v)
  const r = await stub.handle({ method: req.method, url: req.url, headers, body: body || null })
  if (r.drop) { req.socket.destroy(); return }
  res.writeHead(r.status, { ...cors, "Content-Type": r.status >= 400 ? "application/problem+json" : "application/json", ...(r.headers ?? {}) })
  res.end(JSON.stringify(r.body))
}).listen(port, "127.0.0.1", () => console.log(`exam stub on ${port}`))

// Bundles the tested TypeScript engine (web/src, unchanged) and the few files here into compiler.generated.mjs for Node, and writes
// golden.json: what the same engine says of every demo script when it is driven directly. render.generated.mjs is the renderers of web/src/core/doc.
//   node build.mjs            (uses the rolldown of web/node_modules)
//   node build.mjs --check    writes nothing; ends with 1 when what is here is stale
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "..", "..")
const { rolldown } = await import(pathToFileURL(createRequire(join(root, "web", "package.json")).resolve("rolldown")).href)
const text = (f) => readFileSync(f, "utf8").replace(/\r\n/g, "\n")
const sha = (s) => createHash("sha256").update(s).digest("hex")
const hashOf = (files) => sha(files.map((f) => `${f}\n${text(join(root, f))}\n`).join(""))

async function bundle(entry, define) {
  const b = await rolldown({ cwd: root, input: join(here, entry), platform: "node", logLevel: "warn", transform: { define } })
  const { output } = await b.generate({ format: "esm", minify: false, comments: false })
  await b.close()
  const files = output.flatMap((o) => Object.keys(o.modules ?? {})).filter((f) => !f.startsWith("\0")).map((f) => relative(root, f).split("\\").join("/"))
  return { code: output.map((o) => o.code).join("\n").replace(/\r\n/g, "\n"), files: [...new Set(files)].sort() }
}

async function worker(entry) {
  const { files } = await bundle(entry, { __SOURCE_HASH__: '""' })
  const hash = hashOf(files)
  const { code } = await bundle(entry, { __SOURCE_HASH__: JSON.stringify(hash) })
  return { files, hash, made: `// GENERATED FILE. Do not edit by hand. Built from web/src and backend/compiler by backend/compiler/build.mjs (rolldown).\n// source-hash: ${hash}\n${code}` }
}

const { files: sources, hash: source_hash, made } = await worker("entry.ts")
const render = await worker("render.ts") // the document renderers, apart from the compiler: they bring KaTeX

const exam = await worker("exam.ts") // the engine in its exam mode, apart from the compiler: the source hash of practice does not move with it

const dir = mkdtempSync(join(tmpdir(), "scribe-golden-"))
const g = await bundle("golden.ts", {})
writeFileSync(join(dir, "golden.mjs"), g.code)
const golden = execFileSync(process.execPath, [join(dir, "golden.mjs")], { maxBuffer: 64 << 20 }).toString("utf8")
const eg = await bundle("examGolden.ts", {})
writeFileSync(join(dir, "exam.mjs"), eg.code)
const examGolden = execFileSync(process.execPath, [join(dir, "exam.mjs")], { maxBuffer: 64 << 20 }).toString("utf8")
rmSync(dir, { recursive: true, force: true })

const manifest = { source_hash, bundle_sha256: sha(made), golden_source_hash: hashOf(g.files), golden_sha256: sha(golden), sources, golden_sources: g.files,
  render_source_hash: render.hash, render_sha256: sha(render.made), render_sources: render.files,
  exam_source_hash: exam.hash, exam_sha256: sha(exam.made), exam_sources: exam.files, exam_golden_source_hash: hashOf(eg.files), exam_golden_sha256: sha(examGolden) }
const out = { "compiler.generated.mjs": made, "render.generated.mjs": render.made, "golden.json": golden, "exam.generated.mjs": exam.made, "exam-golden.json": examGolden, "manifest.json": JSON.stringify(manifest, null, 1) + "\n" }
if (process.argv.includes("--check")) {
  const stale = Object.keys(out).filter((f) => {
    try {
      return text(join(here, f)) !== out[f]
    } catch {
      return true
    }
  })
  console.log(stale.length ? `stale: ${stale.join(", ")}` : "fresh")
  process.exit(stale.length ? 1 : 0)
}
for (const [f, s] of Object.entries(out)) writeFileSync(join(here, f), s)
console.log(`bundle ${made.length} bytes, golden ${golden.length}, ${sources.length} sources, hash ${source_hash.slice(0, 12)}`)

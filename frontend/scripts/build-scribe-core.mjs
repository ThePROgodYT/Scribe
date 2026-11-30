// Bundles the tested core (web/src/core) for the browser demo, without forking it.
// Run:  node scripts/build-scribe-core.mjs      (from frontend/)
// Uses the rolldown already installed in web/node_modules.
import { writeFileSync, mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { join, dirname } from "node:path"
import { pathToFileURL } from "node:url"
import { frontendRoot, repoRoot, sourceHash, sourceFiles } from "./scribe-core-hash.mjs"

const require = createRequire(join(repoRoot, "web", "package.json"))
const { rolldown } = await import(pathToFileURL(require.resolve("rolldown")).href)

const bundle = await rolldown({ input: join(frontendRoot, "scripts", "scribe-core-entry.ts"), platform: "browser", logLevel: "warn" })
const { output } = await bundle.generate({ format: "esm", minify: false })
await bundle.close()
const code = output.filter((o) => o.type === "chunk").map((o) => o.code).join("\n")

const hash = sourceHash()
const header = `// GENERATED FILE. Do not edit by hand.
// Built from web/src/core by frontend/scripts/build-scribe-core.mjs (rolldown). Regenerate with: pnpm run build:core
// source-hash: ${hash}
// sources: ${sourceFiles().length} files (math/*, edit.ts, physics/units.ts, scripts/scribe-core-entry.ts)
// tests/scribe-core.test.ts fails when this hash no longer matches the sources.
`
const out = join(frontendRoot, "lib", "scribe-core", "core.generated.js")
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, header + code)
console.log(`wrote ${out} (${code.length} bytes) hash ${hash.slice(0, 12)}`)

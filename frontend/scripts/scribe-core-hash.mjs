// The source hash of what is bundled into lib/scribe-core/core.generated.js.
// Shared by the build script and by the test that fails when the bundle is stale.
import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
export const frontendRoot = join(here, "..")
export const repoRoot = join(frontendRoot, "..")
const core = join(repoRoot, "web", "src", "core")

export function sourceFiles() {
  const math = readdirSync(join(core, "math")).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts")).map((f) => join(core, "math", f))
  return [join(here, "scribe-core-entry.ts"), ...math, join(core, "edit.ts"), join(core, "physics", "units.ts")].sort()
}

export function sourceHash() {
  const h = createHash("sha256")
  for (const f of sourceFiles()) {
    h.update(relative(repoRoot, f).split("\\").join("/") + "\n")
    h.update(readFileSync(f, "utf8").replace(/\r\n/g, "\n") + "\n")
  }
  return h.digest("hex")
}

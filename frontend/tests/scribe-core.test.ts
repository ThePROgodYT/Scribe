import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { sourceHash, frontendRoot } from "../scripts/scribe-core-hash.mjs"
import { analyse, toLatex, parseMath, speak } from "@/lib/scribe-core"

describe("the browser build of the SCRIBE core", () => {
  it("is not stale: the generated file records the hash of the current sources", () => {
    const head = readFileSync(join(frontendRoot, "lib", "scribe-core", "core.generated.js"), "utf8").split("\n").slice(0, 6).join("\n")
    const recorded = /source-hash: ([0-9a-f]{64})/.exec(head)?.[1]
    expect(recorded, "no source-hash in the header").toBeTruthy()
    expect(recorded, "web/src/core changed: run `pnpm run build:core` in frontend/").toBe(sourceHash())
  })
  it("has a generated-file header", () => {
    const head = readFileSync(join(frontendRoot, "lib", "scribe-core", "core.generated.js"), "utf8").slice(0, 200)
    expect(head).toMatch(/GENERATED FILE/)
  })
  it("is the real core: the real parser and speech", () => {
    const eq = parseMath("f equals m times a")
    expect(toLatex(eq)).toBe("f = m a")
    expect(speak(eq, "structural")).toMatch(/product of two factors/)
    expect(analyse("open bracket x plus two close bracket squared divided by x minus one").material).toBe(true)
  })
})

import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

describe("analytics and build settings", () => {
  const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8")
  it("does not load analytics", () => {
    expect(read("app/layout.tsx")).not.toMatch(/import.*analytics/i)
    expect(JSON.parse(read("package.json")).dependencies).not.toHaveProperty("@vercel/analytics")
  })
  it("no longer ignores type errors at build", () => {
    expect(read("next.config.mjs")).not.toMatch(/ignoreBuildErrors/)
  })
  it("pins the Supabase client exactly", () => {
    expect(JSON.parse(read("package.json")).dependencies["@supabase/auth-js"]).toMatch(/^\d+\.\d+\.\d+$/)
  })
})

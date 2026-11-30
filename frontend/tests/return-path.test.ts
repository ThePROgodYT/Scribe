import { describe, expect, it } from "vitest"
import { safeReturnPath, signInHref } from "@/lib/auth/return-path"

describe("safeReturnPath", () => {
  it("keeps same-origin relative paths, with query and hash", () => {
    expect(safeReturnPath("/app/settings")).toBe("/app/settings")
    expect(safeReturnPath("/app/document/abc?x=1#top")).toBe("/app/document/abc?x=1#top")
  })
  it.each([
    ["//evil.test"], ["///evil.test"], ["/\\evil.test"], ["\\\\evil.test"], ["\\evil.test"],
    ["https://evil.test"], ["http://evil.test/app"], ["javascript:alert(1)"], ["data:text/html,x"], ["evil.test"], [""],
    ["/%2F/evil.test"], ["/%5Cevil.test"], ["/\t/evil.test"], ["/\n/evil.test"], ["/ /evil.test"], ["/%09/evil.test"], ["/%0a/evil.test"],
    ["/app/%E0%A4%A"],
  ])("rejects %j", (raw) => {
    expect(safeReturnPath(raw)).toBe("/app")
  })
  it("rejects missing and non-string input", () => {
    expect(safeReturnPath(null)).toBe("/app")
    expect(safeReturnPath(undefined)).toBe("/app")
    expect(safeReturnPath(42 as unknown as string)).toBe("/app")
    expect(safeReturnPath("/" + "a".repeat(3000))).toBe("/app")
  })
  it("never returns to the sign-in page itself", () => {
    expect(safeReturnPath("/sign-in")).toBe("/app")
    expect(safeReturnPath("/sign-in?next=/app")).toBe("/app")
  })
})

describe("normalisation cannot make a path leave the origin", () => {
  it.each([
    ["/.//evil.example"], ["/app/..//evil.example"], ["/%2e//evil.example"], ["/./%2e//evil.example/x"], ["/app/%2e%2e//evil.example"],
    ["/app/..\/evil.example"], ["/app/%2e%2E/%2f/evil.example"],
  ])("rejects %j", (raw) => {
    expect(safeReturnPath(raw)).toBe("/app")
  })
  it("only returns /app or /app/...", () => {
    expect(safeReturnPath("/documents")).toBe("/app")
    expect(safeReturnPath("/appx")).toBe("/app")
    expect(safeReturnPath("/app/../other")).toBe("/app")
    expect(safeReturnPath("/app/a/../settings")).toBe("/app/settings")
    expect(safeReturnPath("/app")).toBe("/app")
  })
  it("property: any combination stays on the origin and under /app", () => {
    const ORIGIN = "https://scribe.test"
    const parts = [".", "..", "%2e", "%2E%2e", "/", "%2f", "\\", "%5c", "@", ":", "evil.example", "app", "//", "?", "#", " ", "%00"]
    let n = 0
    const check = (raw: string) => {
      const out = safeReturnPath(raw)
      n++
      expect(out === "/app" || out.startsWith("/app/") || out.startsWith("/app?") || out.startsWith("/app#"), raw).toBe(true)
      expect(out.startsWith("//") || out.startsWith("/\\"), raw).toBe(false)
      expect(new URL(out, ORIGIN).origin, raw).toBe(ORIGIN)
      expect(new URL(out, ORIGIN).pathname === "/app" || new URL(out, ORIGIN).pathname.startsWith("/app/"), raw).toBe(true)
    }
    for (const a of parts) for (const b of parts) for (const c of parts) {
      for (const prefix of ["/", "/app/", "/app", "/./"]) check(prefix + a + b + c)
    }
    expect(n).toBeGreaterThan(10000)
  })
})

describe("signInHref", () => {
  it("carries the page and the expiry flag", () => {
    expect(signInHref("/app/settings", true)).toBe("/sign-in?next=%2Fapp%2Fsettings&expired=1")
    expect(signInHref("/app/settings")).toBe("/sign-in?next=%2Fapp%2Fsettings")
  })
  it("drops a return path that would leave the origin", () => {
    expect(signInHref("/.//evil.example")).toBe("/sign-in")
  })
  it("drops a return path that is not safe", () => {
    expect(signInHref("//evil.test")).toBe("/sign-in")
  })
})

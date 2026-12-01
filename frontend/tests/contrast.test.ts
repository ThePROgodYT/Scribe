import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/** WCAG 2.x relative luminance and contrast ratio. The tokens of app/globals.css are read, so a change to them is checked here. */
const lum = (h: string) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

const css = readFileSync("app/globals.css", "utf8")
const block = (open: RegExp) => { const m = open.exec(css)!; const end = css.indexOf("}", m.index); return css.slice(m.index, end) }
const full = (h: string) => (h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h).toLowerCase()
const vars = (b: string) => Object.fromEntries([...b.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,6})/g)].map((m) => [m[1], full(m[2])]))
const light = vars(block(/:root \{/))
const dark = { ...light, ...vars(block(/\.dark \{/)) }
const hcLight = { ...light, ...vars(block(/html\.high-contrast \{/)) }
const hcDark = { ...dark, ...vars(block(/html\.high-contrast\.dark \{/)) }
const modes = { light, dark, "high contrast": hcLight, "high contrast dark": hcDark }
const SURFACES = ["background", "card", "muted", "sidebar", "accent", "secondary"]

describe("the colour tokens (WCAG 1.4.3 text, 1.4.11 non-text)", () => {
  for (const [name, t] of Object.entries(modes)) {
    it(`${name}: text on every surface is at least 4.5:1`, () => {
      for (const s of SURFACES) for (const fg of ["foreground", "muted-foreground"]) expect(ratio(t[fg], t[s]), `${fg} on ${s}`).toBeGreaterThanOrEqual(4.5)
      expect(ratio(t["primary-foreground"], t.primary), "text on a primary button").toBeGreaterThanOrEqual(4.5)
      expect(ratio(t["accent-foreground"], t.accent), "accent text").toBeGreaterThanOrEqual(4.5)
      expect(ratio(t["secondary-foreground"], t.secondary), "secondary text").toBeGreaterThanOrEqual(4.5)
      expect(ratio(t["sidebar-foreground"], t.sidebar), "sidebar text").toBeGreaterThanOrEqual(4.5)
      for (const s of ["background", "card", "muted"]) expect(ratio(t.destructive, t[s]), `destructive text on ${s}`).toBeGreaterThanOrEqual(4.5)
      expect(ratio(t.destructive, name.includes("dark") ? "#3a2323" : "#fbf1f1"), "destructive text in the error box").toBeGreaterThanOrEqual(4.5)
    })
    it(`${name}: the focus ring, the edge of a field and the primary colour are at least 3:1 against the page and the card`, () => {
      for (const s of ["background", "card", "muted"]) {
        expect(ratio(t.ring, t[s]), `ring on ${s}`).toBeGreaterThanOrEqual(3)
        expect(ratio(t.control, t[s]), `field edge on ${s}`).toBeGreaterThanOrEqual(3)
      }
      expect(ratio(t.primary, t.background), "primary on the page").toBeGreaterThanOrEqual(3)
    })
  }
})

describe("the colours written into the components", () => {
  const files: string[] = []
  const walk = (d: string) => { for (const f of readdirSync(d)) { if (["node_modules", ".next"].includes(f)) continue; const p = join(d, f); statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(f) && files.push(p) } }
  for (const d of ["components/scribe", "app"]) walk(d)
  // demo: checked by the axe audit
  const mine = files.filter((f) => !/demo/.test(f))
  const LIGHT = ["#ffffff", "#f7f7f5", "#f0f1f2", "#f5f5f3", "#eef0ff", "#faf6e8", "#fbf1f1", "#fbf3eb"]
  const DARK = ["#171817", "#1e201f", "#292b2a", "#1c1e1d", "#272b42"]
  // text-[#b8c1ff] and the like are written for the dark panel of the landing page (#23283a), which is checked by name below
  const ON_DARK_PANEL = new Set(["#b8c1ff"])
  it("every text colour is at least 4.5:1 on the surfaces it is used on (light colours; dark: variants on the dark surfaces)", () => {
    const bad: string[] = []
    for (const f of mine) {
      const s = readFileSync(f, "utf8")
      for (const m of s.matchAll(/(dark:)?(?:hover:)?text-\[(#[0-9a-fA-F]{6})\]/g)) {
        const hex = m[2].toLowerCase()
        if (ON_DARK_PANEL.has(hex)) continue
        const worst = Math.min(...(m[1] ? DARK : LIGHT).map((b) => ratio(hex, b)))
        if (worst < 4.5) bad.push(`${f} ${m[0]} ${worst.toFixed(2)}`)
      }
    }
    expect(bad).toEqual([])
    expect(ratio("#b8c1ff", "#23283a")).toBeGreaterThanOrEqual(4.5)
  })
  it("no text is faded by an opacity modifier, and none is smaller than 12px", () => {
    const bad: string[] = []
    for (const f of mine) {
      const s = readFileSync(f, "utf8")
      for (const m of s.matchAll(/text-muted-foreground\/\d+|text-\[(?:[0-9]|1[01])px\]/g)) bad.push(`${f} ${m[0]}`)
    }
    expect(bad).toEqual([])
    expect(css).not.toMatch(/\.scribe-kicker \{ font-size: (?:\d|1[01])px/)
  })
})

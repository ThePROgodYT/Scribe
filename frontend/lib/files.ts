/**
 * Saving a file the API made, and reading the one small thing the page needs from a ZIP of one's data. Nothing here keeps a file: the bytes are
 * held in memory by the caller until `saver.save` hands them to the browser, and the object URL is revoked soon after. No token is ever in a URL.
 */

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i

const SPECIAL = new RegExp("[<>:\"|?*\\/\u0000-\u001f\u007f-\u009f]")
/** The file name from a Content-Disposition header: `filename*` (UTF-8) first, else `filename`. Never trusted: pass it through `safeFilename`. */
export function filenameFromDisposition(header: string | null | undefined): string | null {
  if (!header) return null
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header)
  if (star) {
    // The UTF-8 name keeps the title's own letters (Tamil, say), but the service does not clean it: a title of `<b>x</b>` arrives as such. Use it only when it is
    // already a plain name; otherwise the plain `filename=` (which the service has cleaned) is better than a basename cut at a slash.
    try {
      const utf8 = decodeURIComponent(star[1].trim())
      if (!SPECIAL.test(utf8) || !/filename\s*=/i.test(header.replace(star[0], ""))) return utf8
    } catch { /* fall through to the plain name */ }
  }
  const quoted = /filename\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(header)
  if (quoted) return quoted[1].replace(/\\(.)/g, "$1")
  const bare = /filename\s*=\s*([^;]+)/i.exec(header)
  return bare ? bare[1].trim() : null
}

/**
 * A name that is safe to give to the file system: no folders, no control or reserved characters, no leading dot, no Windows device names, at most
 * 100 characters, and always ending in the extension of what was asked for (`ext` without the dot). Falls back to `fallback` (with the extension).
 */
export function safeFilename(raw: string | null | undefined, fallback: string, ext: string): string {
  const dot = `.${ext}`
  let name = (raw ?? "").split(/[\\/]/).pop() ?? ""
  name = name.replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, "").replace(/[<>:"|?*]/g, "_").replace(/\s+/g, " ").trim()
  if (name.toLowerCase().endsWith(dot)) name = name.slice(0, -dot.length)
  name = name.replace(/^[.\s]+/, "").replace(/[.\s]+$/, "")
  if (RESERVED.test(name)) name = `_${name}`
  name = Array.from(name).slice(0, 100).join("").replace(/[.\s]+$/, "")
  return `${name || fallback}${dot}`
}

export async function sha256Hex(bytes: Uint8Array): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return null
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const digest = new Uint8Array(await subtle.digest("SHA-256", copy))
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("")
}

/** The one place that gives bytes to the browser, so that a test can replace it. */
export const saver = {
  save(bytes: Uint8Array, name: string): void {
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    // octet-stream, never the real type: even if something navigated to this URL, an HTML export would be downloaded, not drawn with the app's rights
    const url = URL.createObjectURL(new Blob([copy], { type: "application/octet-stream" }))
    const a = document.createElement("a")
    a.href = url
    a.download = name
    a.rel = "noopener"
    a.style.display = "none"
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  },
}

// --- the about.json of a part of one's data ---------------------------------------------------------------------------------

const u16 = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8)
const u32 = (b: Uint8Array, at: number) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0

/** The bytes of one small file in a ZIP (stored or deflated), or null when it is not there. Throws when the ZIP cannot be read. Not for Zip64. */
export async function readZipEntry(zip: Uint8Array, name: string, maxBytes = 1_000_000): Promise<Uint8Array | null> {
  let end = -1
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65_535); i--) {
    if (u32(zip, i) === 0x06054b50) { end = i; break }
  }
  if (end < 0) throw new Error("not a ZIP")
  const count = u16(zip, end + 10)
  let at = u32(zip, end + 16)
  if (count === 0xffff || at === 0xffffffff) throw new Error("zip64")
  for (let n = 0; n < count; n++) {
    if (at + 46 > zip.length || u32(zip, at) !== 0x02014b50) throw new Error("bad directory")
    const method = u16(zip, at + 10)
    const packed = u32(zip, at + 20)
    const size = u32(zip, at + 24)
    const nameLen = u16(zip, at + 28)
    const next = at + 46 + nameLen + u16(zip, at + 30) + u16(zip, at + 32)
    const local = u32(zip, at + 42)
    const found = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLen))
    if (found === name) {
      if (size > maxBytes || packed > maxBytes) throw new Error("too large")
      if (local + 30 > zip.length || u32(zip, local) !== 0x04034b50) throw new Error("bad entry")
      const start = local + 30 + u16(zip, local + 26) + u16(zip, local + 28)
      const raw = zip.subarray(start, start + packed)
      if (raw.length !== packed) throw new Error("cut short")
      if (method === 0) return raw.slice()
      if (method !== 8 || typeof DecompressionStream === "undefined") throw new Error("cannot inflate")
      const body = new Response(raw as unknown as BodyInit).body
      if (!body) throw new Error("cannot inflate")
      const stream = body.pipeThrough(new DecompressionStream("deflate-raw"))
      const out = new Uint8Array(await new Response(stream).arrayBuffer())
      if (out.length > maxBytes) throw new Error("too large")
      return out
    }
    at = next
  }
  return null
}

export type About = { complete: boolean; next: string | null }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** What a part says about itself: whether it is the last, and where the next begins. null when it cannot be read: the caller says so and never guesses. */
export async function readAbout(zip: Uint8Array): Promise<About | null> {
  try {
    const bytes = await readZipEntry(zip, "about.json")
    if (!bytes) return null
    const v: unknown = JSON.parse(new TextDecoder().decode(bytes))
    if (typeof v !== "object" || v === null) return null
    const r = v as Record<string, unknown>
    if (typeof r.complete !== "boolean") return null
    const next = typeof r.next === "string" && UUID.test(r.next) ? r.next : null
    if (!r.complete && !next) return null
    return { complete: r.complete, next }
  } catch {
    return null
  }
}

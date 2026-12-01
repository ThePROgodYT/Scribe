"use client"

import { useEffect, useId, useRef, useState } from "react"
import { Download, Loader2 } from "lucide-react"
import { Problem } from "@/components/scribe/problem"
import { useSession } from "@/components/scribe/session-provider"
import type { ExportFormat, FileAnswer } from "@/lib/api/client"
import { ApiError } from "@/lib/api/errors"
import { filenameFromDisposition, safeFilename, saver, sha256Hex } from "@/lib/files"
import { isAborted } from "@/lib/documents/messages"

export const FORMATS: { id: ExportFormat; label: string; ext: string; note: string }[] = [
  { id: "docx", label: "Word", ext: "docx", note: "Equations are real Word equations." },
  { id: "pdf", label: "PDF", ext: "pdf", note: "Equations are real equations. The slowest to make. Tamil and some emoji look right but do not copy out as text, so a screen reader may misread them: choose Word for those." },
  { id: "latex", label: "LaTeX", ext: "tex", note: "Plain text for LaTeX. An equation that cannot be checked is written as you typed it." },
  { id: "html", label: "HTML", ext: "html", note: "One web page with nothing in it that runs. An equation that cannot be checked is written as you typed it." },
  { id: "markdown", label: "Markdown", ext: "md", note: "Plain text. An equation that cannot be checked is written as you typed it." },
]

/** What every file states, and what it leaves out. From the contract (backend/README.md, M15A): said before the file is made, not after. */
export const FILE_STATES = [
  "Each object in the order of the document, followed by the word of its verdict (Verified, Consistent, Unchecked, Conflict or Invalid) and who said it. A verdict is not a mark.",
  "A closing section says what was checked and what was not: how many objects have each verdict, what was made or changed by hand and has not been checked, the questions of SCRIBE that are not answered, and any words that could not be read. No fact was checked against any source.",
  "Diagrams and graphs are written as text and tables. No drawing is in the file.",
  "Changes that are still held, rejected or overtaken are only counted. They are not shown, and they are not part of the file.",
  "Wording that a rule or an AI changed is marked where it is, with your own words beside it.",
  "Characters that a file cannot hold are shown as \u{FFFD}, and the file says how many.",
  "It is practice work, not an answer script. Nothing is submitted anywhere.",
]

type Phase =
  | { name: "idle" }
  | { name: "making"; format: ExportFormat }
  | { name: "done"; file: string; bytes: number; format: ExportFormat; typed: number | null }
  | { name: "failed"; error: ApiError }

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"

const sizeWords = (n: number) => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${Math.round(n / 102.4) / 10} KB` : `${Math.round(n / 104857.6) / 10} MB`)

/**
 * Export of one document as a file. The file is made while the page waits (the server stops at 50 seconds), is saved by the browser, and is kept nowhere:
 * not by SCRIBE (no link, no status), not by this page (nothing in storage). The token goes in a header, never in an address.
 */
export function ExportForm({ id, title, version, inBin, onStale, headingRef }: { id: string; title: string; version: number; inBin: boolean; onStale?: () => void; headingRef?: React.Ref<HTMLHeadingElement> }) {
  const { api } = useSession()
  const uid = useId()
  const [format, setFormat] = useState<ExportFormat>("docx")
  const [appendix, setAppendix] = useState(false)
  const [phase, setPhase] = useState<Phase>({ name: "idle" })
  const [seconds, setSeconds] = useState(0)
  const [progress, setProgress] = useState("")
  const [cancelled, setCancelled] = useState(false)
  const [integrity, setIntegrity] = useState(false)
  const run = useRef<AbortController | null>(null)
  useEffect(() => () => run.current?.abort(), [])

  const making = phase.name === "making"
  useEffect(() => {
    if (!making) return
    let s = 0
    setSeconds(0)
    const timer = window.setInterval(() => {
      s += 1
      setSeconds(s)
      if (s % 10 === 0) setProgress(`Still making the file: ${s} seconds. SCRIBE stops it after 50 seconds.`) // a spoken update every ten seconds, not every second
    }, 1000)
    return () => window.clearInterval(timer)
  }, [making])

  const start = async () => {
    if (making) return
    const asked = format
    const spec = FORMATS.find((f) => f.id === asked)!
    run.current?.abort()
    const controller = new AbortController()
    run.current = controller
    setCancelled(false)
    setIntegrity(false)
    setPhase({ name: "making", format: asked })
    setProgress(`Making your ${spec.label} file. This can take up to 50 seconds. Nothing is stored.`)
    try {
      const file: FileAnswer = await api.exports.document(id, version, asked, appendix, { signal: controller.signal })
      if (file.sha256) {
        const have = await sha256Hex(file.bytes)
        if (have !== null && have !== file.sha256.toLowerCase()) { setPhase({ name: "idle" }); setIntegrity(true); setProgress(""); return }
      }
      const name = safeFilename(filenameFromDisposition(file.disposition), "scribe-export", spec.ext)
      saver.save(file.bytes, name)
      setPhase({ name: "done", file: name, bytes: file.bytes.length, format: asked, typed: file.typedEquations })
      setProgress(`The file ${name} was made and saved by your browser.`)
    } catch (e) {
      if (isAborted(e) || controller.signal.aborted) { setPhase({ name: "idle" }); setCancelled(true); setProgress("Cancelled. Nothing was saved."); return }
      const error = e instanceof ApiError ? e : new ApiError("protocol", null)
      setPhase({ name: "failed", error })
      setProgress("")
      if (error.kind === "stale_base") onStale?.()
    } finally {
      if (run.current === controller) run.current = null
    }
  }
  const cancel = () => run.current?.abort()

  const failure = phase.name === "failed" ? phase.error : null
  return (
    <section aria-labelledby={`${uid}-t`} data-export className="rounded-xl border border-border bg-card p-4">
      <h3 id={`${uid}-t`} ref={headingRef} tabIndex={-1} className="text-[15px] font-semibold outline-none">Export “{title}”</h3>
      <p className="mt-1 text-xs text-muted-foreground">Makes one file of this document as it is now (version {version}). The file is made while you wait and is not kept by SCRIBE: there is no link to it.</p>

      <fieldset className="mt-3" disabled={making}>
        <legend className="text-xs font-medium">Format</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {FORMATS.map((f) => (
            <label key={f.id} className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs ${format === f.id ? "border-2 border-[#4458d6]" : "border-border hover:bg-muted"}`}>
              <input type="radio" name={`${uid}-format`} value={f.id} checked={format === f.id} onChange={() => setFormat(f.id)} aria-describedby={`${uid}-fmt`} />
              <span>{f.label} <span className="text-muted-foreground">(.{f.ext})</span></span>
            </label>
          ))}
        </div>
        <p id={`${uid}-fmt`} className="mt-1 text-[11px] text-muted-foreground">{FORMATS.find((f) => f.id === format)?.note}</p>
        <label className="mt-2 inline-flex min-h-11 items-center gap-2 text-xs"><input type="checkbox" checked={appendix} onChange={(e) => setAppendix(e.target.checked)} />Add an appendix: your original words exactly as given, and the list of transformations</label>
      </fieldset>

      <div className="mt-3 rounded-lg bg-muted/40 p-3 text-xs">
        <p className="font-medium">What the file states, and what it leaves out</p>
        <ul className="mt-1 list-disc pl-5 leading-5 text-muted-foreground">{FILE_STATES.map((t) => <li key={t}>{t}</li>)}</ul>
        <p className="mt-1 leading-5 text-muted-foreground">Word and PDF refuse, and say which object, when an equation cannot be made into a real one. The other formats show it as typed.</p>
      </div>

      {inBin && <p className="mt-3 text-xs text-muted-foreground">This document is in the bin. Restore it to export it.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {making
          ? <button type="button" onClick={cancel} className={BTN}>Cancel</button>
          : <button type="button" onClick={() => void start()} disabled={inBin} className={PRIMARY}><Download className="size-3.5" aria-hidden="true" />Make the file</button>}
        {making && <span aria-hidden="true" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />Making the file… {seconds} s</span>}
      </div>

      <div role="status" aria-live="polite" aria-atomic="true" data-export-status className="mt-2 text-xs">{progress}</div>
      {cancelled && <p className="mt-1 text-xs text-muted-foreground">The server may still finish making the file, but nothing is stored, and nothing was saved here.</p>}
      {phase.name === "done" && (
        <div data-export-done className="mt-2 rounded-lg border border-border p-3 text-xs leading-5">
          <p className="font-medium">Saved as {phase.file} ({sizeWords(phase.bytes)}).</p>
          <p className="text-muted-foreground">Your browser put it where it keeps downloads. SCRIBE keeps no copy.{phase.typed ? ` ${phase.typed} ${phase.typed === 1 ? "equation is" : "equations are"} in the file as typed, not as real equations.` : ""}</p>
        </div>
      )}
      {integrity && <p role="alert" data-export-integrity className="mt-2 rounded-lg border border-[#e3b4b4] bg-[#fbf1f1] p-3 text-xs dark:bg-[#3a2323]">The file did not arrive intact: its checksum is not the one the server gave. It was not saved. Make it again.</p>}
      {failure && (
        <Problem error={failure} onRetry={failure.kind === "stale_base" ? undefined : () => void start()} className="mt-2">
          {failure.kind === "stale_base" && <p className="mt-1">The page now shows the current version. Choose the format again, then make the file.</p>}
          {failure.kind === "unparseable" && <p className="mt-1">You can also choose LaTeX, HTML or Markdown, which show the equation as typed.</p>}
          {(failure.kind === "unavailable" || failure.kind === "network" || failure.kind === "timeout" || failure.kind === "server") && <p className="mt-1">Nothing was stored.</p>}
        </Problem>
      )}
    </section>
  )
}

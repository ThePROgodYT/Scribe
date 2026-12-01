"use client"

import { useEffect, useId, useRef, useState } from "react"
import { Download, ShieldAlert } from "lucide-react"
import { Problem } from "@/components/scribe/problem"
import { useAccount } from "@/components/scribe/account-provider"
import { useSession } from "@/components/scribe/session-provider"
import { rememberClosure } from "@/lib/account-closure"
import { ApiError } from "@/lib/api/errors"
import { filenameFromDisposition, readAbout, safeFilename, saver, type About } from "@/lib/files"
import { isAborted } from "@/lib/documents/messages"

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
const FIELD = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-1"
export const CONFIRM_WORDS = "erase my account"

const sizeWords = (n: number) => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${Math.round(n / 102.4) / 10} KB` : `${Math.round(n / 104857.6) / 10} MB`)
const asError = (e: unknown) => (e instanceof ApiError ? e : new ApiError("protocol", null))

type Part = { n: number; name: string; bytes: number; about: About | null }

/** All of one's data as ZIP files, in parts. Each part is saved by the browser and kept nowhere else. The page reads only `about.json` of a part, to know whether there is more. */
function DownloadData({ onDownloaded }: { onDownloaded: () => void }) {
  const { api } = useSession()
  const uid = useId()
  const [parts, setParts] = useState<Part[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [after, setAfter] = useState<string | undefined>(undefined) // the part that was asked for, kept when it failed
  const [message, setMessage] = useState("")
  const run = useRef<AbortController | null>(null)
  useEffect(() => () => run.current?.abort(), [])

  const n = parts.length + 1
  const last = parts.at(-1)
  const nextStart = last?.about && !last.about.complete ? last.about.next ?? undefined : undefined
  const unknown = last !== undefined && last.about === null
  const done = last?.about?.complete === true

  const download = async (from: string | undefined, n: number) => {
    run.current?.abort()
    const c = new AbortController()
    run.current = c
    setBusy(true)
    setError(null)
    setAfter(from)
    setMessage(`Preparing part ${n} of your data. This can take a while. Nothing is stored on the server.`)
    try {
      const file = await api.account.data(from, c.signal)
      const name = `scribe-my-data-part-${n}.zip`
      saver.save(file.bytes, safeFilename(name, "scribe-my-data", "zip"))
      const about = await readAbout(file.bytes)
      setParts((p) => [...p.filter((x) => x.n !== n), { n, name, bytes: file.bytes.length, about }])
      onDownloaded()
      setMessage(about?.complete ? `Part ${n} was saved as ${name}. It was the last part: you have everything.` : about ? `Part ${n} was saved as ${name}. There is more: download the next part.` : `Part ${n} was saved as ${name}.`)
    } catch (e) {
      if (isAborted(e)) { setMessage("Cancelled. Nothing was saved."); return }
      setError(asError(e))
      setMessage("")
    } finally { if (run.current === c) { run.current = null; setBusy(false) } }
  }

  return (
    <section aria-labelledby={`${uid}-t`} data-download className="mt-4 rounded-xl border border-border p-4">
      <h4 id={`${uid}-t`} className="text-xs font-semibold">Download my data</h4>
      <p className="mt-1 text-[11px] leading-4 text-muted-foreground">A ZIP file of everything SCRIBE’s database holds about your account: your profile, settings and consent record, your documents with their words, objects, versions, readings and oral defence sessions, and your knowledge graph. <strong>Not in it:</strong> your sign-in service’s own record of you (your email and password), and backups. A lot of data comes in several parts of about 64 MB; documents that change while you download are each consistent, but the parts are not one moment.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!done && !unknown && (
          <button type="button" disabled={busy} onClick={() => void download(nextStart, n)} className={BTN}><Download className="size-3.5" aria-hidden="true" />{busy ? `Preparing part ${n}…` : parts.length === 0 ? "Download my data" : `Download part ${n}`}</button>
        )}
        {busy && <button type="button" onClick={() => run.current?.abort()} className={BTN}>Cancel</button>}
      </div>
      <div role="status" aria-live="polite" aria-atomic="true" data-download-status className="mt-2 text-xs">{message}</div>
      {parts.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 text-xs">{parts.map((p) => <li key={p.n} data-part={p.n}>Part {p.n}: {p.name} ({sizeWords(p.bytes)}){p.about === null ? ", could not be checked for more parts" : p.about.complete ? ", the last part" : ", more follows"}</li>)}</ul>
      )}
      {unknown && <p data-no-about className="mt-2 text-xs leading-5">SCRIBE could not read the end of part {last!.n} to tell whether there are more parts. Open <code>about.json</code> inside the file: <code>complete: true</code> means it is everything, and otherwise it names where the next part begins.</p>}
      {error && (
        <Problem error={error} onRetry={() => void download(after, n)} retryLabel={`Try part ${n} again`} className="mt-2">
          <p className="mt-1">{parts.length > 0 ? `Parts 1 to ${parts.length} are saved. Part ${n} starts where part ${parts.length} ended.` : "Nothing was saved."}</p>
        </Problem>
      )}
    </section>
  )
}

/** Closing the account. Immediate and final; said before it is done, and typed to be sure. */
function CloseAccount({ downloaded }: { downloaded: boolean }) {
  const { api, signOut } = useSession()
  const { me, reload } = useAccount()
  const uid = useId()
  const [have, setHave] = useState(false)
  const [typed, setTyped] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const ready = have && typed === CONFIRM_WORDS && me !== null
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  const close = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ready || busy || !me) return
    setBusy(true)
    setError(null)
    try {
      const out = await api.account.close(me.version, true)
      rememberClosure(out)
      await signOut({ closed: true })
    } catch (x) {
      if (isAborted(x)) return
      const err = asError(x)
      if (err.kind === "stale_base") reload()
      if (mounted.current) setError(err)
    } finally { if (mounted.current) setBusy(false) }
  }

  return (
    <section id="close" aria-labelledby={`${uid}-t`} data-close className="mt-4 rounded-xl border border-[#e3b4b4] p-4 dark:border-[#5a3a3a]">
      <h4 id={`${uid}-t`} className="flex items-center gap-2 text-xs font-semibold"><ShieldAlert className="size-3.5" aria-hidden="true" />Close my account</h4>
      <p className="mt-1 text-xs font-medium">Closing is immediate and final. There is no waiting period and no way back.</p>
      <dl className="mt-2 flex flex-col gap-2 text-[11px] leading-4 text-muted-foreground">
        <div><dt className="font-medium text-foreground">Deleted at once</dt><dd>Your documents with their words, objects, versions and readings; your oral defence sessions and answers; your knowledge graph and the record of your consent to it; your settings; your display name; and the keys that make repeated requests safe.</dd></div>
        <div><dt className="font-medium text-foreground">Kept</dt><dd>The id of your account and the times it was made and closed, so that the account cannot be opened again by a token that is still valid. A closed account answers “closed” if anyone signs in to it.</dd></div>
        <div><dt className="font-medium text-foreground">Not deleted by this</dt><dd data-sign-in-note>Your sign-in service’s own record of you, with your email, is not deleted: it belongs to the sign-in service, and signing in again opens nothing here. Whoever runs this SCRIBE server has to delete that user in the sign-in service. Backups and the database’s logs keep what they hold until they expire.</dd></div>
        <div><dt className="font-medium text-foreground">No password is asked again</dt><dd>Anyone who is signed in to your account on this device can close it. Close it only from a device you trust.</dd></div>
      </dl>
      <form onSubmit={(e) => void close(e)} className="mt-3 flex flex-col gap-2">
        <label className="inline-flex min-h-11 items-start gap-2 text-xs"><input type="checkbox" checked={have} onChange={(e) => setHave(e.target.checked)} className="mt-1" /><span>I have downloaded my data, or I do not want it.{downloaded ? " (You downloaded it in this page.)" : ""}</span></label>
        <label htmlFor={`${uid}-w`} className="text-xs font-medium">Type “{CONFIRM_WORDS}” to confirm</label>
        <input id={`${uid}-w`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby={`${uid}-h`} className={`${FIELD} min-h-11 max-w-[360px]`} />
        <p id={`${uid}-h`} className="text-[11px] text-muted-foreground">Exactly these words, in lower case. The button stays off until the box above is ticked and the words match.</p>
        {error && (
          <Problem error={error} className="mt-1">
            {error.kind === "stale_base" && <p className="mt-1">Your account details were read again. Check them, then close the account again.</p>}
            <p className="mt-1">Your account was not closed.</p>
          </Problem>
        )}
        <div><button type="submit" disabled={!ready || busy} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[#b84e4e] px-4 text-xs font-medium text-white hover:bg-[#a23d3d] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50">{busy ? "Closing…" : "Close my account for good"}</button></div>
      </form>
    </section>
  )
}

export function YourData() {
  const [downloaded, setDownloaded] = useState(false)
  return (
    <section id="data" className="scribe-panel p-4 sm:p-5" aria-labelledby="your-data-title">
      <h3 id="your-data-title" className="text-sm font-semibold">Your data</h3>
      <p className="mt-1 text-[10px] text-muted-foreground">Take a copy of everything SCRIBE holds about you, or close your account.</p>
      <DownloadData onDownloaded={() => setDownloaded(true)} />
      <CloseAccount downloaded={downloaded} />
    </section>
  )
}

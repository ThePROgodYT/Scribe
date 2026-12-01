"use client"

import { useEffect, useId, useRef, useState } from "react"
import { Plus, X } from "lucide-react"
import { MathView } from "@/components/scribe/object-view"
import { OBJECT_KINDS, type ApiObject, type ObjectKind } from "@/lib/api/documents"
import type { ApiError } from "@/lib/api/errors"
import { KIND_LABEL, isKind, readPayload } from "@/lib/documents/objects"
import { errorWords } from "@/lib/documents/messages"
import { useStoredState } from "@/lib/documents/use-stored-state"

export type FormState = {
  kind: ObjectKind
  text: string; level: string; ordered: boolean; items: string[]; latex: string; vars: { symbol: string; meaning: string; unit: string }[]
  labels: string[]; xl: string; yl: string; points: string; language: string; code: string; notation: string; body: string
  title: string; description: string; spoken: string; after: string
}

export const blankForm = (kind: ObjectKind = "paragraph"): FormState => ({
  kind, text: "", level: "2", ordered: false, items: [""], latex: "", vars: [], labels: [""], xl: "", yl: "", points: "", language: "", code: "", notation: "", body: "",
  title: "", description: "", spoken: "", after: "end",
})

export function formFromObject(o: ApiObject): FormState | null {
  const p = readPayload(o.kind, o.payload)
  if (!p || !isKind(o.kind)) return null
  const f = { ...blankForm(o.kind), title: o.title, description: o.description, spoken: o.spoken_names.join("\n") }
  switch (p.kind) {
    case "paragraph": case "label": f.text = p.text; break
    case "heading": f.text = p.text; f.level = String(p.level); break
    case "list": f.ordered = p.ordered; f.items = p.items.length ? p.items : [""]; break
    case "equation": f.latex = p.latex; f.vars = p.variables.map((v) => ({ symbol: v.symbol, meaning: v.meaning, unit: v.unit ?? "" })); break
    case "diagram": f.labels = p.labels.length ? p.labels : [""]; break
    case "graph": f.xl = p.x_label; f.yl = p.y_label; f.points = p.points.map((q) => `${q.x}, ${q.y}`).join("\n"); break
    case "code": f.language = p.language; f.code = p.code; break
    case "music": f.notation = p.notation; f.body = p.text; break
  }
  return f
}

/** The payload for the API from the form, or what is wrong with it. Nothing the person wrote is trimmed or changed. */
export function payloadFromForm(f: FormState): { ok: true; payload: Record<string, unknown> } | { ok: false; problem: string } {
  switch (f.kind) {
    case "paragraph": case "label": return { ok: true, payload: { text: f.text } }
    case "heading": return { ok: true, payload: { text: f.text, level: Number(f.level) } }
    case "list": return { ok: true, payload: { ordered: f.ordered, items: f.items } }
    case "equation": {
      if (f.latex === "") return { ok: false, problem: "An equation needs its LaTeX." }
      const variables = f.vars.filter((v) => v.symbol || v.meaning || v.unit).map((v) => ({ symbol: v.symbol, meaning: v.meaning, ...(v.unit ? { unit: v.unit } : {}) }))
      return { ok: true, payload: variables.length ? { latex: f.latex, variables } : { latex: f.latex } }
    }
    case "diagram": return { ok: true, payload: { labels: f.labels } }
    case "graph": {
      const points: { x: number; y: number }[] = []
      const lines = f.points.split("\n").filter((l) => l.trim() !== "")
      for (let i = 0; i < lines.length; i++) {
        const m = /^\s*(-?[0-9.eE+-]+)\s*[, \t]\s*(-?[0-9.eE+-]+)\s*$/.exec(lines[i])
        const x = m ? Number(m[1]) : NaN
        const y = m ? Number(m[2]) : NaN
        if (!m || !Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, problem: `Line ${i + 1} of the points is not two numbers, such as 1, 2.5.` }
        points.push({ x, y })
      }
      return { ok: true, payload: { x_label: f.xl, y_label: f.yl, points } }
    }
    case "code": return { ok: true, payload: { language: f.language, code: f.code } }
    case "music": return { ok: true, payload: { notation: f.notation, text: f.body } }
  }
}

const FIELD = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-1"
const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2"

function Rows({ label, values, onChange, multiline = false }: { label: string; values: string[]; onChange: (v: string[]) => void; multiline?: boolean }) {
  const id = useId()
  return (
    <fieldset className="min-w-0">
      <legend className="text-xs font-medium">{label}</legend>
      <ul className="mt-1 flex flex-col gap-1.5">
        {values.map((v, i) => (
          <li key={i} className="flex items-start gap-1.5">
            <label className="sr-only" htmlFor={`${id}-${i}`}>{label} {i + 1}</label>
            {multiline ? <textarea id={`${id}-${i}`} value={v} rows={2} onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))} className={FIELD} />
              : <input id={`${id}-${i}`} value={v} onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))} className={`${FIELD} min-h-11`} />}
            <button type="button" aria-label={`Remove ${label} ${i + 1}`} onClick={() => onChange(values.filter((_, j) => j !== i))} className={`${BTN} size-11 shrink-0 px-0`}><X className="size-4" /></button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => onChange([...values, ""])} className={`${BTN} mt-1.5`}><Plus className="size-3.5" />Add to {label.toLowerCase()}</button>
    </fieldset>
  )
}

type Props = {
  /** Where unsaved input is kept (it must be unique for this form on this document). */
  slot: string
  mode: "add" | "edit"
  initial: FormState
  /** The other objects, to choose a place when adding. */
  places?: { id: string; label: string }[]
  onSubmit: (f: FormState, payload: Record<string, unknown>) => Promise<{ ok: true } | { ok: false; error: ApiError | null; conflict: boolean }>
  onCancel: () => void
  /** Tells the page whether there is input that is not saved, for the warning before leaving. */
  onDirty?: (dirty: boolean) => void
}

export function ObjectForm({ slot, mode, initial, places = [], onSubmit, onCancel, onDirty }: Props) {
  const id = useId()
  const stored = useStoredState<FormState>(slot, initial)
  const f = stored.value
  const set = (patch: Partial<FormState>) => stored.setValue((old) => ({ ...old, ...patch }))
  const dirtyRef = useRef(onDirty)
  dirtyRef.current = onDirty
  useEffect(() => {
    dirtyRef.current?.(stored.dirty)
    return () => dirtyRef.current?.(false)
  }, [stored.dirty])
  const [problem, setProblem] = useState("")
  const [error, setError] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const first = useRef<HTMLFormElement>(null)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (sending.current) return
    const made = payloadFromForm(f)
    if (!made.ok) { setProblem(made.problem); setError(null); return }
    setProblem("")
    sending.current = true
    setBusy(true)
    const r = await onSubmit(f, made.payload)
    sending.current = false
    setBusy(false)
    if (r.ok) stored.reset()
    else setError(r.conflict ? null : r.error)
  }

  const spoken = f.spoken.split("\n").filter((s) => s.trim() !== "")
  return (
    <form ref={first} onSubmit={(e) => void submit(e)} aria-label={mode === "add" ? "Add an object" : "Edit the object"} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      {stored.restored && <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs">Your earlier unsaved input is back.</p>}
      {mode === "add" && (
        <div>
          <label htmlFor={`${id}-kind`} className="text-xs font-medium">Kind</label>
          <select id={`${id}-kind`} value={f.kind} onChange={(e) => set({ kind: e.target.value as ObjectKind })} className={`${FIELD} scribe-select mt-1 min-h-11`}>{OBJECT_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select>
        </div>
      )}

      {(f.kind === "paragraph" || f.kind === "label" || f.kind === "heading") && (
        <div><label htmlFor={`${id}-text`} className="text-xs font-medium">Text</label><textarea id={`${id}-text`} value={f.text} rows={f.kind === "paragraph" ? 5 : 2} onChange={(e) => set({ text: e.target.value })} className={`${FIELD} mt-1`} /></div>
      )}
      {f.kind === "heading" && (
        <div><label htmlFor={`${id}-level`} className="text-xs font-medium">Level</label><select id={`${id}-level`} value={f.level} onChange={(e) => set({ level: e.target.value })} className={`${FIELD} scribe-select mt-1 min-h-11`}><option value="1">1 (largest)</option><option value="2">2</option><option value="3">3</option></select></div>
      )}
      {f.kind === "list" && (
        <>
          <label className="flex min-h-11 items-center gap-2 text-xs"><input type="checkbox" checked={f.ordered} onChange={(e) => set({ ordered: e.target.checked })} className="size-5" />Numbered list</label>
          <Rows label="Items" values={f.items} multiline onChange={(items) => set({ items })} />
        </>
      )}
      {f.kind === "equation" && (
        <>
          <div><label htmlFor={`${id}-latex`} className="text-xs font-medium">LaTeX</label><textarea id={`${id}-latex`} value={f.latex} rows={3} spellCheck={false} onChange={(e) => set({ latex: e.target.value })} className={`${FIELD} mt-1 font-mono`} /></div>
          {f.latex !== "" && <div aria-label="Preview of the equation" className="rounded-lg border border-dashed border-border p-2"><p className="text-[11px] text-muted-foreground">Preview</p><MathView latex={f.latex} /></div>}
          <fieldset><legend className="text-xs font-medium">Variables</legend>
            {f.vars.map((v, i) => (
              <div key={i} className="mt-1.5 grid grid-cols-[1fr_1fr_1fr_auto] items-start gap-1.5 max-sm:grid-cols-2">
                <label className="sr-only" htmlFor={`${id}-vs${i}`}>Symbol of variable {i + 1}</label><input id={`${id}-vs${i}`} placeholder="Symbol" value={v.symbol} onChange={(e) => set({ vars: f.vars.map((x, j) => (j === i ? { ...x, symbol: e.target.value } : x)) })} className={`${FIELD} min-h-11`} />
                <label className="sr-only" htmlFor={`${id}-vm${i}`}>Meaning of variable {i + 1}</label><input id={`${id}-vm${i}`} placeholder="Meaning" value={v.meaning} onChange={(e) => set({ vars: f.vars.map((x, j) => (j === i ? { ...x, meaning: e.target.value } : x)) })} className={`${FIELD} min-h-11`} />
                <label className="sr-only" htmlFor={`${id}-vu${i}`}>Unit of variable {i + 1}</label><input id={`${id}-vu${i}`} placeholder="Unit (optional)" value={v.unit} onChange={(e) => set({ vars: f.vars.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)) })} className={`${FIELD} min-h-11`} />
                <button type="button" aria-label={`Remove variable ${i + 1}`} onClick={() => set({ vars: f.vars.filter((_, j) => j !== i) })} className={`${BTN} size-11 px-0`}><X className="size-4" /></button>
              </div>
            ))}
            <button type="button" onClick={() => set({ vars: [...f.vars, { symbol: "", meaning: "", unit: "" }] })} className={`${BTN} mt-1.5`}><Plus className="size-3.5" />Add a variable</button>
          </fieldset>
        </>
      )}
      {f.kind === "diagram" && <Rows label="Labels" values={f.labels} onChange={(labels) => set({ labels })} />}
      {f.kind === "graph" && (
        <>
          <div><label htmlFor={`${id}-xl`} className="text-xs font-medium">x axis label</label><input id={`${id}-xl`} value={f.xl} onChange={(e) => set({ xl: e.target.value })} className={`${FIELD} mt-1 min-h-11`} /></div>
          <div><label htmlFor={`${id}-yl`} className="text-xs font-medium">y axis label</label><input id={`${id}-yl`} value={f.yl} onChange={(e) => set({ yl: e.target.value })} className={`${FIELD} mt-1 min-h-11`} /></div>
          <div><label htmlFor={`${id}-pts`} className="text-xs font-medium">Points, one per line as x, y</label><textarea id={`${id}-pts`} value={f.points} rows={5} spellCheck={false} onChange={(e) => set({ points: e.target.value })} className={`${FIELD} mt-1 font-mono`} /></div>
        </>
      )}
      {f.kind === "code" && (
        <>
          <div><label htmlFor={`${id}-lang`} className="text-xs font-medium">Language</label><input id={`${id}-lang`} value={f.language} onChange={(e) => set({ language: e.target.value })} className={`${FIELD} mt-1 min-h-11`} /></div>
          <div><label htmlFor={`${id}-code`} className="text-xs font-medium">Code</label><textarea id={`${id}-code`} value={f.code} rows={8} spellCheck={false} onChange={(e) => set({ code: e.target.value })} className={`${FIELD} mt-1 font-mono`} /></div>
        </>
      )}
      {f.kind === "music" && (
        <>
          <div><label htmlFor={`${id}-nota`} className="text-xs font-medium">Notation</label><input id={`${id}-nota`} value={f.notation} onChange={(e) => set({ notation: e.target.value })} className={`${FIELD} mt-1 min-h-11`} /></div>
          <div><label htmlFor={`${id}-body`} className="text-xs font-medium">Music as written</label><textarea id={`${id}-body`} value={f.body} rows={5} spellCheck={false} onChange={(e) => set({ body: e.target.value })} className={`${FIELD} mt-1 font-mono`} /></div>
        </>
      )}

      <details className="rounded-lg border border-border px-3 py-2">
        <summary className="min-h-11 cursor-pointer py-2.5 text-xs font-medium">Title, description and spoken names (optional)</summary>
        <div className="flex flex-col gap-3 pb-2">
          <div><label htmlFor={`${id}-title`} className="text-xs font-medium">Title</label><input id={`${id}-title`} value={f.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} className={`${FIELD} mt-1 min-h-11`} /></div>
          <div><label htmlFor={`${id}-desc`} className="text-xs font-medium">Description</label><textarea id={`${id}-desc`} value={f.description} rows={3} onChange={(e) => set({ description: e.target.value })} className={`${FIELD} mt-1`} /></div>
          <div><label htmlFor={`${id}-spoken`} className="text-xs font-medium">Spoken names, one per line (up to 10)</label><textarea id={`${id}-spoken`} value={f.spoken} rows={3} onChange={(e) => set({ spoken: e.target.value })} className={`${FIELD} mt-1`} />{spoken.length > 10 && <p className="mt-1 text-xs text-[#b84e4e]">That is {spoken.length}; only 10 are allowed.</p>}</div>
        </div>
      </details>

      {mode === "add" && places.length > 0 && (
        <div><label htmlFor={`${id}-after`} className="text-xs font-medium">Place</label>
          <select id={`${id}-after`} value={f.after} onChange={(e) => set({ after: e.target.value })} className={`${FIELD} scribe-select mt-1 min-h-11`}>
            <option value="end">At the end</option><option value="start">At the start</option>
            {places.map((p) => <option key={p.id} value={p.id}>After: {p.label}</option>)}
          </select></div>
      )}

      {(problem || error) && (
        <div role="alert" className="rounded-lg border border-[#e3b4b4] bg-[#fbf1f1] p-3 text-xs text-[#8a2f2f] dark:bg-[#3a2323] dark:text-[#f0b9b9]">
          <p>{problem || errorWords(error)}</p>
          {error?.fields && error.fields.length > 1 && <ul className="mt-1 list-disc pl-4">{error.fields.slice(0, 5).map((p, i) => <li key={i}>{p.field}: {p.message}</li>)}</ul>}
          <p className="mt-1">What you typed is still here.</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="inline-flex min-h-11 items-center rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60">{busy ? "Saving…" : mode === "add" ? "Add object" : "Save changes"}</button>
        <button type="button" onClick={() => { stored.reset(); onCancel() }} className={BTN}>Cancel</button>
      </div>
    </form>
  )
}

"use client"

import { useId, useRef, useState } from "react"
import Link from "next/link"
import { ConfirmDialog } from "@/components/scribe/confirm-dialog"
import { Problem } from "@/components/scribe/problem"
import { ApiError } from "@/lib/api/errors"
import { SUBJECTS } from "@/lib/api/documents"
import type { Evidence, Graph, GraphEdge, GraphNode } from "@/lib/api/practice"
import { subjectName } from "@/lib/documents/labels"
import { timeWords } from "@/lib/documents/objects"
import { EDGE_CHOICE, EDGE_WORD, STATE_NOT, STATE_SHAPE, STATE_WORD, stateOf } from "@/lib/graph"

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-[#4458d6] px-4 text-xs text-white hover:bg-[#384bbf] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
const FIELD = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-1"
export const MARK: Record<string, string> = { none: "◌", encountered: "○", explained: "□", demonstrated: "◇" }

/** Every action of a concept answers with the error it met, or null. The form that asked keeps what was typed. */
export type ConceptActions = {
  edit: (n: GraphNode, changes: { label?: string; subject?: string | null; note?: string }) => Promise<ApiError | null>
  merge: (n: GraphNode, other: GraphNode) => Promise<ApiError | null>
  remove: (n: GraphNode) => Promise<ApiError | null>
  connect: (n: GraphNode, to: string, kind: GraphEdge["kind"], note: string) => Promise<ApiError | null>
  removeEdge: (e: GraphEdge) => Promise<ApiError | null>
  removeEvidence: (e: Evidence) => Promise<ApiError | null>
}

type Confirm = { kind: "merge"; other: GraphNode } | { kind: "delete" } | { kind: "evidence"; item: Evidence } | { kind: "edge"; item: GraphEdge }
type Form = "edit" | "connect" | "merge" | null

function EditForm({ node, actions, onClose }: { node: GraphNode; actions: ConceptActions; onClose: () => void }) {
  const uid = useId()
  const [label, setLabel] = useState(node.label)
  const [subject, setSubject] = useState(node.subject ?? "")
  const [note, setNote] = useState(node.note)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [empty, setEmpty] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (label.trim() === "") { setEmpty(true); return }
    setEmpty(false)
    const changes: { label?: string; subject?: string | null; note?: string } = {}
    if (label.trim() !== node.label) changes.label = label.trim()
    if ((subject || null) !== node.subject) changes.subject = subject || null
    if (note !== node.note) changes.note = note
    if (Object.keys(changes).length === 0) { onClose(); return }
    setBusy(true)
    const err = await actions.edit(node, changes)
    setBusy(false)
    if (err) setError(err)
    else onClose()
  }
  return (
    <form onSubmit={(e) => void submit(e)} aria-label={`Edit ${node.label}`} className="mt-3 flex flex-col gap-2 rounded-lg border border-border p-3">
      <label htmlFor={`${uid}-l`} className="text-xs font-medium">Name (1 to 120 characters)</label>
      <input id={`${uid}-l`} value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} aria-invalid={empty || undefined} className={`${FIELD} min-h-11`} />
      {empty && <p role="alert" className="text-xs">A concept needs a name.</p>}
      <label htmlFor={`${uid}-s`} className="text-xs font-medium">Subject (optional)</label>
      <select id={`${uid}-s`} value={subject} onChange={(e) => setSubject(e.target.value)} className={`${FIELD} scribe-select min-h-11`}><option value="">No subject</option>{SUBJECTS.map((s) => <option key={s} value={s}>{subjectName(s)}</option>)}</select>
      <label htmlFor={`${uid}-n`} className="text-xs font-medium">Your note (up to 2000 characters)</label>
      <textarea id={`${uid}-n`} value={note} rows={3} onChange={(e) => setNote(e.target.value)} className={FIELD} />
      {error && <Problem error={error} className="mt-1" />}
      <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy} className={PRIMARY}>{busy ? "Saving…" : "Save changes"}</button><button type="button" onClick={onClose} className={BTN}>Cancel</button></div>
    </form>
  )
}

function ConnectForm({ node, others, actions, onClose }: { node: GraphNode; others: GraphNode[]; actions: ConceptActions; onClose: () => void }) {
  const uid = useId()
  const [to, setTo] = useState("")
  const [kind, setKind] = useState<GraphEdge["kind"]>("related")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [missing, setMissing] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!to) { setMissing(true); return }
    setMissing(false)
    setBusy(true)
    const err = await actions.connect(node, to, kind, note)
    setBusy(false)
    if (err) setError(err)
    else onClose()
  }
  return (
    <form onSubmit={(e) => void submit(e)} aria-label={`Connect ${node.label} to another concept`} className="mt-3 flex flex-col gap-2 rounded-lg border border-border p-3">
      <p className="text-xs"><span className="font-medium">{node.label}</span> {EDGE_WORD[kind]}…</p>
      <label htmlFor={`${uid}-k`} className="text-xs font-medium">How they are connected</label>
      <select id={`${uid}-k`} value={kind} onChange={(e) => setKind(e.target.value as GraphEdge["kind"])} className={`${FIELD} scribe-select min-h-11`}>{(Object.keys(EDGE_CHOICE) as GraphEdge["kind"][]).map((k) => <option key={k} value={k}>{EDGE_CHOICE[k]}</option>)}</select>
      <label htmlFor={`${uid}-t`} className="text-xs font-medium">The other concept</label>
      <select id={`${uid}-t`} value={to} onChange={(e) => setTo(e.target.value)} aria-invalid={missing || undefined} className={`${FIELD} scribe-select min-h-11`}><option value="">Choose a concept</option>{others.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
      {missing && <p role="alert" className="text-xs">Choose the other concept.</p>}
      <label htmlFor={`${uid}-c`} className="text-xs font-medium">Your note (optional, up to 300 characters)</label>
      <input id={`${uid}-c`} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} className={`${FIELD} min-h-11`} />
      {error && <Problem error={error} className="mt-1" />}
      <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy} className={PRIMARY}>{busy ? "Saving…" : "Add the connection"}</button><button type="button" onClick={onClose} className={BTN}>Cancel</button></div>
    </form>
  )
}

function MergeForm({ node, others, onChoose, onClose }: { node: GraphNode; others: GraphNode[]; onChoose: (o: GraphNode) => void; onClose: () => void }) {
  const uid = useId()
  const [other, setOther] = useState("")
  const [missing, setMissing] = useState(false)
  return (
    <form onSubmit={(e) => { e.preventDefault(); const o = others.find((x) => x.id === other); if (o) onChoose(o); else setMissing(true) }} aria-label={`Merge another concept into ${node.label}`} className="mt-3 flex flex-col gap-2 rounded-lg border border-border p-3">
      <label htmlFor={`${uid}-o`} className="text-xs font-medium">The concept to merge into “{node.label}”</label>
      <select id={`${uid}-o`} value={other} onChange={(e) => setOther(e.target.value)} className={`${FIELD} scribe-select min-h-11`}><option value="">Choose a concept</option>{others.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
      {missing && <p role="alert" className="text-xs">Choose the concept to merge.</p>}
      <p className="text-[11px] text-muted-foreground">You are asked to confirm before anything is merged.</p>
      <div className="flex flex-wrap gap-2"><button type="submit" className={PRIMARY}>Continue</button><button type="button" onClick={onClose} className={BTN}>Cancel</button></div>
    </form>
  )
}

/** One concept: always in the list, with its state in words and shape; its details, evidence (with links to the sources) and every action when it is opened. */
export function Concept({ node, graph, open, editable, actions, onToggle }: { node: GraphNode; graph: Graph; open: boolean; editable: boolean; actions: ConceptActions; onToggle: () => void }) {
  const uid = useId()
  const [form, setForm] = useState<Form>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const state = stateOf(node)
  const others = graph.nodes.filter((o) => o.id !== node.id)
  const names = new Map(graph.nodes.map((n) => [n.id, n.label]))
  const mine = graph.edges.filter((e) => e.from === node.id || e.to === node.id)
  const meaning = state !== "none" ? graph.meaning[state] : undefined

  const run = async (go: () => Promise<ApiError | null>) => {
    setBusy(true)
    setError(null)
    const err = await go()
    setBusy(false)
    if (err) setError(err)
    setConfirm(null)
    return err
  }
  const doConfirm = () => {
    if (!confirm) return
    if (confirm.kind === "merge") void run(() => actions.merge(node, confirm.other))
    else if (confirm.kind === "delete") void run(() => actions.remove(node))
    else if (confirm.kind === "evidence") void run(() => actions.removeEvidence(confirm.item))
    else void run(() => actions.removeEdge(confirm.item))
  }

  return (
    <li data-concept={node.id} data-state={state} className={`rounded-xl border bg-card p-4 ${open ? "border-2 border-[#4458d6]" : "border-border"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 ref={heading} data-focus tabIndex={-1} className="break-words text-[15px] font-semibold outline-none">{node.label}</h4>
          <p data-state-line className="mt-1 text-xs"><span aria-hidden="true">{MARK[state]} </span><span className="font-medium">{STATE_WORD[state]}</span><span className="text-muted-foreground"> · {state === "none" ? STATE_SHAPE[state] : `shown as a ${STATE_SHAPE[state]}`} · {node.counts.encountered + node.counts.explained + node.counts.demonstrated} kept {node.evidence.length === 1 ? "item" : "items"}{node.subject ? ` · ${subjectName(node.subject)}` : ""}</span></p>
        </div>
        <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={`${uid}-d`} aria-label={`${open ? "Hide" : "Show"} details of ${node.label}`} className={BTN}>{open ? "Hide details" : "Show details"}</button>
      </div>
      {open && (
        <div id={`${uid}-d`} className="mt-3 border-t border-border/70 pt-3 text-xs leading-5">
          {state !== "none" && (
            <div data-state-meaning className="rounded-lg bg-muted/40 p-3">
              <p><span className="font-medium">{STATE_WORD[state]}.</span> {meaning}</p>
              <p className="mt-1 text-muted-foreground">{STATE_NOT[state]}</p>
            </div>
          )}
          {node.note && <p className="mt-2 whitespace-pre-wrap break-words"><span className="font-medium">Your note: </span>{node.note}</p>}
          <p className="mt-2 text-muted-foreground">Added <time dateTime={node.added_at}>{timeWords(node.added_at)}</time> · changed <time dateTime={node.updated_at}>{timeWords(node.updated_at)}</time></p>

          <h5 className="mt-3 text-xs font-semibold">Evidence you kept ({node.evidence.length})</h5>
          {node.evidence.length === 0 && <p className="mt-1 text-muted-foreground">Nothing is kept under this concept. Evidence is added only when you choose to keep an answer of an oral defence.</p>}
          <ul className="mt-1 flex flex-col gap-2">
            {node.evidence.map((ev) => (
              <li key={ev.id} data-evidence={ev.id} data-kind={ev.kind} className="rounded-md border border-border/70 p-2">
                <p className="font-medium"><span aria-hidden="true">{MARK[ev.kind]} </span>{STATE_WORD[ev.kind]}: {ev.title || "Untitled"}{ev.verdict ? ` · verdict ${ev.verdict}` : ""}</p>
                <blockquote className="mt-1 whitespace-pre-wrap break-words border-l-2 border-border pl-2 text-muted-foreground">{ev.words}{ev.words_cut ? " … (cut: the whole is in the export)" : ""}</blockquote>
                <p className="mt-1 text-muted-foreground">Source: {ev.session_id ? "an answer of an oral defence" : ev.object_id ? "one of its objects" : "the document"} · kept <time dateTime={ev.kept_at}>{timeWords(ev.kept_at)}</time></p>
                <Link href={`/app/document/${ev.document_id}`} className="inline-flex min-h-11 items-center underline underline-offset-2">Open {ev.document_title || "the document"}</Link>
                <button type="button" onClick={() => setConfirm({ kind: "evidence", item: ev })} aria-label={`Delete this evidence from ${node.label}`} className={`${BTN} mt-1`}>Delete this evidence</button>
              </li>
            ))}
          </ul>

          <h5 className="mt-3 text-xs font-semibold">Connections ({mine.length})</h5>
          {mine.length === 0 && <p className="mt-1 text-muted-foreground">No connections.</p>}
          <ul className="mt-1 flex flex-col gap-1.5">
            {mine.map((e) => (
              <li key={e.id} data-edge={e.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border/70 px-2 py-1">
                <span className="min-w-0 flex-1 break-words">{names.get(e.from) ?? "A concept"} {EDGE_WORD[e.kind]} {names.get(e.to) ?? "another concept"}{e.note ? ` — ${e.note}` : ""}</span>
                <button type="button" onClick={() => setConfirm({ kind: "edge", item: e })} aria-label={`Delete the connection: ${names.get(e.from) ?? "a concept"} ${EDGE_WORD[e.kind]} ${names.get(e.to) ?? "another concept"}`} className={BTN}>Delete</button>
              </li>
            ))}
          </ul>

          {error && <Problem error={error} className="mt-3" />}
          {editable ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => setForm(form === "edit" ? null : "edit")} aria-expanded={form === "edit"} className={BTN}>Edit</button>
              <button type="button" onClick={() => setForm(form === "connect" ? null : "connect")} aria-expanded={form === "connect"} disabled={others.length === 0} className={BTN}>Connect to another concept</button>
              <button type="button" onClick={() => setForm(form === "merge" ? null : "merge")} aria-expanded={form === "merge"} disabled={others.length === 0} className={BTN}>Merge another into this</button>
              <button type="button" onClick={() => setConfirm({ kind: "delete" })} className={BTN}>Delete this concept</button>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2"><p className="w-full text-muted-foreground">The graph is off, so nothing can be changed. You can still delete.</p><button type="button" onClick={() => setConfirm({ kind: "delete" })} className={BTN}>Delete this concept</button></div>
          )}
          {editable && form === "edit" && <EditForm node={node} actions={actions} onClose={() => { setForm(null); window.setTimeout(() => heading.current?.focus(), 0) }} />}
          {editable && form === "connect" && <ConnectForm node={node} others={others} actions={actions} onClose={() => setForm(null)} />}
          {editable && form === "merge" && <MergeForm node={node} others={others} onChoose={(o) => setConfirm({ kind: "merge", other: o })} onClose={() => setForm(null)} />}
        </div>
      )}

      <ConfirmDialog portal open={confirm !== null} tone="danger" busy={busy} onCancel={() => setConfirm(null)} onConfirm={doConfirm} onFocusLost={() => heading.current?.focus()}
        title={confirm?.kind === "merge" ? `Merge “${confirm.other.label}” into “${node.label}”?` : confirm?.kind === "delete" ? `Delete the concept “${node.label}”?` : confirm?.kind === "evidence" ? "Delete this evidence?" : "Delete this connection?"}
        confirmLabel={confirm?.kind === "merge" ? "Merge them" : confirm?.kind === "delete" ? "Delete the concept" : confirm?.kind === "evidence" ? "Delete the evidence" : "Delete the connection"}>
        {confirm?.kind === "merge" && <p>Everything kept under “{confirm.other.label}” ({confirm.other.evidence.length} {confirm.other.evidence.length === 1 ? "piece" : "pieces"} of evidence) and its connections move to “{node.label}”. <strong>The name “{confirm.other.label}”{confirm.other.note ? " and its note" : ""} are not kept: they are gone.</strong> A connection between the two is removed. This cannot be undone.</p>}
        {confirm?.kind === "delete" && <p>This deletes the concept, its {mine.length} {mine.length === 1 ? "connection" : "connections"} and the {node.evidence.length} {node.evidence.length === 1 ? "piece" : "pieces"} of evidence kept under it. Your documents and oral defence sessions are not touched. It cannot be undone.</p>}
        {confirm?.kind === "evidence" && <p>This deletes only this piece of evidence from “{node.label}”: “{confirm.item.title || "Untitled"}”. Your document or session is not touched. It cannot be undone.</p>}
        {confirm?.kind === "edge" && <p>This deletes only the connection between “{names.get(confirm.item.from) ?? "a concept"}” and “{names.get(confirm.item.to) ?? "another concept"}”. Both concepts stay.</p>}
      </ConfirmDialog>
    </li>
  )
}

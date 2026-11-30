"use client"

import { Lock, LockOpen, RotateCcw } from "lucide-react"
import { compareWording, explanationLines, transformations, T_WORDS, type TClass } from "@/lib/demo/model"
import { useCompiled, useDemo } from "@/components/demo/demo-provider"
import { DemoStep } from "@/components/demo/demo-step"
import { Btn, Note, Panel, TruthTag, inputCls, spot } from "@/components/demo/demo-primitives"

const CLASS_TONE: Record<TClass, string> = {
  T0: "border-border bg-muted text-foreground",
  T1: "border-[#b8c4f2] bg-[#eef1ff] text-[#26358f] dark:border-[#4b5599] dark:bg-[#272c52] dark:text-[#cfd5ff]",
  T2: "border-[#b8c4f2] bg-[#eef1ff] text-[#26358f] dark:border-[#4b5599] dark:bg-[#272c52] dark:text-[#cfd5ff]",
  T3: "border-[#e2b3a4] bg-[#fdeee9] text-[#8f2f17] dark:border-[#a2573f] dark:bg-[#43241b] dark:text-[#f3b9a6]",
  T4: "border-[#e2b3a4] bg-[#fdeee9] text-[#8f2f17] dark:border-[#a2573f] dark:bg-[#43241b] dark:text-[#f3b9a6]",
}
const ClassTag = ({ cls }: { cls: TClass }) => <span className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-[12px] font-semibold ${CLASS_TONE[cls]}`}>{cls}</span>

export function DemoSemanticLock() {
  const x = useCompiled()
  const { state, act, readOnly } = useDemo()
  const lock = state.lock
  const tr = x ? transformations(x.c, x.doc) : []
  const open = tr.find((t) => t.id === lock.inspect)
  const preview = x && lock.draft.trim() ? compareWording(x.c, Math.min(lock.draftSentence, x.c.sentences.length - 1), lock.draft.trim()) : null
  return (
    <DemoStep index={5} requires="compiled" lead="Your original words are kept. Every change SCRIBE proposes is listed with a class, and a change that alters a claim is held until you approve it.">
      {x && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Semantic Lock controls">
            <Btn aria-pressed={lock.on} disabled={readOnly} onClick={act.lockToggle}>{lock.on ? <Lock className="size-4" aria-hidden="true" /> : <LockOpen className="size-4" aria-hidden="true" />}Semantic Lock: {lock.on ? "on" : "off"}</Btn>
            <div role="group" aria-label="View" className="flex gap-1.5">
              {(["original", "structured", "compare"] as const).map((v) => <Btn key={v} aria-pressed={lock.view === v} variant={lock.view === v ? "primary" : "secondary"} disabled={readOnly} onClick={() => act.lockView(v)}>{v === "original" ? "Original" : v === "structured" ? "Structured" : "Compare"}</Btn>)}
            </div>
            <Btn spotId="lock-accept" disabled={readOnly} onClick={() => act.lockAccept("all")}>Accept formatting</Btn>
            <Btn disabled={readOnly} onClick={act.lockRestore}><RotateCcw className="size-4" aria-hidden="true" />Restore original</Btn>
          </div>
          <p className="text-[13px] leading-5 text-foreground/90" aria-live="polite">{lock.note || "Choose a view, inspect a change, or try rewording a sentence below."}</p>
          <div className="flex flex-col gap-4 @7xl:grid @7xl:grid-cols-[1fr_1fr_1.25fr] @7xl:items-start @7xl:gap-3">
          <div className={`grid gap-4 @7xl:contents ${lock.view === "compare" ? "@3xl:grid-cols-2" : ""}`}>
            {(lock.view === "original" || lock.view === "compare") && (
              <Panel kicker="Layer A" title="What you wrote">
                <ol className="flex flex-col gap-2 text-[14px] leading-6">{x.c.sentences.map((s) => <li key={s.index} className="rounded-lg border border-border bg-muted/40 px-3 py-2"><span className="mr-1.5 font-semibold">{s.index + 1}.</span>{s.text}</li>)}</ol>
              </Panel>
            )}
            {(lock.view === "structured" || lock.view === "compare") && (
              <Panel kicker="Structured" title={x.doc.explanationMode === "original" ? "Structured form (not adopted: original restored)" : "What SCRIBE structured"}>
                <ul className="flex flex-col gap-2 text-[14px] leading-6">{explanationLines(x.c, { ...x.doc, explanationMode: "structured" }).map((l) => <li key={l.id} className="rounded-lg border border-border bg-card px-3 py-2">{l.text}</li>)}</ul>
              </Panel>
            )}
          </div>
          <div className="grid gap-4 @4xl:grid-cols-2 @7xl:contents">
            <Panel kicker="Transformations" title={`${tr.length} changes, each classed`} className="@7xl:col-start-3 @7xl:row-span-2 @7xl:row-start-1">
              <ul className="flex flex-col gap-2">
                {tr.map((t) => (
                  <li key={t.id}>
                    <button type="button" aria-pressed={lock.inspect === t.id} disabled={readOnly} onClick={() => act.lockInspect(lock.inspect === t.id ? null : t.id)} className={`flex min-h-11 w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left text-[13px] leading-5 ${lock.inspect === t.id ? "border-[#4458d6] bg-accent" : "border-border bg-card hover:bg-muted"}`}>
                      <ClassTag cls={t.cls} />
                      <span className="flex-1">Sentence {t.sentence + 1}: {T_WORDS[t.cls]}</span>
                      {lock.accepted.includes(t.id) && <TruthTag>Accepted</TruthTag>}
                    </button>
                  </li>
                ))}
              </ul>
              {open ? (
                <div className="mt-3 rounded-xl border border-border bg-muted/50 p-3 text-[13px] leading-5" aria-live="polite">
                  <p><strong>Before: </strong>{open.from}</p>
                  <p className="mt-1"><strong>After: </strong>{open.to}</p>
                  <p className="mt-1"><strong>Why {open.cls}: </strong>{open.why}</p>
                </div>
              ) : <p className="mt-3 text-[12px] text-muted-foreground">Select a change to inspect it. T0 to T2 can be accepted as formatting. T3 and T4 never are, without your approval.</p>}
              <details className="demo-optional mt-3 text-[13px]"><summary className="min-h-11 cursor-pointer py-2 font-medium">What the classes mean</summary>
                <ul className="mt-1 flex flex-col gap-1">{(Object.keys(T_WORDS) as TClass[]).map((c) => <li key={c} className="flex items-start gap-2"><ClassTag cls={c} /><span>{T_WORDS[c]}</span></li>)}</ul>
              </details>
            </Panel>
            <Panel kicker="Try it" title="Reword a sentence" className="@7xl:col-span-2 @7xl:col-start-1 @7xl:row-start-2">
              <div className="@7xl:grid @7xl:grid-cols-2 @7xl:gap-6"><div>
              <label htmlFor="lock-sentence" className="text-[13px] font-medium">Sentence to reword</label>
              <select id="lock-sentence" className={`${inputCls} mt-1`} value={lock.draftSentence} disabled={readOnly} onChange={(e) => act.lockDraft(lock.draft, Number(e.target.value))}>
                {x.c.sentences.map((s) => <option key={s.index} value={s.index}>{s.index + 1}. {s.text.slice(0, 48)}…</option>)}
              </select>
              <label htmlFor="lock-draft" className="mt-3 block text-[13px] font-medium">New wording</label>
              <textarea id="lock-draft" {...spot("lock-draft")} rows={2} disabled={readOnly} value={lock.draft} onChange={(e) => act.lockDraft(e.target.value)} className={`${inputCls} mt-1 py-2`} />
              <div className="mt-2 flex flex-wrap gap-2">
                <Btn disabled={readOnly} onClick={() => act.lockDraft("Acceleration is proportional to force.", 1)}>Use an example</Btn>
                <Btn variant="primary" disabled={readOnly || !lock.draft.trim()} onClick={act.lockSubmit}>Check and apply</Btn>
              </div>
              </div><div>
              {preview && <p className="mt-3 text-[13px] leading-5 @7xl:mt-0"><ClassTag cls={preview.cls} /> <strong>Claim comparison:</strong> {preview.reasons.join(" ")}</p>}
              {lock.held.length > 0 && (
                <ul className="mt-3 flex flex-col gap-2" aria-label="Held changes">
                  {lock.held.map((h) => (
                    <li key={h.id} className="rounded-xl border border-[#e2b3a4] bg-[#fdeee9] p-3 text-[13px] leading-5 text-[#6e2310] dark:border-[#a2573f] dark:bg-[#43241b] dark:text-[#f6c8b9]">
                      <p><strong>Held ({h.cls}), waiting for your approval:</strong> &ldquo;{h.text}&rdquo; for sentence {h.sentence + 1}.</p>
                      <p className="mt-1">{h.reasons.join(" ")}</p>
                      <div className="mt-2 flex gap-2"><Btn disabled={readOnly} onClick={() => act.lockApprove(h.id)}>Approve</Btn><Btn disabled={readOnly} onClick={() => act.lockReject(h.id)}>Reject</Btn></div>
                    </li>
                  ))}
                </ul>
              )}
              <div className="demo-optional mt-3"><Note>The comparison reads the claims in both wordings (an assumption, a relationship, a unit). If a claim is dropped, added or changed, the class rises to T3 or T4.</Note></div>
              </div></div>
            </Panel>
          </div>
          </div>
        </div>
      )}
    </DemoStep>
  )
}

"use client"

import Link from "next/link"
import { ArrowRight, Download, Lock } from "lucide-react"
import { Brand } from "@/components/scribe/primitives"
import { EXPORT_INFO, UNAVAILABLE_EXPORTS, UNAVAILABLE_REASON, buildExport, type ExportKind } from "@/lib/demo/exports"
import { explanationLines, graphSeries, validationChecks } from "@/lib/demo/model"
import { equationLatex, speakEquation } from "@/lib/demo/speech"
import { useCompiled, useDemo } from "@/components/demo/demo-provider"
import { DemoStep } from "@/components/demo/demo-step"
import { DemoDiagram } from "@/components/demo/demo-diagram"
import { GraphSvg } from "@/components/demo/demo-graph"
import { Btn, Equation, Note, Panel, StatusBadge, TruthTag } from "@/components/demo/demo-primitives"

export function downloadText(file: { filename: string; mime: string; text: string }) {
  const url = URL.createObjectURL(new Blob([file.text], { type: `${file.mime};charset=utf-8` }))
  const a = document.createElement("a")
  a.href = url
  a.download = file.filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const A11Y = ["Every control works by keyboard, with visible focus and 44 px targets", "Announcements are live-region text; the equation is read at three levels", "A screen curtain proves it works without sight. No sound unless you ask"]

export function DemoWorkspace() {
  const x = useCompiled()
  const { state, act, readOnly } = useDemo()
  const exportKinds: ExportKind[] = ["markdown", "html", "latex"]
  const series = x ? graphSeries(x.doc.eq, x.doc.graph) : null
  const checks = x ? validationChecks(x.c, x.doc) : []
  const counts = { passed: 0, problem: 0, "not-checked": 0, demo: 0, note: 0 }
  for (const k of checks) counts[k.status]++
  return (
    <DemoStep index={11} requires="compiled" lead="Everything from one explanation, in one place, with exports made from this live state.">
      {x && state.endCard && (
        <div className="demo-endcard flex min-h-[420px] flex-col items-center justify-center gap-6 rounded-3xl bg-[#23283a] p-10 text-center text-white">
          <span className="[&_a]:min-h-11 scale-150"><Brand light /></span>
          <p className="text-[40px] font-semibold leading-tight tracking-[-.04em] @3xl:text-[56px]">Think it. Explain it. SCRIBE it.</p>
          <Link href="/sign-in" className="inline-flex min-h-14 items-center gap-2 rounded-2xl bg-white px-8 text-[20px] font-semibold text-[#25283a] hover:bg-[#f1f2ff]">Start creating <ArrowRight className="size-5" aria-hidden="true" /></Link>
          <button type="button" onClick={() => act.endCard(false)} className="demo-optional min-h-11 text-[14px] text-white/80 underline underline-offset-4">Back to the workspace</button>
        </div>
      )}
      {x && !state.endCard && (
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 @4xl:grid-cols-3 @7xl:grid-cols-4">
            <Panel kicker="Answer" title="Structured explanation" className="@4xl:col-span-2">
              <ul className="flex flex-col gap-1.5 text-[14px] leading-6">{explanationLines(x.c, x.doc).map((l) => <li key={l.id}>{l.text}</li>)}</ul>
              {x.doc.eq ? <div className="mt-2 flex flex-wrap items-center gap-x-6"><Equation latex={equationLatex(x.doc.eq)} /><p className="text-[14px]"><strong>Spoken: </strong>{speakEquation(x.doc.eq, "brief")}</p></div> : <div className="mt-2"><Note tone="warn">No equation: your text does not state F = ma.</Note></div>}
            </Panel>
            <Panel kicker="Diagram" title="Force on an object"><DemoDiagram showText={false} /></Panel>
            <Panel kicker="Graph" title={x.doc.graph.massModel === "constant" ? `Constant mass, ${x.doc.graph.mass} kg` : "Changing mass (planted)"}>
              {series ? <GraphSvg points={series} changing={x.doc.graph.massModel === "changing"} label="Acceleration against force" /> : <Note tone="warn">No graph.</Note>}
            </Panel>
            <Panel kicker="Validation" title={`${counts.passed} passed · ${counts.problem} problem${counts.problem === 1 ? "" : "s"}`}>
              <ul className="flex flex-col gap-1.5" aria-label="Validation summary">
                {(["passed", "problem", "not-checked", "demo", "note"] as const).filter((k) => counts[k] > 0).map((k) => <li key={k} className="flex items-center justify-between gap-2 text-[13px]"><StatusBadge status={k} /><span>{counts[k]} check{counts[k] === 1 ? "" : "s"}</span></li>)}
              </ul>
              <p className="demo-optional mt-2 text-[12px] text-muted-foreground">{checks.map((k) => k.title).join(" · ")}</p>
            </Panel>
            <Panel kicker="Semantic Lock and accessibility" title={`Lock ${state.lock.on ? "on" : "off"}`} actions={<Lock className="size-4 text-muted-foreground" aria-hidden="true" />}>
              <p className="text-[13px] leading-5">{state.lock.held.length ? `${state.lock.held.length} change${state.lock.held.length > 1 ? "s" : ""} held for your approval.` : "No change is waiting for approval."} {state.lock.accepted.length} formatting change{state.lock.accepted.length === 1 ? "" : "s"} accepted. Your original words are kept.</p>
              <ul className="mt-2 list-disc pl-5 text-[13px] leading-5">{A11Y.map((a) => <li key={a}>{a}</li>)}</ul>
            </Panel>
            <Panel kicker="Export" title="Download what you made" className="@4xl:col-span-3 @7xl:col-span-2" actions={<TruthTag>Made offline, from this page</TruthTag>}>
              <div className="flex flex-wrap gap-2">
                {exportKinds.map((k) => (
                  <Btn key={k} spotId={`export-${k}`} disabled={readOnly} onClick={() => { act.exportPrepare(k); downloadText(buildExport(k, state)) }}><Download className="size-4" aria-hidden="true" />{EXPORT_INFO[k].label} (.{EXPORT_INFO[k].ext})</Btn>
                ))}
                {UNAVAILABLE_EXPORTS.map((k) => <Btn key={k} aria-disabled="true" disabled className="opacity-60">{k}</Btn>)}
              </div>
              <p className="mt-2 text-[12px] leading-5 text-muted-foreground">{UNAVAILABLE_EXPORTS.join(" and ")}: {UNAVAILABLE_REASON}</p>
              <p className="mt-2 text-[13px]" aria-live="polite">{state.lastExport ? <>Prepared <strong>{EXPORT_INFO[state.lastExport.kind as ExportKind].label}</strong>: {state.lastExport.bytes} bytes. Starts: <code className="break-all text-[12px]">{state.lastExport.preview.slice(0, 90).replace(/[\r\n\t ]+/g, " ")}…</code></> : "Choose a format. The file is built in this page from the state you see, and nothing is uploaded."}</p>
            </Panel>
          </div>
          <div className="flex flex-col items-start gap-3 rounded-2xl bg-[#23283a] p-5 text-white @3xl:flex-row @3xl:items-center @3xl:justify-between">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <span className="[&_a]:min-h-11"><Brand light /></span>
              <p className="text-[22px] font-semibold tracking-[-.03em]">Think it. Explain it. SCRIBE it.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => act.endCard(true)} className="min-h-11 rounded-xl border border-white/40 px-4 text-[15px] font-medium text-white hover:bg-white/10">Show the end card</button><Link href="/sign-in" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-5 text-[15px] font-semibold text-[#25283a] hover:bg-[#f1f2ff]">Start creating <ArrowRight className="size-4" aria-hidden="true" /></Link></div>
          </div>
        </div>
      )}
    </DemoStep>
  )
}

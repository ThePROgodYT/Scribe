"use client"

import { Redo2, Undo2 } from "lucide-react"
import { fingerprints, OBJECT_LABEL } from "@/lib/demo/model"
import { EXAMPLE_COMMAND } from "@/lib/demo/commands"
import { equationLatex, speakEquation } from "@/lib/demo/speech"
import { OBJECT_IDS } from "@/lib/demo/types"
import { useCompiled, useDemo } from "@/components/demo/demo-provider"
import { DemoStep } from "@/components/demo/demo-step"
import { Btn, Equation, Note, Panel, StatusBadge, TruthTag, inputCls, spot } from "@/components/demo/demo-primitives"

/** Step 8, and the command box that the eyes-free workspace also uses. */
export function CommandBox({ source }: { source: "editor" | "eyes" }) {
  const { state, act, readOnly } = useDemo()
  const id = `cmd-${source}`
  return (
    <form onSubmit={(e) => { e.preventDefault(); act.cmdRun(state.command, source) }} className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[13px] font-medium">Type a command</label>
      <div className="flex flex-wrap gap-2">
        <input id={id} {...spot("command")} value={state.command} disabled={readOnly} onChange={(e) => act.cmdDraft(e.target.value)} placeholder={EXAMPLE_COMMAND} className={`${inputCls} min-w-0 flex-1 basis-[16rem]`} autoComplete="off" />
        <Btn type="submit" variant="primary" disabled={readOnly || !state.command.trim()}>Run</Btn>
      </div>
      <div className="flex flex-wrap gap-2">
        <Btn disabled={readOnly} onClick={() => act.cmdDraft(EXAMPLE_COMMAND)}>Use the example command</Btn>
        <Btn spotId="undo" disabled={readOnly || state.past.length === 0} onClick={act.undo}><Undo2 className="size-4" aria-hidden="true" />Undo</Btn>
        <Btn disabled={readOnly || state.future.length === 0} onClick={act.redo}><Redo2 className="size-4" aria-hidden="true" />Redo</Btn>
      </div>
    </form>
  )
}

export function DemoObjectEditor() {
  const x = useCompiled()
  const { state } = useDemo()
  const last = state.cmdLog.filter((c) => c.source === "editor").at(-1)
  const fp = x ? fingerprints(x.c, x.doc) : null
  // the heading is read from the last edit, so it never says more than the table under it
  const changed = state.lastEdit?.changed ?? []
  const proofTitle = !state.lastEdit ? "No edit yet" : changed.length === 1 ? `Only the ${OBJECT_LABEL[changed[0]].toLowerCase()} changed` : changed.length === 0 ? "Nothing changed" : `${changed.length} objects changed`
  return (
    <DemoStep index={7} requires="equation" lead="A command names the equation and changes only the equation. The proof is below: every other object keeps its version and fingerprint.">
      {x && fp && (
        <div className="grid gap-4 @4xl:grid-cols-[1fr_1fr]">
          <div className="flex flex-col gap-4">
            <Panel kicker="Equation object" title={`Version ${x.doc.versions.equation}`} actions={<TruthTag>fingerprint {fp.equation.h.slice(0, 8)}</TruthTag>}>
              {x.doc.eq && <Equation latex={equationLatex(x.doc.eq)} label="The equation" />}
              {x.doc.eq && <p className="text-[14px]"><strong>Spoken: </strong>{speakEquation(x.doc.eq, "brief")}</p>}
            </Panel>
            <Panel kicker="Speak-to-Edit" title="Typed command">
              <CommandBox source="editor" />
              <div className="mt-3 min-h-[3.5rem]" aria-live="polite">
                {last ? (
                  <div className="rounded-xl border border-border bg-muted/50 p-3 text-[13px] leading-5">
                    <p className="mb-1"><StatusBadge status={last.outcome === "applied" ? "passed" : last.outcome === "refused" ? "problem" : "note"} label={last.outcome === "applied" ? "Applied" : last.outcome === "refused" ? "Refused, nothing changed" : "Information"} /></p>
                    <p><strong>Your command: </strong>{last.text}</p>
                    <p className="mt-1">{last.message}</p>
                  </div>
                ) : <p className="text-[13px] text-muted-foreground">Unknown commands are refused in words. SCRIBE never guesses.</p>}
              </div>
            </Panel>
          </div>
          <div className="flex flex-col gap-4">
            <Panel kicker="Proof" title={`Last edit: ${proofTitle.charAt(0).toLowerCase()}${proofTitle.slice(1)}`}>
              <table className="w-full border-collapse text-left text-[13px]">
                <caption className="sr-only">Version and fingerprint of every object, before and after the last edit</caption>
                <thead><tr className="border-b border-border"><th scope="col" className="py-1.5 pr-2">Object</th><th scope="col" className="py-1.5 pr-2">Before</th><th scope="col" className="py-1.5 pr-2">Now</th><th scope="col" className="py-1.5">Result</th></tr></thead>
                <tbody>
                  {OBJECT_IDS.map((id) => {
                    const before = state.lastEdit?.before[id] ?? fp[id]
                    const after = fp[id]
                    const changed = state.lastEdit ? state.lastEdit.changed.includes(id) : false
                    return (
                      <tr key={id} className="border-b border-border/60">
                        <th scope="row" className="py-2 pr-2 font-medium">{OBJECT_LABEL[id]}</th>
                        <td className="py-2 pr-2 font-mono text-[12px]">v{before.v} {before.h.slice(0, 8)}</td>
                        <td className="py-2 pr-2 font-mono text-[12px]">v{after.v} {after.h.slice(0, 8)}</td>
                        <td className="py-2">{state.lastEdit ? (changed ? <strong>Changed</strong> : "Unchanged") : "No edit yet"}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <p className="mt-2 text-[12px] leading-5 text-muted-foreground">Fingerprints are 64-bit content fingerprints (cyrb53). They show that content changed. They are not cryptographic hashes.</p>
              {state.lastEdit && <p className="mt-2 text-[13px]" aria-live="polite"><strong>Last edit: </strong>{state.lastEdit.label}</p>}
            </Panel>
            <Panel kicker="History" title={`${state.past.length} edit${state.past.length === 1 ? "" : "s"} to undo, ${state.future.length} to redo`}>
              <ol className="flex flex-col gap-1 text-[13px]" aria-label="Edit history">
                {state.past.length === 0 && <li className="text-muted-foreground">No edits yet.</li>}
                {state.past.map((p, i) => <li key={i}>{i + 1}. {p.label}</li>)}
              </ol>
            </Panel>
            <Note>Part edits also work, for example &ldquo;Change the denominator to m plus one&rdquo;. SCRIBE applies it, then the real unit checker flags that m plus one mixes kilograms with a bare number.</Note>
          </div>
        </div>
      )}
    </DemoStep>
  )
}

"use client"

import { useMemo } from "react"
import katex from "katex"
import type { ApiObject } from "@/lib/api/documents"
import { readPayload, showAsText } from "@/lib/documents/objects"

/** An equation by KaTeX, with MathML for screen readers. The LaTeX stays visible as text. KaTeX escapes what it draws; `trust` stays off. */
export function MathView({ latex }: { latex: string }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex, { throwOnError: false, output: "htmlAndMathml", displayMode: true, trust: false, strict: "ignore", maxExpand: 1000, maxSize: 50 })
    } catch {
      return null // not rendered: the source below is still shown, as text
    }
  }, [latex])
  return (
    <div>
      {html ? <div className="overflow-x-auto py-1" dangerouslySetInnerHTML={{ __html: html }} /> : <p className="text-xs text-muted-foreground">This equation could not be drawn.</p>}
      <p className="mt-1 break-words text-[11px] text-muted-foreground">LaTeX: <code className="whitespace-pre-wrap break-all">{latex}</code></p>
    </div>
  )
}

function GraphView({ p }: { p: { x_label: string; y_label: string; points: { x: number; y: number }[] } }) {
  const pts = p.points
  const W = 320
  const H = 160
  const xs = pts.map((q) => q.x)
  const ys = pts.map((q) => q.y)
  const lo = (a: number[]) => Math.min(...a)
  const hi = (a: number[]) => Math.max(...a)
  const sx = (x: number) => 24 + ((x - lo(xs)) / ((hi(xs) - lo(xs)) || 1)) * (W - 36)
  const sy = (y: number) => H - 20 - ((y - lo(ys)) / ((hi(ys) - lo(ys)) || 1)) * (H - 36)
  const shown = pts.slice(0, 20)
  return (
    <div>
      <p className="text-xs text-muted-foreground">x: {p.x_label || "(no label)"}; y: {p.y_label || "(no label)"}; {pts.length} {pts.length === 1 ? "point" : "points"}</p>
      {pts.length > 0 && (
        <svg role="img" aria-label={`Line through ${pts.length} points, x is ${p.x_label || "unlabelled"}, y is ${p.y_label || "unlabelled"}`} viewBox={`0 0 ${W} ${H}`} className="mt-2 h-auto w-full max-w-[360px] rounded-lg border border-border bg-background">
          <polyline fill="none" stroke="#4458d6" strokeWidth="1.5" points={pts.slice(0, 1000).map((q) => `${sx(q.x).toFixed(1)},${sy(q.y).toFixed(1)}`).join(" ")} />
          {pts.slice(0, 200).map((q, i) => <circle key={i} cx={sx(q.x)} cy={sy(q.y)} r="2" fill="#4458d6" />)}
        </svg>
      )}
      {shown.length > 0 && (
        <table className="mt-2 text-xs"><caption className="sr-only">Points of the graph</caption><thead><tr><th scope="col" className="pr-4 text-left font-medium">x</th><th scope="col" className="text-left font-medium">y</th></tr></thead>
          <tbody>{shown.map((q, i) => <tr key={i}><td className="pr-4 tabular-nums">{q.x}</td><td className="tabular-nums">{q.y}</td></tr>)}</tbody></table>
      )}
      {pts.length > shown.length && <p className="mt-1 text-[11px] text-muted-foreground">{pts.length - shown.length} more points are stored and not listed here.</p>}
    </div>
  )
}

/** What an object holds, drawn by kind. A payload that is not what its kind says is shown as plain text: never as markup. */
export function ObjectBody({ object }: { object: Pick<ApiObject, "kind" | "payload"> }) {
  const p = readPayload(object.kind, object.payload)
  if (!p) {
    return (
      <div>
        <p className="text-xs text-muted-foreground">{["paragraph", "heading", "list", "equation", "diagram", "graph", "code", "music", "label"].includes(object.kind) ? "This object does not have the shape its kind needs, so it is shown as plain text." : "This kind of object is not known to this page, so it is shown as plain text."}</p>
        <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted/50 p-2 text-xs">{showAsText(object.payload)}</pre>
      </div>
    )
  }
  switch (p.kind) {
    case "paragraph": return <p className="whitespace-pre-wrap break-words text-sm leading-6">{p.text || <span className="text-muted-foreground">(empty)</span>}</p>
    case "label": return <p className="inline-block rounded-md border border-border px-2 py-0.5 text-xs break-words">{p.text || "(empty)"}</p>
    case "heading": {
      const cls = p.level === 1 ? "text-xl font-semibold" : p.level === 2 ? "text-lg font-semibold" : "text-base font-semibold"
      return <p role="heading" aria-level={p.level + 3} className={`${cls} break-words`}>{p.text || "(empty)"}</p>
    }
    case "list": {
      const Tag = p.ordered ? "ol" : "ul"
      return <Tag className={`${p.ordered ? "list-decimal" : "list-disc"} space-y-1 pl-5 text-sm`}>{p.items.map((item, i) => <li key={i} className="whitespace-pre-wrap break-words">{item || <span className="text-muted-foreground">(empty)</span>}</li>)}</Tag>
    }
    case "equation":
      return (
        <div>
          <MathView latex={p.latex} />
          {p.variables.length > 0 && (
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              {p.variables.map((v, i) => <div key={i} className="contents"><dt className="font-medium break-words">{v.symbol}</dt><dd className="break-words text-muted-foreground">{v.meaning}{v.unit ? ` (${v.unit})` : ""}</dd></div>)}
            </dl>
          )}
        </div>
      )
    case "diagram":
      return (
        <div>
          <p className="text-xs text-muted-foreground">A diagram with {p.labels.length} {p.labels.length === 1 ? "label" : "labels"}. The picture is not drawn here yet.</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">{p.labels.map((l, i) => <li key={i} className="rounded-md border border-border px-2 py-0.5 text-xs break-words">{l || "(empty)"}</li>)}</ul>
        </div>
      )
    case "graph": return <GraphView p={p} />
    case "code":
      return (
        <div>
          <p className="text-[11px] text-muted-foreground">{p.language ? `Language: ${p.language}` : "Language not given"}</p>
          <pre className="mt-1 max-h-80 overflow-auto whitespace-pre rounded-lg bg-muted/50 p-3 text-xs"><code>{p.code}</code></pre>
        </div>
      )
    case "music":
      return (
        <div>
          <p className="text-[11px] text-muted-foreground">{p.notation ? `Notation: ${p.notation}` : "Notation not given"}. Shown as written; it is not played.</p>
          <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted/50 p-3 text-xs">{p.text}</pre>
        </div>
      )
  }
}

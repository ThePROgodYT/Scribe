"use client"

import { forwardRef, useId } from "react"
import { graphSeries, INCONSISTENCY_MESSAGE, type GraphPoint } from "@/lib/demo/model"
import { describeGraph } from "@/lib/demo/speech"
import { useCompiled, useDemo } from "@/components/demo/demo-provider"
import { Btn, Note, StatusBadge, spot } from "@/components/demo/demo-primitives"

const W = 520
const H = 300
const M = { l: 58, r: 18, t: 16, b: 46 }

/** A tidy axis: a step of 1, 2, 2.5 or 5 times a power of ten, with the top tick at or above the data. */
function niceScale(maxV: number): { yMax: number; ticks: number[] } {
  const raw = Math.max(maxV, 1e-9) / 4
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  const f = raw / p
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p
  const n = Math.max(1, Math.ceil(maxV / step - 1e-9))
  return { yMax: n * step, ticks: Array.from({ length: n + 1 }, (_, i) => +(i * step).toFixed(6)) }
}

/** A line chart drawn from the points the core evaluator produced. Dashed line and square markers mean "changing mass". */
export const GraphSvg = forwardRef<SVGSVGElement, { points: GraphPoint[]; changing: boolean; label: string }>(function GraphSvg({ points, changing, label }, ref) {
  const id = useId()
  const xMax = 20
  const { yMax, ticks: yt } = niceScale(Math.max(...points.map((p) => p.a)) * 1.02)
  const x = (F: number) => M.l + (F / xMax) * (W - M.l - M.r)
  const y = (a: number) => H - M.b - (a / yMax) * (H - M.t - M.b)
  const xt = [0, 5, 10, 15, 20]
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.F).toFixed(1)} ${y(p.a).toFixed(1)}`).join(" ")
  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${id}-t`} className="h-auto w-full max-w-[640px]">
      <title id={`${id}-t`}>{label}</title>
      <rect x="0" y="0" width={W} height={H} rx="10" className="fill-card" />
      {yt.map((v) => (
        <g key={v}>
          <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} className="stroke-border" strokeWidth="1" />
          <text x={M.l - 8} y={y(v) + 4} textAnchor="end" className="fill-foreground text-[14px]">{+v.toFixed(2)}</text>
        </g>
      ))}
      {xt.map((v) => (
        <g key={v}>
          <line x1={x(v)} x2={x(v)} y1={H - M.b} y2={H - M.b + 5} className="stroke-foreground" strokeWidth="1" />
          <text x={x(v)} y={H - M.b + 19} textAnchor="middle" className="fill-foreground text-[14px]">{v}</text>
        </g>
      ))}
      <line x1={M.l} x2={M.l} y1={M.t} y2={H - M.b} className="stroke-foreground" strokeWidth="1.5" />
      <line x1={M.l} x2={W - M.r} y1={H - M.b} y2={H - M.b} className="stroke-foreground" strokeWidth="1.5" />
      <text x={(M.l + W - M.r) / 2} y={H - 8} textAnchor="middle" className="fill-foreground text-[15px] font-medium">Force F (N)</text>
      <text transform={`translate(15 ${(M.t + H - M.b) / 2}) rotate(-90)`} textAnchor="middle" className="fill-foreground text-[15px] font-medium">Acceleration a (m/s²)</text>
      <path d={line} fill="none" className="stroke-[#4458d6] dark:stroke-[#aab4ff]" strokeWidth="3" strokeDasharray={changing ? "8 5" : undefined} strokeLinejoin="round" />
      {points.map((p) =>
        changing ? <rect key={p.F} x={x(p.F) - 4.5} y={y(p.a) - 4.5} width="9" height="9" className="fill-card stroke-[#4458d6] dark:stroke-[#aab4ff]" strokeWidth="2.5" />
          : <circle key={p.F} cx={x(p.F)} cy={y(p.a)} r="4.5" className="fill-[#4458d6] dark:fill-[#aab4ff]" />,
      )}
    </svg>
  )
})

/** Step 4 and step 5 share this: the graph, the mass controls (the same ones in both steps) and its text description. */
export function DemoGraph({ compact = false }: { compact?: boolean }) {
  const x = useCompiled()
  const { state, act, readOnly } = useDemo()
  const sliderId = useId()
  if (!x) return null
  const series = graphSeries(x.doc.eq, x.doc.graph)
  if (!series) return <Note tone="warn">There is no graph, because the current equation cannot give acceleration from force and mass.</Note>
  const changing = x.doc.graph.massModel === "changing"
  void state
  return (
    <div className={`flex flex-col gap-3 ${compact ? "" : "@7xl:grid @7xl:grid-cols-[minmax(0,520px)_1fr] @7xl:items-start @7xl:gap-6"}`}>
      <GraphSvg points={series} changing={changing} label={`Line graph: acceleration against force, ${changing ? "changing mass" : `constant mass ${x.doc.graph.mass} kilograms`}`} />
      <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2" role="group" aria-label="Mass assumption of the graph">
        <span className="text-[13px] font-medium">Mass in the graph</span>
        <Btn variant={changing ? "secondary" : "primary"} aria-pressed={!changing} disabled={readOnly} spotId="mass-constant" onClick={() => act.graphModel("constant")}>Constant mass</Btn>
        <Btn variant={changing ? "primary" : "secondary"} aria-pressed={changing} disabled={readOnly} onClick={() => act.graphModel("changing")}>Changing mass (planted)</Btn>
      </div>
      <div className="flex flex-wrap items-center gap-3" {...spot("mass-slider")}>
        <label htmlFor={sliderId} className="text-[13px] font-medium">{changing ? "Starting mass" : "Mass"}: {x.doc.graph.mass} kg</label>
        <input id={sliderId} type="range" min={0.5} max={5} step={0.5} value={x.doc.graph.mass} disabled={readOnly} onChange={(e) => act.graphMass(Number(e.target.value))} className="h-11 w-full max-w-[260px] accent-[#4458d6]" aria-valuetext={`${x.doc.graph.mass} kilograms`} />
      </div>
      {changing && <Note tone="warn">Planted changing mass (demonstration)</Note>}
      {!compact && (
        <>
          <p className="demo-optional text-[13px] leading-5 text-foreground/90"><strong>Described in words.</strong> {describeGraph(x.c, x.doc)}</p>
          <details className="demo-optional text-[13px]">
            <summary className="min-h-11 cursor-pointer py-2 font-medium">Data table ({series.length} points)</summary>
            <table className="mt-1 w-full border-collapse text-left">
              <caption className="sr-only">Force, mass and acceleration for each plotted point</caption>
              <thead><tr><th scope="col" className="border-b border-border py-1 pr-3">F (N)</th><th scope="col" className="border-b border-border py-1 pr-3">m (kg)</th><th scope="col" className="border-b border-border py-1">a (m/s²)</th></tr></thead>
              <tbody>{series.map((p) => <tr key={p.F}><td className="py-0.5 pr-3">{p.F}</td><td className="py-0.5 pr-3">{p.m}</td><td className="py-0.5">{p.a}</td></tr>)}</tbody>
            </table>
          </details>
        </>
      )}
      </div>
    </div>
  )
}

export function MassStatus() {
  const x = useCompiled()
  if (!x) return null
  const series = graphSeries(x.doc.eq, x.doc.graph)
  const ms = series?.map((p) => p.m) ?? []
  const inconsistent = ms.length > 0 && Math.max(...ms) - Math.min(...ms) > 1e-9
  return <StatusBadge status={inconsistent ? "problem" : "passed"} label={inconsistent ? INCONSISTENCY_MESSAGE.split(":")[0] : "Mass consistent"} />
}

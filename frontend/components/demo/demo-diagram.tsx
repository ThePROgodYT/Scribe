"use client"

import { useId } from "react"
import { DIAGRAM_DESCRIPTION } from "@/lib/demo/speech"

/** An object with the applied force arrow and the acceleration arrow, labelled. Its text equivalent is shown beside it. */
export function DemoDiagram({ showText = true }: { showText?: boolean }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-3">
      <svg viewBox="0 0 520 250" role="img" aria-labelledby={`${id}-t`} className="h-auto w-full max-w-full">
        <title id={`${id}-t`}>Diagram: a force F pushes an object of mass m to the right, giving an acceleration a</title>
        <defs>
          <marker id={`${id}-ah`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" className="fill-foreground" /></marker>
        </defs>
        <rect width="520" height="250" rx="10" className="fill-card" />
        <line x1="30" y1="190" x2="490" y2="190" className="stroke-foreground" strokeWidth="2" />
        {Array.from({ length: 22 }, (_, i) => <line key={i} x1={36 + i * 21} y1="190" x2={28 + i * 21} y2="202" className="stroke-muted-foreground" strokeWidth="1.5" />)}
        <rect x="205" y="110" width="120" height="80" rx="6" className="fill-[#e3e6ff] stroke-[#4458d6] dark:fill-[#2c3160] dark:stroke-[#aab4ff]" strokeWidth="3" />
        <text x="265" y="146" textAnchor="middle" className="fill-foreground text-[18px] font-semibold">object</text>
        <text x="265" y="170" textAnchor="middle" className="fill-foreground text-[18px]">mass m</text>
        <line x1="60" y1="150" x2="198" y2="150" className="stroke-foreground" strokeWidth="5" markerEnd={`url(#${id}-ah)`} />
        <text x="40" y="126" className="fill-foreground text-[17px] font-semibold">F (applied force)</text>
        <line x1="215" y1="75" x2="330" y2="75" className="stroke-[#8a4f00] dark:stroke-[#f0c27a]" strokeWidth="4" strokeDasharray="10 6" markerEnd={`url(#${id}-ah)`} />
        <text x="222" y="58" className="fill-foreground text-[17px] font-semibold">a (acceleration)</text>
      </svg>
      {showText && <p className="demo-optional text-[13px] leading-5"><strong>Described in words.</strong> {DIAGRAM_DESCRIPTION}</p>}
    </div>
  )
}

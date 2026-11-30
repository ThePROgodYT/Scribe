// Exports that really work offline: Markdown, HTML and LaTeX, generated from the live demo state.
// Word and PDF need the export service, which this demo does not use.
import katex from "katex"
import { SAMPLE_TEXT } from "@/lib/demo/extractor"
import { compileDemo, explanationLines, objectViews, validationChecks, STATUS_WORDS } from "@/lib/demo/model"
import { equationLatex, equationPlain, speakEquation } from "@/lib/demo/speech"
import type { DemoState } from "@/lib/demo/types"

export type ExportKind = "markdown" | "html" | "latex"
export const EXPORT_INFO: Record<ExportKind, { label: string; ext: string; mime: string }> = {
  markdown: { label: "Markdown", ext: "md", mime: "text/markdown" },
  html: { label: "HTML", ext: "html", mime: "text/html" },
  latex: { label: "LaTeX", ext: "tex", mime: "application/x-tex" },
}
export const UNAVAILABLE_EXPORTS = ["Word (.docx)", "PDF"]
export const UNAVAILABLE_REASON = "Needs the export service, which is not used in this demo."

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
export function texEscape(s: string): string {
  return s.replace(/[\\{}$&#_%~^]/g, (ch) => ({ "\\": "\\textbackslash{}", "~": "\\textasciitilde{}", "^": "\\textasciicircum{}" } as Record<string, string>)[ch] ?? `\\${ch}`)
}

interface Parts { text: string; lines: string[]; latex: string; plain: string; spoken: string; checks: { title: string; status: string; detail: string }[]; objects: { label: string; version: number; hash: string }[]; edited: boolean }
function parts(state: DemoState): Parts | null {
  if (state.compiled === null || !state.doc) return null
  const c = compileDemo(state.compiled)
  const doc = state.doc
  return {
    text: c.text,
    lines: explanationLines(c, doc).map((l) => l.text),
    latex: equationLatex(doc.eq),
    plain: equationPlain(doc.eq),
    spoken: doc.eq ? speakEquation(doc.eq, "brief") : "",
    checks: validationChecks(c, doc).map((k) => ({ title: k.title, status: STATUS_WORDS[k.status], detail: k.detail })),
    objects: objectViews(c, doc).map((o) => ({ label: o.label, version: o.version, hash: o.hash })),
    edited: c.text !== SAMPLE_TEXT,
  }
}

const NOTE = "Made offline in your browser from the live demo state by the SCRIBE rule-based demo compiler (no AI). Fingerprints are 64-bit content fingerprints, not cryptographic hashes."

export function buildExport(kind: ExportKind, state: DemoState): { filename: string; mime: string; text: string } {
  const info = EXPORT_INFO[kind]
  const p = parts(state)
  const filename = `scribe-demo-newtons-second-law.${info.ext}`
  if (!p) return { filename, mime: info.mime, text: kind === "markdown" ? "# SCRIBE demo\n\nNothing has been compiled yet.\n" : kind === "html" ? "<!doctype html><title>SCRIBE demo</title><p>Nothing has been compiled yet.</p>" : "\\documentclass{article}\\begin{document}Nothing has been compiled yet.\\end{document}\n" }
  if (kind === "markdown") {
    const md = [
      "# Newton's second law (SCRIBE demo export)",
      "",
      `> ${NOTE}`,
      "",
      "## Your words",
      "",
      ...p.text.split(/\n/).map((l) => `> ${l}`),
      "",
      "## Structured explanation",
      "",
      ...p.lines.map((l) => `- ${l}`),
      "",
      "## Equation",
      "",
      p.latex ? `$$${p.latex}$$` : "No equation: the text does not state F = ma.",
      "",
      p.spoken ? `Spoken: ${p.spoken}` : "",
      "",
      "## Checks",
      "",
      ...p.checks.map((k) => `- **${k.status}**: ${k.title}. ${k.detail}`),
      "",
      "## Objects",
      "",
      "| Object | Version | Fingerprint |",
      "| --- | --- | --- |",
      ...p.objects.map((o) => `| ${o.label} | ${o.version} | ${o.hash} |`),
      "",
    ]
    return { filename, mime: info.mime, text: md.join("\n") }
  }
  if (kind === "html") {
    const math = p.latex ? katex.renderToString(p.latex, { output: "mathml", throwOnError: false, displayMode: true }) : "<p>No equation: the text does not state F = ma.</p>"
    const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Newton's second law (SCRIBE demo export)</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#20211f}blockquote{border-left:3px solid #4458d6;margin:1rem 0;padding:.25rem 1rem;background:#f4f5ff}table{border-collapse:collapse}td,th{border:1px solid #888;padding:.35rem .6rem;text-align:left}code{font-family:ui-monospace,monospace}</style></head>
<body><main>
<h1>Newton's second law</h1>
<p><em>${esc(NOTE)}</em></p>
<h2>Your words</h2><blockquote>${esc(p.text)}</blockquote>
<h2>Structured explanation</h2><ul>${p.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
<h2>Equation</h2>${math}${p.spoken ? `<p>Spoken: ${esc(p.spoken)}</p>` : ""}
<h2>Checks</h2><ul>${p.checks.map((k) => `<li><strong>${esc(k.status)}</strong>: ${esc(k.title)}. ${esc(k.detail)}</li>`).join("")}</ul>
<h2>Objects</h2><table><thead><tr><th>Object</th><th>Version</th><th>Fingerprint</th></tr></thead><tbody>${p.objects.map((o) => `<tr><td>${esc(o.label)}</td><td>${o.version}</td><td><code>${o.hash}</code></td></tr>`).join("")}</tbody></table>
</main></body></html>
`
    return { filename, mime: info.mime, text: html }
  }
  const tex = [
    "\\documentclass{article}",
    "\\usepackage{amsmath}",
    "\\title{Newton's second law}",
    "\\date{}",
    "\\begin{document}",
    "\\maketitle",
    `% ${NOTE}`,
    "\\section*{Your words}",
    texEscape(p.text),
    "\\section*{Structured explanation}",
    "\\begin{itemize}",
    ...p.lines.map((l) => `  \\item ${texEscape(l)}`),
    "\\end{itemize}",
    "\\section*{Equation}",
    p.latex ? `\\begin{equation}\n  ${p.latex}\n\\end{equation}` : "No equation: the text does not state $F = ma$.",
    "\\section*{Checks}",
    "\\begin{itemize}",
    ...p.checks.map((k) => `  \\item \\textbf{${texEscape(k.status)}}: ${texEscape(k.title)}. ${texEscape(k.detail)}`),
    "\\end{itemize}",
    "\\end{document}",
    "",
  ]
  return { filename, mime: info.mime, text: tex.join("\n") }
}

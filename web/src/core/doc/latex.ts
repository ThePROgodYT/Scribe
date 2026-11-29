// ExportDoc -> a standalone LaTeX document.
//
// Compile with XELATEX (or LuaLaTeX): fontspec and unicode-math are used so that Greek and
// Indic text prints. Each Indic script uses its Noto font when it is installed; without the
// font the words are still in the file, but may print as boxes. pdfLaTeX will not work.
//
// PNG figures are separate files (see `latexAssets`). When a file is missing, or the figure
// exists only as SVG, its text description is printed instead. Compile with shell escape off
// (the default); nothing here needs it.

import { cleanText, langTag, oneLine, pngData, safeTex } from './safe';
import type { DocBlock, ExportDoc, Inline } from './types';

const SCRIPTS: [name: string, re: string, font: string, script: string][] = [
  ['scribetamil', '\\u0b80-\\u0bff', 'Noto Serif Tamil', 'Tamil'],
  ['scribedevanagari', '\\u0900-\\u097f\\ua8e0-\\ua8ff', 'Noto Serif Devanagari', 'Devanagari'],
  ['scribebengali', '\\u0980-\\u09ff', 'Noto Serif Bengali', 'Bengali'],
  ['scribegurmukhi', '\\u0a00-\\u0a7f', 'Noto Serif Gurmukhi', 'Gurmukhi'],
  ['scribegujarati', '\\u0a80-\\u0aff', 'Noto Serif Gujarati', 'Gujarati'],
  ['scribetelugu', '\\u0c00-\\u0c7f', 'Noto Serif Telugu', 'Telugu'],
  ['scribekannada', '\\u0c80-\\u0cff', 'Noto Serif Kannada', 'Kannada'],
  ['scribemalayalam', '\\u0d00-\\u0d7f', 'Noto Serif Malayalam', 'Malayalam'],
];
const RUNS = SCRIPTS.map(([name, re]) => [name, new RegExp(`[${re}][${re}\\u200c\\u200d]*`, 'g')] as const);

const withFonts = (s: string): string => RUNS.reduce((acc, [name, re]) => acc.replace(re, (m) => `{\\${name} ${m}}`), s);

const MAP: Record<string, string> = {
  '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '#': '\\#', '%': '\\%', _: '\\_',
  '^': '\\textasciicircum{}', '~': '\\textasciitilde{}', '<': '\\textless{}', '>': '\\textgreater{}', '|': '\\textbar{}',
  '"': '\\textquotedbl{}', '`': '\\textasciigrave{}', "'": '\\textquotesingle{}',
  // brackets in a group: after \item or \\ a bare [ would be read as an option
  '[': '{[}', ']': '{]}',
};

/** Escape one run of text. The result has no active character and no ligature. */
export function latexEscape(s: string): string {
  const out = oneLine(s)
    .replace(/[\\{}$&#%_^~<>|"`'[\]]/g, (c) => MAP[c])
    .replace(/-(?=-)/g, '-{}')
    .replace(/([?!])(?=\\textasciigrave)/g, '$1{}');
  return withFonts(out);
}

/** Maths for TeX, or undefined when it is not safe to hand to TeX. */
function mathTex(tex: string): string | undefined {
  if (!safeTex(tex)) return undefined;
  return RUNS.reduce((acc, [name, re]) => acc.replace(re, (m) => `\\text{\\${name} ${m}}`), tex.trim());
}

function inline(x: Inline): string {
  switch (x.t) {
    case 'text': return latexEscape(x.s);
    case 'strong': return `\\textbf{${latexEscape(x.s)}}`;
    case 'em': return `\\emph{${latexEscape(x.s)}}`;
    case 'code': return `\\texttt{${latexEscape(x.s)}}`;
    case 'math': {
      const m = mathTex(x.tex);
      return m === undefined ? `\\texttt{${latexEscape(x.tex)}}` : `\\(${m}\\)`;
    }
  }
}
const inlines = (xs: Inline[]): string => xs.map(inline).join('');

/** Verbatim environments can be closed from inside, so code is escaped line by line instead. */
function codeBlock(text: string): string {
  const lines = cleanText(text).split('\n');
  const line = (l: string) => {
    const body = latexEscape(l.replace(/\t/g, '    ')).replace(/ /g, '\\ ');
    return `\\mbox{}${body}`; // \mbox{}: so that a line starting with * is not read as \\*
  };
  return `\\begin{quote}\\raggedright\\ttfamily\n${lines.map(line).join('\\\\\n')}\n\\end{quote}`;
}

function block(b: DocBlock, figure: () => number): string {
  switch (b.k) {
    case 'heading': return `\\${['section', 'subsection', 'subsubsection'][b.level - 1] ?? 'subsubsection'}*{${inlines(b.inlines)}}`;
    case 'para': return `${inlines(b.inlines) || '\\mbox{}'}\\par`;
    case 'list': {
      if (!b.items.length) return '';
      const env = b.ordered ? 'enumerate' : 'itemize';
      return `\\begin{${env}}\n${b.items.map((it) => `\\item {}${inlines(it)}`).join('\n')}\n\\end{${env}}`;
    }
    case 'math': {
      const m = mathTex(b.tex);
      return m === undefined ? codeBlock(b.tex) : `\\[\n${m}\n\\]`;
    }
    case 'code': return codeBlock(b.text);
    case 'table': {
      const caption = b.caption ? `\\par\\emph{${latexEscape(b.caption)}}` : '';
      const n = Math.max(b.header.length, 0, ...b.rows.map((r) => r.length));
      if (!n) return caption;
      const row = (cells: Inline[][], wrap = (s: string) => s) => `{}${Array.from({ length: n }, (_, i) => wrap(inlines(cells[i] ?? []))).join(' & ')} \\\\ \\hline`;
      const cols = `|${`p{\\dimexpr ${(0.92 / n).toFixed(4)}\\linewidth-2\\tabcolsep\\relax}|`.repeat(n)}`;
      const head = b.header.length ? [row(b.header, (s) => `\\textbf{${s}}`)] : [];
      return `\\begin{longtable}{${cols}}\n\\hline\n${[...head, ...b.rows.map((r) => row(r))].join('\n')}\n\\end{longtable}${caption}`;
    }
    case 'image': {
      const alt = latexEscape(b.alt) || 'Figure';
      const box = `\\fbox{\\parbox{0.9\\linewidth}{Figure: ${alt}}}`;
      if (!pngData(b.png_base64)) return `\\begin{center}\n${box}\n\\end{center}`;
      const name = `figure${figure()}.png`;
      return `\\begin{center}\n\\IfFileExists{${name}}{\\includegraphics[width=0.9\\linewidth,height=0.6\\textheight,keepaspectratio]{${name}}\\par Figure: ${alt}}{${box}}\n\\end{center}`;
    }
  }
}

/** The PNG files the LaTeX refers to, to be saved beside the .tex file. */
export function latexAssets(doc: ExportDoc): { name: string; base64: string }[] {
  return doc.blocks
    .map((b) => (b.k === 'image' ? pngData(b.png_base64) : undefined))
    .filter((x): x is string => !!x)
    .map((base64, i) => ({ name: `figure${i + 1}.png`, base64 }));
}

export function toLatex(doc: ExportDoc): string {
  let n = 0;
  const fonts = SCRIPTS.map(([name, , font, script]) => `\\IfFontExistsTF{${font}}{\\newfontfamily\\${name}{${font}}[Script=${script}]}{\\newcommand\\${name}{}}`).join('\n');
  return `% SCRIBE export. Compile with xelatex (needed for Indic text and Unicode). Language: ${langTag(doc.lang)}
\\documentclass[11pt,a4paper]{article}
\\usepackage{amsmath}
\\usepackage{fontspec}
\\usepackage{unicode-math}
\\usepackage{graphicx}
\\usepackage{longtable}
${fonts}
\\setlength{\\parindent}{0pt}
\\setlength{\\parskip}{6pt}
\\title{${latexEscape(doc.title)}}
\\author{}
\\date{}
\\begin{document}
\\maketitle
${doc.blocks.map((b) => block(b, () => ++n)).filter(Boolean).join('\n\n')}
\\end{document}
`;
}

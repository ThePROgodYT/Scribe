// Demo 5, Writing: exports. The ANSWER only: no held changes, no diffs, no cut plan, no checks. Text is escaped for the
// format it goes into. LaTeX, Word and PDF are made by the Export panel (ui/exports).

import { Block, WDoc } from './writingTypes';

/** Markdown-escape one run of text so that nothing the student wrote can become markup. */
export function mdEscape(s: string): string {
  return s
    .replace(/[\\`*_{}[\]<>#|~&]/g, (c) => `\\${c}`)
    .replace(/^(\s*)(\d+)([.)])/, '$1$2\\$3')
    .replace(/^(\s*)([-+=])/, '$1\\$2')
    .replace(/^(\s*)!/, '$1\\!');
}

export const htmlEscape = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const para = (sentences: { text: string }[]) => sentences.map((s) => s.text.trim()).filter(Boolean).join(' ');

export function exportMarkdown(doc: WDoc | Block[]): string {
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const out: string[] = [];
  for (const b of blocks) {
    if (b.kind === 'heading') out.push(`## ${mdEscape(b.s.text.trim())}`);
    else if (b.kind === 'paragraph') out.push(mdEscape(para(b.sentences)));
    else out.push([mdEscape(b.lead.text.trim()), '', ...b.items.map((it, i) => `${i + 1}. ${mdEscape(it.text.trim())}`)].join('\n'));
  }
  return `${out.join('\n\n')}\n`;
}

export function exportHtml(doc: WDoc | Block[]): string {
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const first = blocks.find((b) => b.kind === 'heading');
  const title = first && first.kind === 'heading' ? first.s.text : 'Answer';
  const body = blocks
    .map((b) => {
      if (b.kind === 'heading') return `<h2>${htmlEscape(b.s.text.trim())}</h2>`;
      if (b.kind === 'paragraph') return `<p>${htmlEscape(para(b.sentences))}</p>`;
      return `<p>${htmlEscape(b.lead.text.trim())}</p>\n<ol>\n${b.items.map((it) => `<li>${htmlEscape(it.text.trim())}</li>`).join('\n')}\n</ol>`;
    })
    .join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${htmlEscape(title)}</title>
<style>body{font:16px/1.6 Georgia,serif;max-width:42rem;margin:2rem auto;padding:0 1rem;color:#111}h2{font-size:1.25rem}</style>
</head>
<body>
<!-- SCRIBE export: the answer only. -->
<main>
${body}
</main>
</body>
</html>
`;
}

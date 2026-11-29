// ExportDoc -> one self-contained HTML page. Maths is MathML from KaTeX (readable by screen
// readers, no fonts or scripts needed). The page has no script, and its policy forbids any.

import katex from 'katex';
import { cleanText, imageUri, langTag, oneLine } from './safe';
import type { DocBlock, ExportDoc, Inline } from './types';

export const htmlEscape = (s: string): string =>
  cleanText(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function math(tex: string, displayMode: boolean): string {
  try {
    const html = katex.renderToString(cleanText(tex), { output: 'mathml', displayMode, throwOnError: true, trust: false, strict: 'ignore', maxSize: 20, maxExpand: 200 });
    return html;
  } catch {
    return `<code>${htmlEscape(tex)}</code>`; // unreadable maths is shown as typed
  }
}

function inline(x: Inline): string {
  switch (x.t) {
    case 'text': return htmlEscape(x.s);
    case 'strong': return `<strong>${htmlEscape(x.s)}</strong>`;
    case 'em': return `<em>${htmlEscape(x.s)}</em>`;
    case 'code': return `<code>${htmlEscape(x.s)}</code>`;
    case 'math': return math(x.tex, false);
  }
}
const inlines = (xs: Inline[]): string => xs.map(inline).join('');

function block(b: DocBlock): string {
  switch (b.k) {
    case 'heading': {
      const h = `h${Math.min(3, Math.max(1, b.level)) + 1}`; // h1 is the title
      return `<${h}>${inlines(b.inlines)}</${h}>`;
    }
    case 'para': return `<p>${inlines(b.inlines)}</p>`;
    case 'list': {
      const l = b.ordered ? 'ol' : 'ul';
      return b.items.length ? `<${l}>\n${b.items.map((it) => `<li>${inlines(it)}</li>`).join('\n')}\n</${l}>` : '';
    }
    case 'math': return `<div class="math"${b.alt ? ` role="group" aria-label="${htmlEscape(b.alt)}"` : ''}>${math(b.tex, true)}</div>`;
    case 'code': {
      const lang = b.lang && /^[A-Za-z0-9+#.-]{1,30}$/.test(b.lang) ? ` class="language-${htmlEscape(b.lang)}"` : '';
      return `<pre><code${lang}>${htmlEscape(b.text)}</code></pre>`;
    }
    case 'table': {
      const n = Math.max(b.header.length, 0, ...b.rows.map((r) => r.length));
      const row = (cells: Inline[][], head: boolean) => `<tr>${Array.from({ length: n }, (_, i) => (head ? `<th scope="col">${inlines(cells[i] ?? [])}</th>` : `<td>${inlines(cells[i] ?? [])}</td>`)).join('')}</tr>`;
      return `<table>${b.caption ? `<caption>${htmlEscape(b.caption)}</caption>` : ''}${b.header.length ? `<thead>${row(b.header, true)}</thead>` : ''}<tbody>\n${b.rows.map((r) => row(r, false)).join('\n')}\n</tbody></table>`;
    }
    case 'image': {
      const uri = imageUri(b);
      const alt = htmlEscape(oneLine(b.alt));
      return uri ? `<figure><img src="${uri}" alt="${alt}"><figcaption>${alt}</figcaption></figure>` : `<p>Figure: ${alt}</p>`;
    }
  }
}

export function toHtml(doc: ExportDoc): string {
  return `<!doctype html>
<html lang="${langTag(doc.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${htmlEscape(oneLine(doc.title))}</title>
<style>body{font:16px/1.6 Georgia,"Noto Serif Tamil",serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#111;background:#fff}pre{overflow-x:auto;background:#f4f4f4;padding:.75rem}table{border-collapse:collapse}th,td{border:1px solid #555;padding:.25rem .5rem;text-align:left}img{max-width:100%}</style>
</head>
<body>
<main>
<h1>${htmlEscape(oneLine(doc.title))}</h1>
${doc.blocks.map(block).filter(Boolean).join('\n')}
</main>
</body>
</html>
`;
}

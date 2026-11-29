// ExportDoc -> Markdown (CommonMark with GFM tables, maths as $…$ and $$…$$).

import { cleanText, imageUri, oneLine, safeTex } from './safe';
import type { DocBlock, ExportDoc, Inline } from './types';

/** Escape one run of text. HTML is escaped as entities, so it stays text even where backslashes are not understood. */
export function markdownEscape(s: string): string {
  return oneLine(s)
    .replace(/[\\`*_[\]~$|^]/g, '\\$&')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** The start of a block must not look like a heading, list, quote, rule or definition. */
const blockStart = (s: string): string =>
  s.replace(/^\s+/, '').replace(/^([#+\-=:!])/, '\\$1').replace(/^(\d+)([.)])/, '$1\\$2');

function code(s: string, table: boolean): string {
  const t = oneLine(s);
  if (!t) return '';
  // a pipe ends a table cell even inside backticks, so there the code is written as HTML with entities
  if (table && /[|\\]/.test(t)) return `<code>${t.replace(/[^A-Za-z0-9 ]/g, (c) => `&#${c.codePointAt(0)};`)}</code>`;
  const fence = '`'.repeat(Math.max(0, ...[...t.matchAll(/`+/g)].map((m) => m[0].length)) + 1);
  const pad = /^[` ]|[` ]$/.test(t) ? ' ' : '';
  return `${fence}${pad}${t}${pad}${fence}`;
}

/** Maths is left as TeX, but "<" is followed by a space so that no Markdown reader can take it for an HTML tag. */
const mdTex = (tex: string): string => tex.trim().replace(/<(?! )/g, '< ');

function marked(s: string, mark: string): string {
  const [, pre, mid, post] = /^(\s*)([\s\S]*?)(\s*)$/.exec(oneLine(s))!;
  return mid ? `${pre}${mark}${markdownEscape(mid)}${mark}${post}` : pre;
}

function inline(x: Inline, table: boolean): string {
  switch (x.t) {
    case 'text': return markdownEscape(x.s);
    case 'strong': return marked(x.s, '**');
    case 'em': return marked(x.s, '*');
    case 'code': return code(x.s, table);
    case 'math': {
      // "\$" is valid TeX but would end the span in Markdown
      if (!safeTex(x.tex) || x.tex.includes('$')) return code(x.tex, table);
      const tex = mdTex(oneLine(x.tex));
      return `$${table ? tex.replace(/\\\|/g, '\\Vert ').replace(/\|/g, '\\vert ') : tex}$`;
    }
  }
}
/** Adjacent code or maths spans are kept apart, or their marks would run together. */
const span = (x: Inline | undefined) => x?.t === 'code' || x?.t === 'math';
const inlines = (xs: Inline[], table = false): string => xs.map((x, i) => (span(x) && span(xs[i - 1]) ? ' ' : '') + inline(x, table)).join('');

function fenced(text: string, lang = ''): string {
  const t = cleanText(text);
  const fence = '`'.repeat(Math.max(2, ...[...t.matchAll(/`+/g)].map((m) => m[0].length)) + 1);
  return `${fence}${/^[A-Za-z0-9+#.-]{1,30}$/.test(lang) ? lang : ''}\n${t}\n${fence}`;
}

function block(b: DocBlock): string {
  switch (b.k) {
    case 'heading': return `${'#'.repeat(Math.min(3, Math.max(1, b.level)) + 1)} ${blockStart(inlines(b.inlines)).replace(/#+\s*$/, (m) => m.replace(/#/g, '\\#'))}`.trimEnd();
    case 'para': return blockStart(inlines(b.inlines));
    case 'list': return b.items.map((it, i) => `${b.ordered ? `${i + 1}.` : '-'} ${blockStart(inlines(it))}`).join('\n');
    case 'math': return safeTex(b.tex) && !b.tex.includes('$') ? `$$\n${mdTex(cleanText(b.tex))}\n$$` : fenced(b.tex);
    case 'code': return fenced(b.text, b.lang);
    case 'table': {
      const n = Math.max(b.header.length, 0, ...b.rows.map((r) => r.length));
      const caption = b.caption ? `*${markdownEscape(b.caption.trim())}*` : '';
      if (!n) return caption;
      const row = (cells: Inline[][]) => `| ${Array.from({ length: n }, (_, i) => inlines(cells[i] ?? [], true).trim()).join(' | ')} |`;
      const table = [row(b.header), `|${' --- |'.repeat(n)}`, ...b.rows.map(row)].join('\n');
      return caption ? `${table}\n\n${caption}` : table;
    }
    case 'image': {
      const uri = imageUri(b);
      const alt = markdownEscape(b.alt);
      return uri ? `![${alt}](${uri})` : `Figure: ${alt}`;
    }
  }
}

export function toMarkdown(doc: ExportDoc): string {
  const title = oneLine(doc.title).trim();
  return `${[title ? `# ${blockStart(markdownEscape(title))}` : '', ...doc.blocks.map(block)].filter(Boolean).join('\n\n')}\n`;
}

// The document renderers of web/src/core/doc, unchanged, as a worker: LaTeX, HTML or Markdown of one ExportDoc (doors.ts).

import { ExportDoc, safeTex, toHtml, toLatex, toMarkdown } from '../../web/src/core/doc';
import { serve } from './doors';

declare const __SOURCE_HASH__: string;

const FORMATS: Record<string, (d: ExportDoc) => string> = { latex: toLatex, html: toHtml, markdown: toMarkdown };

serve(__SOURCE_HASH__, (req: { format: string; doc: ExportDoc }) => {
  if (!Object.prototype.hasOwnProperty.call(FORMATS, req.format)) throw new Error('unknown format');
  // equations that are printed as they were typed, because they are not safe to hand to TeX
  const typed = req.doc.blocks.flatMap((b, i) => (b.k === 'math' && !safeTex(b.tex) ? [i] : []));
  return { text: FORMATS[req.format](req.doc), typed };
});

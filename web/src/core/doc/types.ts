// The shared document model for exports. Subject modules map their nodes to blocks;
// the renderers here and the DOCX/PDF backend (as JSON) take it from there.

export type Inline =
  | { t: 'text'; s: string }
  | { t: 'math'; tex: string }
  | { t: 'code'; s: string }
  | { t: 'strong'; s: string }
  | { t: 'em'; s: string };

export type DocBlock =
  | { k: 'heading'; level: 1 | 2 | 3; inlines: Inline[] }
  | { k: 'para'; inlines: Inline[] }
  | { k: 'list'; ordered: boolean; items: Inline[][] }
  | { k: 'math'; tex: string; alt?: string }
  | { k: 'code'; lang?: string; text: string }
  | { k: 'table'; header: Inline[][]; rows: Inline[][][]; caption?: string }
  | { k: 'image'; png_base64?: string; svg?: string; alt: string };

export interface ExportDoc {
  title: string;
  lang: string;
  blocks: DocBlock[];
}

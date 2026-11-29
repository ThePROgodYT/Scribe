// Figures for export: standalone SVG strings (concrete colours, no page CSS, no scripts) and their
// rasterisation to PNG through a canvas. If the canvas cannot do it, the caller keeps the figure's
// text description instead of dropping the figure.

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AirNode } from '../../core/air/types';
import { sceneSvg } from '../../demos/codeRender';
import { Scene } from '../../demos/codeTypes';
import { MusicBody } from '../MusicViews';
import { PhysicsBody } from '../PhysicsViews';
import type { DocBlock, ExportDoc } from '../../core/doc';

/** The look of every figure, in plain colours. The page's own style sheet is not available inside an <img>. */
export const FIGURE_CSS = `
text{font-family:'Segoe UI',Arial,'Noto Sans',sans-serif}
.fbd-incline{fill:#efede7;stroke:#4a4f57;stroke-width:1.5}
.fbd-angle{fill:none;stroke:#4a4f57;stroke-width:1.5}
.fbd-block{fill:#fff;stroke:#1b1d21;stroke-width:2}
.fbd-dot{fill:#1b1d21}
.fbd-arrow{stroke:#1f3a5f;stroke-width:3}
.fbd-head{fill:#1f3a5f}
.fbd-head.applied{fill:#0f5f7a}
.fbd-applied .fbd-arrow{stroke:#0f5f7a}
.fbd-label{fill:#1b1d21;font-size:15px;font-weight:700}
.grid{stroke:#d9d6cd;stroke-width:1}
.axis{stroke:#1b1d21;stroke-width:1.5}
.tick{fill:#4a4f57;font-size:11px}
.axis-label{fill:#1b1d21;font-size:12px;font-weight:600}
.series{fill:none;stroke:#1f3a5f;stroke-width:2.5}
.pt{fill:#1f3a5f}
.staff-line{stroke:#1b1d21;stroke-width:1}
.staff-bar{stroke:#1b1d21;stroke-width:1.2}
.staff-bar.final{stroke-width:3}
.staff-clef{fill:#1b1d21;font-size:46px;font-family:'Noto Music','Segoe UI Symbol','Apple Symbols',serif}
.staff-time text{fill:#1b1d21;font-size:19px;font-weight:700}
.staff-note .head{fill:#1b1d21;stroke:#1b1d21;stroke-width:1.2}
.staff-note .head.open{fill:#fff}
.staff-stem{stroke:#1b1d21;stroke-width:1.3}
.staff-dot{fill:#1b1d21}
.staff-tie{fill:none;stroke:#1b1d21;stroke-width:1.3}
.staff-acc{fill:#1b1d21;font-size:17px;font-family:'Noto Music','Segoe UI Symbol',sans-serif}
.staff-sw{fill:#4a4f57;font-size:11px;font-weight:700;font-family:Consolas,monospace}
.fc-shape{fill:#fff;stroke:#1b1d21;stroke-width:1.4}
.fc-edge{stroke:#1b1d21;stroke-width:1.4}
.fc-arrowhead{fill:#1b1d21}
.fc-text{font:13px 'Segoe UI',Arial,sans-serif;fill:#1b1d21}
.fc-num{font:9.5px 'Segoe UI',Arial,sans-serif;fill:#4a4f57}
.fc-label{font:700 12px 'Segoe UI',Arial,sans-serif;fill:#1b1d21}
.fc-raw .fc-shape{stroke-dasharray:4 3;fill:#fff3d6;stroke:#8a5a00}
`.replace(/\n/g, '');

const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Makes an SVG standalone: namespace, pixel size, white ground, the figure CSS. Returns undefined when it is not an svg. */
export function standaloneSvg(svg: string, alt: string): string | undefined {
  const m = /^<svg\b([^>]*)>([\s\S]*)<\/svg>$/.exec(svg.trim());
  if (!m) return undefined;
  const vb = /viewBox="([\d.\s-]+)"/.exec(m[1])?.[1].trim().split(/\s+/).map(Number);
  if (!vb || vb.length !== 4 || !(vb[2] > 0) || !(vb[3] > 0)) return undefined;
  const attrs = m[1]
    .replace(/\s(?:xmlns|width|height|class|style|aria-labelledby|aria-label)="[^"]*"/g, '')
    .replace(/\srole="img"/, '');
  return `<svg xmlns="http://www.w3.org/2000/svg"${attrs} role="img" aria-label="${xmlEscape(alt).slice(0, 300)}" width="${vb[2]}" height="${vb[3]}"><style>${FIGURE_CSS}</style><rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="#fff"/>${m[2]}</svg>`;
}

const bare = (node: AirNode): AirNode => ({ ...node, validation: { status: 'unchecked', checks: [] } });

function firstSvg(html: string): string | undefined {
  return /<svg[\s\S]*<\/svg>/.exec(html)?.[0];
}

/** The free-body diagram or v-t graph of a physics node, as a standalone SVG. */
export function physicsSvg(node: AirNode, description: string): string | undefined {
  const html = renderToStaticMarkup(createElement(PhysicsBody, { node: bare(node), description, allChecks: [] }));
  const svg = firstSvg(html);
  return svg && standaloneSvg(svg, description);
}

/** The Western staff of a music node, as a standalone SVG. */
export function staffSvg(node: AirNode, description: string): string | undefined {
  const html = renderToStaticMarkup(createElement(MusicBody, { node: bare(node), allChecks: [] }));
  const svg = firstSvg(html);
  return svg && standaloneSvg(svg, description);
}

export function flowSvg(scene: Scene, description: string): string | undefined {
  return standaloneSvg(sceneSvg(scene, { idPrefix: 'xf' }, 'Flowchart', description), description);
}

// ------------------------------------------------------------------ rasterising
export type Rasteriser = (svg: string) => Promise<string | undefined>;

const utf8Base64 = (s: string): string => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
};

/** SVG to PNG (base64, no prefix) through an <img> and a canvas at twice the size. undefined: this browser cannot. */
export const canvasRasteriser: Rasteriser = async (svg) => {
  try {
    if (typeof document === 'undefined' || typeof Image === 'undefined') return undefined;
    const size = /viewBox="[\d.\s-]*?\s([\d.]+)\s([\d.]+)"/.exec(svg);
    const w = Math.round(Number(size?.[1]));
    const h = Math.round(Number(size?.[2]));
    if (!(w > 0 && h > 0 && w <= 4000 && h <= 4000)) return undefined;
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), 5000);
      img.onload = () => {
        clearTimeout(timer);
        resolve();
      };
      img.onerror = () => {
        clearTimeout(timer);
        reject(new Error('image'));
      };
      img.src = `data:image/svg+xml;base64,${utf8Base64(svg)}`;
    });
    const canvas = document.createElement('canvas');
    canvas.width = w * 2;
    canvas.height = h * 2;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/png');
    const m = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(url);
    return m?.[1];
  } catch {
    return undefined;
  }
};

export interface FigureReport {
  figures: number;
  drawn: number; // PNG made
  textOnly: number; // no PNG: the description stands in
}

/** Gives every SVG figure a PNG. A figure that cannot be drawn keeps its SVG (for HTML/Markdown) and is counted. */
export async function rasteriseDoc(doc: ExportDoc, raster: Rasteriser = canvasRasteriser): Promise<{ doc: ExportDoc; report: FigureReport }> {
  const report: FigureReport = { figures: 0, drawn: 0, textOnly: 0 };
  const blocks: DocBlock[] = [];
  for (const b of doc.blocks) {
    if (b.k !== 'image') {
      blocks.push(b);
      continue;
    }
    report.figures++;
    if (b.png_base64) {
      report.drawn++;
      blocks.push(b);
      continue;
    }
    const png = b.svg ? await raster(b.svg).catch(() => undefined) : undefined;
    if (png) {
      report.drawn++;
      blocks.push({ k: 'image', png_base64: png, alt: b.alt });
    } else {
      report.textOnly++;
      blocks.push(b);
    }
  }
  return { doc: { ...doc, blocks }, report };
}

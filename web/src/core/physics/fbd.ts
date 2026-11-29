// Free-body diagram as a semantic scene graph (blueprint §6 `diagram.fbd`,
// §9 "diagrams get structural text descriptions generated from the scene
// graph"). The scene is DERIVED from force claims, never drawn by hand: one
// arrow per claim, pointing the way the claim says. Layout is computed from the
// scene; the SVG renderer and the text description both read this one object.

import { MathNode } from '../math/ast';
import { speak, toPlain } from '../math/print';

export type ForceKind = 'weight' | 'normal' | 'friction' | 'applied';
export type ForceDir = 'down' | 'up' | 'down-slope' | 'up-slope' | 'normal-out' | 'normal-in';
export type ApplyPoint = 'centre' | 'contact';

export interface ForceClaim {
  id: string; // f1, f2 … (sub-node id inside the forces claim node)
  kind: ForceKind;
  symbol?: string; // N, f, F (weight is usually written by its magnitude, mg)
  dir: ForceDir;
  at: ApplyPoint;
  magnitude?: MathNode;
  sentence?: number; // the sentence that gave the direction
  magSentence?: number; // the sentence that gave the magnitude
  atStated?: boolean; // the student said where the force acts
  commandSeq?: number; // Layer A seq when the claim came from a voice command
}

export interface FbdArrow {
  id: string; // a1 …
  claim: string; // force claim id
  kind: ForceKind;
  label: string;
  dir: ForceDir;
  dirDeg: number; // world direction, degrees anticlockwise from +x (y up)
  at: ApplyPoint;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  lx: number;
  ly: number;
}

export interface FbdScene {
  kind: 'fbd';
  schematicDeg: number; // drawing angle of the slope (schematic; θ is symbolic); 0 = no slope stated
  angleSym: string; // '' when the student named no angle
  statedOnly?: boolean; // exam modes: say nothing the student did not say
  surface: { x1: number; y1: number; x2: number; y2: number; baseX: number };
  body: { id: 'b1'; label: string; shape: 'box'; cx: number; cy: number; w: number; h: number; rotDeg: number; contactX: number; contactY: number };
  arrows: FbdArrow[];
}

export const KIND_NAME: Record<ForceKind, string> = { weight: 'Weight', normal: 'Normal force', friction: 'Friction', applied: 'Applied force' };
export const DIR_WORDS: Record<ForceDir, string> = {
  down: 'vertically downward',
  up: 'vertically upward',
  'down-slope': 'down the slope',
  'up-slope': 'up the slope',
  'normal-out': 'perpendicular to the slope, away from it',
  'normal-in': 'perpendicular to the slope, into it',
};
const AT_WORDS: Record<ApplyPoint, string> = { centre: 'at the centre', contact: 'at the contact surface' };

/** World direction of a force (degrees, anticlockwise from +x, y up) on a slope falling to the right at `slopeDeg`. */
export function dirDeg(dir: ForceDir, slopeDeg: number): number {
  const norm = (d: number) => ((d % 360) + 360) % 360;
  switch (dir) {
    case 'down':
      return 270;
    case 'up':
      return 90;
    case 'down-slope':
      return norm(-slopeDeg);
    case 'up-slope':
      return norm(180 - slopeDeg);
    case 'normal-out':
      return norm(90 - slopeDeg);
    case 'normal-in':
      return norm(270 - slopeDeg);
  }
}

export function forceLabel(f: ForceClaim): string {
  if (f.symbol) return f.symbol;
  if (f.magnitude) return toPlain(f.magnitude).replace(/\s+/g, '');
  return f.kind === 'weight' ? 'mg' : '?';
}

const SCHEMATIC = 30;
const ARROW = 70;

/** Compute the scene graph (with layout) from the force claims. */
export function buildFbd(opts: { bodyLabel: string; angleSym: string; forces: ForceClaim[]; statedOnly?: boolean; slope?: boolean }): FbdScene {
  const deg0 = opts.slope === false ? 0 : SCHEMATIC;
  const a = (deg0 * Math.PI) / 180;
  // slope falls from top-left to bottom-right, in screen coordinates (y down)
  const x1 = 30;
  const x2 = 330;
  const y2 = deg0 ? 230 : 160;
  const y1 = y2 - (x2 - x1) * Math.tan(a);
  const u = { x: Math.cos(a), y: Math.sin(a) }; // down-slope, screen
  const n = { x: Math.sin(a), y: -Math.cos(a) }; // outward normal, screen
  const P = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }; // contact point
  const w = 70;
  const h = 44;
  const C = { x: P.x + n.x * (h / 2), y: P.y + n.y * (h / 2) };
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const arrows: FbdArrow[] = opts.forces.map((f, i) => {
    const deg = dirDeg(f.dir, deg0);
    const rad = (deg * Math.PI) / 180;
    const d = { x: Math.cos(rad), y: -Math.sin(rad) }; // world → screen
    const start = f.at === 'centre' ? C : { x: P.x + n.x * 2, y: P.y + n.y * 2 };
    const len = f.kind === 'normal' || f.kind === 'applied' ? ARROW + 25 : ARROW;
    // along-slope labels move off the arrow's line: into the slope for contact forces, above it otherwise
    const side = f.dir === 'up-slope' || f.dir === 'down-slope' ? (f.at === 'contact' ? -18 : 12) : 0;
    const end = { x: start.x + d.x * len, y: start.y + d.y * len };
    return {
      id: `a${i + 1}`,
      claim: f.id,
      kind: f.kind,
      label: forceLabel(f),
      dir: f.dir,
      dirDeg: deg,
      at: f.at,
      x1: r1(start.x),
      y1: r1(start.y),
      x2: r1(end.x),
      y2: r1(end.y),
      lx: r1(end.x + d.x * (side ? 4 : 16) + n.x * side),
      ly: r1(end.y + d.y * (side ? 4 : 16) + n.y * side + 5),
    };
  });
  return {
    kind: 'fbd',
    schematicDeg: deg0,
    angleSym: opts.angleSym,
    ...(opts.statedOnly ? { statedOnly: true } : {}),
    surface: { x1, y1: r1(y1), x2, y2, baseX: x1 },
    body: { id: 'b1', label: opts.bodyLabel, shape: 'box', cx: r1(C.x), cy: r1(C.y), w, h, rotDeg: deg0, contactX: r1(P.x), contactY: r1(P.y) },
    arrows,
  };
}

/** Structural text description, generated from the same scene graph the SVG draws. */
export function describeFbd(scene: FbdScene, forces: ForceClaim[]): string {
  const byId = new Map(forces.map((f) => [f.id, f]));
  const angle = scene.angleSym ? ` at angle ${speak({ k: 'sym', name: scene.angleSym })}` : '';
  const k = scene.arrows.length;
  const head = `Free-body diagram: ${scene.body.label}${scene.schematicDeg ? ` on a slope${angle}` : ''}, ${k} force${k === 1 ? '' : 's'}.`;
  const parts = scene.arrows.map((ar) => {
    const f = byId.get(ar.claim);
    const name = KIND_NAME[ar.kind];
    const sym = f?.symbol ? ` ${f.symbol}` : f?.magnitude ? ` ${speak(f.magnitude)}` : '';
    const mag = f?.symbol && f.magnitude ? `, equal to ${speak(f.magnitude)}` : '';
    return `${name}${sym}${mag}, ${scene.statedOnly && ar.dir === 'normal-out' ? 'perpendicular to the slope' : DIR_WORDS[ar.dir]}${scene.statedOnly && !f?.atStated ? '' : `, ${AT_WORDS[ar.at]}`}.`;
  });
  return [head, ...parts].join(' ');
}

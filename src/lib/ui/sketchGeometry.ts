/**
 * Pure geometry for the top-down sketch. Takes a generic Outline/Plan (no template specifics),
 * works for arbitrary wall directions.
 */
import type { Cm, Outline, Plan, Point, ScaffoldConfig, Vec } from '../domain/types';
import { solutionOffset } from '../engine/index';
import { fieldColor } from './colors';
import { wallLabel } from './format';

export interface FieldRect {
  key: string;
  points: string; // SVG polygon points
  length: Cm;
  color: string;
  center: Point;
  /** Rotation in degrees for text along the wall, kept upright. */
  angle: number;
}

export interface WallLabel {
  key: string;
  text: string;
  pos: Point;
  angle: number;
}

export interface SketchModel {
  viewBox: string;
  fontSize: number;
  outlinePoints: string;
  closed: boolean;
  fields: FieldRect[];
  dimLabels: WallLabel[];
  wallLabels: WallLabel[];
  dimLines: { key: string; x1: number; y1: number; x2: number; y2: number }[];
}

const add = (a: Point, b: Vec, s = 1): Point => ({ x: a.x + b.x * s, y: a.y + b.y * s });
export const fmt = (n: number) => Math.round(n * 10) / 10;
export const ptsAttr = (ps: Point[]) => ps.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(' ');

/** Angle of a direction in degrees, normalised to (-90, 90] so text is never upside down. */
export function uprightAngle(d: Vec): number {
  let a = (Math.atan2(d.y, d.x) * 180) / Math.PI;
  if (a > 90) a -= 180;
  if (a <= -90) a += 180;
  return fmt(a);
}

function unit(from: Point, to: Point): Vec {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

/**
 * Scaffold field rectangles of the selected solutions, in outline coordinates. Each run starts at the actual start of
 * its selected solution (solutionOffset: may lie before the wall start at corners, or after it at inner corners /
 * gaps). `corners` collects all rectangle corners (for bounding boxes).
 */
export function scaffoldFields(plan: Plan, config: ScaffoldConfig): { fields: FieldRect[]; corners: Point[] } {
  const fields: FieldRect[] = [];
  const corners: Point[] = [];
  for (const wp of plan.walls) {
    const { wall, requirement } = wp;
    const d = unit(wall.from, wall.to);
    const n = wall.normal;
    const sol = wp.solutions[wp.selected];
    if (!sol) continue;
    let along = solutionOffset(requirement, sol);
    if (!Number.isFinite(along)) along = 0;
    sol.fields.forEach((len, i) => {
      const base = add(wall.from, d, along);
      const p0 = add(base, n, config.wallGap);
      const p1 = add(p0, d, len);
      const p2 = add(p1, n, config.deckWidth);
      const p3 = add(p0, n, config.deckWidth);
      corners.push(p0, p1, p2, p3);
      fields.push({
        key: `${wall.id}-${i}`,
        points: ptsAttr([p0, p1, p2, p3]),
        length: len,
        color: fieldColor(len),
        center: { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 },
        angle: uprightAngle(d),
      });
      along += len;
    });
  }
  return { fields, corners };
}

export function buildSketch(outline: Outline, plan: Plan, config: ScaffoldConfig): SketchModel {
  // Scaffold fields along each wall.
  const { fields, corners } = scaffoldFields(plan, config);
  const all: Point[] = [...outline.points, ...corners];

  // Bounding box of geometry (outline + scaffold).
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of all) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
  }
  if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 100; maxY = 100; }
  const span = Math.max(maxX - minX, maxY - minY, 100);
  // Font size relative to the drawing size: readable regardless of building size.
  const fontSize = fmt(span * 0.045);

  // Labels.
  const dimLabels: WallLabel[] = [];
  const wallLabels: WallLabel[] = [];
  const dimLines: SketchModel['dimLines'] = [];
  const outer = config.wallGap + config.deckWidth;
  for (const wp of plan.walls) {
    const { wall } = wp;
    const d = unit(wall.from, wall.to);
    const n = wall.normal;
    const mid = { x: (wall.from.x + wall.to.x) / 2, y: (wall.from.y + wall.to.y) / 2 };
    // Dimension on the building side (opposite the normal): a line slightly inside plus the text.
    const lineOff = fontSize * 0.5;
    const a = add(add(wall.from, n, -lineOff), d, Math.min(fontSize * 0.3, wall.length * 0.05));
    const b = add(add(wall.to, n, -lineOff), d, -Math.min(fontSize * 0.3, wall.length * 0.05));
    dimLines.push({ key: wall.id, x1: fmt(a.x), y1: fmt(a.y), x2: fmt(b.x), y2: fmt(b.y) });
    const dimPos = add(mid, n, -(lineOff + fontSize * 0.75));
    dimLabels.push({ key: wall.id, text: `${wall.length}`, pos: dimPos, angle: uprightAngle(d) });
    // Wall label outside, beyond the scaffold.
    const wlPos = add(mid, n, outer + fontSize * 0.9);
    wallLabels.push({ key: wall.id, text: wallLabel(wall.index), pos: wlPos, angle: 0 });
    all.push(dimPos, wlPos);
  }

  for (const p of all) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
  }
  const pad = fontSize * 1.5;
  const vb = [minX - pad, minY - pad, maxX - minX + 2 * pad, maxY - minY + 2 * pad].map(fmt);

  return {
    viewBox: vb.join(' '),
    fontSize,
    outlinePoints: ptsAttr(outline.points),
    closed: outline.closed,
    fields,
    dimLabels,
    wallLabels,
    dimLines,
  };
}

/** Normalised SVG path data for a small shape icon (fits into a 0..size box). */
export function iconPoints(outline: Outline, size = 40, pad = 4): string {
  const ps = outline.points;
  if (ps.length === 0) return '';
  const xs = ps.map((p) => p.x);
  const ys = ps.map((p) => p.y);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const w = Math.max(...xs) - minX, h = Math.max(...ys) - minY;
  const s = (size - 2 * pad) / Math.max(w, h, 1);
  const ox = pad + (size - 2 * pad - w * s) / 2;
  const oy = pad + (size - 2 * pad - h * s) / 2;
  return ps.map((p) => `${fmt(ox + (p.x - minX) * s)},${fmt(oy + (p.y - minY) * s)}`).join(' ');
}

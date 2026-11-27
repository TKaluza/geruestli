/**
 * Pure geometry for the Wand-Designer canvas. Sizes of strokes, text and hit areas are derived from
 * the rendered width in pixels, so labels stay readable whatever the building size.
 */
import type { Point, Vec } from '../domain/types';
import type { Measurement, OpeningPosition, Sketch, SketchWall } from '../domain/sketch';
import { fmt, uprightAngle, type FieldRect } from './sketchGeometry';
import {
  cornerWalls,
  findDistance,
  fmtNum,
  measurementState,
  pointLabel,
  wallLabelOf,
  type MeasurementState,
  type Positions,
} from './sketchEdit';

export interface DesignerInput {
  sketch: Sketch;
  /** Solved (or stored) positions by point id. */
  pos: Positions;
  freeIds: string[];
  residuals: Record<string, number>;
  warnCm: number;
  /** Opening positions per wall id (from openingCheck). */
  openings: Record<string, OpeningPosition[]>;
  /** Scaffold fields in outline coordinates and the translation outline → sketch coordinates. */
  fields: FieldRect[];
  fieldCorners: Point[];
  fieldShift: Vec;
  /** Rendered width of the drawing in px. */
  widthPx: number;
  /** Max rendered height in px. */
  maxHeightPx: number;
}

export interface DWall {
  id: string;
  /** Building-side strip polygon. */
  strip: string;
  neutral: boolean;
  x1: number; y1: number; x2: number; y2: number;
  label: string;
  labelPos: Point;
  labelAngle: number;
  state: MeasurementState | 'none';
  /** Length measurement id (for highlighting), if any. */
  lengthId: string | null;
  openings: { id: string; kind: 'window' | 'door'; rect: string; x1: number; y1: number; x2: number; y2: number; swing: string }[];
}

export interface DCorner { id: string; x: number; y: number; label: string; labelPos: Point; free: boolean }

export interface DDim {
  id: string;
  kind: 'diagonal' | 'pointLine' | 'angle';
  /** Line or arc path. */
  path: string;
  text: string;
  textPos: Point;
  textAngle: number;
  state: MeasurementState;
  /** Assumed right angle: drawn as a small square marker without text. */
  marker: boolean;
}

export interface DesignerModel {
  viewBox: string;
  /** cm per screen px. */
  s: number;
  heightPx: number;
  thickness: number;
  font: number;
  walls: DWall[];
  corners: DCorner[];
  dims: DDim[];
  fields: FieldRect[];
  fieldShift: Vec;
}

const add = (a: Vec, b: Vec, k = 1): Point => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const len = (v: Vec) => Math.hypot(v.x, v.y);
const norm = (v: Vec): Vec => {
  const l = len(v);
  return l < 1e-9 ? { x: 0, y: 0 } : { x: v.x / l, y: v.y / l };
};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Unit normal towards the building side (opposite of the scaffold side). null for side 'none'. */
export function buildingNormal(w: SketchWall, d: Vec): Vec | null {
  // Right of direction d on screen (y down) is (-dy, dx).
  const right = { x: -d.y, y: d.x };
  if (w.scaffoldSide === 'right') return { x: -right.x, y: -right.y };
  if (w.scaffoldSide === 'left') return right;
  return null;
}

function intersect(p: Vec, d: Vec, q: Vec, e: Vec): Point | null {
  const den = d.x * e.y - d.y * e.x;
  if (Math.abs(den) < 1e-6) return null;
  const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / den;
  return add(p, d, t);
}

const P = (p: Vec) => `${fmt(p.x)},${fmt(p.y)}`;

export function buildDesigner(inp: DesignerInput): DesignerModel {
  const { sketch, pos } = inp;
  const cw = Math.max(inp.widthPx, 200);

  // --- Bounding box in cm (points, building strips at their max thickness, fields) ---
  const pts: Point[] = [];
  for (const p of sketch.points) if (pos[p.id]) pts.push(pos[p.id]);
  for (const c of inp.fieldCorners) pts.push(add(c, inp.fieldShift));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
  }
  if (!Number.isFinite(minX)) { minX = 0; minY = 0; maxX = 100; maxY = 100; }
  const MIN_SPAN = 150;
  if (maxX - minX < MIN_SPAN) { const c = (minX + maxX) / 2; minX = c - MIN_SPAN / 2; maxX = c + MIN_SPAN / 2; }
  if (maxY - minY < MIN_SPAN / 3) { const c = (minY + maxY) / 2; minY = c - MIN_SPAN / 6; maxY = c + MIN_SPAN / 6; }
  const W0 = maxX - minX, H0 = maxY - minY;
  const PAD = 46; // px for labels outside the geometry
  const maxH = Math.max(inp.maxHeightPx, 2 * PAD + 120);
  const minH = 200;
  let W = W0 / (1 - (2 * PAD) / cw);
  W = Math.max(W, (cw * H0) / (maxH - 2 * PAD));
  const s = W / cw;
  const pad = PAD * s;
  let H = H0 + 2 * pad;
  H = Math.max(H, minH * s);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const vb = [cx - W / 2, cy - H / 2, W, H].map(fmt);

  const font = 13 * s;
  const t = clamp(25, 5 * s, 14 * s);

  // --- Walls ---
  const dirs = new Map<string, Vec>();
  for (const w of sketch.walls) {
    const a = pos[w.a], b = pos[w.b];
    if (a && b) dirs.set(w.id, norm(sub(b, a)));
  }
  /** Inner (offset) end point of a wall strip at one of its corners, mitred with the neighbour. */
  const innerAt = (w: SketchWall, atStart: boolean): Point => {
    const d = dirs.get(w.id)!;
    const n = buildingNormal(w, d)!;
    const p = pos[atStart ? w.a : w.b];
    const base = add(p, n, t);
    const { inWall, outWall } = cornerWalls(sketch, atStart ? w.a : w.b);
    const other = atStart ? inWall : outWall;
    if (!other || other.id === w.id) return base;
    const od = dirs.get(other.id);
    if (!od) return base;
    const on = buildingNormal(other, od);
    if (!on) return base;
    const x = intersect(base, d, add(p, on, t), od);
    if (!x || len(sub(x, p)) > 3 * t) return base;
    return x;
  };

  const walls: DWall[] = [];
  for (const w of sketch.walls) {
    const a = pos[w.a], b = pos[w.b];
    const d = dirs.get(w.id);
    if (!a || !b || !d) continue;
    const n = buildingNormal(w, d);
    const L = len(sub(b, a));
    let strip: string;
    const side = n ?? { x: -d.y, y: d.x };
    if (n) {
      strip = [a, b, innerAt(w, false), innerAt(w, true)].map(P).join(' ');
    } else {
      const h = t * 0.35;
      strip = [add(a, side, -h), add(b, side, -h), add(b, side, h), add(a, side, h)].map(P).join(' ');
    }
    const lm = findDistance(sketch, w.a, w.b);
    const mid = add(a, d, L / 2);
    const labelOff = (n ? t : t * 0.35) + font * 1.05;
    const lengthText = lm ? fmtNum(L, 0) : `≈${fmtNum(L, 0)}`;
    const ops: DWall['openings'] = [];
    for (const o of inp.openings[w.id] ?? []) {
      const o0 = add(a, d, o.offset);
      const o1 = add(a, d, o.offset + o.width);
      const depth = n ? t : t * 0.35;
      const nn = n ?? side;
      const r0 = n ? o0 : add(o0, nn, -depth);
      const r1 = n ? o1 : add(o1, nn, -depth);
      const rect = [r0, r1, add(o1, nn, depth), add(o0, nn, depth)].map(P).join(' ');
      // Door swing: quarter circle into the building side.
      let swing = '';
      if (o.kind === 'door') {
        const r = Math.min(o.width, 30 * s);
        const tip = add(o0, nn, depth + r);
        const end = add(add(o0, d, r), nn, depth);
        swing = `M${P(add(o0, nn, depth))} L${P(tip)} A${fmt(r)} ${fmt(r)} 0 0 ${nn.x * d.y - nn.y * d.x > 0 ? 1 : 0} ${P(end)}`;
      }
      const c0 = add(o0, nn, n ? depth / 2 : 0), c1 = add(o1, nn, n ? depth / 2 : 0);
      ops.push({ id: o.id, kind: o.kind, rect, x1: fmt(c0.x), y1: fmt(c0.y), x2: fmt(c1.x), y2: fmt(c1.y), swing });
    }
    walls.push({
      id: w.id,
      strip,
      neutral: !n,
      x1: fmt(a.x), y1: fmt(a.y), x2: fmt(b.x), y2: fmt(b.y),
      label: `${wallLabelOf(sketch, w.id)} · ${lengthText}`,
      labelPos: add(mid, side, labelOff),
      labelAngle: uprightAngle(d),
      state: lm ? measurementState(lm, inp.residuals[lm.id], inp.warnCm) : 'none',
      lengthId: lm?.id ?? null,
      openings: ops,
    });
  }

  // --- Corners ---
  const free = new Set(inp.freeIds);
  const corners: DCorner[] = [];
  for (const p of sketch.points) {
    const q = pos[p.id];
    if (!q) continue;
    const { inWall, outWall } = cornerWalls(sketch, p.id);
    const vs: Vec[] = [];
    if (inWall && dirs.get(inWall.id)) { const d = dirs.get(inWall.id)!; vs.push({ x: -d.x, y: -d.y }); }
    if (outWall && dirs.get(outWall.id)) vs.push(dirs.get(outWall.id)!);
    let away: Vec = { x: -0.7, y: -0.7 };
    if (vs.length === 1) away = { x: -vs[0].x, y: -vs[0].y };
    if (vs.length === 2) {
      const sum = add(vs[0], vs[1]);
      if (len(sum) > 0.05) away = norm({ x: -sum.x, y: -sum.y });
      else {
        // Straight through: put it on the scaffold side (opposite the building).
        const w = outWall!;
        const n = buildingNormal(w, vs[1]);
        away = n ? { x: -n.x, y: -n.y } : { x: -vs[1].y, y: vs[1].x };
      }
    }
    corners.push({ id: p.id, x: fmt(q.x), y: fmt(q.y), label: pointLabel(sketch, p.id), labelPos: add(q, away, font * 1.5), free: free.has(p.id) });
  }

  // --- Measurement dims (wall lengths are shown on the wall label) ---
  const dims: DDim[] = [];
  for (const m of sketch.measurements) {
    const state = measurementState(m, inp.residuals[m.id], inp.warnCm);
    const d = dimFor(sketch, pos, m, font, t, dirs);
    if (d) dims.push({ ...d, id: m.id, state });
  }

  return {
    viewBox: vb.join(' '),
    s,
    heightPx: (H / W) * cw,
    thickness: t,
    font,
    walls,
    corners,
    dims,
    fields: inp.fields,
    fieldShift: inp.fieldShift,
  };
}

function dimFor(
  sketch: Sketch,
  pos: Positions,
  m: Measurement,
  font: number,
  t: number,
  dirs: Map<string, Vec>,
): Omit<DDim, 'id' | 'state'> | null {
  if (m.type === 'distance') {
    const isWall = sketch.walls.some((w) => (w.a === m.a && w.b === m.b) || (w.a === m.b && w.b === m.a));
    if (isWall) return null;
    const a = pos[m.a], b = pos[m.b];
    if (!a || !b) return null;
    const d = norm(sub(b, a));
    const L = len(sub(b, a));
    const at = add(a, d, L * 0.36);
    const nrm = { x: -d.y, y: d.x };
    return {
      kind: 'diagonal',
      path: `M${P(a)} L${P(b)}`,
      text: fmtNum(m.value, 0),
      textPos: add(at, nrm, -font * 0.75),
      textAngle: uprightAngle(d),
      marker: false,
    };
  }
  if (m.type === 'pointLine') {
    const w = sketch.walls.find((x) => x.id === m.wall);
    const p = pos[m.point];
    if (!w || !p || !pos[w.a] || !pos[w.b]) return null;
    const a = pos[w.a];
    const d = dirs.get(w.id) ?? norm(sub(pos[w.b], a));
    const k = (p.x - a.x) * d.x + (p.y - a.y) * d.y;
    const foot = add(a, d, k);
    const v = sub(p, foot);
    const vd = norm(v);
    const mid = add(foot, v, 0.5);
    return {
      kind: 'pointLine',
      path: `M${P(p)} L${P(foot)}`,
      text: fmtNum(m.value, 0),
      textPos: add(mid, { x: -vd.y, y: vd.x }, font * 0.75),
      textAngle: uprightAngle(vd),
      marker: false,
    };
  }
  // angle
  const wa = sketch.walls.find((x) => x.id === m.wallA);
  const wb = sketch.walls.find((x) => x.id === m.wallB);
  if (!wa || !wb) return null;
  const c = pos[wa.b];
  const da = dirs.get(wa.id), db = dirs.get(wb.id);
  if (!c || !da || !db) return null;
  const u1 = { x: -da.x, y: -da.y };
  const u2 = db;
  const bis = add(u1, u2);
  const cross = u1.x * u2.y - u1.y * u2.x;
  if (len(bis) < 0.05) {
    // Straight continuation: text only.
    const side = { x: -db.y, y: db.x };
    return { kind: 'angle', path: '', text: `${fmtNum(m.value)}°`, textPos: add(c, side, -(t + font * 1.2)), textAngle: 0, marker: false };
  }
  const bn = norm(bis);
  if (m.assumed) {
    const k = font * 0.8;
    const p1 = add(c, u1, k), p2 = add(add(c, u1, k), u2, k), p3 = add(c, u2, k);
    return { kind: 'angle', path: `M${P(p1)} L${P(p2)} L${P(p3)}`, text: '', textPos: c, textAngle: 0, marker: true };
  }
  const r = font * 1.8;
  const p1 = add(c, u1, r), p2 = add(c, u2, r);
  const sweep = cross > 0 ? 1 : 0;
  return {
    kind: 'angle',
    path: `M${P(p1)} A${fmt(r)} ${fmt(r)} 0 0 ${sweep} ${P(p2)}`,
    text: `${fmtNum(Math.abs(m.value))}°`,
    textPos: add(c, bn, r + font * 1.1),
    textAngle: 0,
    marker: false,
  };
}


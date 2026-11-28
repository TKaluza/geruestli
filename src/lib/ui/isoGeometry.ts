/**
 * Pure isometric projection and depth ordering of a Model3D for the SVG iso view.
 *
 * Coordinates: plan x right, plan y down, z up (cm). The camera looks from the plan's lower right
 * (+x, +y) and from above along (−1, −1, −1); screen x = (x − y)·cos30°, screen y = (x + y)·sin30° − z
 * (SVG y down). The model can be turned in 90° steps around z (clockwise as seen from above).
 *
 * Painter's algorithm: elements are drawn far to near. Centroid depth alone fails for long walls,
 * so for every pair of elements that overlap on screen a plane test decides the order where it can
 * (Newell: B entirely in front of A's plane, or A entirely behind B's plane → A first); the rest
 * falls back to centroid depth. Lines crossing a horizontal plane (deck, roof) are split there.
 */
import type { LineKind, Line3, Model3D, Quad3, QuadKind, Vec3 } from '../domain/model3d';

export type Rotation = 0 | 1 | 2 | 3;
export interface P2 { x: number; y: number }

const COS30 = Math.cos(Math.PI / 6);
const SIN30 = 0.5;
/** Direction from the scene towards the camera (plan coordinates), not normalised. */
const CAMERA: Vec3 = { x: 1, y: 1, z: 1 };
const EPS = 0.5; // cm, plane tolerance
const OVERLAP_TOL = 0.5; // cm (screen units), touching edges do not overlap

export function normRotation(r: number): Rotation {
  return ((((Math.round(r) % 4) + 4) % 4) as Rotation);
}

/** Turns a plan point clockwise (screen, y down) by r × 90° around c. */
export function rotatePoint(p: Vec3, r: Rotation, c: P2 = { x: 0, y: 0 }): Vec3 {
  let dx = p.x - c.x;
  let dy = p.y - c.y;
  for (let i = 0; i < r; i++) {
    const t = dx;
    dx = -dy;
    dy = t;
  }
  return { x: c.x + dx, y: c.y + dy, z: p.z };
}

/** Isometric screen position (SVG coordinates, y down). */
export function project(p: Vec3): P2 {
  return { x: (p.x - p.y) * COS30, y: (p.x + p.y) * SIN30 - p.z };
}

/** Nearness to the camera: larger = closer (drawn later). */
export function nearness(p: Vec3): number {
  return p.x + p.y + p.z;
}

// ---- Items ----

export type ItemKind = QuadKind | LineKind;

export interface IsoItem {
  id: number;
  type: 'quad' | 'line';
  kind: ItemKind;
  /** World points after rotation. */
  pts: Vec3[];
  /** Screen points. */
  screen: P2[];
  /** Centroid nearness. */
  near: number;
  /** Unit plane normal oriented towards the camera and offset (n·p = d); null for lines / edge-on quads. */
  plane: { n: Vec3; d: number } | null;
  min: P2;
  max: P2;
  fieldLength?: number;
  level?: number;
  /** Corner key of corner-deck parts (deck / toeboard quads and guardrail lines in the wedge of a skew corner). */
  cornerKey?: string;
  /** Building walls: 0..3 shade by face orientation on screen (0 = faces left, 3 = faces right). */
  shade?: number;
}

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

/** Newell normal of a polygon (robust for slightly non-planar quads). */
function newellNormal(pts: Vec3[]): Vec3 {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    x += (a.y - b.y) * (a.z + b.z);
    y += (a.z - b.z) * (a.x + b.x);
    z += (a.x - b.x) * (a.y + b.y);
  }
  return { x, y, z };
}

function planeOf(pts: Vec3[]): { n: Vec3; d: number } | null {
  const raw = newellNormal(pts);
  const len = Math.hypot(raw.x, raw.y, raw.z);
  if (len < 1e-9) return null;
  let n = { x: raw.x / len, y: raw.y / len, z: raw.z / len };
  const c = dot(n, CAMERA) / Math.sqrt(3);
  if (Math.abs(c) < 1e-6) return null; // seen edge-on
  if (c < 0) n = { x: -n.x, y: -n.y, z: -n.z };
  const d = pts.reduce((s, p) => s + dot(n, p), 0) / pts.length;
  return { n, d };
}

function bounds(screen: P2[]): { min: P2; max: P2 } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of screen) {
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
  return { min: { x: x0, y: y0 }, max: { x: x1, y: y1 } };
}

function centroid(pts: Vec3[]): Vec3 {
  const n = pts.length;
  return pts.reduce((s, p) => ({ x: s.x + p.x / n, y: s.y + p.y / n, z: s.z + p.z / n }), { x: 0, y: 0, z: 0 });
}

function makeItem(id: number, type: 'quad' | 'line', kind: ItemKind, pts: Vec3[], extra: Partial<IsoItem> = {}): IsoItem {
  const screen = pts.map(project);
  const plane = type === 'quad' ? planeOf(pts) : null;
  const item: IsoItem = { id, type, kind, pts, screen, near: nearness(centroid(pts)), plane, ...bounds(screen), ...extra };
  if (kind === 'buildingWall' && plane) {
    // Visible faces point to +x (screen right) or +y (screen left) after rotation.
    const hx = plane.n.x, hy = plane.n.y;
    const t = Math.abs(hx) + Math.abs(hy) < 1e-9 ? 0 : (hx - hy) / (Math.abs(hx) + Math.abs(hy));
    item.shade = Math.max(0, Math.min(3, Math.floor(((t + 1) / 2) * 4)));
  }
  return item;
}

function isHorizontal(q: Quad3): boolean {
  const z = q.points[0].z;
  return q.points.every((p) => Math.abs(p.z - z) < 1e-6);
}

/** Splits a line at every given z strictly between its end heights. */
export function splitLine(a: Vec3, b: Vec3, zs: number[]): [Vec3, Vec3][] {
  const lo = Math.min(a.z, b.z), hi = Math.max(a.z, b.z);
  const cuts = zs.filter((z) => z > lo + 1e-6 && z < hi - 1e-6);
  if (cuts.length === 0) return [[a, b]];
  const ts = cuts.map((z) => (z - a.z) / (b.z - a.z)).sort((x, y) => x - y);
  const at = (t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
  const pts = [a, ...ts.map(at), b];
  const out: [Vec3, Vec3][] = [];
  for (let i = 0; i + 1 < pts.length; i++) out.push([pts[i], pts[i + 1]]);
  return out;
}

/** Projected items of a model for a rotation (unsorted). */
export function buildItems(model: Model3D, rotation: Rotation): IsoItem[] {
  const c = { x: (model.min.x + model.max.x) / 2, y: (model.min.y + model.max.y) / 2 };
  const rot = (p: Vec3) => rotatePoint(p, rotation, c);
  const zs = [...new Set(model.quads.filter((q) => q.kind !== 'ground' && isHorizontal(q)).map((q) => q.points[0].z))];
  const items: IsoItem[] = [];
  for (const q of model.quads) {
    items.push(makeItem(items.length, 'quad', q.kind, q.points.map(rot), {
      ...(q.fieldLength !== undefined ? { fieldLength: q.fieldLength } : {}),
      ...(q.level !== undefined ? { level: q.level } : {}),
      ...(q.cornerKey !== undefined ? { cornerKey: q.cornerKey } : {}),
    }));
  }
  for (const l of model.lines as Line3[]) {
    for (const [a, b] of splitLine(l.a, l.b, zs)) {
      items.push(makeItem(items.length, 'line', l.kind, [rot(a), rot(b)], {
        ...(l.level !== undefined ? { level: l.level } : {}),
        ...(l.cornerKey !== undefined ? { cornerKey: l.cornerKey } : {}),
      }));
    }
  }
  return items;
}

// ---- Screen overlap (separating axis theorem, convex polygons / segments) ----

function axesOf(poly: P2[]): P2[] {
  const out: P2[] = [];
  const n = poly.length === 2 ? 1 : poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ex = b.x - a.x, ey = b.y - a.y;
    const len = Math.hypot(ex, ey);
    if (len < 1e-9) continue;
    out.push({ x: -ey / len, y: ex / len });
  }
  return out;
}

function projRange(poly: P2[], ax: P2): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const p of poly) {
    const v = p.x * ax.x + p.y * ax.y;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

/** True if the interiors of two convex screen shapes overlap by more than a small tolerance. */
export function screenOverlap(a: P2[], b: P2[]): boolean {
  for (const ax of [...axesOf(a), ...axesOf(b)]) {
    const [a0, a1] = projRange(a, ax);
    const [b0, b1] = projRange(b, ax);
    // Separated (or only touching) on this axis; works for degenerate ranges of segments too.
    if (b0 >= a1 - OVERLAP_TOL || a0 >= b1 - OVERLAP_TOL) return false;
  }
  return true;
}

// ---- Depth order ----

type Side = 'front' | 'behind' | 'on' | 'split';

function classify(pts: Vec3[], plane: { n: Vec3; d: number }): Side {
  let front = false, behind = false;
  for (const p of pts) {
    const s = dot(plane.n, p) - plane.d;
    if (s > EPS) front = true;
    else if (s < -EPS) behind = true;
  }
  return front && behind ? 'split' : front ? 'front' : behind ? 'behind' : 'on';
}

/** -1: a must be drawn before b; 1: b before a; 0: undecided (use centroid depth). */
export function pairOrder(a: IsoItem, b: IsoItem): -1 | 0 | 1 {
  const bVsA = a.plane ? classify(b.pts, a.plane) : null;
  const aVsB = b.plane ? classify(a.pts, b.plane) : null;
  // Lines lying on a surface (openings on a wall) are drawn on top of it.
  if (bVsA === 'on' && b.type === 'line') return -1;
  if (aVsB === 'on' && a.type === 'line') return 1;
  const aFirst = bVsA === 'front' || aVsB === 'behind';
  const bFirst = aVsB === 'front' || bVsA === 'behind';
  if (aFirst && !bFirst) return -1;
  if (bFirst && !aFirst) return 1;
  return 0;
}

/** Min-heap of item indices by (near, id). */
class Heap {
  private a: number[] = [];
  constructor(private key: (i: number) => number) {}
  get size() { return this.a.length; }
  private less(i: number, j: number) {
    const ki = this.key(this.a[i]), kj = this.key(this.a[j]);
    return ki < kj || (ki === kj && this.a[i] < this.a[j]);
  }
  push(v: number) {
    const a = this.a;
    a.push(v);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }
  pop(): number {
    const a = this.a;
    const top = a[0];
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && this.less(l, m)) m = l;
        if (r < a.length && this.less(r, m)) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Items in drawing order (far to near). Pairs that overlap on screen are ordered by plane tests
 * (topological sort), everything else by centroid depth; cycles are broken by centroid depth.
 */
export function depthSort(items: IsoItem[]): IsoItem[] {
  const n = items.length;
  const succ: number[][] = Array.from({ length: n }, () => []);
  const indeg = new Array<number>(n).fill(0);
  const byX = items.map((_, i) => i).sort((i, j) => items[i].min.x - items[j].min.x);
  for (let s = 0; s < n; s++) {
    const i = byX[s];
    const A = items[i];
    for (let t = s + 1; t < n; t++) {
      const j = byX[t];
      const B = items[j];
      if (B.min.x >= A.max.x - OVERLAP_TOL) break;
      if (A.type === 'line' && B.type === 'line') continue;
      if (B.min.y >= A.max.y - OVERLAP_TOL || A.min.y >= B.max.y - OVERLAP_TOL) continue;
      const o = pairOrder(A, B);
      if (o === 0 || !screenOverlap(A.screen, B.screen)) continue;
      const [from, to] = o < 0 ? [i, j] : [j, i];
      succ[from].push(to);
      indeg[to]++;
    }
  }
  const heap = new Heap((i) => items[i].near);
  const done = new Array<boolean>(n).fill(false);
  for (let i = 0; i < n; i++) if (indeg[i] === 0) heap.push(i);
  const out: IsoItem[] = [];
  const release = (i: number) => {
    done[i] = true;
    out.push(items[i]);
    for (const j of succ[i]) if (!done[j] && --indeg[j] === 0) heap.push(j);
  };
  // Remaining nodes sorted by depth, used to break cycles.
  const fallback = items.map((_, i) => i).sort((i, j) => items[i].near - items[j].near || i - j);
  let fb = 0;
  while (out.length < n) {
    if (heap.size > 0) {
      const i = heap.pop();
      if (!done[i]) release(i);
      continue;
    }
    while (fb < n && done[fallback[fb]]) fb++;
    if (fb >= n) break;
    const i = fallback[fb];
    indeg[i] = 0;
    release(i);
  }
  return out;
}

// ---- Rendering helpers ----

export interface IsoScene {
  items: IsoItem[];
  viewBox: string;
  /** Screen width/height of the content (cm units). */
  width: number;
  height: number;
}

/** Sorted items plus a viewBox fitted to the projected bounding box with padding. */
export function buildScene(model: Model3D, rotation: Rotation, padFraction = 0.04): IsoScene {
  const items = depthSort(buildItems(model, rotation));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const it of items) {
    x0 = Math.min(x0, it.min.x); y0 = Math.min(y0, it.min.y);
    x1 = Math.max(x1, it.max.x); y1 = Math.max(y1, it.max.y);
  }
  if (!Number.isFinite(x0)) { x0 = 0; y0 = 0; x1 = 100; y1 = 100; }
  const w = Math.max(x1 - x0, 1), h = Math.max(y1 - y0, 1);
  const pad = Math.max(w, h) * padFraction + 10;
  const r = (v: number) => Math.round(v * 10) / 10;
  return {
    items,
    viewBox: `${r(x0 - pad)} ${r(y0 - pad)} ${r(w + 2 * pad)} ${r(h + 2 * pad)}`,
    width: w + 2 * pad,
    height: h + 2 * pad,
  };
}

/** Style group of an item; consecutive items with the same key are merged into one SVG path. */
export function styleKey(it: IsoItem): string {
  if (it.kind === 'buildingWall') return `buildingWall:${it.shade ?? 1}`;
  if ((it.kind === 'deck' || it.kind === 'toeboard') && it.cornerKey !== undefined) return `${it.kind}:corner`;
  if (it.kind === 'deck' || it.kind === 'toeboard') return `${it.kind}:${it.fieldLength ?? 0}`;
  return it.kind;
}

/** SVG path data of a run of items. */
export function pathData(items: IsoItem[]): string {
  const f = (v: number) => (Math.round(v * 10) / 10).toString();
  return items
    .map((it) => {
      const [p0, ...rest] = it.screen;
      return `M${f(p0.x)} ${f(p0.y)}` + rest.map((p) => `L${f(p.x)} ${f(p.y)}`).join('') + (it.type === 'quad' ? 'Z' : '');
    })
    .join('');
}

/** corner: the path belongs to a corner deck (deck / toeboard quads or lines with cornerKey). */
export interface IsoPath {
  key: string; kind: ItemKind; type: 'quad' | 'line'; d: string; fieldLength?: number; shade?: number; corner?: boolean;
}

/** Merges consecutive items of the same style into paths (keeps the drawing order). */
export function mergePaths(items: IsoItem[]): IsoPath[] {
  const out: IsoPath[] = [];
  let run: IsoItem[] = [];
  let key = '';
  const flush = () => {
    if (run.length === 0) return;
    const h = run[0];
    out.push({
      key: `${out.length}:${key}`, kind: h.kind, type: h.type, d: pathData(run), fieldLength: h.fieldLength, shade: h.shade,
      ...(h.cornerKey !== undefined && (h.kind === 'deck' || h.kind === 'toeboard') ? { corner: true } : {}),
    });
    run = [];
  };
  for (const it of items) {
    const k = styleKey(it);
    if (k !== key) {
      flush();
      key = k;
    }
    run.push(it);
  }
  flush();
  return out;
}

/** Field lengths shown in the model (deck quads of level 1 = fields per level), longest first. */
export function isoLegend(model: Model3D): { length: number; count: number }[] {
  const counts = new Map<number, number>();
  for (const q of model.quads) {
    if (q.kind !== 'deck' || q.fieldLength === undefined || (q.level ?? 1) !== 1) continue;
    counts.set(q.fieldLength, (counts.get(q.fieldLength) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[0] - a[0]).map(([length, count]) => ({ length, count }));
}

/** Number of corner decks per level shown in the model (deck quads with cornerKey on level 1). */
export function isoCornerDecks(model: Model3D): number {
  return model.quads.filter((q) => q.kind === 'deck' && q.cornerKey !== undefined && (q.level ?? 1) === 1).length;
}

/** Highest level in the model (0 = no scaffold). */
export function maxLevel(model: Model3D): number {
  let m = 0;
  for (const q of model.quads) if (q.level !== undefined) m = Math.max(m, q.level);
  for (const l of model.lines) if (l.level !== undefined) m = Math.max(m, l.level);
  return m;
}

/** Darker variant of a #rrggbb colour (amount 0..1). */
export function darken(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const v = Number.parseInt(m[1], 16);
  const ch = (s: number) => Math.round(((v >> s) & 255) * (1 - amount));
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')}`;
}

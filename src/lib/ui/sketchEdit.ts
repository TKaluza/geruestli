/**
 * Pure editing helpers for the Wand-Designer. Every function returns a new Sketch and never
 * mutates its input. Labels: corners E1…, walls W1… by their position in the sketch arrays.
 */
import type { Vec } from '../domain/types';
import type { Measurement, Opening, Side, Sketch, SketchWall } from '../domain/sketch';

export type SelItem = { kind: 'point' | 'wall'; id: string };

/** Tap on an item: toggles it; only 1 wall, 1 corner, 2 corners or corner+wall are kept together, otherwise the tap starts a new selection. */
export function toggleSelection(sel: SelItem[], item: SelItem): SelItem[] {
  if (sel.some((s) => s.kind === item.kind && s.id === item.id)) {
    return sel.filter((s) => !(s.kind === item.kind && s.id === item.id));
  }
  const next = [...sel, item];
  const walls = next.filter((s) => s.kind === 'wall').length;
  if (next.length > 2 || walls > 1) return [item];
  return next;
}

// ---- Labels & lookups ----

export function pointLabel(sketch: Sketch, id: string): string {
  const i = sketch.points.findIndex((p) => p.id === id);
  return i < 0 ? '?' : `E${i + 1}`;
}

export function wallLabelOf(sketch: Sketch, id: string): string {
  const i = sketch.walls.findIndex((w) => w.id === id);
  return i < 0 ? '?' : `W${i + 1}`;
}

export function getWall(sketch: Sketch, id: string): SketchWall | undefined {
  return sketch.walls.find((w) => w.id === id);
}

/** True when the walls form a closed chain (last wall ends at the first wall's start). */
export function isClosed(sketch: Sketch): boolean {
  const ws = sketch.walls;
  return ws.length >= 3 && ws[ws.length - 1].b === ws[0].a;
}

export type DistanceM = Extract<Measurement, { type: 'distance' }>;
export type PointLineM = Extract<Measurement, { type: 'pointLine' }>;
export type AngleM = Extract<Measurement, { type: 'angle' }>;

export function findDistance(sketch: Sketch, a: string, b: string): DistanceM | undefined {
  return sketch.measurements.find(
    (m): m is DistanceM => m.type === 'distance' && ((m.a === a && m.b === b) || (m.a === b && m.b === a)),
  );
}

export function findPointLine(sketch: Sketch, point: string, wall: string): PointLineM | undefined {
  return sketch.measurements.find((m): m is PointLineM => m.type === 'pointLine' && m.point === point && m.wall === wall);
}

export function findAngle(sketch: Sketch, wallA: string, wallB: string): AngleM | undefined {
  return sketch.measurements.find((m): m is AngleM => m.type === 'angle' && m.wallA === wallA && m.wallB === wallB);
}

/** Incoming (ends at the point) and outgoing (starts at the point) wall of a corner. */
export function cornerWalls(sketch: Sketch, pointId: string): { inWall?: SketchWall; outWall?: SketchWall } {
  return {
    inWall: sketch.walls.find((w) => w.b === pointId),
    outWall: sketch.walls.find((w) => w.a === pointId),
  };
}

/** Wall that is exactly the segment between a and b, if any. */
export function wallBetween(sketch: Sketch, a: string, b: string): SketchWall | undefined {
  return sketch.walls.find((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a));
}

// ---- Geometry on solved positions ----

export type Positions = Record<string, Vec>;

export function positionsOf(sketch: Sketch): Positions {
  return Object.fromEntries(sketch.points.map((p) => [p.id, { x: p.x, y: p.y }]));
}

export function dist(pos: Positions, a: string, b: string): number | null {
  const p = pos[a], q = pos[b];
  if (!p || !q) return null;
  return Math.hypot(q.x - p.x, q.y - p.y);
}

/** Perpendicular distance of a point from the infinite line of a wall. */
export function pointLineDist(sketch: Sketch, pos: Positions, point: string, wallId: string): number | null {
  const w = getWall(sketch, wallId);
  const p = pos[point];
  if (!w || !p) return null;
  const a = pos[w.a], b = pos[w.b];
  if (!a || !b) return null;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 1e-9) return null;
  return Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / len;
}

/** Turn angle in degrees from wallA to wallB (positive = right turn on screen, y down). */
export function turnBetween(sketch: Sketch, pos: Positions, wallA: string, wallB: string): number | null {
  const wa = getWall(sketch, wallA), wb = getWall(sketch, wallB);
  if (!wa || !wb) return null;
  const a0 = pos[wa.a], a1 = pos[wa.b], b0 = pos[wb.a], b1 = pos[wb.b];
  if (!a0 || !a1 || !b0 || !b1) return null;
  const d1 = Math.atan2(a1.y - a0.y, a1.x - a0.x);
  const d2 = Math.atan2(b1.y - b0.y, b1.x - b0.x);
  let t = ((d2 - d1) * 180) / Math.PI;
  while (t > 180) t -= 360;
  while (t <= -180) t += 360;
  return t;
}

/** Solved wall length (falls back to the stored point positions). */
export function wallLength(sketch: Sketch, pos: Positions, wallId: string): number | null {
  const w = getWall(sketch, wallId);
  return w ? dist(pos, w.a, w.b) : null;
}

// ---- Ids ----

function allIds(sketch: Sketch): Set<string> {
  const ids = new Set<string>();
  for (const p of sketch.points) ids.add(p.id);
  for (const w of sketch.walls) {
    ids.add(w.id);
    for (const o of w.openings) ids.add(o.id);
  }
  for (const m of sketch.measurements) ids.add(m.id);
  return ids;
}

/** A new id with the given prefix that is not used anywhere in the sketch. */
export function newId(sketch: Sketch, prefix: string): string {
  const ids = allIds(sketch);
  let n = 1;
  while (ids.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

// ---- Measurements ----

function withMeasurements(sketch: Sketch, measurements: Measurement[]): Sketch {
  return { ...sketch, measurements };
}

/** Adds or updates the distance between two corners (wall length or diagonal). A new value counts as measured. */
export function setDistance(sketch: Sketch, a: string, b: string, value: number): Sketch {
  if (a === b || !(value > 0)) return sketch;
  const ex = findDistance(sketch, a, b);
  if (ex) return updateMeasurement(sketch, ex.id, { value });
  return withMeasurements(sketch, [
    ...sketch.measurements,
    { id: newId(sketch, 'um'), type: 'distance', a, b, value },
  ]);
}

/** Adds or updates the perpendicular distance from a corner to a wall's line. */
export function setPointLine(sketch: Sketch, point: string, wall: string, value: number): Sketch {
  if (!(value >= 0)) return sketch;
  const w = getWall(sketch, wall);
  if (!w || w.a === point || w.b === point) return sketch;
  const ex = findPointLine(sketch, point, wall);
  if (ex) return updateMeasurement(sketch, ex.id, { value });
  return withMeasurements(sketch, [
    ...sketch.measurements,
    { id: newId(sketch, 'um'), type: 'pointLine', point, wall, value },
  ]);
}

/** Normalises an angle into (-180, 180]. */
export function normAngle(v: number): number {
  let t = v % 360;
  if (t > 180) t -= 360;
  if (t <= -180) t += 360;
  return t;
}

export type AngleMode = 'assumed' | 'measured' | 'free';

/**
 * Sets the angle at a corner between its incoming and outgoing wall.
 * 'assumed': right angle (±90) keeping the turn direction `currentTurn` (right turn if ~0 or unknown).
 * 'measured': the given turn value. 'free': removes the angle measurement.
 */
export function setCornerAngle(
  sketch: Sketch,
  pointId: string,
  mode: AngleMode,
  value?: number,
  currentTurn?: number | null,
): Sketch {
  const { inWall, outWall } = cornerWalls(sketch, pointId);
  if (!inWall || !outWall || inWall.id === outWall.id) return sketch;
  const ex = findAngle(sketch, inWall.id, outWall.id);
  const rest = sketch.measurements.filter((m) => m !== ex);
  if (mode === 'free') return withMeasurements(sketch, rest);
  let m: AngleM;
  if (mode === 'assumed') {
    const sign = currentTurn != null && currentTurn < -1e-6 ? -1 : 1;
    m = { id: ex?.id ?? newId(sketch, 'um'), type: 'angle', wallA: inWall.id, wallB: outWall.id, value: sign * 90, assumed: true };
  } else {
    if (value == null || !Number.isFinite(value)) return sketch;
    m = { id: ex?.id ?? newId(sketch, 'um'), type: 'angle', wallA: inWall.id, wallB: outWall.id, value: normAngle(value) };
    if (ex?.fixed) m.fixed = true;
  }
  // Keep the position in the list stable when replacing.
  if (ex) return withMeasurements(sketch, sketch.measurements.map((x) => (x === ex ? m : x)));
  return withMeasurements(sketch, [...rest, m]);
}

/** Edits value and/or the fixed flag. A changed value turns an assumption into a measurement. */
export function updateMeasurement(sketch: Sketch, id: string, patch: { value?: number; fixed?: boolean }): Sketch {
  return withMeasurements(
    sketch,
    sketch.measurements.map((m) => {
      if (m.id !== id) return m;
      const next = { ...m } as Measurement;
      if (patch.value !== undefined && Number.isFinite(patch.value)) {
        const v = next.type === 'angle' ? normAngle(patch.value) : patch.value;
        if (next.type !== 'angle' && v < 0) return m;
        if (v !== next.value) {
          next.value = v;
          delete next.assumed;
        }
      }
      if (patch.fixed !== undefined) {
        if (patch.fixed) next.fixed = true;
        else delete next.fixed;
      }
      return next;
    }),
  );
}

export function removeMeasurement(sketch: Sketch, id: string): Sketch {
  return withMeasurements(sketch, sketch.measurements.filter((m) => m.id !== id));
}

// ---- Walls: scaffold side, openings ----

function mapWall(sketch: Sketch, wallId: string, f: (w: SketchWall) => SketchWall): Sketch {
  return { ...sketch, walls: sketch.walls.map((w) => (w.id === wallId ? f(w) : w)) };
}

export function setSide(sketch: Sketch, wallId: string, side: Side): Sketch {
  return mapWall(sketch, wallId, (w) => ({ ...w, scaffoldSide: side }));
}

const flip = (s: Side): Side => (s === 'left' ? 'right' : s === 'right' ? 'left' : 'none');

/** Swaps left/right on every wall ('none' stays). */
export function flipAllSides(sketch: Sketch): Sketch {
  return { ...sketch, walls: sketch.walls.map((w) => ({ ...w, scaffoldSide: flip(w.scaffoldSide) })) };
}

export const DEFAULT_OPENING = {
  window: { gapBefore: 100, width: 120 },
  door: { gapBefore: 100, width: 100 },
} as const;

export function addOpening(sketch: Sketch, wallId: string, kind: Opening['kind']): Sketch {
  const id = newId(sketch, 'op');
  return mapWall(sketch, wallId, (w) => ({ ...w, openings: [...w.openings, { id, kind, ...DEFAULT_OPENING[kind] }] }));
}

export function updateOpening(
  sketch: Sketch,
  wallId: string,
  openingId: string,
  patch: Partial<Pick<Opening, 'gapBefore' | 'width' | 'kind'>>,
): Sketch {
  const clean: Partial<Opening> = {};
  if (patch.kind) clean.kind = patch.kind;
  if (patch.gapBefore !== undefined && patch.gapBefore >= 0) clean.gapBefore = patch.gapBefore;
  if (patch.width !== undefined && patch.width > 0) clean.width = patch.width;
  return mapWall(sketch, wallId, (w) => ({
    ...w,
    openings: w.openings.map((o) => (o.id === openingId ? { ...o, ...clean } : o)),
  }));
}

export function removeOpening(sketch: Sketch, wallId: string, openingId: string): Sketch {
  return mapWall(sketch, wallId, (w) => ({ ...w, openings: w.openings.filter((o) => o.id !== openingId) }));
}

/** Sets or (with undefined/null) removes the check measurement from the last opening to corner b. */
export function setClosingGap(sketch: Sketch, wallId: string, gap: number | null | undefined): Sketch {
  return mapWall(sketch, wallId, (w) => {
    const next = { ...w };
    if (gap == null || !(gap >= 0)) delete next.closingGap;
    else next.closingGap = gap;
    return next;
  });
}

/** Sets or (with null/undefined/<= 0) removes the per-wall height override. */
export function setWallHeight(sketch: Sketch, wallId: string, height: number | null | undefined): Sketch {
  return mapWall(sketch, wallId, (w) => {
    const next = { ...w };
    if (height == null || !(height > 0)) delete next.height;
    else next.height = Math.round(height);
    return next;
  });
}

/** Rest from the end of the last opening to corner b according to the chain (may be negative). */
export function openingRest(wall: SketchWall, length: number): number {
  return length - wall.openings.reduce((s, o) => s + o.gapBefore + o.width, 0);
}

// ---- Solve write-back ----

/** Copies solved positions into the sketch points (unknown ids keep their position). */
export function withSolvedPositions(sketch: Sketch, pos: Positions): Sketch {
  return {
    ...sketch,
    points: sketch.points.map((p) => {
      const q = pos[p.id];
      return q && Number.isFinite(q.x) && Number.isFinite(q.y) ? { ...p, x: q.x, y: q.y } : p;
    }),
  };
}

// ---- Descriptions for lists ----

export interface MeasurementInfo {
  /** "Länge", "Diagonale", "Abstand Ecke–Wand", "Winkel". */
  kind: string;
  /** What it connects, e.g. "W1", "E1–E3", "E2 → W3", "Ecke E2". */
  connects: string;
  unit: 'cm' | '°';
}

export function describeMeasurement(sketch: Sketch, m: Measurement): MeasurementInfo {
  switch (m.type) {
    case 'distance': {
      const w = wallBetween(sketch, m.a, m.b);
      if (w) return { kind: 'Länge', connects: `${wallLabelOf(sketch, w.id)} (${pointLabel(sketch, m.a)}–${pointLabel(sketch, m.b)})`, unit: 'cm' };
      return { kind: 'Diagonale', connects: `${pointLabel(sketch, m.a)}–${pointLabel(sketch, m.b)}`, unit: 'cm' };
    }
    case 'pointLine':
      return { kind: 'Abstand Ecke–Wand', connects: `${pointLabel(sketch, m.point)} → ${wallLabelOf(sketch, m.wall)}`, unit: 'cm' };
    case 'angle': {
      const wa = getWall(sketch, m.wallA);
      return { kind: 'Winkel', connects: `Ecke ${wa ? pointLabel(sketch, wa.b) : '?'}`, unit: '°' };
    }
  }
}

/** Formats a number with at most one decimal (German decimal comma). */
export function fmtNum(v: number, decimals = 1): string {
  const f = 10 ** decimals;
  const r = Math.round(v * f) / f;
  return (Object.is(r, -0) ? 0 : r).toLocaleString('de-CH', { maximumFractionDigits: decimals, useGrouping: false });
}

/** "+3 cm", "−0.4°", "±0 cm". */
export function residualText(v: number | undefined, unit: 'cm' | '°'): string {
  if (v === undefined || !Number.isFinite(v)) return '–';
  const decimals = unit === '°' ? 1 : Math.abs(v) < 10 ? 1 : 0;
  const s = fmtNum(Math.abs(v), decimals);
  if (s === '0') return unit === '°' ? '±0°' : '±0 cm';
  return `${v > 0 ? '+' : '−'}${s}${unit === '°' ? '°' : ' cm'}`;
}

/** Display state of a measurement in canvas and list. */
export type MeasurementState = 'ok' | 'warn' | 'assumed';

export function measurementState(m: Measurement, residual: number | undefined, warnCm: number): MeasurementState {
  if (residual !== undefined && m.type !== 'angle' && Math.abs(residual) >= warnCm) return 'warn';
  // Angles: a turn deviation that moves a 10 m wall end by >= warn threshold.
  if (residual !== undefined && m.type === 'angle' && Math.abs(residual) >= angleWarnDeg(warnCm)) return 'warn';
  if (m.assumed) return 'assumed';
  return 'ok';
}

/** Angle deviation (°) that shifts the end of a 10 m wall by `warnCm`. */
export function angleWarnDeg(warnCm: number): number {
  return (Math.atan(warnCm / 1000) * 180) / Math.PI;
}

/** Sort key: larger = more deviation. Angles are scaled to cm over 10 m. */
export function deviationScore(m: Measurement, residual: number | undefined): number {
  if (residual === undefined || !Number.isFinite(residual)) return 0;
  if (m.type === 'angle') return Math.abs(Math.tan((residual * Math.PI) / 180) * 1000);
  return Math.abs(residual);
}

/** Pure editing helpers for the wall chain of a sketch. All functions return a new Sketch and never mutate their input. */
import type { Cm, Outline, Vec } from '../../domain/types';
import type { Measurement, Opening, Side, Sketch, SketchPoint, SketchWall } from '../../domain/sketch';
import {
  cloneSketch, direction, isClosedChain, nextId, outsideSide, rotate, signedArea2, turnDeg, wrapDeg,
} from './geometry';

/** Max deviation from ±90° (degrees) for which a corner is treated as a right angle. */
export const RIGHT_ANGLE_TOLERANCE_DEG = 1;

/** A new, empty sketch. */
export function emptySketch(): Sketch {
  return { points: [], walls: [], measurements: [] };
}

function pointMap(sketch: Sketch): Map<string, SketchPoint> {
  return new Map(sketch.points.map((p) => [p.id, p]));
}

/** Side for a new wall: that of the last wall with a scaffold, else 'right' (scaffold below a wall drawn left→right, as for open outlines in deriveWalls). */
function inheritedSide(walls: SketchWall[]): Side {
  for (let i = walls.length - 1; i >= 0; i--) if (walls[i].scaffoldSide !== 'none') return walls[i].scaffoldSide;
  return 'right';
}

/** Right angle (±90) if `turn` is within the tolerance of one, else null. */
function rightAngle(turn: number): number | null {
  if (Math.abs(turn - 90) <= RIGHT_ANGLE_TOLERANCE_DEG) return 90;
  if (Math.abs(turn + 90) <= RIGHT_ANGLE_TOLERANCE_DEG) return -90;
  return null;
}

/**
 * Append a wall to the end of the chain (first call creates the first two points at (0,0) and (length,0)).
 * turn: degrees relative to the previous wall direction, positive = right turn on screen.
 * Adds a distance measurement, plus an angle measurement for angleMode 'assumed' (assumed: true) or 'measured'.
 * A closed chain is returned unchanged.
 */
export function appendWall(sketch: Sketch, length: Cm, turn: number, angleMode: 'assumed' | 'measured' | 'free'): Sketch {
  if (isClosedChain(sketch)) return sketch;
  const out = cloneSketch(sketch);
  const pts = pointMap(out);
  const pid = () => nextId('p', out.points.map((p) => p.id));
  const wid = () => nextId('w', out.walls.map((w) => w.id));
  const mid = () => nextId('m', out.measurements.map((m) => m.id));

  const last = out.walls[out.walls.length - 1];
  let start: SketchPoint;
  let dir: Vec = { x: 1, y: 0 };
  if (!last) {
    start = { id: pid(), x: 0, y: 0 };
    out.points.push(start);
  } else {
    start = pts.get(last.b)!;
    const a = pts.get(last.a);
    const prevDir = a && start ? direction(a, start) : null;
    dir = rotate(prevDir ?? { x: 1, y: 0 }, turn);
  }
  const end: SketchPoint = { id: pid(), x: start.x + dir.x * length, y: start.y + dir.y * length };
  out.points.push(end);
  const wall: SketchWall = { id: wid(), a: start.id, b: end.id, scaffoldSide: inheritedSide(out.walls), openings: [] };
  out.walls.push(wall);
  out.measurements.push({ id: mid(), type: 'distance', a: start.id, b: end.id, value: length });
  if (last && angleMode !== 'free') {
    const m: Measurement = { id: mid(), type: 'angle', wallA: last.id, wallB: wall.id, value: wrapDeg(turn) };
    if (angleMode === 'assumed') m.assumed = true;
    out.measurements.push(m);
  }
  return out;
}

/**
 * Close the chain with a wall from the last point to the first (needs at least 2 walls; otherwise / if already
 * closed the input is returned). No distance measurement is added; assumed ±90 angle measurements are added at
 * both ends where the current geometry is within 1° of a right angle.
 * If all scaffolded walls share the same side, the sides are flipped to the outside of the closed polygon
 * (a chain drawn with right turns would otherwise have its scaffold inside the building).
 */
export function closeChain(sketch: Sketch): Sketch {
  if (sketch.walls.length < 2 || isClosedChain(sketch)) return sketch;
  const out = cloneSketch(sketch);
  const pts = pointMap(out);
  const first = out.walls[0];
  const last = out.walls[out.walls.length - 1];
  if (last.b === first.a) return sketch;
  const closing: SketchWall = {
    id: nextId('w', out.walls.map((w) => w.id)), a: last.b, b: first.a, scaffoldSide: inheritedSide(out.walls), openings: [],
  };
  out.walls.push(closing);

  const dirOf = (w: SketchWall) => {
    const a = pts.get(w.a);
    const b = pts.get(w.b);
    return a && b ? direction(a, b) : null;
  };
  for (const [wa, wb] of [[last, closing], [closing, first]] as const) {
    const da = dirOf(wa);
    const db = dirOf(wb);
    if (!da || !db) continue;
    const ra = rightAngle(turnDeg(da, db));
    if (ra === null) continue;
    out.measurements.push({
      id: nextId('m', out.measurements.map((m) => m.id)), type: 'angle', wallA: wa.id, wallB: wb.id, value: ra, assumed: true,
    });
  }

  const sides = new Set(out.walls.map((w) => w.scaffoldSide).filter((s) => s !== 'none'));
  if (sides.size === 1) {
    const poly = out.walls.map((w) => pts.get(w.a)).filter((p): p is SketchPoint => !!p);
    const side = outsideSide(signedArea2(poly));
    for (const w of out.walls) if (w.scaffoldSide !== 'none') w.scaffoldSide = side;
  }
  return out;
}

/**
 * Remove the last wall of the chain. A closed chain is just reopened (closing wall removed, no point removed).
 * Otherwise points no longer used by any wall are removed too. Measurements referencing removed walls/points go as well.
 */
export function removeLastWall(sketch: Sketch): Sketch {
  if (sketch.walls.length === 0) return sketch;
  const out = cloneSketch(sketch);
  const removed = out.walls.pop()!;
  const used = new Set(out.walls.flatMap((w) => [w.a, w.b]));
  const goneP = new Set([removed.a, removed.b].filter((id) => !used.has(id)));
  out.points = out.points.filter((p) => !goneP.has(p.id));
  out.measurements = out.measurements.filter((m) => {
    switch (m.type) {
      case 'distance': return !goneP.has(m.a) && !goneP.has(m.b);
      case 'pointLine': return !goneP.has(m.point) && m.wall !== removed.id;
      case 'angle': return m.wallA !== removed.id && m.wallB !== removed.id;
    }
  });
  return out;
}

/**
 * Sketch from an outline: points p1… at the outline vertices, walls w1… per segment, one distance measurement per
 * wall (rounded length) and an assumed angle measurement at every corner (±90 when within 1° of a right angle,
 * otherwise the actual turn, so the shape stays determined). Non-null `outline.heights` become SketchWall.height. Sides: `outline.sides` if given, else the outside of a
 * closed outline, else 'right' (open-outline convention). `outline.openings` become chained openings.
 */
export function sketchFromOutline(outline: Outline): Sketch {
  // Drop consecutive duplicates (and the repeated first point of a closed outline), keeping the segment index.
  const raw = outline.points ?? [];
  const pts: { x: number; y: number; seg: number }[] = [];
  raw.forEach((p, i) => {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    const prev = pts[pts.length - 1];
    if (prev && prev.x === p.x && prev.y === p.y) prev.seg = i;
    else pts.push({ x: p.x, y: p.y, seg: i });
  });
  if (outline.closed) {
    while (pts.length > 1 && pts[0].x === pts[pts.length - 1].x && pts[0].y === pts[pts.length - 1].y) pts.pop();
  }
  const sketch = emptySketch();
  if (pts.length < 2) return sketch;
  const closed = outline.closed && pts.length >= 3;
  const n = pts.length;
  const segCount = closed ? n : n - 1;
  const auto: Side = closed ? outsideSide(signedArea2(pts)) : 'right';

  sketch.points = pts.map((p, i) => ({ id: `p${i + 1}`, x: p.x, y: p.y }));
  let mCount = 0;
  const mid = () => `m${++mCount}`;
  for (let i = 0; i < segCount; i++) {
    const seg = pts[i].seg;
    const a = sketch.points[i];
    const b = sketch.points[(i + 1) % n];
    const positions = outline.openings?.[seg] ?? [];
    const openings: Opening[] = [];
    let cursor = 0;
    for (const o of [...positions].sort((x, y) => x.offset - y.offset)) {
      openings.push({ id: o.id, kind: o.kind, gapBefore: o.offset - cursor, width: o.width });
      cursor = o.offset + o.width;
    }
    const wall: SketchWall = { id: `w${i + 1}`, a: a.id, b: b.id, scaffoldSide: outline.sides?.[seg] ?? auto, openings };
    const height = outline.heights?.[seg];
    if (typeof height === 'number' && Number.isFinite(height)) wall.height = height;
    sketch.walls.push(wall);
    sketch.measurements.push({ id: mid(), type: 'distance', a: a.id, b: b.id, value: Math.round(Math.hypot(b.x - a.x, b.y - a.y)) });
  }
  const corners = closed ? segCount : segCount - 1;
  for (let k = 0; k < corners; k++) {
    const wa = sketch.walls[k];
    const wb = sketch.walls[(k + 1) % segCount];
    const da = direction(pts[k], pts[(k + 1) % n]);
    const db = direction(pts[(k + 1) % n], pts[(k + 2) % n]);
    if (!da || !db) continue;
    const t = turnDeg(da, db);
    sketch.measurements.push({ id: mid(), type: 'angle', wallA: wa.id, wallB: wb.id, value: rightAngle(t) ?? t, assumed: true });
  }
  return sketch;
}

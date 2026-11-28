import type { Joint, Outline, Point, Vec, Wall } from '../domain/types';
import type { Side } from '../domain/sketch';

/**
 * Splits an outline into walls with outward normals and joint types.
 *
 * Coordinates are SVG-like (x right, y down).
 *
 * Normal convention:
 * - Closed outline: the normal points away from the building interior. The
 *   winding is detected via the signed (shoelace) area, so both windings work.
 * - Open outline: there is no interior, so by convention the scaffold lies on
 *   the side given by n = (-dy, dx) for wall direction d = (dx, dy). For a wall
 *   drawn left→right, d = (1, 0) and n = (0, 1): the scaffold is BELOW the line
 *   on screen.
 *
 * Joints: 'free' at the ends of an open outline; at a vertex of a closed
 * outline 'outer' for a convex corner and 'inner' for a reflex corner.
 * Collinear vertices (no real corner) are reported as 'outer'.
 *
 * With `outline.sides` the normals and joints follow the given scaffold sides (see deriveWallsWithSides), and
 * `outline.openings` are copied into `wall.openings`, non-null `outline.heights` into `wall.height`.
 *
 * Lengths are rounded Euclidean lengths; walls need not be axis-aligned.
 * Consecutive duplicate points (zero-length segments) are skipped.
 */
export function deriveWalls(outline: Outline): Wall[] {
  return deriveWallsWithSides(outline).map((x) => x.wall);
}

/**
 * deriveWalls plus the scaffold side of each wall ('auto' without `outline.sides`).
 *
 * With `outline.sides`, the normal of segment i lies on the given side relative to its direction from→to (y down):
 * 'right' = (-dy, dx), i.e. BELOW a wall drawn left→right (identical to the open-outline convention), 'left' =
 * (dy, -dx); a 'none' wall keeps the automatic normal. Joints are then classified relative to the scaffold:
 * 'outer' if the scaffold wraps around the outside of the corner (it lies on the side the chain turns away from),
 * 'inner' if it sits in the inside of the corner; 'free' at open ends, next to a 'none' wall, or where the
 * scaffold changes sides. Collinear joints count as 'outer' (as without sides).
 */
export function deriveWallsWithSides(outline: Outline): { wall: Wall; side: Side | 'auto' }[] {
  const kept = dedupe(outline.points ?? [], outline.closed);
  const pts = kept.map((k) => k.p);
  if (pts.length < 2) return [];
  // A "closed" outline with only two distinct points is just a line.
  const closed = outline.closed && pts.length >= 3;

  const n = pts.length;
  const segCount = closed ? n : n - 1;
  const area2 = closed ? signedArea2(pts) : 0;
  // In y-down coordinates a positive shoelace sum means clockwise on screen;
  // then the outward normal of direction d is (dy, -dx). Otherwise (-dy, dx),
  // which is also the open-outline convention (and the fallback for degenerate
  // zero-area polygons).
  const orient = area2 > 0 ? 1 : -1;

  const dirs: Vec[] = [];
  for (let i = 0; i < segCount; i++) dirs.push(unit(pts[i], pts[(i + 1) % n]));
  // Original segment index (into outline.sides / outline.openings) of each derived segment.
  const segIndex = kept.slice(0, segCount).map((k) => k.seg);
  // Automatic side: the one the automatic normal points to (missing entries of `sides` fall back to it).
  const autoSide: Side = orient > 0 ? 'left' : 'right';
  const sideOf = (i: number): Side => outline.sides?.[segIndex[i]] ?? autoSide;
  const hasSides = Array.isArray(outline.sides);

  const autoJoint = (inDir: Vec, outDir: Vec): Joint => {
    const cross = inDir.x * outDir.y - inDir.y * outDir.x;
    return cross * orient < 0 ? 'inner' : 'outer';
  };
  /** Joint between segment i (incoming) and j (outgoing) with explicit sides. */
  const sideJoint = (i: number, j: number): Joint => {
    const si = sideOf(i);
    const sj = sideOf(j);
    if (si === 'none' || sj === 'none' || si !== sj) return 'free';
    const cross = dirs[i].x * dirs[j].y - dirs[i].y * dirs[j].x; // > 0: right turn on screen
    const turnSide: Side = cross > 0 ? 'right' : 'left';
    if (Math.abs(cross) < 1e-12) return 'outer';
    return si === turnSide ? 'inner' : 'outer';
  };

  const out: { wall: Wall; side: Side | 'auto' }[] = [];
  for (let i = 0; i < segCount; i++) {
    const from = pts[i];
    const to = pts[(i + 1) % n];
    const d = dirs[i];
    const side = hasSides ? sideOf(i) : autoSide;
    let normal: Vec = orient > 0 ? { x: d.y, y: -d.x } : { x: -d.y, y: d.x };
    if (side === 'right') normal = { x: -d.y, y: d.x };
    else if (side === 'left') normal = { x: d.y, y: -d.x };
    let startJoint: Joint = 'free';
    let endJoint: Joint = 'free';
    if (hasSides) {
      if (closed || i > 0) startJoint = sideJoint((i - 1 + segCount) % segCount, i);
      if (closed || i < segCount - 1) endJoint = sideJoint(i, (i + 1) % segCount);
    } else if (closed) {
      startJoint = autoJoint(dirs[(i - 1 + segCount) % segCount], d);
      endJoint = autoJoint(d, dirs[(i + 1) % segCount]);
    }
    const wall: Wall = {
      id: `w${i}`,
      index: i,
      from: { ...from },
      to: { ...to },
      length: Math.round(Math.hypot(to.x - from.x, to.y - from.y)),
      normal: { x: normal.x + 0, y: normal.y + 0 }, // +0 normalises -0
      startJoint,
      endJoint,
    };
    const openings = outline.openings?.[segIndex[i]];
    if (openings) wall.openings = openings.map((o) => ({ ...o }));
    const height = outline.heights?.[segIndex[i]];
    if (typeof height === 'number' && Number.isFinite(height) && height >= 0) wall.height = height;
    out.push({ wall, side: hasSides ? side : 'auto' });
  }
  return out;
}

function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

/** Drops invalid and consecutive duplicate points; `seg` is the original index of the segment starting at the kept point. */
function dedupe(points: Point[], closed: boolean): { p: Point; seg: number }[] {
  const out: { p: Point; seg: number }[] = [];
  points.forEach((p, i) => {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    const prev = out[out.length - 1];
    if (prev && samePoint(prev.p, p)) prev.seg = i;
    else out.push({ p, seg: i });
  });
  if (closed) while (out.length > 1 && samePoint(out[0].p, out[out.length - 1].p)) out.pop();
  return out;
}

/** Twice the signed shoelace area. */
function signedArea2(pts: Point[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s;
}

function unit(a: Point, b: Point): Vec {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  return { x: dx / len, y: dy / len };
}

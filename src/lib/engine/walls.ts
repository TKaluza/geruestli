import type { Joint, Outline, Point, Vec, Wall } from '../domain/types';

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
 * Lengths are rounded Euclidean lengths; walls need not be axis-aligned.
 * Consecutive duplicate points (zero-length segments) are skipped.
 */
export function deriveWalls(outline: Outline): Wall[] {
  const pts = dedupe(outline.points ?? [], outline.closed);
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

  const jointAt = (inDir: Vec, outDir: Vec): Joint => {
    const cross = inDir.x * outDir.y - inDir.y * outDir.x;
    return cross * orient < 0 ? 'inner' : 'outer';
  };

  const walls: Wall[] = [];
  for (let i = 0; i < segCount; i++) {
    const from = pts[i];
    const to = pts[(i + 1) % n];
    const d = dirs[i];
    const normal: Vec = orient > 0 ? { x: d.y, y: -d.x } : { x: -d.y, y: d.x };
    let startJoint: Joint = 'free';
    let endJoint: Joint = 'free';
    if (closed) {
      startJoint = jointAt(dirs[(i - 1 + segCount) % segCount], d);
      endJoint = jointAt(d, dirs[(i + 1) % segCount]);
    }
    walls.push({
      id: `w${i}`,
      index: i,
      from: { ...from },
      to: { ...to },
      length: Math.round(Math.hypot(to.x - from.x, to.y - from.y)),
      normal: { x: normal.x + 0, y: normal.y + 0 }, // +0 normalises -0
      startJoint,
      endJoint,
    });
  }
  return walls;
}

function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

function dedupe(points: Point[], closed: boolean): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (out.length === 0 || !samePoint(out[out.length - 1], p)) out.push(p);
  }
  if (closed) while (out.length > 1 && samePoint(out[0], out[out.length - 1])) out.pop();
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

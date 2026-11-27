/** Small geometry and id helpers shared by the sketch modules. Coordinates: x right, y down (screen). */
import type { Vec } from '../../domain/types';
import type { Side, Sketch, SketchWall } from '../../domain/sketch';

export const DEG = Math.PI / 180;

/** Wraps an angle in degrees into (-180, 180]. */
export function wrapDeg(a: number): number {
  let r = a % 360;
  if (r > 180) r -= 360;
  if (r <= -180) r += 360;
  return r;
}

/** Rotates v by `deg` degrees; positive = right turn on screen (y down). */
export function rotate(v: Vec, deg: number): Vec {
  const c = Math.cos(deg * DEG);
  const s = Math.sin(deg * DEG);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

/** Turn angle in degrees from direction a to direction b, (-180, 180], positive = right turn on screen. */
export function turnDeg(a: Vec, b: Vec): number {
  return wrapDeg(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y) / DEG);
}

/** Unit direction from p to q, or null for coincident points. */
export function direction(p: Vec, q: Vec): Vec | null {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const len = Math.hypot(dx, dy);
  return len > 1e-9 ? { x: dx / len, y: dy / len } : null;
}

/** Twice the signed shoelace area (positive = clockwise on screen with y down). */
export function signedArea2(pts: Vec[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s;
}

/**
 * Scaffold side that lies outside a closed polygon of the given winding.
 * Clockwise on screen (area2 > 0): the interior is on the right of travel, so outside = 'left'.
 */
export function outsideSide(area2: number): Side {
  return area2 > 0 ? 'left' : 'right';
}

/** Next free id `${prefix}${n}` with n = 1 + the largest number used by ids of that form. */
export function nextId(prefix: string, ids: Iterable<string>): string {
  let max = 0;
  const re = new RegExp(`^${prefix}(\\d+)$`);
  for (const id of ids) {
    const m = re.exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${max + 1}`;
}

/** A sketch whose walls array forms a chain in array order (wall i.b === wall i+1.a). Closed if the last wall ends at the first wall's start. */
export function isClosedChain(sketch: Sketch): boolean {
  const w = sketch.walls;
  return w.length >= 3 && w[w.length - 1].b === w[0].a;
}

/** Deep copy (sketches are plain JSON data). */
export function cloneSketch(sketch: Sketch): Sketch {
  return {
    points: sketch.points.map((p) => ({ ...p })),
    walls: sketch.walls.map(cloneWall),
    measurements: sketch.measurements.map((m) => ({ ...m })),
  };
}

export function cloneWall(w: SketchWall): SketchWall {
  return { ...w, openings: w.openings.map((o) => ({ ...o })) };
}

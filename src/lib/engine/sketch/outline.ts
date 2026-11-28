/** Conversion of a solved sketch into an Outline, and the opening chain check. */
import type { Cm, Outline, Point, Vec } from '../../domain/types';
import type { OpeningPosition, Side, Sketch, SketchSolution, SketchWall, WallOpeningCheck } from '../../domain/sketch';

/** Absolute opening positions along a wall of the given length, plus the chain check. */
export function openingCheck(wall: SketchWall, length: Cm): WallOpeningCheck {
  const positions: OpeningPosition[] = [];
  let cursor = 0;
  for (const o of wall.openings) {
    const offset = cursor + o.gapBefore;
    positions.push({ id: o.id, kind: o.kind, offset, width: o.width });
    cursor = offset + o.width;
  }
  const deviation = wall.closingGap === undefined || wall.closingGap === null ? null : length - (cursor + wall.closingGap);
  return { wallId: wall.id, positions, deviation, overflow: cursor > length + 1e-9 };
}

/** Orders the walls into one simple chain (following a→b). null if that is impossible. */
function chainOrder(sketch: Sketch): { walls: SketchWall[]; closed: boolean } | null {
  const walls = sketch.walls;
  if (walls.length === 0) return null;
  const out = new Map<string, SketchWall>();
  const incoming = new Set<string>();
  for (const w of walls) {
    if (w.a === w.b || out.has(w.a) || incoming.has(w.b)) return null;
    out.set(w.a, w);
    incoming.add(w.b);
  }
  const start = walls.find((w) => !incoming.has(w.a)) ?? walls[0];
  const ordered: SketchWall[] = [];
  const visitedPts = new Set<string>([start.a]);
  let cur: SketchWall | undefined = start;
  let closed = false;
  while (cur) {
    ordered.push(cur);
    if (cur.b === start.a) { closed = true; break; }
    if (visitedPts.has(cur.b)) return null;
    visitedPts.add(cur.b);
    cur = out.get(cur.b);
  }
  if (ordered.length !== walls.length) return null;
  if (closed && ordered.length < 3) return null;
  return { walls: ordered, closed };
}

/**
 * The walls as one chain (open or closed) with solved, rounded coordinates shifted so min x/y = 0; fills `sides`
 * `openings` (positions from the opening chain along the rounded wall length) and `heights` (SketchWall.height, null
 * when unset). null if the walls do not form
 * exactly one simple chain or there are no walls.
 */
export function sketchToOutline(sketch: Sketch, solution: SketchSolution): Outline | null {
  const chain = chainOrder(sketch);
  if (!chain) return null;
  const byId = new Map(sketch.points.map((p) => [p.id, p]));
  const pos = (id: string): Vec | null => solution.points[id] ?? byId.get(id) ?? null;
  const ids = chain.walls.map((w) => w.a);
  if (!chain.closed) ids.push(chain.walls[chain.walls.length - 1].b);
  const raw: Point[] = [];
  for (const id of ids) {
    const p = pos(id);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    raw.push({ x: Math.round(p.x), y: Math.round(p.y) });
  }
  const minX = Math.min(...raw.map((p) => p.x));
  const minY = Math.min(...raw.map((p) => p.y));
  const points = raw.map((p) => ({ x: p.x - minX + 0, y: p.y - minY + 0 }));
  const sides: Side[] = chain.walls.map((w) => w.scaffoldSide);
  const openings = chain.walls.map((w, i) => {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    return openingCheck(w, Math.round(Math.hypot(b.x - a.x, b.y - a.y))).positions;
  });
  const heights = chain.walls.map((w) => (typeof w.height === 'number' && Number.isFinite(w.height) ? w.height : null));
  return { points, closed: chain.closed, sides, openings, heights };
}

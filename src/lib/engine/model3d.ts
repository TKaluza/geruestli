/** 3D geometry for the isometric view. */
import type { Line3, LineKind, Model3D, Quad3, QuadKind, Vec3 } from '../domain/model3d';
import type { Outline, Plan, Point, ScaffoldConfig, Wall } from '../domain/types';
import { DEFAULT_HEIGHT_PARAMS, MAX_LEVELS, deckHeight, wallHeight, type HeightParams } from './height';
import { planCorners } from './corners';
import { needsEndGuard, solutionOffset } from './rules';
import { deriveWallsWithSides } from './walls';

/** Thickness of a wall of an open outline (cm). */
const SLAB = 25;
/** Toe board height (cm). */
const TOEBOARD = 15;
/** Margin of the ground quad around everything else (cm). */
const GROUND_MARGIN = 100;

const fin = (v: number, fallback = 0) => (Number.isFinite(v) ? v : fallback);

/**
 * 3D geometry of building and scaffold for drawing. Building: the outline extruded to its wall heights (closed outline:
 * wall quads + roof quad; open outline: each wall as a 25 cm thick slab on the building side). Scaffold per WallPlan:
 * the run starts at its actual position (RunSolution.offsetStart, else RunRequirement.offsetStart, so runs meet at
 * corners as computed by cornerRule); for each level a deck quad per field (fieldLength set, at deckHeight(level), from wallGap to wallGap+deckWidth off
 * the wall), frames as vertical lines at every field boundary on the inner and outer standard from ground to the top
 * deck plus guardrail posts 100 above it, guardrail lines (at +50 and +100 above each deck) on the outer side per
 * field, end guardrails at the run ends that need one (needsEndGuard: free ends, through ends at outer corners), base jacks, one diagonal per 5 fields on the outer side. Opening lines on
 * the wall face for wall.openings (drawn as rectangles from z=90 to z=210 for windows, 0 to 210 for doors, per storey
 * is not modelled). min/max = bounding box.
 *
 * Details: the roof is flat at the lowest wall height of a closed outline (taller walls stick out above it); it is
 * one quad for 4 corners, otherwise an ear-clipping triangulation where each triangle is a quad with its last point
 * repeated. Frames are drawn per level (base jack top → deck 1, deck k-1 → deck k, level k) plus a horizontal
 * transom across the width at every deck; guardrail posts (kind 'frame', top level) on both standards. Each field and
 * level also gets a 15 cm toeboard quad on the outer side. Diagonals: per level one in the longest field of every
 * group of 5 fields, alternating direction. Anchors: short lines from the inner standard to the wall at the first and
 * last frame and every second frame between, on every second level (and the top level). A ground quad covers
 * everything with a 100 cm margin. Building wall quads, opening lines and all scaffold elements carry wallId.
 *
 * Skew corners (planCorners): at 'adjustable' / 'round' corners the wedge between the two run ends is drawn per level
 * (CornerInfo.levels) as a 'deck' quad without fieldLength (cornerKey set), with a toeboard quad and guardrail lines
 * (+50 / +100) along its outer edge (incoming run's outer end corner → outgoing run's outer start corner). At 'acute',
 * 'uncovered' and 'innerSkew' corners the wedge stays empty (the run ends get end guardrails instead, needsEndGuard).
 */
export function buildModel3D(outline: Outline, plan: Plan, config: ScaffoldConfig, params: HeightParams = DEFAULT_HEIGHT_PARAMS): Model3D {
  const quads: Quad3[] = [];
  const lines: Line3[] = [];
  const quad = (kind: QuadKind, points: [Vec3, Vec3, Vec3, Vec3], extra: Partial<Quad3> = {}) => {
    if (points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))) quads.push({ kind, points, ...extra });
  };
  const line = (kind: LineKind, a: Vec3, b: Vec3, extra: Partial<Line3> = {}) => {
    if ([a, b].every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))) lines.push({ kind, a, b, ...extra });
  };

  // --- building ---
  const walls = deriveWallsWithSides(outline).map((x) => x.wall);
  const closed = outline.closed && walls.length >= 3;
  const v3 = (p: Point | { x: number; y: number }, z: number): Vec3 => ({ x: p.x, y: p.y, z });
  for (const wall of walls) {
    const h = wallHeight(wall, config);
    const wallId = wall.id;
    if (closed) {
      quad('buildingWall', [v3(wall.from, 0), v3(wall.to, 0), v3(wall.to, h), v3(wall.from, h)], { wallId });
    } else {
      // slab on the building side, i.e. opposite to the scaffold normal
      const off = (p: Point) => ({ x: p.x - wall.normal.x * SLAB, y: p.y - wall.normal.y * SLAB });
      const a = wall.from, b = wall.to, a2 = off(a), b2 = off(b);
      quad('buildingWall', [v3(a, 0), v3(b, 0), v3(b, h), v3(a, h)], { wallId });
      quad('buildingWall', [v3(b2, 0), v3(a2, 0), v3(a2, h), v3(b2, h)], { wallId });
      quad('buildingWall', [v3(a2, 0), v3(a, 0), v3(a, h), v3(a2, h)], { wallId });
      quad('buildingWall', [v3(b, 0), v3(b2, 0), v3(b2, h), v3(b, h)], { wallId });
      quad('buildingRoof', [v3(a, h), v3(b, h), v3(b2, h), v3(a2, h)], { wallId });
    }
    openingLines(wall, h, line);
  }
  if (closed) {
    const roofZ = Math.min(...walls.map((w) => wallHeight(w, config)));
    const pts = walls.map((w) => w.from);
    if (pts.length === 4) quad('buildingRoof', [v3(pts[0], roofZ), v3(pts[1], roofZ), v3(pts[2], roofZ), v3(pts[3], roofZ)]);
    else for (const [a, b, c] of triangulate(pts)) quad('buildingRoof', [v3(a, roofZ), v3(b, roofZ), v3(c, roofZ), v3(c, roofZ)]);
  }

  // --- scaffold ---
  const gap = fin(config.wallGap);
  const width = fin(config.deckWidth);
  const railHeight = fin(params.railHeight);
  for (const wp of plan.walls) {
    const sol = wp.solutions[wp.selected];
    const wall = wp.wall;
    if (!sol || sol.fields.length === 0) continue;
    const dx = wall.to.x - wall.from.x;
    const dy = wall.to.y - wall.from.y;
    const len = Math.hypot(dx, dy);
    if (!(len > 0)) continue;
    const d = { x: dx / len, y: dy / len };
    const n = wall.normal;
    const L = typeof wp.levels === 'number' && Number.isFinite(wp.levels) && wp.levels >= 1 ? Math.min(MAX_LEVELS, Math.round(wp.levels)) : 1;
    const wallId = wall.id;
    const P = (t: number, o: number, z: number): Vec3 => ({ x: wall.from.x + d.x * t + n.x * o, y: wall.from.y + d.y * t + n.y * o, z });
    const t: number[] = [fin(solutionOffset(wp.requirement, sol))];
    for (const f of sol.fields) t.push(t[t.length - 1] + f);
    const inner = gap;
    const outer = gap + width;
    const deckZ = (k: number) => deckHeight(k, params);
    const base = fin(params.baseHeight);
    const top = deckZ(L);

    for (const ti of t) {
      for (const o of [inner, outer]) {
        line('baseJack', P(ti, o, 0), P(ti, o, base), { wallId });
        for (let k = 1; k <= L; k++) line('frame', P(ti, o, k === 1 ? base : deckZ(k - 1)), P(ti, o, deckZ(k)), { wallId, level: k });
        line('frame', P(ti, o, top), P(ti, o, top + railHeight), { wallId, level: L });
      }
      for (let k = 1; k <= L; k++) line('frame', P(ti, inner, deckZ(k)), P(ti, outer, deckZ(k)), { wallId, level: k });
      // guardrail post top transom
      line('frame', P(ti, inner, top + railHeight), P(ti, outer, top + railHeight), { wallId, level: L });
    }

    for (let k = 1; k <= L; k++) {
      const z = deckZ(k);
      const level = k;
      sol.fields.forEach((f, i) => {
        const a = t[i], b = t[i + 1];
        quad('deck', [P(a, inner, z), P(b, inner, z), P(b, outer, z), P(a, outer, z)], { wallId, level, fieldLength: f });
        quad('toeboard', [P(a, outer, z), P(b, outer, z), P(b, outer, z + TOEBOARD), P(a, outer, z + TOEBOARD)], { wallId, level });
        for (const r of [railHeight / 2, railHeight]) line('guardrail', P(a, outer, z + r), P(b, outer, z + r), { wallId, level });
      });
      const guarded = [
        ...(needsEndGuard(wp.requirement.start) ? [t[0]] : []),
        ...(needsEndGuard(wp.requirement.end) ? [t[t.length - 1]] : []),
      ];
      for (const te of guarded) {
        for (const r of [railHeight / 2, railHeight]) line('endGuardrail', P(te, inner, z + r), P(te, outer, z + r), { wallId, level });
      }
      // diagonals: longest field in each group of 5
      for (let g = 0; g < sol.fields.length; g += 5) {
        let best = g;
        for (let i = g; i < Math.min(g + 5, sol.fields.length); i++) if (sol.fields[i] > sol.fields[best]) best = i;
        const z0 = k === 1 ? base : deckZ(k - 1);
        const [a, b] = k % 2 === 1 ? [t[best], t[best + 1]] : [t[best + 1], t[best]];
        line('diagonal', P(a, outer, z0), P(b, outer, z), { wallId, level });
      }
      if (k % 2 === 0 || k === L) {
        t.forEach((ti, i) => {
          if (i % 2 === 0 || i === t.length - 1) line('anchor', P(ti, inner, z), P(ti, 0, z), { wallId, level });
        });
      }
    }
  }

  // --- corner decks in the wedge of skew corners ---
  for (const c of planCorners(plan, config)) {
    if ((c.class !== 'adjustable' && c.class !== 'round') || !c.wedge || c.wedge.length !== 4) continue;
    const [ai, ao, bo, bi] = c.wedge;
    const L = Math.min(MAX_LEVELS, c.levels ?? 1);
    const cornerKey = c.key;
    for (let k = 1; k <= L; k++) {
      const z = deckHeight(k, params);
      quad('deck', [v3(ai, z), v3(ao, z), v3(bo, z), v3(bi, z)], { level: k, cornerKey });
      quad('toeboard', [v3(ao, z), v3(bo, z), v3(bo, z + TOEBOARD), v3(ao, z + TOEBOARD)], { level: k, cornerKey });
      for (const r of [railHeight / 2, railHeight]) line('guardrail', v3(ao, z + r), v3(bo, z + r), { level: k, cornerKey });
    }
  }

  // --- bounding box + ground ---
  const box = bounds(quads, lines);
  const g = [
    { x: box.min.x - GROUND_MARGIN, y: box.min.y - GROUND_MARGIN, z: 0 },
    { x: box.max.x + GROUND_MARGIN, y: box.min.y - GROUND_MARGIN, z: 0 },
    { x: box.max.x + GROUND_MARGIN, y: box.max.y + GROUND_MARGIN, z: 0 },
    { x: box.min.x - GROUND_MARGIN, y: box.max.y + GROUND_MARGIN, z: 0 },
  ] as [Vec3, Vec3, Vec3, Vec3];
  if (quads.length + lines.length > 0) quads.unshift({ kind: 'ground', points: g });
  return { quads, lines, ...bounds(quads, lines) };
}

/** Opening rectangles on the wall face (z clipped to the wall height). */
function openingLines(wall: Wall, h: number, line: (kind: LineKind, a: Vec3, b: Vec3, extra?: Partial<Line3>) => void): void {
  if (!wall.openings?.length) return;
  const dx = wall.to.x - wall.from.x;
  const dy = wall.to.y - wall.from.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 0)) return;
  const at = (s: number, z: number): Vec3 => ({ x: wall.from.x + (dx / len) * s, y: wall.from.y + (dy / len) * s, z });
  for (const o of wall.openings) {
    const z0 = Math.min(o.kind === 'door' ? 0 : 90, h);
    const z1 = Math.min(210, h);
    const s0 = fin(o.offset);
    const s1 = s0 + fin(o.width);
    const c = [at(s0, z0), at(s1, z0), at(s1, z1), at(s0, z1)];
    for (let i = 0; i < 4; i++) line('opening', c[i], c[(i + 1) % 4], { wallId: wall.id });
  }
}

function bounds(quads: Quad3[], lines: Line3[]): { min: Vec3; max: Vec3 } {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  const visit = (p: Vec3) => {
    min.x = Math.min(min.x, p.x); min.y = Math.min(min.y, p.y); min.z = Math.min(min.z, p.z);
    max.x = Math.max(max.x, p.x); max.y = Math.max(max.y, p.y); max.z = Math.max(max.z, p.z);
  };
  for (const q of quads) q.points.forEach(visit);
  for (const l of lines) { visit(l.a); visit(l.b); }
  if (min.x === Infinity) return { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  return { min, max };
}

/** Ear-clipping triangulation of a simple polygon (either winding); falls back to a fan if it gets stuck. */
function triangulate(pts: Point[]): [Point, Point, Point][] {
  const area2 = pts.reduce((s, a, i) => { const b = pts[(i + 1) % pts.length]; return s + a.x * b.y - b.x * a.y; }, 0);
  const sign = area2 >= 0 ? 1 : -1;
  const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const inside = (p: Point, a: Point, b: Point, c: Point) =>
    sign * cross(a, b, p) >= 0 && sign * cross(b, c, p) >= 0 && sign * cross(c, a, p) >= 0;
  const idx = pts.map((_, i) => i);
  const out: [Point, Point, Point][] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 10_000) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const a = pts[idx[(i - 1 + idx.length) % idx.length]];
      const b = pts[idx[i]];
      const c = pts[idx[(i + 1) % idx.length]];
      if (sign * cross(a, b, c) <= 0) continue; // reflex or collinear
      const blocked = idx.some((j) => {
        const p = pts[j];
        return p !== a && p !== b && p !== c && inside(p, a, b, c);
      });
      if (blocked) continue;
      out.push([a, b, c]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) out.push([pts[idx[0]], pts[idx[1]], pts[idx[2]]]);
  else for (let i = 1; i + 1 < idx.length; i++) out.push([pts[idx[0]], pts[idx[i]], pts[idx[i + 1]]]);
  return out;
}

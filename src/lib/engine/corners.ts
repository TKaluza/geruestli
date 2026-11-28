/**
 * Corner analysis: which run ends meet at a corner, what kind of corner it is and which run passes through.
 *
 * Geometry (plan view, measured at the deck edges, d = wallGap, b = deckWidth, the same for both runs) for a right
 * angle (recherche b-ecken.md, Layher Blitz Bild 76 / Bilder 81–82):
 * - outer corner: the through run extends d + b beyond the wall corner (to the outer deck edge of the other run),
 *   the abutting run extends d (to the facade-side deck edge of the through run);
 * - inner corner: the through run stops d before the corner (keeps the wall gap to the cross wall), the abutting
 *   run stops d + b before it (at the outer deck edge of the through run).
 * Other angles are approximated in cornerRule (see there).
 */
import type {
  CornerContext, CornerEnd, CornerInfo, CornerKey, EndCorner, Outline, Plan, ScaffoldConfig, Vec, Wall,
} from '../domain/types';
import type { Side } from '../domain/sketch';

/** Turn angles up to this (degrees) count as a collinear continuation ('inline'). */
export const INLINE_MAX_ANGLE = 20;
/** Turn angles above this (degrees, sharp hairpin corners) are treated as free ends. */
export const CORNER_MAX_ANGLE = 135;
/** Tolerance (degrees) within which a corner counts as a right angle (CornerInfo.exact). */
const RIGHT_ANGLE_TOLERANCE = 1;

/** Key of the corner where wall `incomingId` ends and wall `outgoingId` starts, e.g. "w0:w1". */
export function cornerKey(incomingId: string, outgoingId: string): CornerKey {
  return `${incomingId}:${outgoingId}`;
}

const FREE: CornerEnd = { corner: 'free', role: 'free' };

function dir(w: Wall): Vec {
  const dx = w.to.x - w.from.x;
  const dy = w.to.y - w.from.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

/**
 * Corner kind and turn angle (degrees, 0 = straight on) between wall `a` (ending at the vertex) and wall `b`
 * (starting there), both with scaffold on the same side. 'outer' if b turns away from a's scaffold side, 'inner' if
 * it turns towards it; 'inline' for turns <= INLINE_MAX_ANGLE, 'free' for turns > CORNER_MAX_ANGLE.
 */
export function cornerGeometry(a: Wall, b: Wall): { kind: EndCorner; angle: number } {
  const da = dir(a);
  const db = dir(b);
  const cross = da.x * db.y - da.y * db.x;
  const dot = da.x * db.x + da.y * db.y;
  const angle = (Math.atan2(Math.abs(cross), dot) * 180) / Math.PI;
  if (angle <= INLINE_MAX_ANGLE) return { kind: 'inline', angle };
  if (angle > CORNER_MAX_ANGLE) return { kind: 'free', angle };
  const towards = db.x * a.normal.x + db.y * a.normal.y;
  return { kind: towards > 0 ? 'inner' : 'outer', angle };
}

/** Default through run: the longer wall, on equal length the one with the smaller index. */
function defaultThrough(a: Wall, b: Wall): Wall {
  if (a.length !== b.length) return a.length > b.length ? a : b;
  return a.index <= b.index ? a : b;
}

/** Merged per-corner through overrides: config.cornerThrough, then outline.cornerThrough (wins). */
export function cornerOverrides(outline: Outline, config: ScaffoldConfig): Record<CornerKey, string> {
  return { ...(config.cornerThrough ?? {}), ...(outline.cornerThrough ?? {}) };
}

/**
 * Corner context (start/end situation and role) for every item of deriveWallsWithSides, in the same order.
 *
 * Two consecutive walls (a.to === b.from; for a closed outline also last → first) form a corner when both have a
 * scaffold (side !== 'none') on the same side. Unlike Wall.startJoint/endJoint this also applies to interior vertices
 * of open outlines without `sides` (there all walls share the automatic side). Otherwise both ends are free.
 * At an outer/inner corner the default through run (longer wall, tie → smaller index) or the override from
 * `overrides[cornerKey]` gets role 'through', the other 'abut'. Inline joints: both 'abut', no corner key.
 */
export function cornerContexts(
  items: { wall: Wall; side: Side | 'auto' }[],
  overrides: Record<CornerKey, string> = {},
  closed = true,
): CornerContext[] {
  const ctx: CornerContext[] = items.map(() => ({ start: FREE, end: FREE }));
  const n = items.length;
  const same = (p: { x: number; y: number }, q: { x: number; y: number }) => p.x === q.x && p.y === q.y;
  for (let i = 0; i < n; i++) {
    const j = i + 1 < n ? i + 1 : closed && n >= 3 ? 0 : -1;
    if (j < 0) continue;
    const A = items[i];
    const B = items[j];
    if (!same(A.wall.to, B.wall.from)) continue;
    if (A.side === 'none' || B.side === 'none' || A.side !== B.side) continue;
    const { kind, angle } = cornerGeometry(A.wall, B.wall);
    if (kind === 'free') continue;
    if (kind === 'inline') {
      ctx[i].end = { corner: 'inline', role: 'abut', angle, neighborId: B.wall.id };
      ctx[j].start = { corner: 'inline', role: 'abut', angle, neighborId: A.wall.id };
      continue;
    }
    const key = cornerKey(A.wall.id, B.wall.id);
    const o = overrides[key];
    const throughId = o === A.wall.id || o === B.wall.id ? o : defaultThrough(A.wall, B.wall).id;
    ctx[i].end = { corner: kind, role: throughId === A.wall.id ? 'through' : 'abut', angle, cornerKey: key, neighborId: B.wall.id };
    ctx[j].start = { corner: kind, role: throughId === B.wall.id ? 'through' : 'abut', angle, cornerKey: key, neighborId: A.wall.id };
  }
  return ctx;
}

/**
 * Lists the corners of a plan with their current role assignment, in wall order (by the incoming wall). Only corners
 * between two scaffolded walls whose requirements carry a corner key (i.e. built with cornerRule) are listed; free,
 * inline and sharp (> 135°) joints are not. To flip a corner, set Outline.cornerThrough[key] (or
 * ScaffoldConfig.cornerThrough[key]) to the CornerInfo.abut id and rebuild the plan.
 */
export function planCorners(plan: Plan): CornerInfo[] {
  const byStart = new Map<CornerKey, Plan['walls'][number]>();
  for (const wp of plan.walls) {
    const k = wp.requirement.start?.cornerKey;
    if (k) byStart.set(k, wp);
  }
  const out: CornerInfo[] = [];
  for (const a of plan.walls) {
    const end = a.requirement.end;
    if (!end?.cornerKey || (end.corner !== 'outer' && end.corner !== 'inner')) continue;
    const b = byStart.get(end.cornerKey);
    if (!b) continue;
    const angle = end.angle ?? 90;
    const through = end.role === 'through' ? a.wall.id : b.wall.id;
    out.push({
      key: end.cornerKey,
      at: { ...a.wall.to },
      kind: end.corner,
      angle,
      exact: Math.abs(angle - 90) <= RIGHT_ANGLE_TOLERANCE,
      walls: [a.wall.id, b.wall.id],
      through,
      abut: through === a.wall.id ? b.wall.id : a.wall.id,
      defaultThrough: defaultThrough(a.wall, b.wall).id,
    });
  }
  return out;
}

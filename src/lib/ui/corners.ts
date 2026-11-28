/**
 * UI helpers for the corner rule: which run passes through a corner ("durchlaufender Zug") can be flipped per corner.
 * Overrides are kept per drawing mode as Record<CornerKey, wallId> and only store deviations from the default.
 */
import type { CornerInfo, CornerKey, Plan, Point, ScaffoldConfig, Vec } from '../domain/types';
import { wallIdLabel } from './format';

export type CornerOverrides = Record<CornerKey, string>;

const KEY_RE = /^(w\d+):(w\d+)$/;

/** True if the corner's through run differs from the default (longer wall). */
export function isFlipped(c: CornerInfo): boolean {
  return c.through !== c.defaultThrough;
}

/**
 * Overrides after flipping `corner`: the currently abutting wall becomes the through run. An override equal to the
 * default is removed instead of stored. If `validKeys` is given, keys not in it (orphans) are dropped as well.
 */
export function flipCorner(overrides: CornerOverrides, corner: CornerInfo, validKeys?: Iterable<CornerKey>): CornerOverrides {
  const next = validKeys ? pruneCorners(overrides, validKeys) : { ...overrides };
  const through = corner.abut;
  if (through === corner.defaultThrough) delete next[corner.key];
  else next[corner.key] = through;
  return next;
}

/** Only the entries whose key is in `validKeys`. */
export function pruneCorners(overrides: CornerOverrides, validKeys: Iterable<CornerKey>): CornerOverrides {
  const keep = new Set(validKeys);
  const out: CornerOverrides = {};
  for (const [k, v] of Object.entries(overrides)) if (keep.has(k)) out[k] = v;
  return out;
}

/** Only the entries whose two walls (w{i}) both exist in an outline with `wallCount` walls. */
export function pruneByWallCount(overrides: CornerOverrides, wallCount: number): CornerOverrides {
  const out: CornerOverrides = {};
  for (const [k, v] of Object.entries(overrides)) {
    const m = KEY_RE.exec(k);
    if (!m) continue;
    const ok = [m[1], m[2]].every((id) => Number(id.slice(1)) < wallCount);
    if (ok) out[k] = v;
  }
  return out;
}

/** Tolerant parse of stored overrides: keys "wA:wB", value one of the two wall ids. Anything else is dropped. */
export function parseCornerOverrides(v: unknown): CornerOverrides {
  const out: CornerOverrides = {};
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return out;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    const m = KEY_RE.exec(k);
    if (m && typeof x === 'string' && (x === m[1] || x === m[2])) out[k] = x;
  }
  return out;
}

/** "W1/W2". */
export function cornerLabel(c: CornerInfo): string {
  return `${wallIdLabel(c.walls[0])}/${wallIdLabel(c.walls[1])}`;
}

/** "Aussenecke" / "Innenecke", with the angle when it is not a right angle. */
export function cornerKindText(c: CornerInfo): string {
  const kind = c.kind === 'outer' ? 'Aussenecke' : 'Innenecke';
  return c.exact ? kind : `${kind} ${Math.round(c.angle)}°`;
}

/** "W1 läuft durch". */
export function throughText(c: CornerInfo): string {
  return `${wallIdLabel(c.through)} läuft durch`;
}

export interface CornerMarker {
  key: CornerKey;
  /** Marker centre (outline coordinates). */
  pos: Point;
  /** Unit direction of the through run (for the bar drawn in the marker). */
  dir: Vec;
  flipped: boolean;
  label: string;
}

const unit = (from: Point, to: Point): Vec => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
};

/**
 * Marker positions for the corners of a plan: where the deck centre lines of the two runs cross (the corner square of
 * the scaffold). If `minDist` > 0 the marker is pushed out along the same direction to at least that distance from the
 * building corner (keeps it clear of other tap targets at the vertex).
 */
export function cornerMarkers(plan: Plan, corners: CornerInfo[], config: ScaffoldConfig, minDist = 0): CornerMarker[] {
  const byId = new Map(plan.walls.map((wp) => [wp.wall.id, wp.wall]));
  const c = (Number.isFinite(config.wallGap) ? config.wallGap : 0) + (Number.isFinite(config.deckWidth) ? config.deckWidth : 0) / 2;
  const out: CornerMarker[] = [];
  for (const k of corners) {
    const A = byId.get(k.walls[0]);
    const B = byId.get(k.walls[1]);
    if (!A || !B) continue;
    const dA = unit(A.from, A.to);
    const dB = unit(B.from, B.to);
    const at = k.at;
    // Intersection of at + nA·c + s·dA and at + nB·c + t·dB.
    const p = { x: at.x + A.normal.x * c, y: at.y + A.normal.y * c };
    const q = { x: at.x + B.normal.x * c, y: at.y + B.normal.y * c };
    const den = dA.x * dB.y - dA.y * dB.x;
    let pos: Point;
    if (Math.abs(den) < 1e-6) pos = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    else {
      const s = ((q.x - p.x) * dB.y - (q.y - p.y) * dB.x) / den;
      pos = { x: p.x + dA.x * s, y: p.y + dA.y * s };
    }
    if (minDist > 0) {
      const vx = pos.x - at.x;
      const vy = pos.y - at.y;
      const l = Math.hypot(vx, vy);
      if (l < minDist) {
        const ux = l > 1e-6 ? vx / l : (A.normal.x + B.normal.x) / 2;
        const uy = l > 1e-6 ? vy / l : (A.normal.y + B.normal.y) / 2;
        const ul = Math.hypot(ux, uy) || 1;
        pos = { x: at.x + (ux / ul) * minDist, y: at.y + (uy / ul) * minDist };
      }
    }
    out.push({
      key: k.key,
      pos,
      dir: k.through === A.id ? dA : dB,
      flipped: isFlipped(k),
      label: `Ecke ${cornerLabel(k)}: ${throughText(k)} – tippen zum Tauschen`,
    });
  }
  return out;
}

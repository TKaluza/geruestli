/**
 * UI helpers for the corner rule: which run passes through a corner ("durchlaufender Zug") can be flipped per corner.
 * Overrides are kept per drawing mode as Record<CornerKey, wallId> and only store deviations from the default.
 * Skew ("mitre") corners cannot be flipped: both runs end there; the wedge between them is closed by a corner deck
 * ('adjustable', 'round') or stays open ('acute', 'uncovered', 'innerSkew'). Helpers below give their status texts,
 * wedge polygons, corner numbers (E1, E2, … like the corner points of the designer) and warning lists.
 */
import type { CornerInfo, CornerKey, Plan, PlanWarning, Point, ScaffoldConfig, Vec } from '../domain/types';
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

/**
 * "Aussenecke" / "Innenecke", with the building angle α (inside angle of the building corner) when it is not a right
 * angle; falls back to 180° − turn angle when alpha is absent.
 */
export function cornerKindText(c: CornerInfo): string {
  const kind = c.kind === 'outer' ? 'Aussenecke' : 'Innenecke';
  return c.exact ? kind : `${kind} ${cornerAlphaOf(c)}°`;
}

/** Building angle α in whole degrees (CornerInfo.alpha, else 180 − turn angle). */
export function cornerAlphaOf(c: CornerInfo): number {
  return typeof c.alpha === 'number' && Number.isFinite(c.alpha) ? Math.round(c.alpha) : Math.round(180 - c.angle);
}

/** True at mitre corners: both runs end, the through run cannot be flipped. */
export function isMitreCorner(c: CornerInfo): boolean {
  return c.switchable === false;
}

/** True if a corner deck closes the wedge (Eckboden verstellbar / Rundrüstungsboden). */
export function isCoveredCorner(c: CornerInfo): boolean {
  return c.class === 'adjustable' || c.class === 'round';
}

/** Severity of a corner (absent = 'ok'). */
export function cornerSeverity(c: CornerInfo): 'ok' | 'info' | 'warn' {
  return c.severity === 'warn' || c.severity === 'info' ? c.severity : 'ok';
}

/**
 * Status of a corner for lists and markers: at mitre corners by class ("Eckboden 3819", "Rundrüstungsboden 3868",
 * "nicht abgedeckt", "spitze Ecke – Sonderlösung", "schräge Innenecke – Sonderlösung"), else "W1 läuft durch".
 */
export function cornerStatusText(c: CornerInfo): string {
  if (!isMitreCorner(c)) return throughText(c);
  switch (c.class) {
    case 'adjustable': return 'Eckboden 3819';
    case 'round': return 'Rundrüstungsboden 3868';
    case 'uncovered': return 'nicht abgedeckt';
    case 'acute': return 'spitze Ecke – Sonderlösung';
    case 'innerSkew': return 'schräge Innenecke – Sonderlösung';
    default: return 'beide Züge enden';
  }
}

/** Corner number per corner key, e.g. { 'w0:w1': 'E2' }. */
export type CornerNumbers = Record<CornerKey, string>;

/**
 * Corner numbers "E{n}". Default: the corner is the start point of its outgoing wall w{j}, i.e. outline point j →
 * "E{j+1}" (matches the corner points of a designer sketch converted from a template). `labelAt` (e.g. the designer's
 * point label at that position) wins where it returns a label.
 */
export function cornerNumbers(corners: CornerInfo[], labelAt?: (p: Point) => string | null): CornerNumbers {
  const out: CornerNumbers = {};
  for (const c of corners) {
    const own = labelAt?.(c.at);
    if (own) {
      out[c.key] = own;
      continue;
    }
    const m = /^w(\d+)$/.exec(c.walls[1]);
    out[c.key] = m ? `E${Number(m[1]) + 1}` : cornerLabel(c);
  }
  return out;
}

/** "E3 (W2/W3)" or "W2/W3" without a number. */
export function cornerName(c: { key: CornerKey; walls: [string, string] } | CornerInfo, numbers?: CornerNumbers): string {
  const walls = `${wallIdLabel(c.walls[0])}/${wallIdLabel(c.walls[1])}`;
  const n = numbers?.[c.key];
  return n ? `${n} (${walls})` : walls;
}

export interface CornerWedge {
  key: CornerKey;
  /** SVG polygon points (outline coordinates). */
  points: string;
  pts: Point[];
  /** True if a corner deck closes the wedge (drawn filled), else open (dashed outline). */
  covered: boolean;
}

const f1 = (n: number) => Math.round(n * 10) / 10;

/** Wedge polygons of the mitre corners (CornerInfo.wedge with 4 finite points). */
export function cornerWedges(corners: CornerInfo[]): CornerWedge[] {
  const out: CornerWedge[] = [];
  for (const c of corners) {
    const w = c.wedge;
    if (!isMitreCorner(c) || !w || w.length < 3 || !w.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) continue;
    out.push({ key: c.key, pts: w, points: w.map((p) => `${f1(p.x)},${f1(p.y)}`).join(' '), covered: isCoveredCorner(c) });
  }
  return out;
}

export interface WarningItem {
  key: string;
  /** "E3 (W2/W3)". */
  corner: string;
  severity: 'info' | 'warn';
  text: string;
}

/** Warnings of a plan (planWarnings) with corner names, warnings first, then notes; order kept within each. */
export function warningItems(warnings: PlanWarning[], numbers?: CornerNumbers): WarningItem[] {
  const items = warnings.map((w, i): WarningItem => ({
    key: `${w.cornerKey}-${i}`,
    corner: cornerName({ key: w.cornerKey, walls: w.walls }, numbers),
    severity: w.severity === 'warn' ? 'warn' : 'info',
    text: w.text,
  }));
  return [...items.filter((x) => x.severity === 'warn'), ...items.filter((x) => x.severity !== 'warn')];
}

export interface CornerDeckItem {
  cls: 'adjustable' | 'round';
  name: string;
  articleNo: string;
  /** Corner decks over all levels (1 per corner per level). */
  count: number;
}

/** Corner decks needed by the corners (1 per covered corner per level), Eckboden first. */
export function cornerDeckItems(corners: CornerInfo[]): CornerDeckItem[] {
  const n = { adjustable: 0, round: 0 };
  for (const c of corners) {
    if (c.class !== 'adjustable' && c.class !== 'round') continue;
    const l = typeof c.levels === 'number' && Number.isFinite(c.levels) && c.levels >= 1 ? Math.round(c.levels) : 1;
    n[c.class] += l;
  }
  const out: CornerDeckItem[] = [];
  if (n.adjustable > 0) out.push({ cls: 'adjustable', name: 'Eckboden verstellbar', articleNo: '3819.000', count: n.adjustable });
  if (n.round > 0) out.push({ cls: 'round', name: 'Rundrüstungsboden', articleNo: '3868.000', count: n.round });
  return out;
}

/** "W1 läuft durch". */
export function throughText(c: CornerInfo): string {
  return `${wallIdLabel(c.through)} läuft durch`;
}

export interface CornerMarker {
  key: CornerKey;
  /** Marker centre (outline coordinates). */
  pos: Point;
  /** Unit direction of the through run (for the bar drawn in the marker; meaningless at mitre corners). */
  dir: Vec;
  flipped: boolean;
  label: string;
  /** Mitre corner: status marker only, not tappable. */
  mitre: boolean;
  /** Corner deck closes the wedge. */
  covered: boolean;
  severity: 'ok' | 'info' | 'warn';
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
 * Mitre corners with a wedge: the marker sits outside the wedge, on the line from the building corner through the
 * wedge centroid, `mitreGap` (drawing units) beyond the wedge's farthest point, so it does not hide the wedge.
 */
export function cornerMarkers(
  plan: Plan,
  corners: CornerInfo[],
  config: ScaffoldConfig,
  minDist = 0,
  opts: { numbers?: CornerNumbers; mitreGap?: number } = {},
): CornerMarker[] {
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
    const mitre = isMitreCorner(k);
    const wedge = mitre && k.wedge && k.wedge.length > 0 && k.wedge.every((w) => Number.isFinite(w.x) && Number.isFinite(w.y)) ? k.wedge : null;
    if (wedge) {
      const cx = wedge.reduce((s, w) => s + w.x, 0) / wedge.length;
      const cy = wedge.reduce((s, w) => s + w.y, 0) / wedge.length;
      let ux = cx - at.x;
      let uy = cy - at.y;
      let ul = Math.hypot(ux, uy);
      if (ul < 1e-6) {
        ux = A.normal.x + B.normal.x;
        uy = A.normal.y + B.normal.y;
        ul = Math.hypot(ux, uy) || 1;
      }
      ux /= ul;
      uy /= ul;
      const far = Math.max(...wedge.map((w) => (w.x - at.x) * ux + (w.y - at.y) * uy));
      const dist = far + Math.max(0, opts.mitreGap ?? 0);
      pos = { x: at.x + ux * dist, y: at.y + uy * dist };
    } else if (Math.abs(den) < 1e-6) pos = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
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
    const name = cornerName(k, opts.numbers);
    out.push({
      key: k.key,
      pos,
      dir: k.through === A.id ? dA : dB,
      flipped: !mitre && isFlipped(k),
      label: mitre
        ? `Ecke ${name}: ${cornerStatusText(k)} · ${cornerAlphaOf(k)}°`
        : `Ecke ${name}: ${throughText(k)} – tippen zum Tauschen`,
      mitre,
      covered: isCoveredCorner(k),
      severity: cornerSeverity(k),
    });
  }
  return out;
}

/**
 * Position for a corner number label on the building side of the corner: from the building corner `dist` along the
 * bisector of the two walls' inward directions (−(nA + nB)). Null if a wall is missing.
 */
export function cornerNumberPos(plan: Plan, c: CornerInfo, dist: number): Point | null {
  const A = plan.walls.find((wp) => wp.wall.id === c.walls[0])?.wall;
  const B = plan.walls.find((wp) => wp.wall.id === c.walls[1])?.wall;
  if (!A || !B) return null;
  let vx = -(A.normal.x + B.normal.x);
  let vy = -(A.normal.y + B.normal.y);
  let l = Math.hypot(vx, vy);
  if (l < 1e-6) {
    vx = -A.normal.x;
    vy = -A.normal.y;
    l = Math.hypot(vx, vy) || 1;
  }
  return { x: c.at.x + (vx / l) * dist, y: c.at.y + (vy / l) * dist };
}

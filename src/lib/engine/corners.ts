/**
 * Corner analysis: which run ends meet at a corner, what kind of corner it is and which run passes through.
 *
 * Geometry (plan view, measured at the deck edges, d = wallGap, b = deckWidth, the same for both runs) for a right
 * angle (recherche b-ecken.md, Layher Blitz Bild 76 / Bilder 81–82):
 * - outer corner: the through run extends d + b beyond the wall corner (to the outer deck edge of the other run),
 *   the abutting run extends d (to the facade-side deck edge of the through run);
 * - inner corner: the through run stops d before the corner (keeps the wall gap to the cross wall), the abutting
 *   run stops d + b before it (at the outer deck edge of the through run).
 *
 * Skew corners (recherche e-schraegwinklige-ecken.md, sections 1, 2, 7): with the building angle α = 180° − turn
 * angle, every corner is classified (CornerClass, see classifyCorner). Except at right corners (and inline joints)
 * both runs end ("mitre", EndRole 'mitre'), square to their own direction, at the intersection of the inner deck
 * edges (outer corner, extension d·cot(α/2)) or of the outer deck edges (inner corner, −(d+b)·cot(α/2)); see
 * mitreExtension. The wedge between the run ends takes a corner deck ('adjustable' 3819.000, 'round' 3868.000) or
 * stays open (warnings).
 */
import type {
  CornerClass, CornerContext, CornerEnd, CornerInfo, CornerKey, EndCorner, Outline, Plan, PlanWarning, Point,
  ScaffoldConfig, Vec, Wall, WallPlan,
} from '../domain/types';
import type { Side } from '../domain/sketch';
import { cornerDeckLength, componentPartId } from './inventory/catalog';
import { solutionOffset } from './rules';

/**
 * Turn angles below this (degrees, i.e. α > 170°) count as a collinear continuation ('inline', straight butt joint).
 * Was 20°; lowered so that 10°–30° turns (α 150°–170°) get the Rundrüstungsboden 3868.000, which the recherche
 * documents for bends up to 30° (knick 10° ⇔ α 170°). Below 10° the mitre wedge at the outer deck edge is at most
 * 2·(d+b)·tan 5° ≈ 16 cm wide (d 20, b 73) and handled like a straight joint.
 */
export const INLINE_MAX_ANGLE = 10;
/**
 * Turn angles above this (degrees, i.e. α < 30°, hairpin corners) are treated as free ends. Was 135° (α < 45°);
 * the recherche discusses acute outer corners down to α = 30°, so 30°–90° are now computed as 'acute' mitre corners.
 */
export const CORNER_MAX_ANGLE = 150;
/** Tolerance (degrees) around α = 90° within which a corner is classified 'right' (through/abut rule). */
export const RIGHT_ANGLE_TOLERANCE = 2;
/** Largest building angle α (degrees) covered by the verstellbarer Eckboden 3819.000 (45°–90° between end frames). */
export const ADJUSTABLE_MAX_ALPHA = 135;
/** Smallest building angle α (degrees) of the Rundrüstungsboden 3868.000 (bend up to 30°). */
export const ROUND_MIN_ALPHA = 150;
/** Deck width (cm) for which 3819.000 is documented (Blitz 70 Stahl). */
export const ADJUSTABLE_DECK_WIDTH = 73;
/** Largest gap between deck and facade (cm), BauAV Art. 57 Abs. 3. */
export const MAX_FACADE_GAP = 30;
/** Tolerance (degrees) within which a corner counts as a right angle (CornerInfo.exact). */
const EXACT_TOLERANCE = 1;

/** Building angle α in degrees (180 − turn angle), cleaned from floating-point noise (1e-6°). */
export function cornerAlpha(turnAngle: number): number {
  return Math.round((180 - turnAngle) * 1e6) / 1e6;
}

/**
 * Corner class from the corner kind and the building angle α (degrees, see CornerClass). Outer: |α − 90| <= 2 right,
 * α < 88 acute, <= 135 adjustable, < 150 uncovered, <= 170 round, else inline. Inner: right, α > 170 inline, else
 * innerSkew. (cornerGeometry already maps α > 170 to 'inline' and α < 30 to 'free'.)
 */
export function classifyCorner(kind: 'outer' | 'inner', alpha: number): CornerClass {
  if (Math.abs(alpha - 90) <= RIGHT_ANGLE_TOLERANCE) return 'right';
  if (alpha > 180 - INLINE_MAX_ANGLE) return 'inline';
  if (kind === 'inner') return 'innerSkew';
  if (alpha < 90) return 'acute';
  if (alpha <= ADJUSTABLE_MAX_ALPHA) return 'adjustable';
  if (alpha < ROUND_MIN_ALPHA) return 'uncovered';
  return 'round';
}

/** True for corner classes where both runs end (no run passes through): all except 'right' and 'inline'. */
export function isMitreClass(cls: CornerClass | undefined): boolean {
  return cls !== undefined && cls !== 'right' && cls !== 'inline';
}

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
 * it turns towards it; 'inline' for turns < INLINE_MAX_ANGLE, 'free' for turns > CORNER_MAX_ANGLE.
 */
export function cornerGeometry(a: Wall, b: Wall): { kind: EndCorner; angle: number } {
  const da = dir(a);
  const db = dir(b);
  const cross = da.x * db.y - da.y * db.x;
  const dot = da.x * db.x + da.y * db.y;
  const angle = (Math.atan2(Math.abs(cross), dot) * 180) / Math.PI;
  if (cornerAlpha(angle) > 180 - INLINE_MAX_ANGLE) return { kind: 'inline', angle };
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
 * Every corner end gets its CornerEnd.cornerClass (classifyCorner). At a 'right' corner the default through run
 * (longer wall, tie → smaller index) or the override from `overrides[cornerKey]` gets role 'through', the other
 * 'abut'. At skew (mitre) corners both ends get role 'mitre' and overrides are ignored. Inline joints: both 'abut',
 * no corner key.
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
      ctx[i].end = { corner: 'inline', role: 'abut', angle, neighborId: B.wall.id, cornerClass: 'inline' };
      ctx[j].start = { corner: 'inline', role: 'abut', angle, neighborId: A.wall.id, cornerClass: 'inline' };
      continue;
    }
    const key = cornerKey(A.wall.id, B.wall.id);
    const cornerClass = classifyCorner(kind, cornerAlpha(angle));
    if (isMitreClass(cornerClass)) {
      ctx[i].end = { corner: kind, role: 'mitre', angle, cornerKey: key, neighborId: B.wall.id, cornerClass };
      ctx[j].start = { corner: kind, role: 'mitre', angle, cornerKey: key, neighborId: A.wall.id, cornerClass };
      continue;
    }
    const o = overrides[key];
    const throughId = o === A.wall.id || o === B.wall.id ? o : defaultThrough(A.wall, B.wall).id;
    ctx[i].end = { corner: kind, role: throughId === A.wall.id ? 'through' : 'abut', angle, cornerKey: key, neighborId: B.wall.id, cornerClass };
    ctx[j].start = { corner: kind, role: throughId === B.wall.id ? 'through' : 'abut', angle, cornerKey: key, neighborId: A.wall.id, cornerClass };
  }
  return ctx;
}

/** A corner note with its severity. */
interface CornerNote { severity: 'info' | 'warn'; text: string }

const fmt1 = (v: number) => (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '').replace('.', ',');

/** Notes / warnings of a corner (German, short). */
function cornerNotes(cls: CornerClass, deckWidth: number, facadeGap: number | undefined): CornerNote[] {
  const out: CornerNote[] = [];
  switch (cls) {
    case 'adjustable':
      out.push({ severity: 'info', text: 'Verstellbarer Eckboden 3819.000: beide Züge enden am Eckboden.' });
      if (deckWidth !== ADJUSTABLE_DECK_WIDTH) {
        out.push({ severity: 'warn', text: `Eckboden 3819.000 nur für 73 cm Belagbreite belegt (Blitz 70 Stahl) – bei ${deckWidth} cm objektbezogen prüfen.` });
      }
      break;
    case 'uncovered':
      out.push({ severity: 'warn', text: 'Winkel zwischen 135° und 150°: von keinem Eckboden abgedeckt – Eckübergang objektbezogen planen, Züge mit Stirnseite abschliessen.' });
      break;
    case 'round':
      out.push({ severity: 'info', text: 'Rundrüstungsboden 3868.000 – nur als Rundrüstungsdetail belegt.' });
      break;
    case 'acute':
      out.push({ severity: 'warn', text: 'Spitze Aussenecke: keine Systemlösung belegt – Sonderlösung nötig, Züge mit Stirnseite abschliessen.' });
      break;
    case 'innerSkew':
      out.push({ severity: 'warn', text: 'Schräge Innenecke: Züge enden am Schnitt der äusseren Belagkanten – objektbezogen prüfen.' });
      break;
    default:
      break;
  }
  if (facadeGap !== undefined && facadeGap > MAX_FACADE_GAP) {
    out.push({ severity: 'warn', text: `Abstand Belag–Fassade in der Spitze ${fmt1(facadeGap)} cm (über ${MAX_FACADE_GAP} cm, BauAV Art. 57) – zusätzlicher Absturzschutz nötig.` });
  }
  return out;
}

const fin = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Levels of a wall plan (absent/invalid = 1). */
function levelsOf(wp: WallPlan): number {
  const l = wp.levels;
  return typeof l === 'number' && Number.isFinite(l) && l >= 1 ? Math.round(l) : 1;
}

/** Point at `t` along the wall from wall.from and `o` along its normal. */
function at(w: Wall, t: number, o: number): Point {
  const d = dir(w);
  return { x: w.from.x + d.x * t + w.normal.x * o, y: w.from.y + d.y * t + w.normal.y * o };
}

/** Where the run of a wall plan starts and ends along the wall (selected solution, else nominal). */
function runSpan(wp: WallPlan): { start: number; end: number } {
  const req = wp.requirement;
  const sol = wp.solutions[wp.selected];
  if (sol) {
    const start = solutionOffset(req, sol);
    return { start, end: start + sol.totalLength };
  }
  const start = req.offsetStart;
  return { start, end: start + (req.nominalLength ?? req.minLength) };
}

/**
 * Lists the corners of a plan with their current role assignment, in wall order (by the incoming wall). Only corners
 * between two scaffolded walls whose requirements carry a corner key (i.e. built with cornerRule) are listed; free,
 * inline and hairpin (> CORNER_MAX_ANGLE turn) joints are not. To flip a 'right' corner, set Outline.cornerThrough[key]
 * (or ScaffoldConfig.cornerThrough[key]) to the CornerInfo.abut id and rebuild the plan; mitre corners are not
 * switchable.
 *
 * Also fills class, alpha, switchable, levels (smaller level count of both runs), warnings and severity, and at mitre
 * corners wedge (from the selected solutions), part (corner deck id for config.systemId, default 'standard') and, at
 * outer mitre corners, facadeGap = d / sin(α/2). d and b come from the run ends (RunEnd.wallGap / deckWidth), else
 * from `config`.
 */
export function planCorners(plan: Plan, config?: ScaffoldConfig): CornerInfo[] {
  return cornersWithNotes(plan, config).map((x) => x.info);
}

function cornersWithNotes(plan: Plan, config?: ScaffoldConfig): { info: CornerInfo; notes: CornerNote[] }[] {
  const byStart = new Map<CornerKey, Plan['walls'][number]>();
  for (const wp of plan.walls) {
    const k = wp.requirement.start?.cornerKey;
    if (k) byStart.set(k, wp);
  }
  const out: { info: CornerInfo; notes: CornerNote[] }[] = [];
  for (const a of plan.walls) {
    const end = a.requirement.end;
    if (!end?.cornerKey || (end.corner !== 'outer' && end.corner !== 'inner')) continue;
    const b = byStart.get(end.cornerKey);
    if (!b) continue;
    const angle = end.angle ?? 90;
    const alphaExact = cornerAlpha(angle);
    const cls: CornerClass = end.cornerClass ?? (end.role === 'mitre' ? classifyCorner(end.corner, alphaExact) : 'right');
    const mitre = isMitreClass(cls);
    const def = defaultThrough(a.wall, b.wall).id;
    const through = mitre ? def : end.role === 'through' ? a.wall.id : b.wall.id;
    const d = fin(end.wallGap, fin(config?.wallGap, 0));
    const w = fin(end.deckWidth, fin(config?.deckWidth, 0));
    const info: CornerInfo = {
      key: end.cornerKey,
      at: { ...a.wall.to },
      kind: end.corner,
      angle,
      exact: Math.abs(angle - 90) <= EXACT_TOLERANCE,
      walls: [a.wall.id, b.wall.id],
      through,
      abut: through === a.wall.id ? b.wall.id : a.wall.id,
      defaultThrough: def,
      class: cls,
      alpha: Math.round(alphaExact),
      switchable: !mitre,
      levels: Math.min(levelsOf(a), levelsOf(b)),
    };
    let facadeGap: number | undefined;
    if (mitre) {
      const ea = runSpan(a).end;
      const sb = runSpan(b).start;
      info.wedge = [at(a.wall, ea, d), at(a.wall, ea, d + w), at(b.wall, sb, d + w), at(b.wall, sb, d)];
      const len = cornerDeckLength(cls);
      if (cls === 'adjustable' || cls === 'round') info.part = componentPartId(config?.systemId ?? 'standard', 'cornerDeck', len);
      if (end.corner === 'outer') {
        facadeGap = Math.round((d / Math.sin((alphaExact * Math.PI) / 360)) * 10) / 10;
        info.facadeGap = facadeGap;
      }
    }
    const notes = cornerNotes(cls, w, facadeGap);
    info.warnings = notes.map((n) => n.text);
    info.severity = notes.some((n) => n.severity === 'warn') ? 'warn' : notes.length > 0 ? 'info' : 'ok';
    out.push({ info, notes });
  }
  return out;
}

/** All corner notes and warnings of a plan, in corner order (see planCorners). */
export function planWarnings(plan: Plan, config?: ScaffoldConfig): PlanWarning[] {
  return cornersWithNotes(plan, config).flatMap(({ info, notes }) =>
    notes.map((n): PlanWarning => ({ cornerKey: info.key, walls: info.walls, severity: n.severity, text: n.text })));
}

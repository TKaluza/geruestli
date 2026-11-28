import type {
  Cm, CornerClass, CornerContext, CornerEnd, CornerRule, RunEnd, RunRequirement, RunSolution, ScaffoldConfig, Wall,
} from '../domain/types';

/**
 * Largest deck gap per capped run end (cm), when ScaffoldConfig.cornerGapMax is absent.
 * UNVERIFIED ASSUMPTION (provisional value): Suva requires closing parts for gaps > 2.5 cm, Layher offers
 * telescopic U-decks for 4–25.5 cm; 10 cm is a working value, not taken from a source.
 */
export const DEFAULT_CORNER_GAP_MAX: Cm = 10;

/**
 * Old rule: the run covers exactly the wall and may overhang by up to `maxOverhang`; corners are ignored (runs
 * overlap at outer corners and collide at inner corners). Kept for comparison; pass it to buildPlan explicitly.
 */
export const simpleRule: CornerRule = (wall: Wall, config: ScaffoldConfig): RunRequirement => ({
  wallId: wall.id,
  minLength: wall.length,
  maxLength: wall.length + config.maxOverhang,
  offsetStart: 0,
});

const fin = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** True if this end may be longer than nominal: free ends and through ends at outer corners. */
export function endCanOverhang(end: CornerEnd | undefined): boolean {
  return !end || end.role === 'free' || (end.role === 'through' && end.corner === 'outer');
}

/** Mitre corner classes whose wedge is closed by a corner deck (no end face at the run ends). */
const DECKED_MITRE: ReadonlySet<CornerClass> = new Set<CornerClass>(['adjustable', 'round']);

/**
 * True if this run end needs an end guardrail + end toeboard ("Stirnseite"): free ends and through ends at outer
 * corners (the deck end there is an open edge beyond the abutting run). Not needed: abutting ends (their end face
 * joins the side of the through run, recherche: Layher Bild 76 "schliesst mit seiner Stirnseite seitlich an", Bild 81
 * "endet mit seiner Stirnseite am anderen"), through ends at inner corners (they face the cross wall at wallGap,
 * like the facade-side long edge, which has no guardrail either; BauAV Art. 57 Abs. 3: <= 30 cm) and inline joints.
 * Mitre ends: none at 'adjustable' / 'round' corners (the corner deck joins the end frame; 3819.000 has an integrated
 * toeboard), but one at 'acute', 'uncovered' and 'innerSkew' corners (and mitre ends without class): no system corner
 * deck closes the wedge, so each run counts as separately closed and its end face is an open edge (BauAV Art. 22/23,
 * recherche e-schraegwinklige-ecken.md section 1 "separat abgeschlossene Züge").
 * An absent end (rules without corner info) counts as free.
 */
export function needsEndGuard(end: CornerEnd | undefined): boolean {
  if (end?.role === 'mitre') return !(end.cornerClass && DECKED_MITRE.has(end.cornerClass));
  return !end || end.role === 'free' || (end.role === 'through' && end.corner === 'outer');
}

/**
 * Exact (unrounded) nominal extension of a mitre end with equal wall gap d and deck width b on both runs (recherche
 * e-schraegwinklige-ecken.md section 2, F(q,q) = q·cot(α/2)), α = building angle in degrees:
 * outer corner +d·cot(α/2) (to the intersection of the inner deck edges, beyond the wall corner),
 * inner corner −(d + b)·cot(α/2) (stops short, at the intersection of the outer deck edges).
 * Examples (d 20): α 120° → 11.55, α 60° → 34.64.
 */
export function mitreExtension(corner: 'outer' | 'inner', alpha: number, d: Cm, b: Cm): number {
  const c = 1 / Math.tan((alpha * Math.PI) / 360);
  return corner === 'outer' ? d * c : -(d + b) * c;
}

/**
 * Nominal extension (cm) of a run end beyond its wall end. Right angle (t = tan 45° = 1):
 * outer through d + b, outer abut d, inner through −d, inner abut −(d + b) (recherche b-ecken.md, Bild 76:
 * abutting W + d_other, through W + d_other + b_other). Near-right angles θ (turn angle, 'right' class ±2°) are
 * approximated by scaling with t = tan(θ/2). Mitre ends: mitreExtension rounded DOWN to whole cm (a mitre end may not
 * reach beyond the deck edge intersection, else the two runs' decks overlap; e.g. 11.55 → 11, −46.19 → −47).
 * Free and inline ends: 0.
 */
function extensionOf(end: CornerEnd, d: Cm, b: Cm): Cm {
  if (end.corner !== 'outer' && end.corner !== 'inner') return 0;
  if (end.role === 'mitre') return Math.floor(mitreExtension(end.corner, 180 - (end.angle ?? 90), d, b) + 1e-9) + 0;
  const t = Math.tan((((end.angle ?? 90) / 2) * Math.PI) / 180);
  const v = end.corner === 'outer'
    ? (end.role === 'through' ? d + b : d) * t
    : -(end.role === 'through' ? d : d + b) * t;
  return Math.round(v) + 0;
}

/**
 * Corner-aware rule (default of buildPlan / buildPlanWithStock). Per end (from `context`, absent = free):
 * extension = extensionOf(end) (see above), maxGap = config.cornerGapMax (default 10) at ends that may not be
 * longer than nominal (abut, mitre, inner through, inline), else 0. Corner ends also carry wallGap / deckWidth.
 *   nominalLength = wall.length + start.extension + end.extension
 *   minLength     = nominalLength − start.maxGap − end.maxGap
 *   maxLength     = nominalLength + maxOverhang if some end may overhang (free, outer through), else nominalLength
 *   hardMax       = no end may overhang
 *   offsetStart   = −start.extension (position of a run of exactly nominal length)
 * So outer corners and free ends are minima (overhang up to maxOverhang allowed beyond them), inner corners and
 * abutting ends are maxima (gaps up to cornerGapMax per end allowed). Without any corner (both ends free) the
 * result equals simpleRule plus nominalLength/start/end.
 */
export const cornerRule: CornerRule = (wall: Wall, config: ScaffoldConfig, context?: CornerContext): RunRequirement => {
  const d = fin(config.wallGap, 0);
  const b = fin(config.deckWidth, 0);
  const gap = Math.max(0, Math.round(fin(config.cornerGapMax, DEFAULT_CORNER_GAP_MAX)));
  const overhang = Math.max(0, fin(config.maxOverhang, 0));
  const mk = (e: CornerEnd | undefined): RunEnd => {
    const end = e ?? { corner: 'free', role: 'free' };
    const out: RunEnd = { ...end, extension: extensionOf(end, d, b), maxGap: endCanOverhang(end) ? 0 : gap };
    if (end.corner === 'outer' || end.corner === 'inner') {
      out.wallGap = d;
      out.deckWidth = b;
    }
    return out;
  };
  const start = mk(context?.start);
  const end = mk(context?.end);
  const nominal = wall.length + start.extension + end.extension;
  const canOverhang = endCanOverhang(start) || endCanOverhang(end);
  let minLength = nominal - start.maxGap - end.maxGap;
  if (nominal > 0) minLength = Math.max(1, minLength);
  return {
    wallId: wall.id,
    minLength,
    maxLength: canOverhang ? nominal + overhang : nominal,
    offsetStart: -start.extension + 0,
    nominalLength: nominal,
    hardMax: !canOverhang,
    start,
    end,
  };
};

/**
 * Where a run of `total` cm lies for a requirement: start offset relative to wall.from and the actual extension
 * beyond each wall end (negative = stops short).
 *
 * Distribution of the difference to nominal (decided so that the start stays fixed whenever possible, which keeps
 * RunRequirement.offsetStart valid for most solutions):
 * - Excess (total > nominal) goes completely to ONE end that may overhang, in this order: free end at the end, free
 *   start, through end (outer corner) at the end, through start. Free ends first because a protrusion there is
 *   harmless; then a through end at an outer corner, which simply sticks out beyond the abutting run. Never to an
 *   abutting end (it would run into the deck of the through run) or an inner-corner end (cross wall / other run).
 *   Two outer-corner through ends: all to the end (keeps offsetStart fixed).
 * - Deficit (total < nominal) goes to the capped ends (abut / inner through / inline), the end first, each up to
 *   its maxGap; a remaining shortfall (fallback solutions) is split between two capped ends (end gets the larger
 *   half), else taken by the single capped end (or the end if there is none).
 * Without start/end info (simpleRule) the start is req.offsetStart and all difference goes to the end.
 */
export function placeRun(req: RunRequirement, total: Cm): { offsetStart: Cm; startExtension: Cm; endExtension: Cm } {
  const nominal = req.nominalLength ?? req.minLength;
  const sNom = req.start?.extension ?? -req.offsetStart;
  const eNom = req.end?.extension ?? 0;
  let addS = 0;
  let addE = 0;
  const delta = total - nominal;
  if (delta > 0) {
    const s = req.start;
    const e = req.end;
    const free = (x?: CornerEnd) => !x || x.role === 'free';
    const thr = (x?: CornerEnd) => !!x && x.role === 'through' && x.corner === 'outer';
    if (free(e)) addE = delta;
    else if (free(s)) addS = delta;
    else if (thr(e)) addE = delta;
    else if (thr(s)) addS = delta;
    else addE = delta;
  } else if (delta < 0) {
    let rem = -delta;
    const capS = !endCanOverhang(req.start);
    const capE = !endCanOverhang(req.end);
    if (capE) {
      const t = Math.min(rem, Math.max(0, req.end?.maxGap ?? 0));
      addE -= t;
      rem -= t;
    }
    if (capS) {
      const t = Math.min(rem, Math.max(0, req.start?.maxGap ?? 0));
      addS -= t;
      rem -= t;
    }
    if (rem > 0) {
      if (capS && capE) {
        addE -= Math.ceil(rem / 2);
        addS -= Math.floor(rem / 2);
      } else if (capS) addS -= rem;
      else addE -= rem;
    }
  }
  const startExtension = sNom + addS;
  return { offsetStart: -startExtension + 0, startExtension, endExtension: eNom + addE };
}

/** Sets RunSolution.offsetStart (placeRun) on every solution of a corner-aware requirement; others unchanged. */
export function placeSolutions(req: RunRequirement, solutions: RunSolution[]): RunSolution[] {
  if (!req.start && !req.end) return solutions;
  return solutions.map((s) => ({ ...s, offsetStart: placeRun(req, s.totalLength).offsetStart }));
}

/** Actual start offset of a solution (RunSolution.offsetStart, else RunRequirement.offsetStart). */
export function solutionOffset(req: RunRequirement, sol: RunSolution | undefined): Cm {
  return typeof sol?.offsetStart === 'number' ? sol.offsetStart : req.offsetStart;
}

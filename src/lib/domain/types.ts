/** Shared domain contract. All lengths are integer centimetres. */

import type { OpeningPosition, Side } from './sketch';

/** A length in integer centimetres. */
export type Cm = number;

/** A 2D point in plan coordinates (cm). */
export interface Point { x: Cm; y: Cm }

/** A 2D direction vector (unitless, not necessarily integer). */
export interface Vec { x: number; y: number }

/** Building footprint (closed) or open wall line, as an ordered list of vertices. */
export interface Outline {
  points: Point[];
  closed: boolean;
  /** Per segment i (points[i]→points[i+1]; closed: last→first): scaffold side, overrides the automatic side. */
  sides?: Side[];
  /** Per segment: openings (windows/doors) on that wall. */
  openings?: OpeningPosition[][];
  /** Per segment: height override (highest fall edge above ground, cm); null = use ScaffoldConfig.height. */
  heights?: (Cm | null)[];
  /**
   * Per corner: id of the wall whose run passes through the corner ("durchlaufender Zug"), overriding the default
   * (longer wall, tie → smaller index). Key = cornerKey(incomingWallId, outgoingWallId), e.g. "w0:w1" for the
   * corner where wall w0 ends and w1 starts. Wall ids are the derived ids "w{i}" (see deriveWalls). Entries for
   * unknown corners or wall ids that are not one of the corner's two walls are ignored. Wins over
   * ScaffoldConfig.cornerThrough for the same key.
   */
  cornerThrough?: Record<CornerKey, string>;
}

/** Identifies a corner between two consecutive walls: `${incomingWallId}:${outgoingWallId}` (see cornerKey). */
export type CornerKey = string;

/** How a wall ends: free end, outside corner (Aussenecke), inside corner (Innenecke). */
export type Joint = 'free' | 'outer' | 'inner';

/** One straight wall segment derived from an outline. */
export interface Wall {
  id: string;          // e.g. "w0"
  index: number;
  from: Point;
  to: Point;
  length: Cm;
  /** Unit vector pointing away from the building, towards the scaffold side. */
  normal: Vec;
  startJoint: Joint;
  endJoint: Joint;
  /** Openings (windows/doors) on this wall, offsets from `from`. */
  openings?: OpeningPosition[];
  /** Per-wall height override (highest fall edge above ground, cm); absent = ScaffoldConfig.height. */
  height?: Cm;
}

/** A scaffold product system with its available field lengths and deck widths. */
export interface ScaffoldSystem { id: string; name: string; fieldLengths: Cm[]; deckWidths: Cm[] }

/** User-chosen settings for planning a scaffold. */
export interface ScaffoldConfig {
  systemId: string;
  deckWidth: Cm;
  wallGap: Cm;
  maxOverhang: Cm;
  /** Height of the highest fall edge / eaves above ground (cm). Default 600 when absent. */
  height?: Cm;
  /** Fixed number of decked levels for all walls; null/absent = derive from height. */
  levelsOverride?: number | null;
  /**
   * Largest deck gap (cm) tolerated per run end where the run may not be longer than nominal (abutting ends,
   * through ends at inner corners, collinear joints). Absent = DEFAULT_CORNER_GAP_MAX (10, unverified assumption).
   */
  cornerGapMax?: Cm;
  /** Per-corner through-run overrides, same format as Outline.cornerThrough (which wins on the same key). */
  cornerThrough?: Record<CornerKey, string>;
  /**
   * Default selection 'fewFields': among solutions with |overhang| <= preferredOverhang pick the one with the fewest
   * fields. Absent = DEFAULT_PREFERRED_OVERHANG (30, unverified assumption).
   */
  preferredOverhang?: Cm;
  /** How pickDefault chooses the default solution: 'fewFields' (default) or 'minOverhang' (old behaviour: index 0). */
  selectionMode?: 'fewFields' | 'minOverhang';
}

/** Role of a run end at a corner: free end, run passing the corner ("durchlaufend"), run abutting the other ("anstossend"). */
export type EndRole = 'free' | 'through' | 'abut';

/**
 * Corner situation at a run end: 'free' (open end, neighbour without scaffold, scaffold changes sides, or a sharp
 * corner > 135° turn), 'outer' / 'inner' corner, 'inline' (nearly collinear continuation, turn <= 20°; the two runs
 * meet end to end, both ends 'abut').
 */
export type EndCorner = 'free' | 'outer' | 'inner' | 'inline';

/** Corner situation and role of one run end, as decided before the rule computes lengths. */
export interface CornerEnd {
  corner: EndCorner;
  role: EndRole;
  /** Turn angle between the two walls in degrees (0 = straight on, 90 = right angle); absent at free ends. */
  angle?: number;
  /** Key of the corner (absent at free and inline ends). */
  cornerKey?: CornerKey;
  /** Id of the neighbouring wall at this end (absent at free ends). */
  neighborId?: string;
}

/** Corner situation of both ends of a wall (passed to a CornerRule). */
export interface CornerContext { start: CornerEnd; end: CornerEnd }

/** A run end as computed by cornerRule. */
export interface RunEnd extends CornerEnd {
  /** Nominal extension beyond the wall end (cm, along the wall; negative = the run stops short of the wall end). */
  extension: Cm;
  /** Largest gap tolerated at this end (cm); 0 at ends that may overhang (free ends, through ends at outer corners). */
  maxGap: Cm;
}

/**
 * Required scaffold run length for one wall. offsetStart: where the run starts relative to wall.from along the wall
 * direction (negative = before the wall start) for a run of exactly nominal length (nominalLength, else minLength).
 * The actual start of a solution is RunSolution.offsetStart when set (it differs when excess length or a gap is
 * taken at the start end, see placeRun).
 */
export interface RunRequirement {
  wallId: string;
  minLength: Cm;
  maxLength: Cm;
  offsetStart: Cm;
  /** Target length (Soll) = wall length + start.extension + end.extension; absent = minLength. */
  nominalLength?: Cm;
  /** maxLength must not be exceeded (no end may overhang); if nothing fits, solveRun returns shorter solutions. */
  hardMax?: boolean;
  /** Start end (at wall.from); absent = free end without extension. */
  start?: RunEnd;
  /** End end (at wall.to); absent = free end without extension. */
  end?: RunEnd;
}

/** One candidate combination of fields that satisfies a run requirement. */
export interface RunSolution {
  fields: Cm[];
  totalLength: Cm;
  /** totalLength − (nominalLength ?? minLength); negative = shorter than nominal (gaps at corners). */
  overhang: Cm;
  fieldCount: number;
  /** Where this solution starts relative to wall.from (cm); absent = RunRequirement.offsetStart. */
  offsetStart?: Cm;
  /** Set (> 0) when nothing fitted the requirement and the solution is this much shorter than minLength. */
  shortfall?: Cm;
}

/** Plan for a single wall: its requirement, candidate solutions and the selected one (index into solutions). */
export interface WallPlan {
  wall: Wall;
  requirement: RunRequirement;
  solutions: RunSolution[];
  selected: number;
  /** Number of decked scaffold levels for this wall (absent = treat as 1). */
  levels?: number;
  /** Building height used for this wall (cm). */
  height?: Cm;
}

/** Complete scaffold plan for an outline. */
export interface Plan { walls: WallPlan[] }

/** One line of the packing list: number of fields of a given length and deck width. */
export interface PackingItem { fieldLength: Cm; deckWidth: Cm; count: number }

/** A numeric input parameter of a shape template. */
export interface TemplateParam { key: string; label: string; default: Cm; min: Cm }

/** A parametric building shape (e.g. rectangle, L-shape) that builds an outline. */
export interface ShapeTemplate { id: string; name: string; params: TemplateParam[]; build(values: Record<string, Cm>): Outline }

/** Computes the required run for a wall, accounting for how its ends are joined (context absent = free ends). */
export type CornerRule = (wall: Wall, config: ScaffoldConfig, context?: CornerContext) => RunRequirement;

/** A corner between two scaffolded walls with its current role assignment (see planCorners). */
export interface CornerInfo {
  key: CornerKey;
  /** The shared vertex. */
  at: Point;
  kind: 'outer' | 'inner';
  /** Turn angle in degrees (90 = right angle). */
  angle: number;
  /** True if the corner is a right angle (±1°), where the corner geometry is exact. */
  exact: boolean;
  /** [incoming wall id (ends here), outgoing wall id (starts here)]. */
  walls: [string, string];
  /** Wall id of the through run. */
  through: string;
  /** Wall id of the abutting run. */
  abut: string;
  /** Wall id the default rule would let run through (longer wall, tie → smaller index). */
  defaultThrough: string;
}

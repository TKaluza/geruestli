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
}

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
}

/** Required scaffold run length for one wall. offsetStart: where the run starts relative to wall.from along the wall direction (negative = before the wall start). */
export interface RunRequirement { wallId: string; minLength: Cm; maxLength: Cm; offsetStart: Cm }

/** One candidate combination of fields that satisfies a run requirement. */
export interface RunSolution { fields: Cm[]; totalLength: Cm; overhang: Cm; fieldCount: number }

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

/** Computes the required run for a wall, accounting for how its ends are joined. */
export type CornerRule = (wall: Wall, config: ScaffoldConfig) => RunRequirement;

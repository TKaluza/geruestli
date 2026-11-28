/** Wand-Designer contract: constraint-based 2D sketch of walls, solved by least-squares adjustment. */
import type { Cm, Vec } from './types';

/** Side of a wall (relative to its direction a→b, as seen on screen with y down) where the scaffold goes. 'none' = no scaffold on this wall. */
export type Side = 'left' | 'right' | 'none';

/** A corner. x/y are the initial guess / last solved position in cm (may be fractional). */
export interface SketchPoint { id: string; x: number; y: number }

/** Window/door anchored on a wall, dimensioned as a chain: gapBefore is measured from the previous opening's end (or from corner a for the first). */
export interface Opening { id: string; kind: 'window' | 'door'; gapBefore: Cm; width: Cm }

/** A straight wall between two sketch points. */
export interface SketchWall {
  id: string;
  /** Start point id. */
  a: string;
  /** End point id. */
  b: string;
  scaffoldSide: Side;
  /** Ordered from a to b. */
  openings: Opening[];
  /** Optional measured rest from the last opening to corner b (check measurement). */
  closingGap?: Cm;
  /** Optional per-wall height override (highest fall edge above ground, cm). */
  height?: Cm;
}

interface MeasurementBase {
  id: string;
  /** Treated as certain (very high weight). */
  fixed?: boolean;
  /** Default assumption (e.g. right angle), not actually measured. */
  assumed?: boolean;
}

export type Measurement =
  /** Distance between any two corners: a wall length or a diagonal. */
  | (MeasurementBase & { type: 'distance'; a: string; b: string; value: Cm })
  /** Perpendicular distance from a corner to the (infinite) line of a wall. */
  | (MeasurementBase & { type: 'pointLine'; point: string; wall: string; value: Cm })
  /** Turn angle in degrees from the direction of wallA (a→b) to the direction of wallB (a→b), range (-180, 180], positive = right turn as seen on screen (y down). wallA.b must equal wallB.a. 90 / -90 = right angle. */
  | (MeasurementBase & { type: 'angle'; wallA: string; wallB: string; value: number });

/** The whole sketch: corners, walls and measurements. */
export interface Sketch { points: SketchPoint[]; walls: SketchWall[]; measurements: Measurement[] }

/** Result of the least-squares adjustment. */
export interface SketchSolution {
  /** Adjusted positions by point id. */
  points: Record<string, Vec>;
  converged: boolean;
  /** Remaining degrees of freedom after removing rigid-body motion (0 = fully determined). */
  dof: number;
  /** Number of redundant measurements (>0 = overdetermined somewhere). Both dof and redundancy can be >0 at once. */
  redundancy: number;
  /** Points that can still move. */
  freePointIds: string[];
  /** Per measurement id: adjusted value minus measured value (cm; degrees for angles). */
  residuals: Record<string, number>;
  /** Largest absolute residual in cm over distance/pointLine measurements. */
  maxDeviation: number;
}

/** Absolute position of an opening along its wall: offset from the wall start. */
export interface OpeningPosition { id: string; kind: 'window' | 'door'; offset: Cm; width: Cm }

/** deviation = wall length − (sum of gaps + widths + closingGap); null when closingGap is not set. overflow = openings extend past the wall end. */
export interface WallOpeningCheck { wallId: string; positions: OpeningPosition[]; deviation: Cm | null; overflow: boolean }

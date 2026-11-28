/** 3D geometry model of building and scaffold, used by the isometric view. */
import type { Cm } from './types';

/** 3D point in cm. x right, y down in plan view (same as the 2D outline), z up from ground. */
export interface Vec3 { x: number; y: number; z: number }

export type QuadKind = 'buildingWall' | 'buildingRoof' | 'deck' | 'toeboard' | 'ground';
export type LineKind = 'frame' | 'guardrail' | 'endGuardrail' | 'diagonal' | 'baseJack' | 'anchor' | 'opening';

/**
 * A planar quadrilateral. level is 1-based (scaffold parts); fieldLength set on deck quads of fields. Corner deck
 * quads (wedge at a skew corner) are kind 'deck' without fieldLength and carry cornerKey.
 */
export interface Quad3 { kind: QuadKind; points: [Vec3, Vec3, Vec3, Vec3]; wallId?: string; level?: number; fieldLength?: Cm; cornerKey?: string }

/** A line segment. level is 1-based (scaffold parts); cornerKey set on lines of a corner deck. */
export interface Line3 { kind: LineKind; a: Vec3; b: Vec3; wallId?: string; level?: number; cornerKey?: string }

/** All geometry plus its axis-aligned bounding box. */
export interface Model3D { quads: Quad3[]; lines: Line3[]; min: Vec3; max: Vec3 }

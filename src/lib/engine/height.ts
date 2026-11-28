/** Scaffold height / levels. */
import type { Cm, ScaffoldConfig, Wall } from '../domain/types';

export interface HeightParams { levelHeight: Cm; baseHeight: Cm; railHeight: Cm; railAboveEdge: Cm }

/** levelHeight 200 (frame height), baseHeight 20 (base jack), railHeight 100 (top rail above deck), railAboveEdge 80 (top rail must exceed the highest fall edge by this; Swiss BauAV Art. 26). */
export const DEFAULT_HEIGHT_PARAMS: HeightParams = { levelHeight: 200, baseHeight: 20, railHeight: 100, railAboveEdge: 80 };

/** Upper bound for the number of levels (guards against absurd input). */
export const MAX_LEVELS = 50;

/** Building height used when neither the wall nor the config sets one (cm). */
export const DEFAULT_BUILDING_HEIGHT: Cm = 600;

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Levels capped to [1, MAX_LEVELS]. */
function clampLevels(n: number): number {
  return Math.min(MAX_LEVELS, Math.max(1, n));
}

/** Number of decked levels so that the top guardrail is at least railAboveEdge above `height`: deck k (1-based) lies at baseHeight + k*levelHeight; smallest n >= 1 with baseHeight + n*levelHeight + railHeight >= height + railAboveEdge. */
export function levelsFor(height: Cm, params: HeightParams = DEFAULT_HEIGHT_PARAMS): number {
  if (typeof height !== 'number' || !Number.isFinite(height) || height < 0) return 1;
  const levelHeight = num(params.levelHeight, DEFAULT_HEIGHT_PARAMS.levelHeight);
  if (levelHeight <= 0) return 1;
  const need = height + num(params.railAboveEdge, 0) - num(params.baseHeight, 0) - num(params.railHeight, 0);
  // Small epsilon so exact boundaries (e.g. need = 2·levelHeight) are not pushed up by float noise.
  return clampLevels(Math.ceil(need / levelHeight - 1e-9));
}

/** Deck height above ground of level k (1-based). */
export function deckHeight(level: number, params: HeightParams = DEFAULT_HEIGHT_PARAMS): Cm {
  return num(params.baseHeight, 0) + num(level, 0) * num(params.levelHeight, 0);
}

/** Building height for one wall: wall.height ?? config.height ?? 600 (non-finite/negative values are skipped). */
export function wallHeight(wall: Wall, config: ScaffoldConfig): Cm {
  for (const h of [wall.height, config.height]) if (typeof h === 'number' && Number.isFinite(h) && h >= 0) return h;
  return DEFAULT_BUILDING_HEIGHT;
}

/** Levels for one wall: config.levelsOverride if set (>=1), else levelsFor(wall.height ?? config.height ?? 600). */
export function wallLevels(wall: Wall, config: ScaffoldConfig, params: HeightParams = DEFAULT_HEIGHT_PARAMS): number {
  const o = config.levelsOverride;
  if (typeof o === 'number' && Number.isFinite(o) && o >= 1) return clampLevels(Math.round(o));
  return levelsFor(wallHeight(wall, config), params);
}

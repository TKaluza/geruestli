/**
 * Scaffold height / levels for the UI: info texts (pure) and engine-backed helpers that never throw.
 */
import type { Plan, ScaffoldConfig } from '../domain/types';
import { DEFAULT_HEIGHT_PARAMS, deckHeight, levelsFor } from '../engine/index';
import { errorMessage } from './format';

export const DEFAULT_HEIGHT = 600;
export const HEIGHT_BOUNDS = { min: 100, max: 5000 } as const;
export const LEVELS_BOUNDS = { min: 1, max: 25 } as const;

/** "1 Lage" / "3 Lagen". */
export function levelsText(n: number): string {
  return n === 1 ? '1 Lage' : `${n} Lagen`;
}

/** "3 Lagen · oberster Belag auf 620 cm · Geländer 720 cm". */
export function levelInfoText(levels: number, topDeck: number, rail: number): string {
  return `${levelsText(levels)} · oberster Belag auf ${topDeck} cm · Geländer ${rail} cm`;
}

/** Levels of a plan wall (absent = 1). */
export function wallLevelsOf(wp: Plan['walls'][number]): number {
  return wp.levels ?? 1;
}

/** Note for the field packing list: counts are per level. "Felder pro Lage; 3 Lagen" / "…; 2–4 Lagen je nach Wand". */
export function levelsNote(plan: Plan): string | null {
  if (plan.walls.length === 0) return null;
  const ls = plan.walls.map(wallLevelsOf);
  const lo = Math.min(...ls), hi = Math.max(...ls);
  return lo === hi ? `Felder pro Lage; ${levelsText(lo)}` : `Felder pro Lage; ${lo}–${hi} Lagen je nach Wand`;
}

export interface LevelInfo {
  levels: number;
  topDeck: number;
  rail: number;
  /** Top rail is below the required height (fall edge + railAboveEdge); only possible with fixed levels. */
  tooLow: boolean;
  text: string;
}

export interface LevelFns {
  levelsFor: (h: number) => number;
  deckHeight: (level: number) => number;
  railHeight: number;
  railAboveEdge: number;
}

/** Levels and heights for a building height; levelsOverride wins when set. */
export function computeLevelInfo(height: number, levelsOverride: number | null | undefined, fns: LevelFns): LevelInfo {
  const levels = levelsOverride != null && levelsOverride >= 1 ? Math.round(levelsOverride) : fns.levelsFor(height);
  const topDeck = fns.deckHeight(levels);
  const rail = topDeck + fns.railHeight;
  return { levels, topDeck, rail, tooLow: rail < height + fns.railAboveEdge, text: levelInfoText(levels, topDeck, rail) };
}

const engineFns: LevelFns = {
  levelsFor: (h) => levelsFor(h),
  deckHeight: (l) => deckHeight(l),
  railHeight: DEFAULT_HEIGHT_PARAMS.railHeight,
  railAboveEdge: DEFAULT_HEIGHT_PARAMS.railAboveEdge,
};

/** Level info for the config (or for a wall height); engine errors become a message. */
export function safeLevelInfo(height: number, levelsOverride: number | null | undefined): { ok: true; info: LevelInfo } | { ok: false; error: string } {
  try {
    return { ok: true, info: computeLevelInfo(height, levelsOverride, engineFns) };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

/** Effective building height of a config. */
export function configHeight(config: ScaffoldConfig): number {
  return config.height ?? DEFAULT_HEIGHT;
}

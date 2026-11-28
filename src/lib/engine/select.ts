import type { Cm, RunSolution, ScaffoldConfig } from '../domain/types';

/**
 * Overhang threshold (cm) of the 'fewFields' default selection, when ScaffoldConfig.preferredOverhang is absent.
 * UNVERIFIED ASSUMPTION (provisional value).
 */
export const DEFAULT_PREFERRED_OVERHANG: Cm = 30;

/**
 * Index of the default solution; the order of `solutions` is not changed.
 *
 * Deviation of a solution = |overhang| (overhang is relative to the nominal length; negative = gaps at corners or a
 * fallback shortfall). selectionMode 'minOverhang': the solution with the smallest deviation (ties → fewer fields,
 * then lower index; for solveRun output that is index 0). 'fewFields' (default): among the solutions with deviation
 * <= preferredOverhang (default 30) the one with the fewest fields, ties → smaller deviation, then lower index; if
 * there is none, the smallest deviation as in 'minOverhang'. Returns 0 for an empty list.
 */
export function pickDefault(solutions: RunSolution[], config: ScaffoldConfig): number {
  if (solutions.length === 0) return 0;
  const dev = (s: RunSolution) => Math.abs(s.overhang);
  let minIdx = 0;
  solutions.forEach((s, i) => {
    const m = solutions[minIdx];
    if (dev(s) < dev(m) || (dev(s) === dev(m) && s.fieldCount < m.fieldCount)) minIdx = i;
  });
  if (config.selectionMode === 'minOverhang') return minIdx;
  const p = config.preferredOverhang;
  const threshold = typeof p === 'number' && Number.isFinite(p) ? p : DEFAULT_PREFERRED_OVERHANG;
  let best = -1;
  solutions.forEach((s, i) => {
    if (dev(s) > threshold) return;
    if (best < 0) {
      best = i;
      return;
    }
    const b = solutions[best];
    if (s.fieldCount < b.fieldCount || (s.fieldCount === b.fieldCount && dev(s) < dev(b))) best = i;
  });
  return best >= 0 ? best : minIdx;
}

import type { Plan } from '../domain/types';

/**
 * Applies user-selected solution indices (where still valid) to a plan. Walls without a (valid) choice keep the
 * plan's default selection (pickDefault), which is not necessarily index 0.
 */
export function applySelections(plan: Plan, selections: Record<string, number>): Plan {
  return {
    walls: plan.walls.map((wp) => {
      const sel = selections[wp.wall.id];
      const valid = sel !== undefined && sel >= 0 && sel < wp.solutions.length;
      return { ...wp, selected: valid ? sel : wp.selected };
    }),
  };
}

/** Default (engine-chosen) solution index per wall id, for marking the suggestion in the results. */
export function defaultSelections(plan: Plan): Record<string, number> {
  return Object.fromEntries(plan.walls.map((wp) => [wp.wall.id, wp.selected]));
}

/** Selections without the choices of the given walls (their solutions changed, e.g. after flipping a corner). */
export function dropSelections(selections: Record<string, number>, wallIds: Iterable<string>): Record<string, number> {
  const drop = new Set(wallIds);
  return Object.fromEntries(Object.entries(selections).filter(([k]) => !drop.has(k)));
}

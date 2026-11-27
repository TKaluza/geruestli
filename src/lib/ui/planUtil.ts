import type { Plan } from '../domain/types';

/** Applies user-selected solution indices (where still valid) to a plan. */
export function applySelections(plan: Plan, selections: Record<string, number>): Plan {
  return {
    walls: plan.walls.map((wp) => {
      const sel = selections[wp.wall.id];
      const valid = sel !== undefined && sel >= 0 && sel < wp.solutions.length;
      return { ...wp, selected: valid ? sel : sel === undefined ? wp.selected : 0 };
    }),
  };
}

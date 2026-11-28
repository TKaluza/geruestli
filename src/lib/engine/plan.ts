import type { CornerRule, Outline, PackingItem, Plan, ScaffoldConfig, ScaffoldSystem } from '../domain/types';
import { wallHeight, wallLevels } from './height';
import { simpleRule } from './rules';
import { solveRun } from './solve';
import { deriveWallsWithSides } from './walls';

/**
 * Builds a complete plan: deriveWalls → rule → solveRun per wall; first solution selected. Walls with side 'none' get no WallPlan.
 * Fills WallPlan.levels (wallLevels) and WallPlan.height (wall.height ?? config.height ?? 600).
 */
export function buildPlan(
  outline: Outline,
  system: ScaffoldSystem,
  config: ScaffoldConfig,
  rule: CornerRule = simpleRule,
): Plan {
  return {
    walls: deriveWallsWithSides(outline).filter((x) => x.side !== 'none').map(({ wall }) => {
      const requirement = rule(wall, config);
      return {
        wall, requirement, solutions: solveRun(requirement, system.fieldLengths), selected: 0,
        levels: wallLevels(wall, config), height: wallHeight(wall, config),
      };
    }),
  };
}

/** Aggregates the selected solutions of all walls into a packing list, longest fields first. */
export function packingList(plan: Plan, config: ScaffoldConfig): PackingItem[] {
  const counts = new Map<number, number>();
  for (const wp of plan.walls) {
    const sol = wp.solutions[wp.selected];
    if (!sol) continue;
    for (const f of sol.fields) counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([fieldLength, count]) => ({ fieldLength, deckWidth: config.deckWidth, count }));
}

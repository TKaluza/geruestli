import type { CornerRule, Outline, PackingItem, Plan, ScaffoldConfig, ScaffoldSystem } from '../domain/types';
import { cornerContexts, cornerOverrides } from './corners';
import { wallHeight, wallLevels } from './height';
import { cornerRule, placeSolutions } from './rules';
import { pickDefault } from './select';
import { solveRun } from './solve';
import { deriveWallsWithSides } from './walls';

/**
 * Derived walls with their corner context (see cornerContexts), walls with side 'none' removed.
 * Shared by buildPlan and buildPlanWithStock.
 */
export function scaffoldedWalls(outline: Outline, config: ScaffoldConfig) {
  const items = deriveWallsWithSides(outline);
  const ctx = cornerContexts(items, cornerOverrides(outline, config), outline.closed);
  return items.map((it, i) => ({ ...it, context: ctx[i] })).filter((x) => x.side !== 'none');
}

/**
 * Builds a complete plan: deriveWalls → corner contexts → rule → solveRun per wall. Default rule: cornerRule (runs
 * meet cleanly at corners; pass simpleRule for the old wall-length runs). Solutions of corner-aware requirements get
 * RunSolution.offsetStart (placeRun). selected = pickDefault(solutions, config). Walls with side 'none' get no
 * WallPlan. Fills WallPlan.levels (wallLevels) and WallPlan.height (wall.height ?? config.height ?? 600).
 */
export function buildPlan(
  outline: Outline,
  system: ScaffoldSystem,
  config: ScaffoldConfig,
  rule: CornerRule = cornerRule,
): Plan {
  return {
    walls: scaffoldedWalls(outline, config).map(({ wall, context }) => {
      const requirement = rule(wall, config, context);
      const solutions = placeSolutions(requirement, solveRun(requirement, system.fieldLengths));
      return {
        wall, requirement, solutions, selected: pickDefault(solutions, config),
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

/** Stock-aware plan building. */
import type { Inventory } from '../../domain/inventory';
import type { CornerRule, Outline, Plan, ScaffoldConfig, ScaffoldSystem, WallPlan } from '../../domain/types';
import { simpleRule } from '../rules';
import { solveRun } from '../solve';
import { deriveWallsWithSides } from '../walls';
import { fieldStock } from './model';

/**
 * Like buildPlan, but stock-aware: walls are processed longest first; each wall's alternative
 * solutions are computed using only the field counts still available at its turn (after
 * subtracting the first/default solution of the walls processed before it); selected = 0.
 * If a wall has no feasible solution with the remaining stock, it falls back to the unlimited
 * solutions (the shortage then shows in checkStock). The returned Plan keeps the walls in their
 * original order. With unlimited stock the result equals buildPlan.
 * Stock is read for `system.id` and `config.deckWidth`.
 */
export function buildPlanWithStock(
  outline: Outline,
  system: ScaffoldSystem,
  config: ScaffoldConfig,
  inventory: Inventory,
  rule: CornerRule = simpleRule,
): Plan {
  const walls = deriveWallsWithSides(outline).filter((x) => x.side !== 'none').map(({ wall }) => ({
    wall,
    requirement: rule(wall, config),
  }));
  const remaining = fieldStock(inventory, system.id, config.deckWidth);
  const order = walls.map((_, i) => i).sort((a, b) => walls[b].wall.length - walls[a].wall.length || a - b);
  const result: WallPlan[] = new Array(walls.length);
  for (const i of order) {
    const { wall, requirement } = walls[i];
    let solutions = solveRun(requirement, system.fieldLengths, 5, remaining);
    if (solutions.length === 0) solutions = solveRun(requirement, system.fieldLengths);
    const first = solutions[0];
    if (first) {
      for (const f of first.fields) {
        const left = remaining.get(f);
        if (typeof left === 'number') remaining.set(f, Math.max(0, left - 1));
      }
    }
    result[i] = { wall, requirement, solutions, selected: 0 };
  }
  return { walls: result };
}

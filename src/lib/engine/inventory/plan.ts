/** Stock-aware plan building. */
import type { Inventory } from '../../domain/inventory';
import type { Cm, CornerRule, Outline, Plan, RunSolution, ScaffoldConfig, ScaffoldSystem, WallPlan } from '../../domain/types';
import { wallHeight, wallLevels } from '../height';
import { scaffoldedWalls } from '../plan';
import { cornerRule, placeSolutions } from '../rules';
import { pickDefault } from '../select';
import { solveRun } from '../solve';
import { decksPerField } from './catalog';
import { componentStock, fieldStock } from './model';

/** Remaining stock per field length that limits the allocation; strategy per stock mode. */
interface Allocator {
  /** Per-field-length limits for a wall with `levels` levels (null / absent = unlimited). */
  limits(levels: number): Map<Cm, number | null>;
  /** Subtracts the consumption of a wall's selected (default) solution. */
  consume(solution: RunSolution, levels: number): void;
}

const sub = (m: Map<Cm, number | null>, key: Cm, n: number) => {
  const left = m.get(key);
  if (typeof left === 'number') m.set(key, Math.max(0, left - n));
};

/** 'fields' mode: one field part per field (levels do not matter). */
function fieldAllocator(inventory: Inventory, system: ScaffoldSystem, config: ScaffoldConfig): Allocator {
  const remaining = fieldStock(inventory, system.id, config.deckWidth);
  return {
    limits: () => remaining,
    consume: (sol) => { for (const f of sol.fields) sub(remaining, f, 1); },
  };
}

/**
 * 'components' mode: the length-dependent parts limit the fields: per field and level dpf decks (32), 2 guardrails,
 * 1 toeboard. usable(ℓ) = floor(min(decks/(dpf·L), guardrails/(2·L), toeboards/L)) over the limited ones.
 */
function componentAllocator(inventory: Inventory, system: ScaffoldSystem, config: ScaffoldConfig): Allocator {
  const dpf = decksPerField(config.deckWidth);
  const decks = new Map<Cm, number | null>();
  const rails = new Map<Cm, number | null>();
  const toes = new Map<Cm, number | null>();
  for (const l of system.fieldLengths) {
    decks.set(l, componentStock(inventory, system.id, 'deck', l));
    rails.set(l, componentStock(inventory, system.id, 'guardrail', l));
    toes.set(l, componentStock(inventory, system.id, 'toeboard', l));
  }
  return {
    limits: (L) => {
      const out = new Map<Cm, number | null>();
      for (const l of system.fieldLengths) {
        const caps = [
          [decks.get(l), dpf * L],
          [rails.get(l), 2 * L],
          [toes.get(l), L],
        ].filter((x): x is [number, number] => typeof x[0] === 'number').map(([stock, per]) => stock / per);
        out.set(l, caps.length === 0 ? null : Math.floor(Math.min(...caps)));
      }
      return out;
    },
    consume: (sol, L) => {
      for (const f of sol.fields) {
        sub(decks, f, dpf * L);
        sub(rails, f, 2 * L);
        sub(toes, f, L);
      }
    },
  };
}

/**
 * Like buildPlan (same corner contexts, default rule cornerRule, RunSolution.offsetStart), but stock-aware: walls
 * are processed longest first; each wall's alternative solutions are computed using only the field counts still
 * available at its turn (after subtracting the selected default solution, pickDefault, of the walls processed before
 * it), so the default selection only picks solutions the stock allows whenever such solutions exist.
 * If a wall has no feasible solution with the remaining stock, it falls back to the unlimited
 * solutions (the shortage then shows in checkStock). The returned Plan keeps the walls in their
 * original order. With unlimited stock the result equals buildPlan.
 * Stock is read for `system.id` and `config.deckWidth`.
 * In inventory.mode 'components' the per-field-length limits are derived from the component stock of the
 * length-dependent parts for the wall's levels L: usable(ℓ) = floor(min(decks(ℓ)/(decksPerField·L),
 * guardrails(ℓ)/(2·L), toeboards(ℓ)/L)) over the limited ones (remaining after the walls before); frames, posts,
 * jacks, diagonals and anchors do not limit the allocation (their shortage shows in checkStock).
 * Fills WallPlan.levels (wallLevels) and WallPlan.height (wall.height ?? config.height ?? 600).
 */
export function buildPlanWithStock(
  outline: Outline,
  system: ScaffoldSystem,
  config: ScaffoldConfig,
  inventory: Inventory,
  rule: CornerRule = cornerRule,
): Plan {
  const walls = scaffoldedWalls(outline, config).map(({ wall, context }) => ({
    wall,
    requirement: rule(wall, config, context),
    levels: wallLevels(wall, config),
  }));
  const alloc = inventory.mode === 'components'
    ? componentAllocator(inventory, system, config)
    : fieldAllocator(inventory, system, config);
  const order = walls.map((_, i) => i).sort((a, b) => walls[b].wall.length - walls[a].wall.length || a - b);
  const result: WallPlan[] = new Array(walls.length);
  for (const i of order) {
    const { wall, requirement, levels } = walls[i];
    let solutions = solveRun(requirement, system.fieldLengths, 5, alloc.limits(levels));
    if (solutions.length === 0) solutions = solveRun(requirement, system.fieldLengths);
    solutions = placeSolutions(requirement, solutions);
    const selected = pickDefault(solutions, config);
    if (solutions[selected]) alloc.consume(solutions[selected], levels);
    result[i] = { wall, requirement, solutions, selected, levels, height: wallHeight(wall, config) };
  }
  return { walls: result };
}

/** Component bill of materials and component stock mode. */
import type { BomRule, Inventory, PartDemand, PartKind } from '../../domain/inventory';
import type { Cm, WallPlan } from '../../domain/types';
import { DEFAULT_HEIGHT_PARAMS, MAX_LEVELS } from '../height';
import { planCorners } from '../corners';
import { needsEndGuard } from '../rules';
import { simpleBom } from './bom';
import { DECK_BOARD_WIDTH, MIN_DIAGONAL_FIELD, componentPartId, cornerDeckLength, decksPerField, partKey } from './catalog';
import { syncComponentParts } from './model';

/** Levels of a wall plan (absent/invalid = 1, capped). */
export function planLevels(wp: WallPlan): number {
  const l = wp.levels;
  return typeof l === 'number' && Number.isFinite(l) && l >= 1 ? Math.min(MAX_LEVELS, Math.round(l)) : 1;
}

/** Number of run ends (0–2) of a wall plan that need an end guardrail + end toeboard (see needsEndGuard). */
export function endGuardCount(wp: WallPlan): number {
  return (needsEndGuard(wp.requirement.start) ? 1 : 0) + (needsEndGuard(wp.requirement.end) ? 1 : 0);
}

/** Component bill of materials (Layher-Blitz-like frame scaffold), per wall run with n fields and L levels (WallPlan.levels, default 1), all levels fully decked:
 *  frames (kind 'frame', width = deck width): (n+1) × L;  base jacks: 2 × (n+1);
 *  decks (kind 'deck', length = field length, width 32): per field per level 2 for deck width 73, 3 for 109 (generally round(deckWidth/36));
 *  guardrails (kind 'guardrail', length = field length): 2 per field per level;  toeboards (length = field length): 1 per field per level;
 *  guardrail posts for the top level (kind 'guardrailPost', width = deck width): n+1 per run;
 *  end guardrail + end toeboard (width = deck width): 1 each per level per run end that needs a "Stirnseite" (needsEndGuard: free ends,
 *  through ends at outer corners and mitre ends at 'acute' / 'uncovered' / 'innerSkew' corners; not abutting ends, inner-corner through
 *  ends, inline joints or mitre ends at 'adjustable' / 'round' corners; ends without corner info count as free);
 *  corner decks (kind 'cornerDeck', from planCorners): per corner of class 'adjustable' 1 Eckboden verstellbar 3819.000 (length 61), per
 *  'round' corner 1 Rundrüstungsboden 3868.000, each per level (levels = smaller level count of the two runs); none at other classes;
 *  diagonals (kind 'diagonal', length = the field length it sits in; only fields >= 157): ceil(n/5) per level, placed in the longest fields;
 *  anchors (kind 'anchor'): estimate ceil(run length × levels × levelHeight / 250000) per run (1 per 25 m², Suva rule of thumb), at least 2.
 *  Demands are aggregated per part id; parts are matched in the inventory by system/kind/length/width, else the stable generated id is used.
 *  Diagonals: if a run has fewer fields >= 157 than ceil(n/5), only those get one each (no diagonal in short fields). */
export const componentBom: BomRule = (plan, config, inventory) => {
  const sys = config.systemId;
  const w = config.deckWidth;
  const byKey = new Map<string, string>();
  for (const p of inventory.parts) {
    const k = partKey(p);
    if (!byKey.has(k)) byKey.set(k, p.id);
  }
  const counts = new Map<string, number>();
  const add = (kind: PartKind, count: number, length?: Cm, width?: Cm) => {
    if (!(count > 0)) return;
    const id = byKey.get(partKey({ systemId: sys, kind, length, width })) ?? componentPartId(sys, kind, length, width);
    counts.set(id, (counts.get(id) ?? 0) + count);
  };
  const dpf = decksPerField(w);
  for (const wp of plan.walls) {
    const sol = wp.solutions[wp.selected];
    if (!sol || sol.fields.length === 0) continue;
    const n = sol.fields.length;
    const L = planLevels(wp);
    add('frame', (n + 1) * L, undefined, w);
    add('baseJack', 2 * (n + 1));
    for (const f of sol.fields) {
      add('deck', dpf * L, f, DECK_BOARD_WIDTH);
      add('guardrail', 2 * L, f);
      add('toeboard', L, f);
    }
    add('guardrailPost', n + 1, undefined, w);
    const ends = endGuardCount(wp);
    add('endGuardrail', ends * L, undefined, w);
    add('endToeboard', ends * L, undefined, w);
    const diagonalFields = sol.fields.filter((f) => f >= MIN_DIAGONAL_FIELD).sort((a, b) => b - a).slice(0, Math.ceil(n / 5));
    for (const f of diagonalFields) add('diagonal', L, f);
    const runLength = sol.fields.reduce((s, f) => s + f, 0);
    add('anchor', Math.max(2, Math.ceil((runLength * L * DEFAULT_HEIGHT_PARAMS.levelHeight) / 250000)));
  }
  for (const c of planCorners(plan, config)) {
    if (c.class !== 'adjustable' && c.class !== 'round') continue;
    add('cornerDeck', c.levels ?? 1, cornerDeckLength(c.class));
  }
  return [...counts.entries()].map(([partId, count]): PartDemand => ({ partId, count }));
};

/** The BOM matching inventory.mode ('components' → componentBom, else simpleBom). */
export function activeBom(inventory: Inventory): BomRule {
  return inventory.mode === 'components' ? componentBom : simpleBom;
}

/** Returns the inventory with component parts ensured for every system (frames, base jack, decks 32 per field length, guardrails and toeboards per field length, guardrail posts, end guardrails, end toeboards per deck width, corner decks 3819.000 / 3868.000, diagonals per field length >= 157, anchor), unlimited by default, existing stock kept; field parts stay. Stable ids `${systemId}:${kind}:${length ?? ''}x${width ?? ''}`. Standard system parts get Layher Blitz article numbers where known.
 *  Only adds (parts are matched by system/kind/length/width, so differently named existing parts count); returns the input object when nothing is missing. */
export function ensureComponentParts(inventory: Inventory): Inventory {
  return inventory.systems.reduce((inv, system) => syncComponentParts(inv, system, false), inventory);
}

/** Sets inventory.mode (and ensures component parts when switching to 'components'). */
export function setStockMode(inventory: Inventory, mode: 'fields' | 'components'): Inventory {
  return mode === 'components' ? ensureComponentParts({ ...inventory, mode }) : { ...inventory, mode: 'fields' };
}

/** Field bill of materials (mode 'fields'). Kept separate so stock.ts and components.ts do not import each other. */
import type { BomRule } from '../../domain/inventory';
import { fieldPartId } from './model';

/** Simple bill of materials: every field of the selected solutions consumes one 'field' part of the config's system and deck width. */
export const simpleBom: BomRule = (plan, config, inventory) => {
  const counts = new Map<number, number>();
  for (const wp of plan.walls) {
    const sol = wp.solutions[wp.selected];
    if (!sol) continue;
    for (const f of sol.fields) counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  return [...counts.entries()].map(([length, count]) => {
    const part = inventory.parts.find((p) => p.systemId === config.systemId && p.kind === 'field' &&
      p.length === length && p.width === config.deckWidth);
    return { partId: part?.id ?? fieldPartId(config.systemId, length, config.deckWidth), count };
  });
};

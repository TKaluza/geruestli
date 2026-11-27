/** Bill of materials and stock check. */
import type { BomRule, Inventory, PartType, StockCheck, StockLine } from '../../domain/inventory';
import type { Plan, ScaffoldConfig } from '../../domain/types';
import { fieldPartId, stockOf } from './model';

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

/** Part type for a demanded id that is missing from the inventory (inconsistent data). */
function syntheticPart(partId: string, config: ScaffoldConfig): PartType {
  const m = /^(.*):field:(\d+)x(\d+)$/.exec(partId);
  if (m) {
    const length = Number(m[2]);
    const width = Number(m[3]);
    return { id: partId, systemId: m[1], kind: 'field', name: `Feld ${length} × ${width}`, length, width };
  }
  return { id: partId, systemId: config.systemId, kind: 'field', name: partId };
}

/**
 * Compares the plan's demand (via bom) with the stock: one line per part that is needed or has
 * limited stock in the config's system (and, for field parts, the config's deck width), sorted by
 * length descending. missing = max(0, needed − available).
 * Missing stock entries count as unlimited; demanded parts unknown to the inventory get a
 * synthetic PartType and unlimited availability.
 */
export function checkStock(plan: Plan, config: ScaffoldConfig, inventory: Inventory, bom: BomRule = simpleBom): StockCheck {
  const needed = new Map<string, number>();
  for (const d of bom(plan, config, inventory)) {
    if (!(d.count > 0)) continue;
    needed.set(d.partId, (needed.get(d.partId) ?? 0) + d.count);
  }
  const lines: StockLine[] = [];
  const seen = new Set<string>();
  for (const part of inventory.parts) {
    if (seen.has(part.id)) continue;
    seen.add(part.id);
    const need = needed.get(part.id) ?? 0;
    const inScope = part.systemId === config.systemId && (part.kind !== 'field' || part.width === config.deckWidth);
    const available = stockOf(inventory, part.id);
    if (need === 0 && !(inScope && available !== null)) continue;
    lines.push({ part, needed: need, available, missing: available === null ? 0 : Math.max(0, need - available) });
  }
  for (const [id, need] of needed) {
    if (seen.has(id)) continue;
    lines.push({ part: syntheticPart(id, config), needed: need, available: null, missing: 0 });
  }
  lines.sort((a, b) => (b.part.length ?? -1) - (a.part.length ?? -1) ||
    (a.part.width ?? 0) - (b.part.width ?? 0) || a.part.id.localeCompare(b.part.id));
  const totalMissing = lines.reduce((s, l) => s + l.missing, 0);
  return { lines, ok: totalMissing === 0, totalMissing };
}

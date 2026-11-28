/** Bill of materials and stock check. */
import type { BomRule, Inventory, PartType, StockCheck, StockLine } from '../../domain/inventory';
import type { Plan, ScaffoldConfig } from '../../domain/types';
import { simpleBom } from './bom';
import { WIDTH_KINDS, kindRank, parsePartId, partName } from './catalog';
import { activeBom } from './components';
import { stockOf } from './model';

export { simpleBom };

/** Part type for a demanded id that is missing from the inventory (inconsistent data); kind/length/width parsed from the id when possible. */
function syntheticPart(partId: string, config: ScaffoldConfig): PartType {
  const parsed = parsePartId(partId);
  if (parsed) {
    const part: PartType = { id: partId, systemId: parsed.systemId, kind: parsed.kind, name: partName(parsed.kind, parsed.length, parsed.width) };
    if (parsed.length !== undefined) part.length = parsed.length;
    if (parsed.width !== undefined) part.width = parsed.width;
    return part;
  }
  return { id: partId, systemId: config.systemId, kind: 'field', name: partId };
}

/**
 * Compares the plan's demand (via bom) with the stock: one line per part that is needed or has
 * limited stock in the config's system (and, for field parts, the config's deck width), sorted by
 * length descending. missing = max(0, needed − available).
 * Missing stock entries count as unlimited; demanded parts unknown to the inventory get a
 * synthetic PartType and unlimited availability.
 * The default bom is activeBom(inventory) (componentBom in 'components' mode).
 * In 'components' mode the limited parts listed are the component parts of the config's system (width-dependent
 * kinds only for the config's deck width; field parts are not listed unless demanded), sorted by kind
 * (frame, guardrailPost, baseJack, deck, guardrail, toeboard, endGuardrail, endToeboard, cornerDeck, diagonal, anchor), then
 * length descending. In 'fields' mode only field parts are listed as limited (as before).
 */
export function checkStock(plan: Plan, config: ScaffoldConfig, inventory: Inventory, bom: BomRule = activeBom(inventory)): StockCheck {
  const components = inventory.mode === 'components';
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
    const isField = part.kind === 'field';
    const widthOk = isField || WIDTH_KINDS.has(part.kind) ? part.width === config.deckWidth : true;
    const inScope = part.systemId === config.systemId && isField !== components && widthOk;
    const available = stockOf(inventory, part.id);
    if (need === 0 && !(inScope && available !== null)) continue;
    lines.push({ part, needed: need, available, missing: available === null ? 0 : Math.max(0, need - available) });
  }
  for (const [id, need] of needed) {
    if (seen.has(id)) continue;
    lines.push({ part: syntheticPart(id, config), needed: need, available: null, missing: 0 });
  }
  const byLength = (a: StockLine, b: StockLine) => (b.part.length ?? -1) - (a.part.length ?? -1) ||
    (a.part.width ?? 0) - (b.part.width ?? 0) || a.part.id.localeCompare(b.part.id);
  lines.sort(components ? (a, b) => kindRank(a.part.kind) - kindRank(b.part.kind) || byLength(a, b) : byLength);
  const totalMissing = lines.reduce((s, l) => s + l.missing, 0);
  return { lines, ok: totalMissing === 0, totalMissing };
}

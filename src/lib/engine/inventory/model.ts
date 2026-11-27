/** Inventory model: systems, their part types and stock. Pure functions, inputs are never mutated. */
import type { Inventory, PartType, StockEntry } from '../../domain/inventory';
import type { Cm, ScaffoldSystem } from '../../domain/types';
import { SYSTEMS } from '../systems';

/** Stable part id for a field of a system, e.g. `${systemId}:field:${length}x${width}`. */
export function fieldPartId(systemId: string, length: Cm, width: Cm): string {
  return `${systemId}:field:${length}x${width}`;
}

const STANDARD = SYSTEMS[0];

/** Sorted ascending, deduplicated positive integers. */
function normalizeLengths(values: Cm[] | undefined): Cm[] {
  return [...new Set((values ?? []).filter((v) => Number.isFinite(v)).map((v) => Math.round(v)).filter((v) => v > 0))]
    .sort((a, b) => a - b);
}

function normalizeSystem(system: ScaffoldSystem): ScaffoldSystem {
  return {
    id: system.id,
    name: system.name,
    fieldLengths: normalizeLengths(system.fieldLengths),
    deckWidths: normalizeLengths(system.deckWidths),
  };
}

function fieldPart(systemId: string, length: Cm, width: Cm): PartType {
  return { id: fieldPartId(systemId, length, width), systemId, kind: 'field', name: `Feld ${length} × ${width}`, length, width };
}

function fieldParts(system: ScaffoldSystem): PartType[] {
  const parts: PartType[] = [];
  for (const l of system.fieldLengths) for (const w of system.deckWidths) parts.push(fieldPart(system.id, l, w));
  return parts;
}

/** Inventory with the built-in standard system (from SYSTEMS), one 'field' part per length × deck width, all unlimited. */
export function defaultInventory(): Inventory {
  const systems = SYSTEMS.map(normalizeSystem);
  const parts = systems.flatMap(fieldParts);
  return { systems, parts, stock: parts.map((p) => ({ partId: p.id, count: null })) };
}

/** Adds a new system (unique id, given name, copies the standard field lengths/deck widths) with its field parts, unlimited. */
export function addSystem(inventory: Inventory, name: string): Inventory {
  const ids = new Set(inventory.systems.map((s) => s.id));
  let n = 1;
  for (const id of ids) {
    const m = /^sys(\d+)$/.exec(id);
    if (m) n = Math.max(n, Number(m[1]));
  }
  const id = `sys${n + 1}`; // n is the highest existing sysN, so this is unused
  const system = normalizeSystem({ id, name, fieldLengths: STANDARD.fieldLengths, deckWidths: STANDARD.deckWidths });
  const parts = fieldParts(system).filter((p) => !inventory.parts.some((q) => q.id === p.id));
  return {
    systems: [...inventory.systems, system],
    parts: [...inventory.parts, ...parts],
    stock: [...inventory.stock, ...parts.map((p) => ({ partId: p.id, count: null }))],
  };
}

/**
 * Replaces a system (same id); field parts are synced to its fieldLengths × deckWidths
 * (lengths/widths sorted ascending, deduplicated, positive integers): new combinations get
 * unlimited stock, removed ones lose part and stock, existing ones keep their stock.
 * Unknown system id: input returned unchanged.
 */
export function updateSystem(inventory: Inventory, system: ScaffoldSystem): Inventory {
  if (!inventory.systems.some((s) => s.id === system.id)) return inventory;
  const next = normalizeSystem(system);
  const wanted = new Set<string>();
  for (const l of next.fieldLengths) for (const w of next.deckWidths) wanted.add(`${l}x${w}`);

  const kept: PartType[] = [];
  const removed = new Set<string>();
  const present = new Set<string>();
  for (const p of inventory.parts) {
    if (p.systemId !== next.id || p.kind !== 'field') {
      kept.push(p);
      continue;
    }
    const key = `${p.length}x${p.width}`;
    if (wanted.has(key) && !present.has(key)) {
      present.add(key);
      kept.push(p);
    } else {
      removed.add(p.id);
    }
  }
  const added = fieldParts(next).filter((p) => !present.has(`${p.length}x${p.width}`));
  const stock: StockEntry[] = inventory.stock.filter((e) => !removed.has(e.partId));
  for (const p of added) if (!stock.some((e) => e.partId === p.id)) stock.push({ partId: p.id, count: null });
  return {
    systems: inventory.systems.map((s) => (s.id === next.id ? next : s)),
    parts: [...kept, ...added],
    stock,
  };
}

/** Removes a system with its parts and stock. The last remaining system cannot be removed (returns input unchanged). */
export function removeSystem(inventory: Inventory, systemId: string): Inventory {
  if (inventory.systems.length <= 1 || !inventory.systems.some((s) => s.id === systemId)) return inventory;
  const removed = new Set(inventory.parts.filter((p) => p.systemId === systemId).map((p) => p.id));
  return {
    systems: inventory.systems.filter((s) => s.id !== systemId),
    parts: inventory.parts.filter((p) => !removed.has(p.id)),
    stock: inventory.stock.filter((e) => !removed.has(e.partId)),
  };
}

/**
 * Sets the stock of a part; null = unlimited; numbers are clamped to integers >= 0
 * (rounded; Infinity = unlimited, NaN = 0). Unknown part id: input returned unchanged.
 */
export function setStock(inventory: Inventory, partId: string, count: number | null): Inventory {
  if (!inventory.parts.some((p) => p.id === partId)) return inventory;
  const value = count === null || count === Infinity ? null : Number.isNaN(count) ? 0 : Math.max(0, Math.round(count));
  const stock = inventory.stock.filter((e) => e.partId !== partId);
  stock.push({ partId, count: value });
  return { ...inventory, stock };
}

/** Stock count of a part: null = unlimited (also when no stock entry exists). */
export function stockOf(inventory: Inventory, partId: string): number | null {
  const e = inventory.stock.find((x) => x.partId === partId);
  if (!e || e.count === null || !Number.isFinite(e.count)) return null;
  return Math.max(0, Math.round(e.count));
}

/** Available count per field length for one system and deck width (null = unlimited). Lengths not in stock at all are absent. */
export function fieldStock(inventory: Inventory, systemId: string, deckWidth: Cm): Map<Cm, number | null> {
  const out = new Map<Cm, number | null>();
  for (const p of inventory.parts) {
    if (p.systemId !== systemId || p.kind !== 'field' || p.width !== deckWidth || p.length === undefined) continue;
    const c = stockOf(inventory, p.id);
    const prev = out.get(p.length);
    if (prev === undefined) out.set(p.length, c);
    else out.set(p.length, prev === null || c === null ? null : prev + c);
  }
  return out;
}

/**
 * UI glue for the warehouse ("Lager"): config fallback, dimension editing, stock summaries and
 * the "over stock" marker for alternative solutions. Pure helpers are exported separately from
 * the ones that call the engine so they can be tested on their own.
 */
import type { Inventory, PartKind, PartType, StockCheck } from '../domain/inventory';
import type { Cm, Plan, ScaffoldConfig, ScaffoldSystem } from '../domain/types';
import { addSystem, checkStock, fieldStock, setStock, updateSystem } from '../engine/index';

// ---- Config ----

/** Config that refers to an existing system and one of its deck widths (falls back to the first). */
export function normalizeConfig(config: ScaffoldConfig, systems: ScaffoldSystem[]): ScaffoldConfig {
  const system = systems.find((s) => s.id === config.systemId) ?? systems[0];
  if (!system) return config;
  const deckWidth = system.deckWidths.includes(config.deckWidth) ? config.deckWidth : (system.deckWidths[0] ?? config.deckWidth);
  if (system.id === config.systemId && deckWidth === config.deckWidth) return config;
  return { ...config, systemId: system.id, deckWidth };
}

// ---- Dimensions (field lengths / deck widths) ----

export const LENGTH_BOUNDS = { min: 30, max: 600 } as const;
export const WIDTH_BOUNDS = { min: 30, max: 300 } as const;

/** Parses a new length/width entered by the user; returns the value or a German error message. */
export function parseDimension(
  text: string,
  existing: Cm[],
  bounds: { min: number; max: number },
): { ok: true; value: Cm } | { ok: false; error: string } {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return { ok: false, error: 'Bitte ganze Zentimeter eingeben.' };
  const value = Number.parseInt(t, 10);
  if (value < bounds.min || value > bounds.max) return { ok: false, error: `Erlaubt sind ${bounds.min}–${bounds.max} cm.` };
  if (existing.includes(value)) return { ok: false, error: `${value} cm ist schon vorhanden.` };
  return { ok: true, value };
}

/** System with a length/width added (sorted ascending). */
export function withDimension(system: ScaffoldSystem, key: 'fieldLengths' | 'deckWidths', value: Cm): ScaffoldSystem {
  const list = [...new Set([...system[key], value])].sort((a, b) => a - b);
  return { ...system, [key]: list };
}

/** System with a length/width removed; unchanged if it would leave the list empty. */
export function withoutDimension(system: ScaffoldSystem, key: 'fieldLengths' | 'deckWidths', value: Cm): ScaffoldSystem {
  const list = system[key].filter((x) => x !== value);
  if (list.length === 0) return system;
  return { ...system, [key]: list };
}

/** Next free default name "System N". */
export function nextSystemName(systems: ScaffoldSystem[]): string {
  const names = new Set(systems.map((s) => s.name));
  for (let n = systems.length + 1; ; n++) if (!names.has(`System ${n}`)) return `System ${n}`;
}

// ---- Parts / stock lookup ----

export const KIND_LABEL: Record<PartKind, string> = {
  field: 'Felder',
  frame: 'Rahmen',
  deck: 'Beläge',
  guardrail: 'Geländer',
  toeboard: 'Bordbretter',
  diagonal: 'Diagonalen',
  baseJack: 'Fussspindeln',
  anchor: 'Verankerungen',
  guardrailPost: 'Geländerpfosten',
  endGuardrail: 'Stirngeländer',
  endToeboard: 'Stirnbordbretter',
  cornerDeck: 'Eckböden',
};

/** Display order of component kinds (Lager and Packliste). */
export const KIND_ORDER: PartKind[] = [
  'frame', 'guardrailPost', 'baseJack', 'deck', 'guardrail', 'toeboard', 'endGuardrail', 'endToeboard', 'cornerDeck', 'diagonal', 'anchor', 'field',
];

/** Stock mode of an inventory (absent = 'fields'). */
export function stockMode(inventory: Inventory): 'fields' | 'components' {
  return inventory.mode === 'components' ? 'components' : 'fields';
}

/**
 * Size of a part: "307 × 32 cm", "307 cm", "Breite 73 cm" or "". Corner decks have no size shown: their length is only
 * a working id (61 for the Eckboden verstellbar), not a real dimension; they are told apart by name and article number.
 */
export function partSize(part: PartType): string {
  if (part.kind === 'cornerDeck') return '';
  if (part.length !== undefined && part.width !== undefined) return `${part.length} × ${part.width} cm`;
  if (part.length !== undefined) return `${part.length} cm`;
  if (part.width !== undefined) return `Breite ${part.width} cm`;
  return '';
}

/** Component parts of a system grouped by kind (KIND_ORDER), sorted by width, then length. */
export function componentGroups(inventory: Inventory, systemId: string): { kind: PartKind; parts: PartType[] }[] {
  return groupByKind(inventory.parts.filter((p) => p.systemId === systemId && p.kind !== 'field'), (p) => p);
}

/** Groups items by the kind of their part in KIND_ORDER; items keep their order within a group unless `sortParts`. */
export function groupByKind<T>(items: T[], part: (t: T) => PartType, sortParts = true): { kind: PartKind; parts: T[] }[] {
  const groups = new Map<PartKind, T[]>();
  for (const it of items) {
    const k = part(it).kind;
    const g = groups.get(k);
    if (g) g.push(it);
    else groups.set(k, [it]);
  }
  const rank = (k: PartKind) => {
    const i = KIND_ORDER.indexOf(k);
    return i < 0 ? KIND_ORDER.length : i;
  };
  return [...groups.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([kind, list]) => ({
      kind,
      parts: sortParts
        ? [...list].sort((x, y) => (part(x).width ?? 0) - (part(y).width ?? 0) || (part(x).length ?? 0) - (part(y).length ?? 0))
        : list,
    }));
}

/** Stock count of a part; missing entry = unlimited (null). */
export function stockOf(inventory: Inventory, partId: string): number | null {
  const e = inventory.stock.find((s) => s.partId === partId);
  return e ? e.count : null;
}

/** Parts of a system grouped by kind, in first-seen order. */
export function partsByKind(inventory: Inventory, systemId: string): { kind: PartKind; parts: PartType[] }[] {
  const groups = new Map<PartKind, PartType[]>();
  for (const p of inventory.parts) {
    if (p.systemId !== systemId) continue;
    const g = groups.get(p.kind);
    if (g) g.push(p);
    else groups.set(p.kind, [p]);
  }
  return [...groups.entries()].map(([kind, parts]) => ({ kind, parts }));
}

/** Short label of a part for lists: fields as "307 cm", others by name. */
export function partLabel(part: PartType): string {
  if (part.kind === 'field' && part.length !== undefined) return `${part.length} cm`;
  return part.name;
}

// ---- Over-stock marker ----

function countFields(fields: Cm[], into: Map<Cm, number>): void {
  for (const f of fields) into.set(f, (into.get(f) ?? 0) + 1);
}

/**
 * For each wall and each of its alternatives: true if choosing it (with all other walls keeping
 * their current selection) would need more fields of some length than available.
 * Lengths absent from `limits` or with null are unlimited.
 */
export function overStockAlternatives(plan: Plan, limits: Map<Cm, number | null>): Record<string, boolean[]> {
  const total = new Map<Cm, number>();
  for (const wp of plan.walls) {
    const s = wp.solutions[wp.selected];
    if (s) countFields(s.fields, total);
  }
  const out: Record<string, boolean[]> = {};
  for (const wp of plan.walls) {
    const others = new Map(total);
    const own = wp.solutions[wp.selected];
    if (own) for (const f of own.fields) others.set(f, (others.get(f) ?? 0) - 1);
    out[wp.wall.id] = wp.solutions.map((s) => {
      const need = new Map(others);
      countFields(s.fields, need);
      for (const [len, n] of need) {
        const lim = limits.get(len);
        if (typeof lim === 'number' && n > lim) return true;
      }
      return false;
    });
  }
  return out;
}

/** True if any line of the check has limited stock. */
export function hasLimitedStock(check: StockCheck): boolean {
  return check.lines.some((l) => l.available !== null);
}

/** "es fehlen 3 Felder" / "es fehlt 1 Feld"; components as "Teile". */
export function shortageTitle(check: StockCheck): string {
  const n = check.totalMissing;
  const onlyFields = check.lines.every((l) => l.missing === 0 || l.part.kind === 'field');
  const noun = onlyFields ? (n === 1 ? 'Feld' : 'Felder') : n === 1 ? 'Teil' : 'Teile';
  return `Lager reicht nicht: es ${n === 1 ? 'fehlt' : 'fehlen'} ${n} ${noun}`;
}

/** Missing parts, e.g. ["2× 307 cm", "1× 257 cm"]. */
export function shortageItems(check: StockCheck): string[] {
  return check.lines.filter((l) => l.missing > 0).map((l) => `${l.missing}× ${partLabel(l.part)}`);
}

// ---- Engine-backed helpers ----

export interface StockInfo {
  check: StockCheck;
  limited: boolean;
  over: Record<string, boolean[]>;
}

/** Stock check and over-stock markers for a plan with selections applied. Throws engine errors. */
export function stockInfo(plan: Plan, config: ScaffoldConfig, inventory: Inventory): StockInfo {
  const check = checkStock(plan, config, inventory);
  // Over-stock markers for alternatives only make sense when whole fields are counted.
  if (stockMode(inventory) === 'components') return { check, limited: hasLimitedStock(check), over: {} };
  const limits = fieldStock(inventory, config.systemId, config.deckWidth);
  return { check, limited: hasLimitedStock(check), over: overStockAlternatives(plan, limits) };
}

/** Sets every part of a system (optionally only fields / only components) to the same count (null = unlimited). */
export function setAllStock(
  inventory: Inventory,
  systemId: string,
  count: number | null,
  which: 'all' | 'fields' | 'components' = 'all',
): Inventory {
  return inventory.parts
    .filter((p) => p.systemId === systemId && (which === 'all' || (which === 'fields') === (p.kind === 'field')))
    .reduce((inv, p) => setStock(inv, p.id, count), inventory);
}

/** Adds a system and returns the new inventory with the id of the added system. */
export function addNamedSystem(inventory: Inventory): { inventory: Inventory; id: string | null } {
  const next = addSystem(inventory, nextSystemName(inventory.systems));
  const before = new Set(inventory.systems.map((s) => s.id));
  return { inventory: next, id: next.systems.find((s) => !before.has(s.id))?.id ?? null };
}

/** Re-syncs field parts of all systems (e.g. after loading older data). */
export function syncInventory(inventory: Inventory): Inventory {
  return inventory.systems.reduce((inv, s) => updateSystem(inv, s), inventory);
}

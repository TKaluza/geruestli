import { describe, expect, it } from 'vitest';
import type { Inventory, StockCheck } from '../domain/inventory';
import type { Plan, RunSolution, ScaffoldSystem, WallPlan } from '../domain/types';
import {
  hasLimitedStock,
  nextSystemName,
  normalizeConfig,
  overStockAlternatives,
  parseDimension,
  partsByKind,
  shortageItems,
  shortageTitle,
  stockOf,
  withDimension,
  withoutDimension,
} from './stock';
import { parseInventory, parseState, type AppState } from './storage';

const sysA: ScaffoldSystem = { id: 'a', name: 'A', fieldLengths: [207, 257, 307], deckWidths: [73, 109] };
const sysB: ScaffoldSystem = { id: 'b', name: 'B', fieldLengths: [250], deckWidths: [70] };

function sol(fields: number[]): RunSolution {
  return { fields, totalLength: fields.reduce((a, b) => a + b, 0), overhang: 0, fieldCount: fields.length };
}
function wall(id: string, solutions: RunSolution[], selected = 0): WallPlan {
  return {
    wall: { id, index: 0, from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, length: 1, normal: { x: 0, y: 1 }, startJoint: 'free', endJoint: 'free' },
    requirement: { wallId: id, minLength: 0, maxLength: 0, offsetStart: 0 },
    solutions,
    selected,
  };
}

describe('normalizeConfig', () => {
  const base = { systemId: 'a', deckWidth: 109, wallGap: 20, maxOverhang: 50 };
  it('keeps a valid config (same object)', () => {
    expect(normalizeConfig(base, [sysA, sysB])).toBe(base);
  });
  it('falls back to the first width and the first system', () => {
    expect(normalizeConfig({ ...base, deckWidth: 90 }, [sysA]).deckWidth).toBe(73);
    expect(normalizeConfig({ ...base, systemId: 'zz' }, [sysB, sysA])).toMatchObject({ systemId: 'b', deckWidth: 70 });
  });
});

describe('dimensions', () => {
  it('validates new lengths', () => {
    expect(parseDimension(' 157 ', [207], { min: 30, max: 600 })).toEqual({ ok: true, value: 157 });
    expect(parseDimension('207', [207], { min: 30, max: 600 }).ok).toBe(false);
    expect(parseDimension('12', [], { min: 30, max: 600 }).ok).toBe(false);
    expect(parseDimension('1.5', [], { min: 0, max: 600 }).ok).toBe(false);
    expect(parseDimension('', [], { min: 0, max: 600 }).ok).toBe(false);
  });
  it('adds sorted and keeps at least one', () => {
    expect(withDimension(sysA, 'fieldLengths', 157).fieldLengths).toEqual([157, 207, 257, 307]);
    expect(withoutDimension(sysA, 'deckWidths', 73).deckWidths).toEqual([109]);
    expect(withoutDimension(sysB, 'deckWidths', 70)).toBe(sysB);
  });
  it('names new systems uniquely', () => {
    expect(nextSystemName([sysA])).toBe('System 2');
    expect(nextSystemName([sysA, { ...sysB, name: 'System 3' }])).toBe('System 4');
  });
});

describe('overStockAlternatives', () => {
  // Wall 1 picks 2×307; wall 2's alternatives: 1×307 or 2×257.
  const plan: Plan = {
    walls: [wall('w0', [sol([307, 307]), sol([257, 257, 257])]), wall('w1', [sol([257, 257]), sol([307])], 0)],
  };
  it('marks alternatives that exceed the remaining stock', () => {
    const over = overStockAlternatives(plan, new Map([[307, 2], [257, null]]));
    expect(over.w0).toEqual([false, false]);
    expect(over.w1).toEqual([false, true]); // 2 + 1 > 2
  });
  it('does not count the own current selection of the wall', () => {
    const over = overStockAlternatives(plan, new Map([[307, 2], [257, 3]]));
    // w0 switching to 3×257 would need 3 + 2 (w1) = 5 > 3
    expect(over.w0).toEqual([false, true]);
  });
  it('treats absent / null as unlimited', () => {
    const over = overStockAlternatives(plan, new Map());
    expect(Object.values(over).flat().every((x) => !x)).toBe(true);
  });
});

describe('stock summaries', () => {
  const part = (length: number) => ({ id: `a:field:${length}x73`, systemId: 'a', kind: 'field' as const, name: `${length}`, length, width: 73 });
  const check: StockCheck = {
    lines: [
      { part: part(307), needed: 4, available: 2, missing: 2 },
      { part: part(257), needed: 1, available: null, missing: 0 },
    ],
    ok: false,
    totalMissing: 2,
  };
  it('formats the shortage', () => {
    expect(shortageTitle(check)).toBe('Lager reicht nicht: es fehlen 2 Felder');
    expect(shortageItems(check)).toEqual(['2× 307 cm']);
    expect(hasLimitedStock(check)).toBe(true);
    expect(hasLimitedStock({ lines: [check.lines[1]], ok: true, totalMissing: 0 })).toBe(false);
  });
  it('looks up stock and groups parts', () => {
    const inv: Inventory = { systems: [sysA], parts: [part(307), part(257)], stock: [{ partId: 'a:field:307x73', count: 5 }] };
    expect(stockOf(inv, 'a:field:307x73')).toBe(5);
    expect(stockOf(inv, 'a:field:257x73')).toBeNull();
    expect(partsByKind(inv, 'a')).toEqual([{ kind: 'field', parts: inv.parts }]);
  });
});

describe('inventory persistence', () => {
  const inv: Inventory = {
    systems: [sysB],
    parts: [{ id: 'b:field:250x70', systemId: 'b', kind: 'field', name: 'Feld', length: 250, width: 70 }],
    stock: [{ partId: 'b:field:250x70', count: 3 }],
  };
  const defaults: AppState = {
    mode: 'template',
    templateId: 't',
    valuesByTemplate: { t: {} },
    config: { systemId: 'b', deckWidth: 70, wallGap: 20, maxOverhang: 50 },
    sketch: { points: [], walls: [], measurements: [] },
    selections: { template: {}, designer: {} },
    inventory: { systems: [sysA], parts: [], stock: [] },
    lager: false,
    view: { kind: 'top', rotation: 0 },
    corners: { template: {}, designer: {} },
  };

  it('round-trips and drops invalid entries', () => {
    const dirty = {
      systems: [...inv.systems, { id: 'x', name: 'X', fieldLengths: [], deckWidths: [70] }],
      parts: [...inv.parts, { id: 'p', systemId: 'nope', kind: 'field', name: 'p' }],
      stock: [...inv.stock, { partId: 'p', count: 1 }, { partId: 'b:field:250x70', count: 9 }],
    };
    expect(parseInventory(dirty)).toEqual(inv);
    expect(parseInventory({ systems: [], parts: [], stock: [] })).toBeNull();
  });

  it('loads version 1 data with the default inventory and version 2 with the stored one', () => {
    const v1 = parseState({ version: 1, state: { mode: 'designer' } }, defaults);
    expect(v1.mode).toBe('designer');
    expect(v1.inventory).toBe(defaults.inventory);
    const v2 = parseState({ version: 2, state: { inventory: inv, lager: true } }, defaults);
    expect(v2.inventory).toEqual(inv);
    expect(v2.lager).toBe(true);
    expect(parseState({ version: 2, state: { inventory: 'bad' } }, defaults).inventory).toBe(defaults.inventory);
  });
});

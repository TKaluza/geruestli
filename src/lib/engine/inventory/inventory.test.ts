import { describe, expect, it } from 'vitest';
import type { Inventory } from '../../domain/inventory';
import type { Plan } from '../../domain/types';
import {
  DEFAULT_CONFIG, SYSTEMS, addSystem, buildPlan, buildPlanWithStock, checkStock, defaultInventory, fieldPartId,
  fieldStock, removeSystem, setStock, solveRun, templates, updateSystem,
} from '../index';

const STD = SYSTEMS[0];
const W = DEFAULT_CONFIG.deckWidth;
const rect = templates.find((t) => t.id === 'rectangle')!.build({ width: 1000, depth: 800 });
const withStock = (inv: Inventory, counts: Record<number, number | null>, width = W) =>
  Object.entries(counts).reduce((acc, [l, c]) => setStock(acc, fieldPartId('standard', Number(l), width), c), inv);
const consumption = (plan: Plan) => {
  const m = new Map<number, number>();
  for (const wp of plan.walls) for (const f of wp.solutions[wp.selected].fields) m.set(f, (m.get(f) ?? 0) + 1);
  return m;
};

describe('inventory model', () => {
  it('defaultInventory: standard system, 12 unlimited field parts', () => {
    const inv = defaultInventory();
    expect(inv.systems.map((s) => s.id)).toEqual(['standard']);
    expect(inv.parts).toHaveLength(12);
    expect(inv.parts.every((p) => p.kind === 'field' && p.systemId === 'standard')).toBe(true);
    expect(inv.stock).toHaveLength(12);
    expect(inv.stock.every((e) => e.count === null)).toBe(true);
    expect(inv.parts.map((p) => p.id)).toContain(fieldPartId('standard', 307, 109));
  });

  it('addSystem: unique stable ids; removeSystem refuses the last system', () => {
    const a = addSystem(defaultInventory(), 'Zweit');
    const b = addSystem(a, 'Dritt');
    expect(b.systems.map((s) => s.id)).toEqual(['standard', 'sys2', 'sys3']);
    expect(b.parts.filter((p) => p.systemId === 'sys3')).toHaveLength(12);
    const c = removeSystem(b, 'sys2');
    expect(c.systems.map((s) => s.id)).toEqual(['standard', 'sys3']);
    expect(c.parts.some((p) => p.systemId === 'sys2') || c.stock.some((e) => e.partId.startsWith('sys2:'))).toBe(false);
    expect(addSystem(c, 'X').systems.at(-1)!.id).toBe('sys4');
    const single = defaultInventory();
    expect(removeSystem(single, 'standard')).toBe(single);
  });

  it('updateSystem syncs field parts and keeps existing stock', () => {
    const inv = withStock(defaultInventory(), { 307: 5, 73: 2 });
    const before = structuredClone(inv);
    const next = updateSystem(inv, { ...STD, fieldLengths: [400, 307, 157, 207, 257, 109, 400] });
    expect(inv).toEqual(before); // not mutated
    expect(next.systems[0].fieldLengths).toEqual([109, 157, 207, 257, 307, 400]);
    expect(next.parts).toHaveLength(12);
    expect(fieldStock(next, 'standard', W)).toEqual(new Map([[109, null], [157, null], [207, null], [257, null], [307, 5], [400, null]]));
    expect(next.stock.some((e) => e.partId === fieldPartId('standard', 73, W))).toBe(false);
  });

  it('setStock clamps to integers >= 0', () => {
    const id = fieldPartId('standard', 307, W);
    expect(fieldStock(setStock(defaultInventory(), id, -3), 'standard', W).get(307)).toBe(0);
    expect(fieldStock(setStock(defaultInventory(), id, 4.4), 'standard', W).get(307)).toBe(4);
    expect(fieldStock(setStock(setStock(defaultInventory(), id, 4), id, null), 'standard', W).get(307)).toBeNull();
  });
});

describe('solveRun with limits', () => {
  const req = { wallId: 'w0', minLength: 1000, maxLength: 1050, offsetStart: 0 };

  it('uses at most two 307s when only 2×307 are available', () => {
    const sols = solveRun(req, [307], 5, new Map([[307, 2]]));
    expect(sols).toEqual([]);
    const mixed = solveRun(req, STD.fieldLengths, 5, new Map([[307, 2], [257, 0]]));
    expect(mixed.length).toBeGreaterThan(0);
    for (const s of mixed) {
      expect(s.fields.filter((f) => f === 307).length).toBeLessThanOrEqual(2);
      expect(s.fields.reduce((a, b) => a + b, 0)).toBe(s.totalLength);
      expect(s.totalLength).toBeGreaterThanOrEqual(1000);
      expect(s.totalLength).toBeLessThanOrEqual(1050);
    }
  });

  it('never uses a length with limit 0', () => {
    const sols = solveRun(req, STD.fieldLengths, 10, new Map([[257, 0]]));
    expect(sols.length).toBeGreaterThan(0);
    expect(sols.every((s) => !s.fields.includes(257))).toBe(true);
    expect(Math.min(...sols.map((s) => s.fieldCount))).toBe(4); // e.g. 307+307+207+207
  });

  it('unlimited limits map gives the same result as no limits', () => {
    const unlimited = new Map<number, number | null>(STD.fieldLengths.map((l, i) => [l, i % 2 ? null : Infinity]));
    expect(solveRun(req, STD.fieldLengths, 5, unlimited)).toEqual(solveRun(req, STD.fieldLengths));
  });

  it('returns the smallest feasible total above the range, or [] when infeasible', () => {
    const r = { wallId: 'w0', minLength: 500, maxLength: 510, offsetStart: 0 };
    expect(solveRun(r, [307], 5, new Map([[307, 2]]))).toEqual([{ fields: [307, 307], totalLength: 614, overhang: 114, fieldCount: 2 }]);
    expect(solveRun(r, [307], 5, new Map([[307, 1]]))).toEqual([]);
  });
});

describe('buildPlanWithStock / checkStock', () => {
  it('equals buildPlan with unlimited stock', () => {
    expect(buildPlanWithStock(rect, STD, DEFAULT_CONFIG, defaultInventory())).toEqual(buildPlan(rect, STD, DEFAULT_CONFIG));
  });

  it('respects scarce stock over all walls when an allocation exists', () => {
    const inv = withStock(defaultInventory(), { 307: 3, 257: 4, 207: 6, 157: 6, 109: 6, 73: 6 });
    const plan = buildPlanWithStock(rect, STD, DEFAULT_CONFIG, inv);
    expect(plan.walls.map((w) => w.wall.id)).toEqual(buildPlan(rect, STD, DEFAULT_CONFIG).walls.map((w) => w.wall.id));
    const stock = fieldStock(inv, 'standard', W);
    for (const [len, n] of consumption(plan)) expect(n).toBeLessThanOrEqual(stock.get(len)!);
    for (const wp of plan.walls) expect(wp.solutions[0].totalLength).toBeGreaterThanOrEqual(wp.wall.length);
    expect(checkStock(plan, DEFAULT_CONFIG, inv).ok).toBe(true);
  });

  it('falls back to unlimited solutions when stock is far too small', () => {
    const inv = withStock(defaultInventory(), { 307: 1, 257: 1, 207: 1, 157: 1, 109: 1, 73: 1 });
    const plan = buildPlanWithStock(rect, STD, DEFAULT_CONFIG, inv);
    expect(plan.walls.every((w) => w.solutions.length > 0)).toBe(true);
    const check = checkStock(plan, DEFAULT_CONFIG, inv);
    expect(check.ok).toBe(false);
    expect(check.totalMissing).toBeGreaterThan(0);
  });

  it('checkStock: lines per part of the config system and deck width', () => {
    let inv = withStock(addSystem(defaultInventory(), 'Andere'), { 307: 2, 73: 5 });
    inv = withStock(inv, { 307: 1 }, 109); // other deck width: ignored
    inv = setStock(inv, fieldPartId('sys2', 307, W), 0); // other system: ignored
    const plan = buildPlan(rect, STD, DEFAULT_CONFIG); // 8×257 + 2×307 + 2×257… whatever the default is
    const check = checkStock(plan, DEFAULT_CONFIG, inv);
    expect(check.lines.every((l) => l.part.systemId === 'standard' && l.part.width === W)).toBe(true);
    const need = consumption(plan);
    const lengths = check.lines.map((l) => l.part.length!);
    expect(lengths).toEqual([...lengths].sort((a, b) => b - a));
    expect(new Set(lengths)).toEqual(new Set([...need.keys(), 307, 73]));
    for (const l of check.lines) {
      expect(l.needed).toBe(need.get(l.part.length!) ?? 0);
      const avail = l.part.length === 307 ? 2 : l.part.length === 73 ? 5 : null;
      expect(l.available).toBe(avail);
      expect(l.missing).toBe(avail === null ? 0 : Math.max(0, l.needed - avail));
    }
    expect(check.totalMissing).toBe(check.lines.reduce((s, l) => s + l.missing, 0));
    expect(check.ok).toBe(check.totalMissing === 0);
  });
});

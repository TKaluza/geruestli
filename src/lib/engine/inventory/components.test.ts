import { describe, expect, it } from 'vitest';
import type { Inventory } from '../../domain/inventory';
import type { Plan, ScaffoldConfig } from '../../domain/types';
import {
  DEFAULT_CONFIG, SYSTEMS, activeBom, addSystem, buildPlan, buildPlanWithStock, checkStock, componentBom, componentPartId,
  defaultInventory, ensureComponentParts, removeSystem, setStock, setStockMode, simpleBom, templates, updateSystem,
} from '../index';

const STD = SYSTEMS[0];
const id = (kind: Parameters<typeof componentPartId>[1], length?: number, width?: number) => componentPartId('standard', kind, length, width);
const straight = (length: number) => templates.find((t) => t.id === 'straight')!.build({ length });
const demand = (plan: Plan, config: ScaffoldConfig, inv: Inventory) =>
  new Map(componentBom(plan, config, inv).map((d) => [d.partId, d.count]));

describe('componentBom', () => {
  it('counts the parts of one 1000 cm run with 4 × 257 and 3 levels at width 73', () => {
    const config = { ...DEFAULT_CONFIG, levelsOverride: 3 };
    const base = buildPlan(straight(1000), STD, config);
    const plan: Plan = { walls: [{ ...base.walls[0], selected: base.walls[0].solutions.findIndex((s) => s.fieldCount === 4) }] };
    expect(plan.walls[0].solutions[plan.walls[0].selected].fields).toEqual([257, 257, 257, 257]);
    expect(plan.walls[0].levels).toBe(3);
    const d = demand(plan, config, defaultInventory());
    expect(d.get(id('frame', undefined, 73))).toBe(15); // (4+1)·3
    expect(d.get(id('baseJack'))).toBe(10); // 2·(4+1)
    expect(d.get(id('deck', 257, 32))).toBe(24); // 2·4·3
    expect(d.get(id('guardrail', 257))).toBe(24); // 2·4·3
    expect(d.get(id('toeboard', 257))).toBe(12); // 4·3
    expect(d.get(id('guardrailPost', undefined, 73))).toBe(5);
    expect(d.get(id('endGuardrail', undefined, 73))).toBe(6);
    expect(d.get(id('endToeboard', undefined, 73))).toBe(6);
    expect(d.get(id('diagonal', 257))).toBe(3); // ceil(4/5)·3
    expect(d.get(id('anchor'))).toBe(3); // ceil(1028·3·200/250000) = ceil(2.47)
    expect(d.size).toBe(10);
  });

  it('per field length, 3 decks at width 109, diagonals in the longest fields, anchors at least 2', () => {
    const config = { ...DEFAULT_CONFIG, deckWidth: 109, levelsOverride: 1 };
    const plan: Plan = { walls: [{
      ...buildPlan(straight(800), STD, config).walls[0],
      solutions: [{ fields: [307, 109, 307, 157, 73, 109], totalLength: 1062, overhang: 0, fieldCount: 6 }],
      selected: 0,
    }] };
    const d = demand(plan, config, defaultInventory());
    expect(d.get(id('deck', 307, 32))).toBe(6);
    expect(d.get(id('deck', 109, 32))).toBe(6);
    expect(d.get(id('deck', 73, 32))).toBe(3);
    expect(d.get(id('frame', undefined, 109))).toBe(7);
    expect(d.get(id('diagonal', 307))).toBe(2); // ceil(6/5) = 2, both in 307 fields
    expect(d.has(id('diagonal', 157))).toBe(false);
    expect(d.get(id('anchor'))).toBe(2);
  });
});

describe('component parts and stock mode', () => {
  it('ensureComponentParts: idempotent, keeps stock and field parts, covers further systems', () => {
    const inv = ensureComponentParts(defaultInventory());
    expect(inv.parts.filter((p) => p.kind === 'field')).toHaveLength(12);
    // 2 frames, 2 posts, 1 jack, 6 decks, 6 guardrails, 6 toeboards, 2 end guardrails, 2 end toeboards, 2 corner decks,
    // 4 diagonals, 1 anchor
    expect(inv.parts.filter((p) => p.kind !== 'field')).toHaveLength(34);
    expect(inv.parts.find((p) => p.id === id('frame', undefined, 73))).toMatchObject({ articleNo: '1773.200', width: 73, height: 200 });
    expect(inv.parts.find((p) => p.id === id('deck', 307, 32))).toMatchObject({ articleNo: '3883.307', length: 307, width: 32 });
    expect(inv.parts.find((p) => p.id === id('anchor'))!.articleNo).toBeUndefined();
    expect(inv.stock.every((e) => e.count === null)).toBe(true);

    const limited = setStock(inv, id('frame', undefined, 73), 7);
    expect(ensureComponentParts(limited)).toEqual(limited);
    const two = ensureComponentParts(addSystem(limited, 'Zweit'));
    expect(two.stock.find((e) => e.partId === id('frame', undefined, 73))!.count).toBe(7);
    // addSystem already syncs once the inventory has component parts
    expect(addSystem(limited, 'Zweit')).toEqual(two);
    expect(two.parts.filter((p) => p.systemId === 'sys2' && p.kind !== 'field')).toHaveLength(34);
    expect(two.parts.find((p) => p.id === 'sys2:frame:x73')!.articleNo).toBeUndefined();
  });

  it('updateSystem / removeSystem keep component parts in sync and keep the mode', () => {
    let inv = setStockMode(defaultInventory(), 'components');
    inv = setStock(inv, id('deck', 307, 32), 10);
    const next = updateSystem(inv, { ...STD, fieldLengths: [109, 157, 207, 257, 307, 400] });
    expect(next.mode).toBe('components');
    expect(next.parts.some((p) => p.id === id('deck', 73, 32))).toBe(false);
    expect(next.stock.some((e) => e.partId === id('deck', 73, 32))).toBe(false);
    expect(next.parts.find((p) => p.id === id('deck', 400, 32))!.articleNo).toBeUndefined();
    expect(next.stock.find((e) => e.partId === id('deck', 400, 32))!.count).toBeNull();
    expect(next.stock.find((e) => e.partId === id('deck', 307, 32))!.count).toBe(10);
    const removed = removeSystem(addSystem(next, 'X'), 'sys2');
    expect(removed.mode).toBe('components');
    expect(removed.parts.some((p) => p.systemId === 'sys2')).toBe(false);
  });

  it('setStockMode switches activeBom', () => {
    const inv = defaultInventory();
    expect(activeBom(inv)).toBe(simpleBom);
    const comp = setStockMode(inv, 'components');
    expect(comp.mode).toBe('components');
    expect(activeBom(comp)).toBe(componentBom);
    expect(activeBom(setStockMode(comp, 'fields'))).toBe(simpleBom);
  });
});

describe('components mode: checkStock and buildPlanWithStock', () => {
  const rect = templates.find((t) => t.id === 'rectangle')!.build({ width: 1000, depth: 800 });

  it('checkStock reports a frame shortage; lines sorted by kind, only the config deck width', () => {
    const inv = setStock(setStockMode(defaultInventory(), 'components'), id('frame', undefined, 73), 10);
    const plan = buildPlanWithStock(rect, STD, DEFAULT_CONFIG, inv);
    const check = checkStock(plan, DEFAULT_CONFIG, inv);
    const frame = check.lines.find((l) => l.part.id === id('frame', undefined, 73))!;
    expect(frame.needed).toBeGreaterThan(10);
    expect(frame.missing).toBe(frame.needed - 10);
    expect(check.ok).toBe(false);
    expect(check.lines[0].part.kind).toBe('frame');
    expect(check.lines.every((l) => l.part.kind !== 'field')).toBe(true);
    expect(check.lines.some((l) => l.part.width === 109)).toBe(false);
    const order = ['frame', 'guardrailPost', 'baseJack', 'deck', 'guardrail', 'toeboard', 'endGuardrail', 'endToeboard', 'diagonal', 'anchor'];
    const ranks = check.lines.map((l) => order.indexOf(l.part.kind));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it('demanded parts missing from the inventory do not crash and get a labelled part', () => {
    const inv: Inventory = { ...defaultInventory(), mode: 'components' }; // no component parts at all
    const check = checkStock(buildPlan(rect, STD, DEFAULT_CONFIG), DEFAULT_CONFIG, inv);
    expect(check.ok).toBe(true);
    const deck = check.lines.find((l) => l.part.kind === 'deck')!;
    expect(deck.part).toMatchObject({ length: expect.any(Number), width: 32, name: expect.stringContaining('Boden') });
    expect(check.lines.find((l) => l.part.kind === 'frame')!.part.width).toBe(73);
  });

  it('limited 307 decks / guardrails limit the 307 fields over all levels', () => {
    const config = { ...DEFAULT_CONFIG, levelsOverride: 2 };
    const comp = setStockMode(defaultInventory(), 'components');
    const count307 = (p: Plan) => p.walls.reduce((s, wp) => s + wp.solutions[wp.selected].fields.filter((f) => f === 307).length, 0);
    const unlimited = buildPlanWithStock(straight(1535), STD, config, comp);
    expect(unlimited).toEqual(buildPlan(straight(1535), STD, config));
    expect(count307(unlimited)).toBe(5); // 5 × 307 = 1535

    const decks = setStock(comp, id('deck', 307, 32), 9); // floor(9 / (2·2)) = 2 fields
    const plan = buildPlanWithStock(straight(1535), STD, config, decks);
    expect(count307(plan)).toBeLessThanOrEqual(2);
    expect(plan.walls[0].solutions.every((s) => s.fields.filter((f) => f === 307).length <= 2)).toBe(true);
    expect(checkStock(plan, config, decks).ok).toBe(true);

    const rails = setStock(comp, id('guardrail', 307, undefined), 4); // floor(4 / (2·2)) = 1 field
    const railPlan = buildPlanWithStock(straight(1535), STD, config, rails);
    expect(railPlan.walls[0].solutions.every((s) => s.fields.filter((f) => f === 307).length <= 1)).toBe(true);

    // across walls: consumption of earlier walls (with their levels) is subtracted
    const across = setStock(comp, id('toeboard', 307), 6); // 3 fields of 307 at 2 levels
    const rp = buildPlanWithStock(rect, STD, config, across);
    expect(count307(rp)).toBeLessThanOrEqual(3);
    expect(checkStock(rp, config, across).ok).toBe(true);

    // frames do not constrain the allocation
    const frames = setStock(comp, id('frame', undefined, 73), 0);
    expect(buildPlanWithStock(straight(1535), STD, config, frames)).toEqual(unlimited);
  });
});

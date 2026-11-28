import { describe, expect, it } from 'vitest';
import type { Outline, Plan, Point, ScaffoldConfig, WallPlan } from '../domain/types';
import {
  DEFAULT_CONFIG, SYSTEMS, buildModel3D, buildPlan, buildPlanWithStock, checkStock, classifyCorner, componentBom,
  componentPartId, defaultInventory, endGuardCount, ensureComponentParts, mitreExtension, planCorners, planWarnings,
  templates,
} from './index';

const STD = SYSTEMS[0];
const byId = (plan: Plan, id: string) => plan.walls.find((w) => w.wall.id === id)!;

/** Deck rectangle (plan view polygon) of a wall plan's selected solution. */
function deckPoly(wp: WallPlan, config: ScaffoldConfig = DEFAULT_CONFIG): Point[] {
  const { wall } = wp;
  const s = wp.solutions[wp.selected];
  const t0 = s.offsetStart ?? wp.requirement.offsetStart;
  const t1 = t0 + s.totalLength;
  const len = Math.hypot(wall.to.x - wall.from.x, wall.to.y - wall.from.y);
  const d = { x: (wall.to.x - wall.from.x) / len, y: (wall.to.y - wall.from.y) / len };
  const P = (t: number, o: number) => ({ x: wall.from.x + d.x * t + wall.normal.x * o, y: wall.from.y + d.y * t + wall.normal.y * o });
  const i = config.wallGap;
  const o = config.wallGap + config.deckWidth;
  return [P(t0, i), P(t1, i), P(t1, o), P(t0, o)];
}

const signedArea = (p: Point[]) => p.reduce((s, a, k) => { const b = p[(k + 1) % p.length]; return s + a.x * b.y - b.x * a.y; }, 0) / 2;

/** Intersection area of two convex polygons (Sutherland–Hodgman). */
function overlapArea(a: Point[], b: Point[]): number {
  const ccw = (p: Point[]) => (signedArea(p) < 0 ? [...p].reverse() : p);
  let out = ccw(a);
  const clip = ccw(b);
  for (let k = 0; k < clip.length && out.length > 0; k++) {
    const c0 = clip[k];
    const c1 = clip[(k + 1) % clip.length];
    const side = (p: Point) => (c1.x - c0.x) * (p.y - c0.y) - (c1.y - c0.y) * (p.x - c0.x);
    const input = out;
    out = [];
    for (let m = 0; m < input.length; m++) {
      const p = input[m];
      const q = input[(m + 1) % input.length];
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) {
        const t = sp / (sp - sq);
        out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      }
    }
  }
  return out.length < 3 ? 0 : Math.abs(signedArea(out));
}

function expectNoOverlap(plan: Plan, config: ScaffoldConfig = DEFAULT_CONFIG) {
  const ps = plan.walls.map((wp) => deckPoly(wp, config));
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) expect(overlapArea(ps[i], ps[j]), `${i}/${j}`).toBeLessThan(1e-6);
  }
}

describe('classifyCorner', () => {
  it('outer corners by building angle α', () => {
    expect([60, 90, 120, 135, 140, 160, 175].map((a) => classifyCorner('outer', a))).toEqual([
      'acute', 'right', 'adjustable', 'adjustable', 'uncovered', 'round', 'inline',
    ]);
    expect([88, 92, 87.9, 92.1, 150, 170, 170.1].map((a) => classifyCorner('outer', a))).toEqual([
      'right', 'right', 'acute', 'adjustable', 'round', 'round', 'inline',
    ]);
  });
  it('inner corners', () => {
    expect([60, 90, 120, 175].map((a) => classifyCorner('inner', a))).toEqual(['innerSkew', 'right', 'innerSkew', 'inline']);
  });
});

describe('mitre lengths', () => {
  it('outer d·cot(α/2), inner −(d+b)·cot(α/2)', () => {
    expect(mitreExtension('outer', 120, 20, 73)).toBeCloseTo(11.547, 3);
    expect(mitreExtension('outer', 60, 20, 73)).toBeCloseTo(34.641, 3);
    expect(mitreExtension('inner', 120, 20, 60)).toBeCloseTo(-46.188, 3);
  });

  it('α = 120°: both runs end 11 cm (11.55 rounded down) beyond the corner, no overlap, Eckboden', () => {
    // scaffold below w0; w1 turns up by 60° (away from the scaffold) → outer corner with α = 120°
    const o: Outline = { closed: false, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1500, y: -866.0254 }] };
    const plan = buildPlan(o, STD, DEFAULT_CONFIG);
    const a = byId(plan, 'w0').requirement;
    const b = byId(plan, 'w1').requirement;
    expect([a.end!.role, a.end!.cornerClass, a.end!.extension, a.end!.maxGap]).toEqual(['mitre', 'adjustable', 11, 10]);
    expect([b.start!.role, b.start!.extension]).toEqual(['mitre', 11]);
    expect(a).toMatchObject({ nominalLength: 1011, maxLength: 1061, hardMax: false });
    expectNoOverlap(plan);
    const c = planCorners(plan, DEFAULT_CONFIG)[0];
    expect(c).toMatchObject({ class: 'adjustable', alpha: 120, switchable: false, part: 'standard:cornerDeck:61x', severity: 'info' });
    expect(c.facadeGap).toBeCloseTo(23.1, 5);
    expect(c.wedge).toHaveLength(4);
    // with deck width 109 the 3819.000 is not documented → warning
    const wide = planCorners(buildPlan(o, STD, { ...DEFAULT_CONFIG, deckWidth: 109 }))[0];
    expect(wide.severity).toBe('warn');
    expect(wide.warnings!.some((w) => w.includes('73 cm'))).toBe(true);
  });

  it('α = 60°: 34 cm extension, 40 cm facade gap in the tip → warnings', () => {
    const o: Outline = { closed: false, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 500, y: -866.0254 }] };
    const plan = buildPlan(o, STD, DEFAULT_CONFIG);
    expect(byId(plan, 'w0').requirement.end!.extension).toBe(34);
    expect(byId(plan, 'w1').requirement.start!.extension).toBe(34);
    expectNoOverlap(plan);
    const c = planCorners(plan)[0];
    expect(c).toMatchObject({ class: 'acute', alpha: 60, severity: 'warn', facadeGap: 40 });
    expect(c.part).toBeUndefined();
    expect(c.warnings!.some((w) => w.includes('Sonderlösung'))).toBe(true);
    expect(c.warnings!.some((w) => w.includes('40 cm'))).toBe(true);
    // both runs are closed with an end face there
    expect(plan.walls.map(endGuardCount)).toEqual([2, 2]);
  });

  it('skew inner corner: both runs end at the outer deck edge intersection, no overlap', () => {
    // scaffold below w0; w1 turns down (towards the scaffold) by ~50° → inner corner α ≈ 130°
    const o: Outline = { closed: false, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1500, y: 600 }] };
    const plan = buildPlan(o, STD, DEFAULT_CONFIG);
    const a = byId(plan, 'w0').requirement.end!;
    expect([a.corner, a.role, a.cornerClass]).toEqual(['inner', 'mitre', 'innerSkew']);
    const exact = mitreExtension('inner', 180 - a.angle!, 20, 73);
    expect(a.extension).toBe(Math.floor(exact));
    expect(a.extension).toBeLessThan(0);
    expectNoOverlap(plan);
    const c = planCorners(plan)[0];
    expect(c).toMatchObject({ class: 'innerSkew', severity: 'warn', switchable: false });
    expect(c.facadeGap).toBeUndefined();
    expect(c.warnings!.some((w) => w.includes('objektbezogen'))).toBe(true);
  });

  it('cornerThrough has no effect at mitre corners', () => {
    const o: Outline = { closed: false, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1500, y: -866.0254 }], cornerThrough: { 'w0:w1': 'w1' } };
    const plan = buildPlan(o, STD, DEFAULT_CONFIG);
    expect(byId(plan, 'w1').requirement.start!.role).toBe('mitre');
    expect(planCorners(plan)[0]).toMatchObject({ through: 'w0', defaultThrough: 'w0', switchable: false });
  });
});

describe('user example quadrilateral (0,0) (1000,0) (1000,2000) (0,800)', () => {
  const quad: Outline = { closed: true, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 2000 }, { x: 0, y: 800 }] };
  const config = { ...DEFAULT_CONFIG, levelsOverride: 3 };
  const plan = buildPlan(quad, STD, config);

  it('classes: two right corners, acute at (1000,2000), obtuse 140° at (0,800) (135°–150°: uncovered)', () => {
    const cs = planCorners(plan, config);
    expect(cs.map((c) => [c.key, c.class, c.alpha])).toEqual([
      ['w0:w1', 'right', 90],
      ['w1:w2', 'acute', 40],
      ['w2:w3', 'uncovered', 140],
      ['w3:w0', 'right', 90],
    ]);
    expect(cs.map((c) => c.severity)).toEqual(['ok', 'warn', 'warn', 'ok']);
    // acute: tip gap d / sin(19.9°) ≈ 58.8 > 30
    expect(cs[1].facadeGap!).toBeGreaterThan(30);
    expect(planWarnings(plan, config).filter((w) => w.cornerKey === 'w1:w2').length).toBe(2);
    expect(planWarnings(plan, config).every((w) => w.text.length > 0)).toBe(true);
  });

  it('no deck overlap', () => expectNoOverlap(plan, config));

  it('BOM: no corner deck (acute / uncovered), end faces at both runs of both skew corners', () => {
    // w0 through at w3:w0, abut at w0:w1 (w1 is longer); w1 through + mitre, w2 mitre + mitre, w3 mitre + abut
    expect(plan.walls.map(endGuardCount)).toEqual([1, 2, 2, 1]);
    const bom = new Map(componentBom(plan, config, defaultInventory()).map((d) => [d.partId, d.count]));
    expect([...bom.keys()].some((k) => k.includes('cornerDeck'))).toBe(false);
    expect(bom.get(componentPartId('standard', 'endGuardrail', undefined, 73))).toBe(6 * 3);
    // no corner deck in the 3D wedge
    const m = buildModel3D(quad, plan, config);
    expect(m.quads.some((q) => q.cornerKey)).toBe(false);
  });
});

describe('quadrilateral with α = 135° and 45°: corner deck per level', () => {
  const quad: Outline = { closed: true, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 2000 }, { x: 0, y: 1000 }] };
  const config = { ...DEFAULT_CONFIG, levelsOverride: 3 };
  const plan = buildPlan(quad, STD, config);

  it('classes, no overlap, BOM with one Eckboden verstellbar per level, stock check lists it', () => {
    expect(planCorners(plan, config).map((c) => c.class)).toEqual(['right', 'acute', 'adjustable', 'right']);
    expectNoOverlap(plan, config);
    const inv = { ...ensureComponentParts(defaultInventory()), mode: 'components' as const };
    const id = componentPartId('standard', 'cornerDeck', 61);
    expect(inv.parts.find((p) => p.id === id)).toMatchObject({ articleNo: '3819.000', name: 'Eckboden verstellbar' });
    expect(inv.parts.find((p) => p.id === 'standard:cornerDeck:x')).toMatchObject({ articleNo: '3868.000', name: 'Rundrüstungsboden' });
    const bom = new Map(componentBom(plan, config, inv).map((d) => [d.partId, d.count]));
    expect(bom.get(id)).toBe(3);
    expect(bom.has('standard:cornerDeck:x')).toBe(false);
    // w0 through + abut, w1 through + acute mitre, w2 acute mitre + adjustable mitre (no end face), w3 adjustable + abut
    expect(plan.walls.map(endGuardCount)).toEqual([1, 2, 1, 0]);
    const limited = { ...inv, stock: inv.stock.map((e) => (e.partId === id ? { ...e, count: 1 } : e)) };
    const line = checkStock(buildPlanWithStock(quad, STD, config, limited), config, limited).lines.find((l) => l.part.id === id)!;
    expect(line).toMatchObject({ needed: 3, available: 1, missing: 2 });
  });

  it('3D: corner deck quad, toeboard and outer guardrail per level in the wedge', () => {
    const m = buildModel3D(quad, plan, config);
    const decks = m.quads.filter((q) => q.kind === 'deck' && q.cornerKey === 'w2:w3');
    expect(decks).toHaveLength(3);
    expect(decks.every((q) => q.fieldLength === undefined)).toBe(true);
    expect(m.lines.filter((l) => l.kind === 'guardrail' && l.cornerKey === 'w2:w3')).toHaveLength(6);
    expect(m.quads.some((q) => q.cornerKey === 'w1:w2')).toBe(false);
  });

  it('round corner (α 160°): Rundrüstungsboden per level', () => {
    // open line with a 20° bend away from the scaffold (scaffold below w0)
    const o: Outline = { closed: false, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000 + 939.6926, y: -342.0201 }] };
    const p = buildPlan(o, STD, config);
    const c = planCorners(p, config)[0];
    expect(c).toMatchObject({ class: 'round', alpha: 160, part: 'standard:cornerDeck:x', severity: 'info' });
    expect(new Map(componentBom(p, config, defaultInventory()).map((d) => [d.partId, d.count])).get('standard:cornerDeck:x')).toBe(3);
    expect(p.walls.map(endGuardCount)).toEqual([1, 1]);
    expectNoOverlap(p, config);
  });
});

describe('right corners unchanged', () => {
  it('rectangle: all right, switchable, no warnings', () => {
    const rect = templates.find((t) => t.id === 'rectangle')!.build({ width: 1000, depth: 800 });
    const cs = planCorners(buildPlan(rect, STD, DEFAULT_CONFIG));
    expect(cs.every((c) => c.class === 'right' && c.switchable && c.severity === 'ok' && !c.wedge && !c.part)).toBe(true);
    expect(planWarnings(buildPlan(rect, STD, DEFAULT_CONFIG))).toEqual([]);
  });
});

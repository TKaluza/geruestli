import { describe, expect, it } from 'vitest';
import type { Outline, Plan, RunSolution, ScaffoldConfig, ScaffoldSystem, WallPlan } from '../domain/types';
import {
  DEFAULT_CONFIG, SYSTEMS, buildModel3D, buildPlan, buildPlanWithStock, checkStock, componentBom, componentPartId,
  defaultInventory, endGuardCount, fieldPartId, pickDefault, placeRun, planCorners, setStock, simpleRule, solveRun,
  templates,
} from './index';

const STD = SYSTEMS[0];
const tpl = (id: string, v: Record<string, number> = {}) => templates.find((t) => t.id === id)!.build(v);
const rect = tpl('rectangle', { width: 1000, depth: 800 });
const lshape = tpl('lshape'); // (0,0) (700,0) (700,400) (1200,400) (1200,1000) (0,1000); inner corner at (700,400)
const byId = (plan: Plan, id: string) => plan.walls.find((w) => w.wall.id === id)!;
const sel = (wp: WallPlan): RunSolution => wp.solutions[wp.selected];
// d = 20, b = 73 → d + b = 93
const D = DEFAULT_CONFIG.wallGap;
const DB = DEFAULT_CONFIG.wallGap + DEFAULT_CONFIG.deckWidth;

/** Axis-aligned deck rectangle of a wall plan's selected solution: [x0, y0, x1, y1]. */
function deckRect(wp: WallPlan, config: ScaffoldConfig = DEFAULT_CONFIG): [number, number, number, number] {
  const { wall } = wp;
  const s = sel(wp);
  const off = s.offsetStart ?? wp.requirement.offsetStart;
  const len = Math.hypot(wall.to.x - wall.from.x, wall.to.y - wall.from.y);
  const d = { x: (wall.to.x - wall.from.x) / len, y: (wall.to.y - wall.from.y) / len };
  const P = (t: number, o: number) => ({ x: wall.from.x + d.x * t + wall.normal.x * o, y: wall.from.y + d.y * t + wall.normal.y * o });
  const pts = [P(off, config.wallGap), P(off + s.totalLength, config.wallGap + config.deckWidth)];
  const r = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
  return [r(Math.min(pts[0].x, pts[1].x)), r(Math.min(pts[0].y, pts[1].y)), r(Math.max(pts[0].x, pts[1].x)), r(Math.max(pts[0].y, pts[1].y))];
}
const overlapArea = (a: number[], b: number[]) =>
  Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const area = (a: number[]) => (a[2] - a[0]) * (a[3] - a[1]);
function expectNoOverlap(plan: Plan) {
  const rs = plan.walls.map((wp) => deckRect(wp));
  for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) expect(overlapArea(rs[i], rs[j])).toBe(0);
}

describe('cornerRule: rectangle 1000 × 800 (4 outer corners)', () => {
  const plan = buildPlan(rect, STD, DEFAULT_CONFIG);

  it('long walls run through (+93 at both ends), short walls abut (+20)', () => {
    for (const id of ['w0', 'w2']) {
      const r = byId(plan, id).requirement;
      expect([r.start!.role, r.end!.role]).toEqual(['through', 'through']);
      expect([r.start!.extension, r.end!.extension]).toEqual([DB, DB]);
      // 1000 + 93 + 93; may overhang (outer through ends) by maxOverhang 50
      expect(r).toMatchObject({ nominalLength: 1186, minLength: 1186, maxLength: 1236, offsetStart: -93, hardMax: false });
    }
    for (const id of ['w1', 'w3']) {
      const r = byId(plan, id).requirement;
      expect([r.start!.role, r.end!.role]).toEqual(['abut', 'abut']);
      expect([r.start!.extension, r.end!.extension]).toEqual([D, D]);
      // 800 + 20 + 20; abutting ends may not be longer, gaps up to 10 cm per end
      expect(r).toMatchObject({ nominalLength: 840, minLength: 820, maxLength: 840, offsetStart: -20, hardMax: true });
    }
  });

  it('selected runs do not overlap; through ends reach the outer edge, abut gaps <= 10', () => {
    expectNoOverlap(plan);
    const [w0, w1, w2, w3] = ['w0', 'w1', 'w2', 'w3'].map((id) => deckRect(byId(plan, id)));
    // w0 (top, y in [-93, -20]) covers x from -93 to at least 1093
    expect(w0[1]).toBe(-93);
    expect(w0[3]).toBe(-20);
    expect(w0[0]).toBeLessThanOrEqual(-93);
    expect(w0[2]).toBeGreaterThanOrEqual(1093);
    expect(w2[0]).toBeLessThanOrEqual(-93);
    expect(w2[2]).toBeGreaterThanOrEqual(1093);
    // w1 (right, x in [1020, 1093]) lies between y = -20 and y = 820, with at most 10 cm gap at each end
    expect([w1[0], w1[2]]).toEqual([1020, 1093]);
    expect(w1[1]).toBeGreaterThanOrEqual(-20);
    expect(w1[1]).toBeLessThanOrEqual(-10);
    expect(w1[3]).toBeLessThanOrEqual(820);
    expect(w1[3]).toBeGreaterThanOrEqual(810);
    expect([w3[0], w3[2]]).toEqual([-93, -20]);
  });

  it('closes exactly when the nominal lengths are available', () => {
    const exact: ScaffoldSystem = { id: 'x', name: 'x', fieldLengths: [1186, 840], deckWidths: [73] };
    const p = buildPlan(rect, exact, DEFAULT_CONFIG);
    expect(p.walls.map((wp) => sel(wp).totalLength)).toEqual([1186, 840, 1186, 840]);
    const rs = p.walls.map((wp) => deckRect(wp));
    expect(rs).toEqual([
      [-93, -93, 1093, -20], // w0
      [1020, -20, 1093, 820], // w1
      [-93, 820, 1093, 893], // w2
      [-93, -20, -20, 820], // w3
    ]);
    // no overlap and the union is exactly the ring between the offset rectangles
    expectNoOverlap(p);
    const ring = 1186 * 986 - 1040 * 840;
    expect(rs.reduce((s, r) => s + area(r), 0)).toBe(ring);
    // 3D decks lie at the same positions
    const m = buildModel3D(rect, p, DEFAULT_CONFIG);
    const w0 = m.quads.filter((q) => q.kind === 'deck' && q.wallId === 'w0').flatMap((q) => q.points.map((pt) => pt.x));
    expect([Math.min(...w0), Math.max(...w0)]).toEqual([-93, 1093]);
    const w1 = m.quads.filter((q) => q.kind === 'deck' && q.wallId === 'w1').flatMap((q) => q.points.map((pt) => pt.y));
    expect([Math.min(...w1), Math.max(...w1)]).toEqual([-20, 820]);
  });

  it('planCorners lists the 4 corners with their roles', () => {
    expect(planCorners(plan).map((c) => [c.key, c.kind, c.angle, c.exact, c.through, c.abut, c.defaultThrough])).toEqual([
      ['w0:w1', 'outer', 90, true, 'w0', 'w1', 'w0'],
      ['w1:w2', 'outer', 90, true, 'w2', 'w1', 'w2'],
      ['w2:w3', 'outer', 90, true, 'w2', 'w3', 'w2'],
      ['w3:w0', 'outer', 90, true, 'w0', 'w3', 'w0'],
    ]);
    expect(planCorners(plan)[0].at).toEqual({ x: 1000, y: 0 });
  });

  it('simpleRule stays selectable (old wall-length runs)', () => {
    const p = buildPlan(rect, STD, DEFAULT_CONFIG, simpleRule);
    expect(p.walls.map((wp) => wp.requirement)).toEqual([
      { wallId: 'w0', minLength: 1000, maxLength: 1050, offsetStart: 0 },
      { wallId: 'w1', minLength: 800, maxLength: 850, offsetStart: 0 },
      { wallId: 'w2', minLength: 1000, maxLength: 1050, offsetStart: 0 },
      { wallId: 'w3', minLength: 800, maxLength: 850, offsetStart: 0 },
    ]);
    expect(planCorners(p)).toEqual([]);
  });
});

describe('cornerRule: inner corners', () => {
  it('L-shape: at the inner corner w2 runs through (stops 20 before w1), w1 abuts (stops 93 before the corner)', () => {
    const plan = buildPlan(lshape, STD, DEFAULT_CONFIG);
    const w1 = byId(plan, 'w1').requirement; // (700,0) → (700,400), length 400
    const w2 = byId(plan, 'w2').requirement; // (700,400) → (1200,400), length 500
    expect([w1.start!.corner, w1.start!.role, w1.end!.corner, w1.end!.role]).toEqual(['outer', 'abut', 'inner', 'abut']);
    expect([w2.start!.corner, w2.start!.role, w2.end!.corner, w2.end!.role]).toEqual(['inner', 'through', 'outer', 'abut']);
    // w1: 400 + 20 − 93 = 327, at most nominal, gaps up to 10 per end
    expect(w1).toMatchObject({ nominalLength: 327, minLength: 307, maxLength: 327, offsetStart: -20, hardMax: true });
    // w2: 500 − 20 + 20 = 500, starts 20 after the wall start
    expect(w2).toMatchObject({ nominalLength: 500, minLength: 480, maxLength: 500, offsetStart: 20, hardMax: true });
    expectNoOverlap(plan);
    const r1 = deckRect(byId(plan, 'w1'));
    const r2 = deckRect(byId(plan, 'w2'));
    expect([r1[0], r1[2]]).toEqual([720, 793]);
    expect(r1[3]).toBeLessThanOrEqual(307); // ends at the outer deck edge of w2 (y = 400 − 93) or a gap before it
    expect(r1[3]).toBeGreaterThanOrEqual(297);
    expect([r2[1], r2[3]]).toEqual([307, 380]);
    expect(r2[0]).toBeGreaterThanOrEqual(720); // keeps the wall gap to w1
    expect(r2[0]).toBeLessThanOrEqual(730);
    expect(planCorners(plan).find((c) => c.key === 'w1:w2')).toMatchObject({ kind: 'inner', through: 'w2', abut: 'w1' });
  });

  it('two inner corners: length within [nominal − gaps, nominal]; no fit → shortest shortfall, marked', () => {
    const u = tpl('ushape'); // court wall w2: (400,500) → (1000,500), length 600, inner corners at both ends
    const r = byId(buildPlan(u, STD, DEFAULT_CONFIG), 'w2').requirement;
    expect([r.start!.role, r.end!.role]).toEqual(['through', 'through']);
    expect(r).toMatchObject({ nominalLength: 560, minLength: 540, maxLength: 560, offsetStart: 20, hardMax: true });
    for (const s of byId(buildPlan(u, STD, DEFAULT_CONFIG), 'w2').solutions) {
      expect(s.totalLength).toBeGreaterThanOrEqual(540);
      expect(s.totalLength).toBeLessThanOrEqual(560);
      expect(s.shortfall).toBeUndefined();
    }
    // only 307 available: 540..560 is not reachable, 614 would collide → 307 with shortfall 233
    const only307: ScaffoldSystem = { id: 'x', name: 'x', fieldLengths: [307], deckWidths: [73] };
    const wp = byId(buildPlan(u, only307, DEFAULT_CONFIG), 'w2');
    expect(wp.solutions).toEqual([{ fields: [307], totalLength: 307, overhang: -253, fieldCount: 1, shortfall: 233, offsetStart: 146 }]);
    // deficit 253: 10 + 117 at the end, 10 + 116 at the start → starts at 20 + 126 = 146, ends 147 before the wall end
    expect(placeRun(wp.requirement, 307)).toEqual({ offsetStart: 146, startExtension: -146, endExtension: -147 });
    // the same via solveRun directly
    expect(solveRun(wp.requirement, [307])[0].shortfall).toBe(233);
  });
});

describe('cornerRule: free ends and walls without scaffold', () => {
  it('straight wall: free ends as before (min = wall, overhang at the end)', () => {
    const plan = buildPlan(tpl('straight', { length: 1000 }), STD, DEFAULT_CONFIG);
    const wp = plan.walls[0];
    expect(wp.requirement).toMatchObject({ minLength: 1000, maxLength: 1050, offsetStart: 0, nominalLength: 1000, hardMax: false });
    expect([wp.requirement.start!.role, wp.requirement.end!.role]).toEqual(['free', 'free']);
    expect(sel(wp).fields).toEqual([257, 257, 257, 257]);
    expect(sel(wp).offsetStart).toBe(0); // 28 cm overhang at the end
  });

  it('open polyline: free start takes the overhang, inner corner end may only stop short', () => {
    // scaffold below w0 and left of w1 (open-outline convention) → inner corner at (600, 0)
    const open: Outline = { closed: false, points: [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 400 }] };
    const plan = buildPlan(open, STD, DEFAULT_CONFIG);
    const w0 = byId(plan, 'w0').requirement;
    expect([w0.start!.corner, w0.end!.corner, w0.end!.role]).toEqual(['free', 'inner', 'through']);
    expect(w0).toMatchObject({ nominalLength: 580, minLength: 570, maxLength: 630, offsetStart: 0, hardMax: false });
    expect(placeRun(w0, 600)).toEqual({ offsetStart: -20, startExtension: 20, endExtension: -20 });
    expect(placeRun(w0, 575)).toEqual({ offsetStart: 0, startExtension: 0, endExtension: -25 });
    const w1 = byId(plan, 'w1').requirement;
    expect([w1.start!.role, w1.start!.extension, w1.end!.role]).toEqual(['abut', -DB, 'free']);
    expectNoOverlap(plan);
  });

  it("neighbour wall 'none' or scaffold on the other side: that end is free", () => {
    const none = buildPlan({ ...rect, sides: ['left', 'none', 'left', 'left'] }, STD, DEFAULT_CONFIG);
    expect(none.walls.map((w) => w.wall.id)).toEqual(['w0', 'w2', 'w3']);
    const w0 = byId(none, 'w0').requirement;
    expect([w0.start!.role, w0.end!.role, w0.end!.extension]).toEqual(['through', 'free', 0]);
    expect(w0).toMatchObject({ nominalLength: 1093, minLength: 1093, maxLength: 1143, offsetStart: -93 });
    expect(sel(byId(none, 'w0')).offsetStart).toBe(-93); // excess goes to the free end
    const w2 = byId(none, 'w2').requirement;
    expect([w2.start!.role, w2.end!.role]).toEqual(['free', 'through']);
    // excess at the free start: the run starts before wall.from by the overhang
    const s2 = sel(byId(none, 'w2'));
    expect(s2.offsetStart).toBe(-(s2.totalLength - 1093));
    expect(planCorners(none).map((c) => c.key)).toEqual(['w2:w3', 'w3:w0']);

    const flipped = buildPlan({ ...rect, sides: ['left', 'right', 'left', 'left'] }, STD, DEFAULT_CONFIG);
    const f1 = byId(flipped, 'w1').requirement;
    expect([f1.start!.role, f1.end!.role]).toEqual(['free', 'free']);
    expect(byId(flipped, 'w0').requirement.end!.role).toBe('free');
  });

  it('collinear joint: both runs abut end to end without extension', () => {
    const line: Outline = { closed: false, points: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 1000, y: 0 }] };
    const plan = buildPlan(line, STD, DEFAULT_CONFIG);
    const [a, b] = plan.walls.map((w) => w.requirement);
    expect([a.end!.corner, a.end!.role, a.end!.extension, b.start!.role]).toEqual(['inline', 'abut', 0, 'abut']);
    expect(a).toMatchObject({ nominalLength: 500, minLength: 490, maxLength: 550 });
    expectNoOverlap(plan);
    expect(planCorners(plan)).toEqual([]);
  });

  it('near-right angles (±2°) are approximated with tan(θ/2); skew corners become mitre corners', () => {
    // turn ≈ 89.03° (α ≈ 90.97°, class 'right'): outer through (d+b)·tan(44.51°) ≈ 91.4 → 91, abut d·tan ≈ 19.7 → 20
    const r: Outline = { closed: false, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1017, y: -1000 }] };
    const pr = buildPlan(r, STD, DEFAULT_CONFIG);
    expect(planCorners(pr)[0]).toMatchObject({ kind: 'outer', exact: true, class: 'right', switchable: true, through: 'w0' });
    expect(byId(pr, 'w0').requirement.end!.extension).toBe(91);
    expect(byId(pr, 'w1').requirement.start!.extension).toBe(20);
    // 45° turn (α = 135°, formerly tan-approximated through/abut): now 'adjustable', both runs end, d·cot(67.5°) ≈ 8.28 → 8
    const o: Outline = { closed: false, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1700, y: -700 }] };
    const plan = buildPlan(o, STD, DEFAULT_CONFIG);
    const c = planCorners(plan)[0];
    expect(c).toMatchObject({ kind: 'outer', exact: false, class: 'adjustable', alpha: 135, switchable: false });
    expect(Math.round(c.angle)).toBe(45);
    expect([byId(plan, 'w0').requirement.end!.role, byId(plan, 'w0').requirement.end!.extension]).toEqual(['mitre', 8]);
    expect([byId(plan, 'w1').requirement.start!.role, byId(plan, 'w1').requirement.start!.extension]).toEqual(['mitre', 8]);
  });
});

describe('through-role override', () => {
  it('Outline.cornerThrough flips a corner; config works too, outline wins; invalid ids are ignored', () => {
    const o: Outline = { ...rect, cornerThrough: { 'w0:w1': 'w1' } };
    const plan = buildPlan(o, STD, DEFAULT_CONFIG);
    const w0 = byId(plan, 'w0').requirement;
    const w1 = byId(plan, 'w1').requirement;
    expect([w0.end!.role, w0.end!.extension, w1.start!.role, w1.start!.extension]).toEqual(['abut', D, 'through', DB]);
    expect(w0).toMatchObject({ nominalLength: 1113, minLength: 1103, maxLength: 1163 });
    expect(w1).toMatchObject({ nominalLength: 913, offsetStart: -93, hardMax: false });
    expect(planCorners(plan)[0]).toMatchObject({ key: 'w0:w1', through: 'w1', abut: 'w0', defaultThrough: 'w0' });
    expectNoOverlap(plan);

    const viaConfig = buildPlan(rect, STD, { ...DEFAULT_CONFIG, cornerThrough: { 'w0:w1': 'w1' } });
    expect(planCorners(viaConfig)[0].through).toBe('w1');
    const both = buildPlan({ ...rect, cornerThrough: { 'w0:w1': 'w0' } }, STD, { ...DEFAULT_CONFIG, cornerThrough: { 'w0:w1': 'w1' } });
    expect(planCorners(both)[0].through).toBe('w0');
    const bad = buildPlan({ ...rect, cornerThrough: { 'w0:w1': 'w3', 'w9:w0': 'w0' } }, STD, DEFAULT_CONFIG);
    expect(planCorners(bad).map((c) => c.through)).toEqual(planCorners(buildPlan(rect, STD, DEFAULT_CONFIG)).map((c) => c.through));
  });

  it('equal lengths: the wall with the smaller index runs through', () => {
    const sq = buildPlan(tpl('rectangle', { width: 600, depth: 600 }), STD, DEFAULT_CONFIG);
    expect(planCorners(sq).map((c) => c.through)).toEqual(['w0', 'w1', 'w2', 'w0']);
  });
});

describe('pickDefault', () => {
  const s = (fieldCount: number, overhang: number): RunSolution => ({ fields: new Array(fieldCount).fill(1), totalLength: 0, overhang, fieldCount });

  it('fewest fields among overhang <= 30, tie → smaller overhang; else smallest overhang', () => {
    expect(pickDefault([s(6, 0), s(5, 10), s(4, 28), s(3, 45)], DEFAULT_CONFIG)).toBe(2);
    expect(pickDefault([s(6, 0), s(4, 25), s(4, 12)], DEFAULT_CONFIG)).toBe(2);
    expect(pickDefault([s(3, 40), s(2, 60)], DEFAULT_CONFIG)).toBe(0);
    expect(pickDefault([s(5, -8), s(3, -19)], DEFAULT_CONFIG)).toBe(1); // gaps count by their size
    expect(pickDefault([s(6, 0), s(4, 28)], { ...DEFAULT_CONFIG, preferredOverhang: 20 })).toBe(0);
    expect(pickDefault([s(6, 0), s(4, 28)], { ...DEFAULT_CONFIG, selectionMode: 'minOverhang' })).toBe(0);
    expect(pickDefault([], DEFAULT_CONFIG)).toBe(0);
    // absent config fields use the defaults (30, 'fewFields')
    const bare: ScaffoldConfig = { systemId: 'standard', deckWidth: 73, wallGap: 20, maxOverhang: 50 };
    expect(pickDefault([s(6, 0), s(5, 10), s(4, 28)], bare)).toBe(2);
  });

  it('1000 cm wall: 4 × 257 by default, solution order unchanged; minOverhang keeps index 0', () => {
    const straight = tpl('straight', { length: 1000 });
    const wp = buildPlan(straight, STD, DEFAULT_CONFIG).walls[0];
    expect(wp.solutions[0].overhang).toBe(0);
    expect(wp.solutions[0].fieldCount).toBeGreaterThan(4);
    expect(sel(wp)).toMatchObject({ fields: [257, 257, 257, 257], overhang: 28 });
    expect(buildPlan(straight, STD, { ...DEFAULT_CONFIG, selectionMode: 'minOverhang' }).walls[0].selected).toBe(0);
  });

  it('stock mode: picks only what the stock allows and subtracts the selected solution', () => {
    const straight = tpl('straight', { length: 1000 });
    const inv = setStock(defaultInventory(), fieldPartId('standard', 257, 73), 3);
    const wp = buildPlanWithStock(straight, STD, DEFAULT_CONFIG, inv).walls[0];
    expect(sel(wp).fields.filter((f) => f === 257).length).toBeLessThanOrEqual(3);
    expect(sel(wp).fieldCount).toBe(4); // e.g. 307 + 307 + 207 + 207
    const scarce = setStock(defaultInventory(), fieldPartId('standard', 307, 73), 2);
    const plan = buildPlanWithStock(rect, STD, DEFAULT_CONFIG, scarce);
    expect(plan.walls.reduce((n, w) => n + sel(w).fields.filter((f) => f === 307).length, 0)).toBeLessThanOrEqual(2);
    expect(checkStock(plan, DEFAULT_CONFIG, scarce).ok).toBe(true);
  });
});

describe('end guardrails / end toeboards (Stirnseiten)', () => {
  const config = { ...DEFAULT_CONFIG, levelsOverride: 3 };
  const ends = (plan: Plan) => new Map(componentBom(plan, config, defaultInventory()).map((d) => [d.partId, d.count]));
  const guard = componentPartId('standard', 'endGuardrail', undefined, 73);
  const toe = componentPartId('standard', 'endToeboard', undefined, 73);

  it('only at free ends and outer-corner through ends', () => {
    const r = buildPlan(rect, STD, config);
    expect(r.walls.map(endGuardCount)).toEqual([2, 0, 2, 0]);
    expect(ends(r).get(guard)).toBe(12); // 4 ends · 3 levels
    expect(ends(r).get(toe)).toBe(12);
    const l = buildPlan(lshape, STD, config);
    // w0 abut/through, w1 abut/inner abut, w2 inner through/abut, w3 through/abut, w4 through/through, w5 abut/through
    expect(l.walls.map(endGuardCount)).toEqual([1, 0, 0, 1, 2, 1]);
    expect(ends(l).get(guard)).toBe(15);
    const s = buildPlan(tpl('straight', { length: 1000 }), STD, config);
    expect(ends(s).get(guard)).toBe(6);
    const none = buildPlan({ ...rect, sides: ['left', 'none', 'left', 'left'] }, STD, config);
    expect(none.walls.map(endGuardCount)).toEqual([2, 2, 0]);
    // simpleRule (no corner info): both ends of every run
    expect(ends(buildPlan(rect, STD, config, simpleRule)).get(guard)).toBe(24);
  });

  it('3D model draws end guardrails only at those ends', () => {
    const r = buildPlan(rect, STD, config);
    const m = buildModel3D(rect, r, config);
    expect(m.lines.filter((x) => x.kind === 'endGuardrail')).toHaveLength(4 * 3 * 2); // 4 ends · 3 levels · 2 rails
    expect(m.lines.some((x) => x.kind === 'endGuardrail' && (x.wallId === 'w1' || x.wallId === 'w3'))).toBe(false);
  });
});

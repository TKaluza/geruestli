import { describe, expect, it } from 'vitest';
import type { Outline, Plan } from '../domain/types';
import { DEFAULT_CONFIG, SYSTEMS, buildPlan, deriveWalls, packingList, solveRun, templates } from './index';

const LENGTHS = SYSTEMS[0].fieldLengths;
const tpl = (id: string) => templates.find((t) => t.id === id)!;
const defaults = (id: string) => Object.fromEntries(tpl(id).params.map((p) => [p.key, p.default]));

describe('solveRun', () => {
  const req = { wallId: 'w0', minLength: 1000, maxLength: 1050, offsetStart: 0 };
  const sols = solveRun(req, LENGTHS);

  it('finds the 4-field / 1028 cm solution for a 1000 cm wall', () => {
    const s = sols.find((x) => x.fieldCount === 4)!;
    expect(s.totalLength).toBe(1028);
    expect(s.overhang).toBe(28);
    // 307+307+207+207 is an equally good combination for the same (count, total);
    // the solver prefers fewer distinct lengths and returns 4 × 257.
    expect([307, 307, 207, 207].reduce((a, b) => a + b)).toBe(s.totalLength);
    expect(s.fields).toEqual([257, 257, 257, 257]);
    expect(Math.min(...sols.map((x) => x.fieldCount))).toBe(4);
  });

  it('returns Pareto-optimal solutions within range, sorted by overhang', () => {
    expect(sols.length).toBeGreaterThan(0);
    for (const s of sols) {
      expect(s.totalLength).toBeGreaterThanOrEqual(1000);
      expect(s.totalLength).toBeLessThanOrEqual(1050);
      expect(s.fields.reduce((a, b) => a + b, 0)).toBe(s.totalLength);
      expect(s.fieldCount).toBe(s.fields.length);
      expect([...s.fields].sort((a, b) => b - a)).toEqual(s.fields);
      for (const o of sols) {
        if (o === s) continue;
        const dominates = o.fieldCount <= s.fieldCount && o.overhang <= s.overhang &&
          (o.fieldCount < s.fieldCount || o.overhang < s.overhang);
        expect(dominates).toBe(false);
      }
    }
    expect(sols.map((s) => s.overhang)).toEqual([...sols.map((s) => s.overhang)].sort((a, b) => a - b));
  });

  it('falls back to the smallest total when nothing fits', () => {
    const r = solveRun({ wallId: 'w0', minLength: 50, maxLength: 60, offsetStart: 0 }, LENGTHS);
    expect(r).toEqual([{ fields: [73], totalLength: 73, overhang: 23, fieldCount: 1 }]);
  });
});

describe('deriveWalls', () => {
  it('rectangle: 4 walls, outward normals, outer joints', () => {
    const walls = deriveWalls(tpl('rectangle').build(defaults('rectangle')));
    expect(walls).toHaveLength(4);
    expect(walls.map((w) => w.length)).toEqual([1000, 800, 1000, 800]);
    expect(walls.map((w) => w.normal)).toEqual([
      { x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 },
    ]);
    for (const w of walls) expect([w.startJoint, w.endJoint]).toEqual(['outer', 'outer']);
  });

  it('L-shape: exactly one inner corner, touched by two wall ends', () => {
    const walls = deriveWalls(tpl('lshape').build(defaults('lshape')));
    expect(walls).toHaveLength(6);
    const innerEnds = walls.flatMap((w) => [
      ...(w.startJoint === 'inner' ? [w.from] : []),
      ...(w.endJoint === 'inner' ? [w.to] : []),
    ]);
    expect(innerEnds).toHaveLength(2);
    expect(innerEnds[0]).toEqual(innerEnds[1]);
  });

  it('gives outward normals for both windings', () => {
    const outline = tpl('ushape').build(defaults('ushape'));
    const reversed: Outline = { closed: true, points: [...outline.points].reverse() };
    for (const o of [outline, reversed]) {
      const walls = deriveWalls(o);
      expect(walls).toHaveLength(8);
      expect(walls.filter((w) => w.startJoint === 'inner')).toHaveLength(2);
      for (const w of walls) {
        // A point just outside the wall midpoint must lie outside the polygon.
        const mx = (w.from.x + w.to.x) / 2 + w.normal.x;
        const my = (w.from.y + w.to.y) / 2 + w.normal.y;
        expect(inside(o, mx, my)).toBe(false);
        const ix = (w.from.x + w.to.x) / 2 - w.normal.x;
        const iy = (w.from.y + w.to.y) / 2 - w.normal.y;
        expect(inside(o, ix, iy)).toBe(true);
      }
    }
  });

  it('open line: scaffold below a left→right wall, free ends', () => {
    const [w] = deriveWalls(tpl('straight').build({}));
    expect(w.normal).toEqual({ x: 0, y: 1 });
    expect([w.startJoint, w.endJoint]).toEqual(['free', 'free']);
  });
});

describe('packingList', () => {
  it('sums selected solutions over all walls', () => {
    const plan: Plan = buildPlan(tpl('rectangle').build(defaults('rectangle')), SYSTEMS[0], DEFAULT_CONFIG);
    const list = packingList(plan, DEFAULT_CONFIG);
    const expected = new Map<number, number>();
    for (const wp of plan.walls) for (const f of wp.solutions[wp.selected].fields) expected.set(f, (expected.get(f) ?? 0) + 1);
    expect(list.map((i) => [i.fieldLength, i.count])).toEqual([...expected].sort((a, b) => b[0] - a[0]));
    expect(list.every((i) => i.deckWidth === 73)).toBe(true);
    const total = list.reduce((a, i) => a + i.fieldLength * i.count, 0);
    expect(total).toBe(plan.walls.reduce((a, wp) => a + wp.solutions[wp.selected].totalLength, 0));
  });
});

/** Ray-casting point-in-polygon. */
function inside(o: Outline, x: number, y: number): boolean {
  let c = false;
  const p = o.points;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if ((p[i].y > y) !== (p[j].y > y) && x < ((p[j].x - p[i].x) * (y - p[i].y)) / (p[j].y - p[i].y) + p[i].x) c = !c;
  }
  return c;
}

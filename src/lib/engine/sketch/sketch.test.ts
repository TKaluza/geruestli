import { describe, expect, it } from 'vitest';
import type { Sketch, SketchSolution, SketchWall } from '../../domain/sketch';
import { DEFAULT_CONFIG, SYSTEMS, buildPlan, deriveWalls, templates } from '../index';
import {
  appendWall, closeChain, emptySketch, openingCheck, removeLastWall, sketchFromOutline, sketchToOutline, solveSketch,
} from './index';

const dist = (s: SketchSolution, a: string, b: string) => Math.hypot(s.points[b].x - s.points[a].x, s.points[b].y - s.points[a].y);
const addDistance = (sk: Sketch, a: string, b: string, value: number): Sketch => ({
  ...sk, measurements: [...sk.measurements, { id: `m${sk.measurements.length + 100}`, type: 'distance', a, b, value }],
});
const rectangle = () => closeChain(appendWall(appendWall(appendWall(emptySketch(), 1000, 0, 'assumed'), 800, 90, 'assumed'), 1000, 90, 'assumed'));

describe('editing helpers', () => {
  it('builds a chain with stable ids, turtle geometry and sides', () => {
    const sk = rectangle();
    expect(sk.points.map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(sk.walls.map((w) => [w.id, w.a, w.b])).toEqual([['w1', 'p1', 'p2'], ['w2', 'p2', 'p3'], ['w3', 'p3', 'p4'], ['w4', 'p4', 'p1']]);
    expect(sk.points[2].x).toBeCloseTo(1000);
    expect(sk.points[2].y).toBeCloseTo(800);
    // 3 distances, 2 angles from appendWall, 2 assumed right angles from closeChain
    expect(sk.measurements.filter((m) => m.type === 'distance')).toHaveLength(3);
    expect(sk.measurements.filter((m) => m.type === 'angle' && m.assumed)).toHaveLength(4);
    // clockwise on screen: outside = left of travel
    expect(sk.walls.every((w) => w.scaffoldSide === 'left')).toBe(true);
    expect(appendWall(emptySketch(), 500, 0, 'free').walls[0].scaffoldSide).toBe('right');
  });

  it('removeLastWall reopens a closed chain, then removes walls, points and measurements', () => {
    const closed = rectangle();
    const open = removeLastWall(closed);
    expect(open.walls).toHaveLength(3);
    expect(open.points).toHaveLength(4);
    expect(open.measurements).toHaveLength(5);
    const two = removeLastWall(open);
    expect(two.points.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(two.measurements).toHaveLength(3);
    expect(removeLastWall(removeLastWall(two))).toEqual(emptySketch());
    expect(closed.walls).toHaveLength(4); // input untouched
    expect(appendWall(two, 100, 90, 'free').points.at(-1)!.id).toBe('p4');
  });
});

describe('solveSketch', () => {
  it('rectangle with assumed right angles is determined', () => {
    const s = solveSketch(rectangle());
    expect(s.converged).toBe(true);
    expect(s.dof).toBe(0);
    expect(s.freePointIds).toEqual([]);
    // walls 1000, 800, 1000 → the closing wall p4→p1 is the second short side
    expect(dist(s, 'p4', 'p1')).toBeCloseTo(800, 3);
    expect(dist(s, 'p1', 'p3')).toBeCloseTo(Math.hypot(1000, 800), 3);
    for (const r of Object.values(s.residuals)) expect(Math.abs(r)).toBeLessThan(1e-6);
  });

  it('diagonal: consistent → tiny residuals, wrong → visible residuals', () => {
    const good = solveSketch(addDistance(rectangle(), 'p1', 'p3', 1281));
    expect(good.converged).toBe(true);
    expect(good.maxDeviation).toBeLessThan(0.5);

    const bad = solveSketch(addDistance(rectangle(), 'p1', 'p3', 1300));
    expect(bad.converged).toBe(true);
    expect(bad.dof).toBe(0);
    expect(bad.redundancy).toBeGreaterThan(0);
    expect(bad.maxDeviation).toBeGreaterThan(5);
    expect(Math.abs(bad.residuals.m107)).toBeGreaterThan(1);
    // stiff assumed right angles: the error goes into the lengths/diagonal, not the angles
    for (const m of rectangle().measurements) if (m.type === 'angle') expect(Math.abs(bad.residuals[m.id])).toBeLessThan(0.5);
  });

  it('free angle → dof 1; the diagonal then fixes it (3-4-5)', () => {
    const sk = appendWall(appendWall(emptySketch(), 300, 0, 'free'), 400, 80, 'free');
    const s = solveSketch(sk);
    expect(s.dof).toBe(1);
    expect(s.freePointIds).toEqual(['p3']);
    // stays near the initial guess
    expect(s.points.p3.x).toBeCloseTo(sk.points[2].x, 3);
    expect(s.points.p3.y).toBeCloseTo(sk.points[2].y, 3);

    const t = solveSketch(addDistance(sk, 'p1', 'p3', 500));
    expect(t.dof).toBe(0);
    expect(t.redundancy).toBe(0);
    expect(t.freePointIds).toEqual([]);
    expect(t.points.p3.x).toBeCloseTo(300, 4);
    expect(t.points.p3.y).toBeCloseTo(400, 4);
  });

  it('general quadrilateral from 4 lengths + 1 diagonal', () => {
    const truth = { p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 }, p3: { x: 700, y: 500 }, p4: { x: 100, y: 400 } };
    const d = (a: keyof typeof truth, b: keyof typeof truth) => Math.hypot(truth[b].x - truth[a].x, truth[b].y - truth[a].y);
    const wall = (id: string, a: string, b: string): SketchWall => ({ id, a, b, scaffoldSide: 'left', openings: [] });
    const sk: Sketch = {
      points: [{ id: 'p1', x: 0, y: 0 }, { id: 'p2', x: 580, y: 0 }, { id: 'p3', x: 650, y: 540 }, { id: 'p4', x: 60, y: 430 }],
      walls: [wall('w1', 'p1', 'p2'), wall('w2', 'p2', 'p3'), wall('w3', 'p3', 'p4'), wall('w4', 'p4', 'p1')],
      measurements: [
        { id: 'm1', type: 'distance', a: 'p1', b: 'p2', value: d('p1', 'p2') },
        { id: 'm2', type: 'distance', a: 'p2', b: 'p3', value: d('p2', 'p3') },
        { id: 'm3', type: 'distance', a: 'p3', b: 'p4', value: d('p3', 'p4') },
        { id: 'm4', type: 'distance', a: 'p4', b: 'p1', value: d('p4', 'p1') },
        { id: 'm5', type: 'distance', a: 'p1', b: 'p3', value: d('p1', 'p3') },
        // degenerate / dangling measurements are ignored
        { id: 'm6', type: 'distance', a: 'p1', b: 'p1', value: 10 },
        { id: 'm7', type: 'angle', wallA: 'w1', wallB: 'nope', value: 90 },
      ],
    };
    const s = solveSketch(sk);
    expect(s.converged).toBe(true);
    expect(s.dof).toBe(0);
    expect(s.redundancy).toBe(0);
    expect(Object.keys(s.residuals).sort()).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
    for (const [id, p] of Object.entries(truth)) {
      expect(s.points[id].x).toBeCloseTo(p.x, 4);
      expect(s.points[id].y).toBeCloseTo(p.y, 4);
    }
  });

  it('pointLine measurement determines a point', () => {
    let sk = appendWall(appendWall(emptySketch(), 1000, 0, 'free'), 500, 60, 'free');
    expect(solveSketch(sk).dof).toBe(1);
    sk = { ...sk, measurements: [...sk.measurements, { id: 'm9', type: 'pointLine', point: 'p3', wall: 'w1', value: 300 }] };
    const s = solveSketch(sk);
    expect(s.dof).toBe(0);
    expect(s.points.p3.x).toBeCloseTo(1400, 4);
    expect(s.points.p3.y).toBeCloseTo(300, 4);
    expect(s.residuals.m9).toBeCloseTo(0, 6);
  });

  it('does not crash on tiny sketches', () => {
    expect(solveSketch(emptySketch())).toMatchObject({ dof: 0, redundancy: 0, converged: true, maxDeviation: 0 });
    const one = solveSketch({ points: [{ id: 'p1', x: 5, y: 6 }], walls: [], measurements: [] });
    expect(one.points.p1).toEqual({ x: 5, y: 6 });
    expect(one.dof).toBe(0);
  });
});

describe('outline round trip', () => {
  const rect = templates.find((t) => t.id === 'rectangle')!.build({});

  it('sketchFromOutline → solve → sketchToOutline keeps the walls; buildPlan works', () => {
    const sk = sketchFromOutline(rect);
    const s = solveSketch(sk);
    expect(s.dof).toBe(0);
    const out = sketchToOutline(sk, s)!;
    expect(out.closed).toBe(true);
    expect(out.sides).toEqual(['left', 'left', 'left', 'left']);
    expect(deriveWalls(out).map((w) => w.length)).toEqual(deriveWalls(rect).map((w) => w.length));
    // explicit outside sides give the same normals and joints as the automatic ones
    expect(deriveWalls(out)).toEqual(deriveWalls(rect).map((w) => ({ ...w, openings: [] })));
    expect(buildPlan(out, SYSTEMS[0], DEFAULT_CONFIG).walls).toHaveLength(4);

    const noScaffold = { ...out, sides: out.sides!.map((x, i) => (i === 1 ? 'none' as const : x)) };
    const plan = buildPlan(noScaffold, SYSTEMS[0], DEFAULT_CONFIG);
    expect(plan.walls.map((w) => w.wall.id)).toEqual(['w0', 'w2', 'w3']);
    expect(plan.walls[0].wall.endJoint).toBe('free');
    expect(plan.walls[1].wall.startJoint).toBe('free');
  });

  it('explicit sides: inner/outer joints and normals', () => {
    // open L, drawn left→right then down; scaffold on the right (below / inside the turn)
    const walls = deriveWalls({ closed: false, points: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 400 }], sides: ['right', 'right'] });
    expect(walls[0].normal).toEqual({ x: 0, y: 1 });
    expect(walls[0].endJoint).toBe('inner');
    const flipped = deriveWalls({ closed: false, points: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 400 }], sides: ['left', 'left'] });
    expect(flipped[0].normal).toEqual({ x: 0, y: -1 });
    expect(flipped[0].startJoint).toBe('free');
    expect(flipped[0].endJoint).toBe('outer');
  });

  it('openings survive the round trip', () => {
    const withOpenings = { ...rect, openings: [[{ id: 'o1', kind: 'window' as const, offset: 100, width: 120 }], [], [], []] };
    const sk = sketchFromOutline(withOpenings);
    expect(sk.walls[0].openings).toEqual([{ id: 'o1', kind: 'window', gapBefore: 100, width: 120 }]);
    const out = sketchToOutline(sk, solveSketch(sk))!;
    expect(out.openings![0]).toEqual([{ id: 'o1', kind: 'window', offset: 100, width: 120 }]);
    expect(deriveWalls(out)[0].openings).toEqual([{ id: 'o1', kind: 'window', offset: 100, width: 120 }]);
  });

  it('sketchToOutline rejects non-chains', () => {
    const sk = appendWall(appendWall(emptySketch(), 300, 0, 'free'), 400, 90, 'free');
    expect(sketchToOutline(emptySketch(), solveSketch(emptySketch()))).toBeNull();
    const branched: Sketch = { ...sk, walls: [...sk.walls, { id: 'w9', a: 'p2', b: 'p1', scaffoldSide: 'right', openings: [] }] };
    expect(sketchToOutline(branched, solveSketch(branched))).toBeNull();
    const open = sketchToOutline(sk, solveSketch(sk))!;
    expect(open).toMatchObject({ closed: false, points: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 400 }] });
  });
});

describe('openingCheck', () => {
  const wall: SketchWall = {
    id: 'w1', a: 'p1', b: 'p2', scaffoldSide: 'right',
    openings: [{ id: 'o1', kind: 'window', gapBefore: 100, width: 120 }, { id: 'o2', kind: 'door', gapBefore: 200, width: 90 }],
  };
  it('chains the positions', () => {
    const c = openingCheck(wall, 1000);
    expect(c.positions.map((p) => p.offset)).toEqual([100, 420]);
    expect(c.deviation).toBeNull();
    expect(c.overflow).toBe(false);
  });
  it('reports the deviation against closingGap and overflow', () => {
    expect(openingCheck({ ...wall, closingGap: 480 }, 1000).deviation).toBe(10);
    expect(openingCheck({ ...wall, closingGap: 490 }, 1000).deviation).toBe(0);
    expect(openingCheck(wall, 500).overflow).toBe(true);
  });
});

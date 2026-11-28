import { describe, expect, it } from 'vitest';
import type { Outline } from '../domain/types';
import {
  DEFAULT_CONFIG, SYSTEMS, buildModel3D, buildPlan, deckHeight, deriveWalls, levelsFor, sketchFromOutline, sketchToOutline,
  solveSketch, templates, wallLevels,
} from './index';

const STD = SYSTEMS[0];
const rect = templates.find((t) => t.id === 'rectangle')!.build({ width: 1000, depth: 800 });

describe('height / levels', () => {
  it('levelsFor follows 20 + n·200 + 100 >= h + 80', () => {
    expect(levelsFor(600)).toBe(3); // 720 >= 680, 2 levels: 520 < 680
    expect(levelsFor(440)).toBe(2); // exactly 520 >= 520
    expect(levelsFor(441)).toBe(3);
    expect(levelsFor(240)).toBe(1);
    expect(levelsFor(241)).toBe(2);
    expect(levelsFor(250)).toBe(2);
    expect(levelsFor(0)).toBe(1);
    for (const bad of [NaN, -5, Infinity, -Infinity]) expect(levelsFor(bad)).toBe(1);
    expect(levelsFor(1e7)).toBe(50);
    expect(deckHeight(1)).toBe(220);
    expect(deckHeight(3)).toBe(620);
  });

  it('wallLevels: override wins, else wall height, else config height, else 600', () => {
    const w = deriveWalls(rect)[0];
    expect(wallLevels(w, { ...DEFAULT_CONFIG, height: undefined })).toBe(3);
    expect(wallLevels({ ...w, height: 900 }, DEFAULT_CONFIG)).toBe(5);
    expect(wallLevels({ ...w, height: 900 }, { ...DEFAULT_CONFIG, levelsOverride: 2 })).toBe(2);
    expect(wallLevels(w, { ...DEFAULT_CONFIG, levelsOverride: null, height: 200 })).toBe(1);
  });

  it('sketch wall height → outline.heights → wall.height → WallPlan.levels', () => {
    const sk = sketchFromOutline({ ...rect, heights: [900, null, null, null] });
    expect(sk.walls[0].height).toBe(900);
    expect(sk.walls[1].height).toBeUndefined();
    const out = sketchToOutline(sk, solveSketch(sk))!;
    expect(out.heights).toEqual([900, null, null, null]);
    const walls = deriveWalls(out);
    expect(walls[0].height).toBe(900);
    expect('height' in walls[1]).toBe(false);
    const plan = buildPlan(out, STD, DEFAULT_CONFIG);
    expect(plan.walls.map((w) => w.levels)).toEqual([5, 3, 3, 3]);
    expect(plan.walls.map((w) => w.height)).toEqual([900, 600, 600, 600]);
    expect(buildPlan(out, STD, { ...DEFAULT_CONFIG, levelsOverride: 2 }).walls.map((w) => w.levels)).toEqual([2, 2, 2, 2]);
  });
});

describe('buildModel3D', () => {
  const finite = (m: ReturnType<typeof buildModel3D>) =>
    [...m.quads.flatMap((q) => q.points), ...m.lines.flatMap((l) => [l.a, l.b]), m.min, m.max]
      .every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
  const SCAFFOLD_QUADS = new Set(['deck', 'toeboard']);

  it('rectangle: one deck quad per field and level, finite, bounding box covers building and top rail', () => {
    const plan = buildPlan(rect, STD, DEFAULT_CONFIG);
    const m = buildModel3D(rect, plan, DEFAULT_CONFIG);
    const fields = plan.walls.reduce((s, wp) => s + wp.solutions[wp.selected].fields.length * wp.levels!, 0);
    expect(m.quads.filter((q) => q.kind === 'deck')).toHaveLength(fields);
    expect(m.quads.filter((q) => q.kind === 'buildingWall')).toHaveLength(4);
    expect(m.quads.filter((q) => q.kind === 'buildingRoof')).toHaveLength(1);
    expect(finite(m)).toBe(true);
    expect(m.min.z).toBe(0);
    expect(m.max.z).toBeGreaterThanOrEqual(600);
    expect(m.max.z).toBeGreaterThanOrEqual(deckHeight(3) + 100);
    // top wall (y = 0, scaffold above it on screen): decks lie between wallGap and wallGap + deckWidth outside
    for (const q of m.quads.filter((x) => x.kind === 'deck' && x.wallId === 'w0')) {
      for (const p of q.points) {
        expect(p.y).toBeGreaterThanOrEqual(-(20 + 73) - 1e-9);
        expect(p.y).toBeLessThanOrEqual(-20 + 1e-9);
      }
    }
    expect(new Set(m.quads.filter((q) => q.kind === 'deck').map((q) => q.level))).toEqual(new Set([1, 2, 3]));
  });

  it("a 'none' wall gets building geometry but no scaffold", () => {
    const outline: Outline = { ...rect, sides: ['left', 'none', 'left', 'left'] };
    const m = buildModel3D(outline, buildPlan(outline, STD, DEFAULT_CONFIG), DEFAULT_CONFIG);
    expect(m.quads.some((q) => q.kind === 'buildingWall' && q.wallId === 'w1')).toBe(true);
    expect(m.quads.some((q) => SCAFFOLD_QUADS.has(q.kind) && q.wallId === 'w1')).toBe(false);
    expect(m.lines.some((l) => l.kind !== 'opening' && l.wallId === 'w1')).toBe(false);
  });

  it('slanted walls, L-shape roof, open outline slab and openings stay finite', () => {
    const tri: Outline = { closed: true, points: [{ x: 0, y: 0 }, { x: 1000, y: 300 }, { x: 200, y: 900 }] };
    const mt = buildModel3D(tri, buildPlan(tri, STD, DEFAULT_CONFIG), DEFAULT_CONFIG);
    expect(finite(mt)).toBe(true);
    expect(mt.quads.filter((q) => q.kind === 'buildingRoof')).toHaveLength(1); // one triangle

    const l = templates.find((t) => t.id === 'lshape')!.build({});
    const ml = buildModel3D(l, buildPlan(l, STD, DEFAULT_CONFIG), DEFAULT_CONFIG);
    expect(ml.quads.filter((q) => q.kind === 'buildingRoof')).toHaveLength(l.points.length - 2);

    const open: Outline = {
      ...templates.find((t) => t.id === 'straight')!.build({ length: 1000 }),
      openings: [[{ id: 'o1', kind: 'window', offset: 100, width: 120 }, { id: 'o2', kind: 'door', offset: 500, width: 90 }]],
    };
    const mo = buildModel3D(open, buildPlan(open, STD, DEFAULT_CONFIG), DEFAULT_CONFIG);
    expect(finite(mo)).toBe(true);
    expect(mo.quads.filter((q) => q.kind === 'buildingWall')).toHaveLength(4);
    expect(mo.lines.filter((x) => x.kind === 'opening')).toHaveLength(8);
    // slab lies on the building side (y < 0 is not the scaffold side for an open left→right wall)
    expect(mo.quads.filter((q) => q.kind === 'buildingRoof')[0].points.every((p) => p.y <= 0)).toBe(true);
    expect(buildModel3D({ points: [], closed: true }, { walls: [] }, DEFAULT_CONFIG)).toEqual({
      quads: [], lines: [], min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 },
    });
  });
});

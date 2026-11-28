import { describe, expect, it } from 'vitest';
import type { Model3D, Quad3, Vec3 } from '../domain/model3d';
import type { Plan, WallPlan } from '../domain/types';
import {
  buildItems,
  buildScene,
  darken,
  depthSort,
  mergePaths,
  nearness,
  normRotation,
  pairOrder,
  project,
  rotatePoint,
  screenOverlap,
  splitLine,
} from './isoGeometry';
import { computeLevelInfo, levelInfoText, levelsNote, levelsText } from './levels';
import { parseState, type AppState } from './storage';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const bbox = (quads: Quad3[]): Pick<Model3D, 'min' | 'max'> => {
  const pts = quads.flatMap((q) => q.points);
  return {
    min: v(Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.min(...pts.map((p) => p.z))),
    max: v(Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.z))),
  };
};

describe('projection', () => {
  it('maps plan x to screen right-down, plan y to screen left-down and z up (not mirrored)', () => {
    expect(project(v(0, 0, 0))).toEqual({ x: 0, y: 0 });
    const px = project(v(100, 0, 0));
    expect(px.x).toBeCloseTo(86.6, 1);
    expect(px.y).toBeCloseTo(50);
    const py = project(v(0, 100, 0));
    expect(py.x).toBeCloseTo(-86.6, 1);
    expect(py.y).toBeCloseTo(50);
    expect(project(v(0, 0, 100)).y).toBe(-100);
  });

  it('keeps the clockwise orientation of a plan rectangle', () => {
    const pts = [v(0, 0, 0), v(1000, 0, 0), v(1000, 800, 0), v(0, 800, 0)].map(project);
    // Shoelace in SVG coordinates (y down): positive = clockwise on screen.
    let a = 0;
    for (let i = 0; i < 4; i++) {
      const p = pts[i], q = pts[(i + 1) % 4];
      a += p.x * q.y - q.x * p.y;
    }
    expect(a).toBeGreaterThan(0);
  });

  it('rotates clockwise in 90° steps around a centre', () => {
    const r1 = rotatePoint(v(10, 0, 5), 1);
    expect([r1.x + 0, r1.y, r1.z]).toEqual([0, 10, 5]); // right → down = clockwise on screen
    const r2 = rotatePoint(v(10, 0, 0), 2);
    expect([r2.x, r2.y + 0]).toEqual([-10, 0]);
    expect(rotatePoint(v(12, 2, 0), 4 as never, { x: 2, y: 2 })).toEqual({ x: 12, y: 2, z: 0 });
    expect(normRotation(-1)).toBe(3);
    expect(normRotation(5)).toBe(1);
  });

  it('nearness grows towards the camera (+x, +y, +z)', () => {
    expect(nearness(v(10, 10, 10))).toBeGreaterThan(nearness(v(0, 0, 0)));
  });
});

describe('depth sorting', () => {
  // A long front wall (facing +y, i.e. towards the camera) and a small deck in front of it at its far end.
  const wall: Quad3 = { kind: 'buildingWall', points: [v(0, 800, 0), v(3000, 800, 0), v(3000, 800, 600), v(0, 800, 600)] };
  const deck: Quad3 = { kind: 'deck', fieldLength: 307, level: 1, points: [v(0, 820, 220), v(307, 820, 220), v(307, 893, 220), v(0, 893, 220)] };
  const roof: Quad3 = { kind: 'buildingRoof', points: [v(0, 0, 600), v(3000, 0, 600), v(3000, 800, 600), v(0, 800, 600)] };

  it('draws scaffold in front of a long wall after it, even when the centroid says otherwise', () => {
    const model: Model3D = { quads: [deck, wall], lines: [], ...bbox([deck, wall]) };
    const items = buildItems(model, 0);
    const [d, w] = items;
    expect(d.near).toBeLessThan(w.near); // centroid order alone would draw the deck first
    expect(pairOrder(w, d)).toBe(-1);
    const order = depthSort(items).map((i) => i.kind);
    expect(order).toEqual(['buildingWall', 'deck']);
  });

  it('draws scaffold behind a back wall before it', () => {
    const back: Quad3 = { kind: 'buildingWall', points: [v(0, 0, 0), v(3000, 0, 0), v(3000, 0, 600), v(0, 0, 600)] };
    const backDeck: Quad3 = { kind: 'deck', points: [v(2500, -93, 420), v(2807, -93, 420), v(2807, -20, 420), v(2500, -20, 420)], fieldLength: 307 };
    const model: Model3D = { quads: [back, backDeck, roof], lines: [], ...bbox([back, backDeck, roof]) };
    const order = depthSort(buildItems(model, 0)).map((i) => i.kind);
    expect(order.indexOf('deck')).toBeLessThan(order.indexOf('buildingRoof'));
  });

  it('splits frame lines at deck heights and draws openings on top of their wall', () => {
    expect(splitLine(v(0, 0, 0), v(0, 0, 720), [220, 420, 620, 900])).toHaveLength(4);
    const opening = { kind: 'opening' as const, a: v(100, 800, 90), b: v(220, 800, 90) };
    const model: Model3D = { quads: [wall], lines: [opening], ...bbox([wall]) };
    const order = depthSort(buildItems(model, 0)).map((i) => i.kind);
    expect(order).toEqual(['buildingWall', 'opening']);
  });

  it('detects screen overlap and ignores touching shapes', () => {
    const a = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    expect(screenOverlap(a, [{ x: 5, y: 5 }, { x: 20, y: 5 }])).toBe(true);
    expect(screenOverlap(a, [{ x: 10, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 10, y: 10 }])).toBe(false);
  });

  it('fits the viewBox and merges consecutive items of one style', () => {
    const model: Model3D = { quads: [wall, deck], lines: [], ...bbox([wall, deck]) };
    for (const r of [0, 1, 2, 3] as const) {
      const scene = buildScene(model, r);
      expect(scene.width).toBeGreaterThan(0);
      expect(mergePaths(scene.items).length).toBeLessThanOrEqual(2);
    }
    expect(darken('#ffffff', 0.5)).toBe('#808080');
  });
});

describe('level info', () => {
  const fns = { levelsFor: (h: number) => Math.max(1, Math.ceil((h + 80 - 120) / 200)), deckHeight: (l: number) => 20 + 200 * l, railHeight: 100, railAboveEdge: 80 };
  it('formats the info line', () => {
    expect(levelInfoText(3, 620, 720)).toBe('3 Lagen · oberster Belag auf 620 cm · Geländer 720 cm');
    expect(levelsText(1)).toBe('1 Lage');
  });
  it('uses the override and warns when the rail is too low', () => {
    const auto = computeLevelInfo(600, null, fns);
    expect(auto.levels).toBe(3);
    expect(auto.tooLow).toBe(false);
    const fixed = computeLevelInfo(600, 2, fns);
    expect(fixed.text).toBe('2 Lagen · oberster Belag auf 420 cm · Geländer 520 cm');
    expect(fixed.tooLow).toBe(true);
  });
  it('notes levels per wall for the packing list', () => {
    const wp = (levels?: number) => ({ levels } as unknown as WallPlan);
    expect(levelsNote({ walls: [wp(3), wp(3)] } as Plan)).toBe('Felder pro Lage; 3 Lagen');
    expect(levelsNote({ walls: [wp(2), wp(4)] } as Plan)).toBe('Felder pro Lage; 2–4 Lagen je nach Wand');
    expect(levelsNote({ walls: [wp()] } as Plan)).toBe('Felder pro Lage; 1 Lage');
  });
});

describe('storage of height, view and stock mode', () => {
  const defaults: AppState = {
    mode: 'template', templateId: 't', valuesByTemplate: { t: {} },
    config: { systemId: 's', deckWidth: 70, wallGap: 20, maxOverhang: 50, height: 600, levelsOverride: null },
    sketch: { points: [], walls: [], measurements: [] },
    selections: { template: {}, designer: {} },
    inventory: { systems: [{ id: 's', name: 'S', fieldLengths: [100], deckWidths: [70] }], parts: [], stock: [] },
    lager: false,
    view: { kind: 'top', rotation: 0 },
    corners: { template: {}, designer: {} },
  };
  it('gives defaults for old data and restores new fields', () => {
    const old = parseState({ version: 2, state: { config: { wallGap: 10 } } }, defaults);
    expect(old.config.height).toBe(600);
    expect(old.config.levelsOverride).toBeNull();
    expect(old.view).toEqual({ kind: 'top', rotation: 0 });
    const s = parseState({
      version: 3,
      state: {
        config: { height: 1100, levelsOverride: 2 },
        view: { kind: 'iso', rotation: 7 },
        inventory: {
          mode: 'components',
          systems: [{ id: 's', name: 'S', fieldLengths: [100], deckWidths: [70] }],
          parts: [{ id: 's:frame:x70', systemId: 's', kind: 'frame', name: 'Rahmen', width: 70, articleNo: '4001' }],
          stock: [{ partId: 's:frame:x70', count: 5 }],
        },
        sketch: { points: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 1, y: 0 }], walls: [{ id: 'w', a: 'a', b: 'b', scaffoldSide: 'right', openings: [], height: 900 }], measurements: [] },
      },
    }, defaults);
    expect(s.config.height).toBe(1100);
    expect(s.config.levelsOverride).toBe(2);
    expect(s.view).toEqual({ kind: 'iso', rotation: 3 });
    expect(s.inventory.mode).toBe('components');
    expect(s.inventory.parts[0].articleNo).toBe('4001');
    expect(s.sketch.walls[0].height).toBe(900);
  });
});

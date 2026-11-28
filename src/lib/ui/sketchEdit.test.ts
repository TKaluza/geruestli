import { describe, expect, it } from 'vitest';
import type { Sketch } from '../domain/sketch';
import * as E from './sketchEdit';
import { parseState, type AppState } from './storage';

function rect(): Sketch {
  return {
    points: [
      { id: 'p1', x: 0, y: 0 },
      { id: 'p2', x: 1000, y: 0 },
      { id: 'p3', x: 1000, y: 800 },
      { id: 'p4', x: 0, y: 800 },
    ],
    walls: [
      { id: 'w1', a: 'p1', b: 'p2', scaffoldSide: 'left', openings: [] },
      { id: 'w2', a: 'p2', b: 'p3', scaffoldSide: 'left', openings: [] },
      { id: 'w3', a: 'p3', b: 'p4', scaffoldSide: 'left', openings: [] },
      { id: 'w4', a: 'p4', b: 'p1', scaffoldSide: 'none', openings: [] },
    ],
    measurements: [
      { id: 'm1', type: 'distance', a: 'p1', b: 'p2', value: 1000 },
      { id: 'm2', type: 'angle', wallA: 'w1', wallB: 'w2', value: 90, assumed: true },
    ],
  };
}

describe('sketchEdit', () => {
  it('toggles selection with allowed combinations', () => {
    let s: E.SelItem[] = [];
    s = E.toggleSelection(s, { kind: 'point', id: 'p1' });
    s = E.toggleSelection(s, { kind: 'point', id: 'p3' });
    expect(s).toHaveLength(2);
    s = E.toggleSelection(s, { kind: 'wall', id: 'w1' });
    expect(s).toEqual([{ kind: 'wall', id: 'w1' }]);
    s = E.toggleSelection(s, { kind: 'wall', id: 'w2' });
    expect(s).toEqual([{ kind: 'wall', id: 'w2' }]);
    s = E.toggleSelection(s, { kind: 'wall', id: 'w2' });
    expect(s).toEqual([]);
  });

  it('adds and updates a diagonal, keeping input untouched', () => {
    const sk = rect();
    const a = E.setDistance(sk, 'p1', 'p3', 1281);
    expect(sk.measurements).toHaveLength(2);
    expect(E.findDistance(a, 'p3', 'p1')?.value).toBe(1281);
    const b = E.setDistance(a, 'p3', 'p1', 1300);
    expect(b.measurements).toHaveLength(3);
    expect(E.findDistance(b, 'p1', 'p3')?.value).toBe(1300);
    expect(E.describeMeasurement(b, E.findDistance(b, 'p1', 'p3')!).kind).toBe('Diagonale');
  });

  it('editing an assumed value makes it measured; fixed toggles', () => {
    let sk = E.updateMeasurement(rect(), 'm2', { value: 88 });
    const m = sk.measurements.find((x) => x.id === 'm2')!;
    expect(m.value).toBe(88);
    expect(m.assumed).toBeUndefined();
    sk = E.updateMeasurement(sk, 'm2', { fixed: true });
    expect(sk.measurements.find((x) => x.id === 'm2')!.fixed).toBe(true);
    sk = E.removeMeasurement(sk, 'm2');
    expect(sk.measurements).toHaveLength(1);
  });

  it('sets corner angle modes', () => {
    const sk = rect();
    const free = E.setCornerAngle(sk, 'p2', 'free');
    expect(E.findAngle(free, 'w1', 'w2')).toBeUndefined();
    const ass = E.setCornerAngle(free, 'p2', 'assumed', undefined, -88);
    expect(E.findAngle(ass, 'w1', 'w2')).toMatchObject({ value: -90, assumed: true });
    const meas = E.setCornerAngle(ass, 'p2', 'measured', 95);
    expect(E.findAngle(meas, 'w1', 'w2')).toMatchObject({ value: 95 });
    expect(E.findAngle(meas, 'w1', 'w2')?.assumed).toBeUndefined();
    // chain end without two walls: unchanged
    const open = { ...sk, walls: sk.walls.slice(0, 2) };
    expect(E.setCornerAngle(open, 'p1', 'assumed')).toBe(open);
  });

  it('point-line, sides and openings', () => {
    let sk = E.setPointLine(rect(), 'p3', 'w1', 800);
    expect(E.findPointLine(sk, 'p3', 'w1')?.value).toBe(800);
    expect(E.setPointLine(sk, 'p1', 'w1', 5)).toBe(sk); // endpoint of the wall
    sk = E.flipAllSides(sk);
    expect(sk.walls.map((w) => w.scaffoldSide)).toEqual(['right', 'right', 'right', 'none']);
    sk = E.addOpening(sk, 'w1', 'window');
    sk = E.addOpening(sk, 'w1', 'door');
    const w = E.getWall(sk, 'w1')!;
    expect(w.openings.map((o) => o.kind)).toEqual(['window', 'door']);
    expect(new Set(w.openings.map((o) => o.id)).size).toBe(2);
    sk = E.updateOpening(sk, 'w1', w.openings[0].id, { width: 150 });
    sk = E.setClosingGap(sk, 'w1', 300);
    const w2 = E.getWall(sk, 'w1')!;
    expect(E.openingRest(w2, 1000)).toBe(1000 - 100 - 150 - 100 - 100);
    expect(w2.closingGap).toBe(300);
    expect(E.getWall(E.setClosingGap(sk, 'w1', null), 'w1')!.closingGap).toBeUndefined();
  });

  it('geometry helpers', () => {
    const sk = rect();
    const pos = E.positionsOf(sk);
    expect(E.turnBetween(sk, pos, 'w1', 'w2')).toBeCloseTo(90);
    expect(E.pointLineDist(sk, pos, 'p3', 'w1')).toBeCloseTo(800);
    expect(E.residualText(3.04, 'cm')).toBe('+3 cm');
    expect(E.residualText(-0.44, '°')).toBe('−0.4°');
    expect(E.isClosed(sk)).toBe(true);
  });
});

describe('storage', () => {
  const defaults: AppState = {
    mode: 'template',
    templateId: 'rectangle',
    valuesByTemplate: { rectangle: { width: 1000, depth: 800 } },
    config: { systemId: 's', deckWidth: 70, wallGap: 20, maxOverhang: 50 },
    sketch: { points: [], walls: [], measurements: [] },
    selections: { template: {}, designer: {} },
    inventory: { systems: [{ id: 's', name: 'S', fieldLengths: [100], deckWidths: [70] }], parts: [], stock: [] },
    lager: false,
    view: { kind: 'top', rotation: 0 },
    corners: { template: {}, designer: {} },
  };

  it('falls back on garbage', () => {
    expect(parseState('x', defaults)).toBe(defaults);
    expect(parseState({ version: 99, state: {} }, defaults)).toBe(defaults);
    const s = parseState({ version: 1, state: { mode: 'designer', config: { wallGap: 'a' }, sketch: 5 } }, defaults);
    expect(s.mode).toBe('designer');
    expect(s.config.wallGap).toBe(20);
    expect(s.sketch).toEqual(defaults.sketch);
  });

  it('round-trips a sketch and drops dangling references', () => {
    const sk = rect();
    const bad = { ...sk, measurements: [...sk.measurements, { id: 'x', type: 'distance', a: 'p1', b: 'zz', value: 3 }] };
    const s = parseState({ version: 1, state: { sketch: bad } }, defaults);
    expect(s.sketch).toEqual(sk);
  });
});

import { describe, expect, it } from 'vitest';
import type { CornerInfo, Outline, RunRequirement, RunSolution, WallPlan } from '../domain/types';
import { DEFAULT_CONFIG, SYSTEMS, buildPlan, planCorners, solutionOffset } from '../engine/index';
import {
  cornerLabel, cornerMarkers, flipCorner, isFlipped, parseCornerOverrides, pruneByWallCount, pruneCorners,
} from './corners';
import { endsText, overhangText, requirementText, shortfallText, wallIdLabel } from './format';
import { applySelections, defaultSelections, dropSelections } from './planUtil';
import { scaffoldFields } from './sketchGeometry';
import { VERSION, parseConfig, parseState, type AppState } from './storage';

const system = SYSTEMS[0];
const config = { ...DEFAULT_CONFIG };
const rect: Outline = { closed: true, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }, { x: 0, y: 800 }] };

describe('format', () => {
  it('shows negative overhang as gap', () => {
    expect(overhangText(0)).toBe('kein Überstand');
    expect(overhangText(28)).toBe('+28 cm Überstand');
    expect(overhangText(-6)).toBe('6 cm Fuge');
  });

  it('shortfall warning', () => {
    const s: RunSolution = { fields: [307], totalLength: 307, overhang: -20, fieldCount: 1 };
    expect(shortfallText(s)).toBeNull();
    expect(shortfallText({ ...s, shortfall: 12 })).toBe('12 cm zu kurz – kein passendes Feld');
  });

  it('requirement with and without nominal length', () => {
    const base: RunRequirement = { wallId: 'w0', minLength: 1000, maxLength: 1050, offsetStart: 0 };
    expect(requirementText(base)).toBe('Gerüstlänge 1000–1050 cm');
    expect(requirementText({ ...base, minLength: 1093, maxLength: 1143, nominalLength: 1093 })).toBe('Soll 1093 cm (1093–1143)');
    expect(requirementText({ ...base, minLength: 900, maxLength: 900, nominalLength: 900 })).toBe('Soll 900 cm');
  });

  it('end roles', () => {
    const plan = buildPlan(rect, system, config);
    const w0 = plan.walls[0].requirement;
    // w0 (1000) is longer than w1/w3 (800): runs through at both ends.
    expect(endsText(w0)).toBe('Anfang bei W4: läuft durch · Ende bei W2: läuft durch');
    expect(endsText(plan.walls[1].requirement)).toBe('Anfang bei W1: stösst an · Ende bei W3: stösst an');
    expect(endsText({ wallId: 'w0', minLength: 1, maxLength: 1, offsetStart: 0 })).toBeNull();
    expect(wallIdLabel('w3')).toBe('W4');
  });
});

describe('corner overrides', () => {
  const corner = (over: Partial<CornerInfo> = {}): CornerInfo => ({
    key: 'w0:w1', at: { x: 0, y: 0 }, kind: 'outer', angle: 90, exact: true, walls: ['w0', 'w1'],
    through: 'w0', abut: 'w1', defaultThrough: 'w0', ...over,
  });

  it('flip stores only deviations and drops orphans', () => {
    const c = corner();
    expect(isFlipped(c)).toBe(false);
    const a = flipCorner({ 'w7:w8': 'w7' }, c, ['w0:w1']);
    expect(a).toEqual({ 'w0:w1': 'w1' });
    // flipping back to the default removes the entry
    expect(flipCorner(a, corner({ through: 'w1', abut: 'w0' }))).toEqual({});
    expect(cornerLabel(c)).toBe('W1/W2');
  });

  it('prunes by keys and wall count', () => {
    const o = { 'w0:w1': 'w1', 'w2:w3': 'w2', 'w3:w0': 'w0' };
    expect(pruneCorners(o, ['w2:w3'])).toEqual({ 'w2:w3': 'w2' });
    expect(pruneByWallCount(o, 3)).toEqual({ 'w0:w1': 'w1' });
  });

  it('parses stored overrides tolerantly', () => {
    expect(parseCornerOverrides({ 'w0:w1': 'w1', 'w1:w2': 'w5', x: 'w0', 'w2:w3': 3 })).toEqual({ 'w0:w1': 'w1' });
    expect(parseCornerOverrides(null)).toEqual({});
    expect(parseCornerOverrides(['w0'])).toEqual({});
  });

  it('flipping via Outline.cornerThrough swaps the roles in the plan', () => {
    const corners = planCorners(buildPlan(rect, system, config));
    expect(corners).toHaveLength(4);
    const c = corners.find((k) => k.key === 'w0:w1')!;
    expect(c.through).toBe('w0');
    const next = flipCorner({}, c, corners.map((k) => k.key));
    const flipped = planCorners(buildPlan({ ...rect, cornerThrough: next }, system, config));
    const c2 = flipped.find((k) => k.key === 'w0:w1')!;
    expect(c2.through).toBe('w1');
    expect(isFlipped(c2)).toBe(true);
  });

  it('markers sit on the corner square of the two decks', () => {
    const plan = buildPlan(rect, system, config);
    const ms = cornerMarkers(plan, planCorners(plan), config);
    const m = ms.find((x) => x.key === 'w0:w1')!;
    const c = config.wallGap + config.deckWidth / 2;
    // Corner (1000, 0), scaffold outside: up (y < 0) for w0 and right (x > 1000) for w1.
    expect(m.pos.x).toBeCloseTo(1000 + c);
    expect(m.pos.y).toBeCloseTo(-c);
    expect(m.dir.x).toBeCloseTo(1); // w0 runs through (along +x)
    const far = cornerMarkers(plan, planCorners(plan), config, 500).find((x) => x.key === 'w0:w1')!;
    expect(Math.hypot(far.pos.x - 1000, far.pos.y)).toBeCloseTo(500);
  });
});

describe('top view runs', () => {
  it('start at solutionOffset and close at the corners', () => {
    const plan = buildPlan(rect, system, config);
    const { fields } = scaffoldFields(plan, config);
    const d = config.wallGap;
    const b = config.deckWidth;
    for (const wp of plan.walls) {
      const sol = wp.solutions[wp.selected];
      const off = solutionOffset(wp.requirement, sol);
      const first = fields.find((f) => f.key === `${wp.wall.id}-0`)!;
      const p0 = first.points.split(' ')[0].split(',').map(Number);
      const dir = { x: (wp.wall.to.x - wp.wall.from.x) / wp.wall.length, y: (wp.wall.to.y - wp.wall.from.y) / wp.wall.length };
      expect(p0[0]).toBeCloseTo(wp.wall.from.x + dir.x * off + wp.wall.normal.x * d, 0);
      expect(p0[1]).toBeCloseTo(wp.wall.from.y + dir.y * off + wp.wall.normal.y * d, 0);
    }
    // w0 runs through: starts at the outer deck edge of w3 (x = -(d + b)); w1 abuts at w0's inner deck edge (y = -d).
    const w0 = plan.walls[0];
    expect(solutionOffset(w0.requirement, w0.solutions[w0.selected])).toBeLessThanOrEqual(-(d + b));
    const w1 = plan.walls[1];
    const off1 = solutionOffset(w1.requirement, w1.solutions[w1.selected]);
    expect(off1).toBeGreaterThanOrEqual(-d);
    expect(off1).toBeLessThanOrEqual(-d + (config.cornerGapMax ?? 10));
  });
});

describe('selections', () => {
  const wp = (id: string, selected: number, n = 3): WallPlan => ({
    wall: { id, index: 0, from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, length: 1, normal: { x: 0, y: 1 }, startJoint: 'free', endJoint: 'free' },
    requirement: { wallId: id, minLength: 1, maxLength: 1, offsetStart: 0 },
    solutions: Array.from({ length: n }, () => ({ fields: [1], totalLength: 1, overhang: 0, fieldCount: 1 })),
    selected,
  });

  it('keeps the engine default for missing or invalid choices', () => {
    const plan = { walls: [wp('w0', 2), wp('w1', 1), wp('w2', 1)] };
    const out = applySelections(plan, { w1: 0, w2: 9 });
    expect(out.walls.map((w) => w.selected)).toEqual([2, 0, 1]);
    expect(defaultSelections(plan)).toEqual({ w0: 2, w1: 1, w2: 1 });
    expect(dropSelections({ w0: 1, w1: 2, w2: 0 }, ['w0', 'w2'])).toEqual({ w1: 2 });
  });
});

describe('storage of corner settings', () => {
  const defaults: AppState = {
    mode: 'template', templateId: 't', valuesByTemplate: { t: {} },
    config: { ...DEFAULT_CONFIG },
    sketch: { points: [], walls: [], measurements: [] },
    selections: { template: {}, designer: {} },
    inventory: { systems: [system], parts: [], stock: [] },
    lager: false,
    view: { kind: 'top', rotation: 0 },
    corners: { template: {}, designer: {} },
  };

  it('round-trips the new config fields', () => {
    const c = parseConfig({
      ...DEFAULT_CONFIG, cornerGapMax: 5, preferredOverhang: 40, selectionMode: 'minOverhang',
      cornerThrough: { 'w0:w1': 'w1', bad: 'w0' },
    }, DEFAULT_CONFIG);
    expect(c.cornerGapMax).toBe(5);
    expect(c.preferredOverhang).toBe(40);
    expect(c.selectionMode).toBe('minOverhang');
    expect(c.cornerThrough).toEqual({ 'w0:w1': 'w1' });
    const bad = parseConfig({ ...DEFAULT_CONFIG, cornerGapMax: -1, selectionMode: 'x' }, DEFAULT_CONFIG);
    expect(bad.cornerGapMax).toBe(10);
    expect(bad.selectionMode).toBe('fewFields');
    expect(bad.cornerThrough).toBeUndefined();
  });

  it('loads old data with defaults and restores corners', () => {
    expect(VERSION).toBe(4);
    const old = parseState({ version: 3, state: { config: { wallGap: 10 } } }, defaults);
    expect(old.config.wallGap).toBe(10);
    expect(old.config.cornerGapMax).toBe(10);
    expect(old.config.preferredOverhang).toBe(30);
    expect(old.config.selectionMode).toBe('fewFields');
    expect(old.corners).toEqual({ template: {}, designer: {} });
    const s = parseState({
      version: 4,
      state: { corners: { template: { 'w0:w1': 'w1' }, designer: { 'w2:w3': 'w9', 'w3:w0': 'w3' } } },
    }, defaults);
    expect(s.corners).toEqual({ template: { 'w0:w1': 'w1' }, designer: { 'w3:w0': 'w3' } });
  });
});

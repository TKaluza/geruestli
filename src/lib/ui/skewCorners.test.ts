import { describe, expect, it } from 'vitest';
import type { CornerClass, CornerInfo, Outline, RunEnd } from '../domain/types';
import {
  DEFAULT_CONFIG, SYSTEMS, buildModel3D, buildPlan, componentPartId, defaultInventory, ensureComponentParts, planCorners,
  planWarnings,
} from '../engine/index';
import {
  cornerAlphaOf, cornerDeckItems, cornerKindText, cornerMarkers, cornerName, cornerNumberPos, cornerNumbers,
  cornerStatusText, cornerWedges, isCoveredCorner, isMitreCorner, warningItems,
} from './corners';
import { endRoleText, endsText } from './format';
import { buildItems, isoCornerDecks, mergePaths, styleKey } from './isoGeometry';
import { KIND_LABEL, KIND_ORDER, partSize } from './stock';
import { parseState, type AppState } from './storage';

const system = SYSTEMS[0];
const config = { ...DEFAULT_CONFIG };
const quad = (y3: number): Outline => ({
  closed: true,
  points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 2000 }, { x: 0, y: y3 }],
});

function corner(cls: CornerClass, extra: Partial<CornerInfo> = {}): CornerInfo {
  const mitre = cls !== 'right';
  return {
    key: 'w1:w2', at: { x: 0, y: 0 }, kind: cls === 'innerSkew' ? 'inner' : 'outer', angle: 45, exact: false,
    walls: ['w1', 'w2'], through: 'w1', abut: 'w2', defaultThrough: 'w1', class: cls, alpha: 135,
    switchable: !mitre, levels: 3, ...extra,
  };
}

describe('skew corner texts', () => {
  it('status by class, flip text at right corners', () => {
    expect(cornerStatusText(corner('adjustable'))).toBe('Eckboden 3819');
    expect(cornerStatusText(corner('round'))).toBe('Rundrüstungsboden 3868');
    expect(cornerStatusText(corner('uncovered'))).toBe('nicht abgedeckt');
    expect(cornerStatusText(corner('acute'))).toBe('spitze Ecke – Sonderlösung');
    expect(cornerStatusText(corner('innerSkew'))).toBe('schräge Innenecke – Sonderlösung');
    expect(cornerStatusText(corner('right', { exact: true }))).toBe('W2 läuft durch');
  });

  it('kind text shows the building angle α, not the turn angle', () => {
    expect(cornerKindText(corner('acute', { angle: 140.2, alpha: 40 }))).toBe('Aussenecke 40°');
    expect(cornerKindText(corner('right', { exact: true }))).toBe('Aussenecke');
    expect(cornerAlphaOf({ ...corner('adjustable'), alpha: undefined, angle: 45 })).toBe(135);
  });

  it('mitre / covered flags', () => {
    expect(isMitreCorner(corner('acute'))).toBe(true);
    expect(isMitreCorner(corner('right'))).toBe(false);
    expect(isCoveredCorner(corner('adjustable'))).toBe(true);
    expect(isCoveredCorner(corner('round'))).toBe(true);
    expect(isCoveredCorner(corner('uncovered'))).toBe(false);
  });

  it('end role text of mitre ends depends on the corner class', () => {
    const end = (cornerClass: CornerClass): RunEnd => ({ corner: 'outer', role: 'mitre', cornerClass, extension: 8, maxGap: 10 });
    expect(endRoleText(end('adjustable'))).toBe('endet am Eckboden');
    expect(endRoleText(end('round'))).toBe('endet am Rundrüstungsboden');
    expect(endRoleText(end('acute'))).toBe('endet schräg (offen)');
    expect(endRoleText(end('uncovered'))).toBe('endet schräg (offen)');
    expect(endRoleText(end('innerSkew'))).toBe('endet schräg (offen)');
  });
});

describe('quadrilateral with skew corners', () => {
  it('(0,800): acute + uncovered corners, warnings with corner numbers', () => {
    const plan = buildPlan(quad(800), system, config);
    const cs = planCorners(plan, config);
    const nums = cornerNumbers(cs);
    expect(nums).toEqual({ 'w0:w1': 'E2', 'w1:w2': 'E3', 'w2:w3': 'E4', 'w3:w0': 'E1' });
    expect(cs.map(cornerStatusText)).toEqual(['W2 läuft durch', 'spitze Ecke – Sonderlösung', 'nicht abgedeckt', 'W1 läuft durch']);
    const items = warningItems(planWarnings(plan, config), nums);
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((w) => w.severity === 'warn')).toBe(true);
    expect(items[0].corner).toBe('E3 (W2/W3)');
    // Wedges: both open, none covered.
    expect(cornerWedges(cs).map((w) => w.covered)).toEqual([false, false]);
    expect(cornerDeckItems(cs)).toEqual([]);
    const w2 = plan.walls.find((w) => w.wall.id === 'w2')!;
    expect(endsText(w2.requirement)).toBe('Anfang bei W2: endet schräg (offen) · Ende bei W4: endet schräg (offen)');
  });

  it('(0,1000): adjustable corner gets an Eckboden per level', () => {
    const plan = buildPlan(quad(1000), system, config);
    const cs = planCorners(plan, config);
    const adj = cs.find((c) => c.class === 'adjustable')!;
    expect(adj.key).toBe('w2:w3');
    expect(cornerDeckItems(cs)).toEqual([{ cls: 'adjustable', name: 'Eckboden verstellbar', articleNo: '3819.000', count: adj.levels }]);
    const notes = warningItems(planWarnings(plan, config), cornerNumbers(cs));
    // Warnings first, the Eckboden note last.
    expect(notes.at(-1)).toMatchObject({ severity: 'info', corner: 'E4 (W3/W4)' });
  });

  it('mitre markers are not flip markers and sit outside the wedge', () => {
    const plan = buildPlan(quad(1000), system, config);
    const cs = planCorners(plan, config);
    const ms = cornerMarkers(plan, cs, config, 0, { numbers: cornerNumbers(cs), mitreGap: 30 });
    const m = ms.find((x) => x.key === 'w2:w3')!;
    expect(m).toMatchObject({ mitre: true, covered: true, severity: 'info', flipped: false });
    expect(m.label).toBe('Ecke E4 (W3/W4): Eckboden 3819 · 135°');
    const c = cs.find((x) => x.key === 'w2:w3')!;
    const dist = (p: { x: number; y: number }) => Math.hypot(p.x - c.at.x, p.y - c.at.y);
    expect(dist(m.pos)).toBeGreaterThan(Math.max(...c.wedge!.map(dist)));
    const right = ms.find((x) => x.key === 'w0:w1')!;
    expect(right.mitre).toBe(false);
    const warn = ms.find((x) => x.key === 'w1:w2')!;
    expect(warn).toMatchObject({ mitre: true, covered: false, severity: 'warn' });
  });

  it('corner number labels sit inside the building', () => {
    const plan = buildPlan(quad(1000), system, config);
    const c = planCorners(plan, config).find((x) => x.key === 'w0:w1')!; // building corner (1000, 0)
    const p = cornerNumberPos(plan, c, 50)!;
    expect(p.x).toBeLessThan(1000);
    expect(p.y).toBeGreaterThan(0);
  });

  it('labelAt wins over the outline index', () => {
    const plan = buildPlan(quad(1000), system, config);
    const cs = planCorners(plan, config);
    const nums = cornerNumbers(cs, (p) => (p.x === 1000 && p.y === 0 ? 'E7' : null));
    expect(nums['w0:w1']).toBe('E7');
    expect(nums['w1:w2']).toBe('E3');
    expect(cornerName(cs[0], nums)).toBe('E7 (W1/W2)');
    expect(cornerName(cs[0])).toBe('W1/W2');
  });

  it('iso: corner decks get their own style key and legend count', () => {
    const outline = quad(1000);
    const plan = buildPlan(outline, system, config);
    const model = buildModel3D(outline, plan, config);
    expect(isoCornerDecks(model)).toBe(1);
    const items = buildItems(model, 0);
    const deck = items.find((it) => it.kind === 'deck' && it.cornerKey !== undefined)!;
    expect(styleKey(deck)).toBe('deck:corner');
    const field = items.find((it) => it.kind === 'deck' && it.cornerKey === undefined)!;
    expect(styleKey(field)).toBe(`deck:${field.fieldLength}`);
    expect(mergePaths(items).some((p) => p.kind === 'deck' && p.corner)).toBe(true);
  });
});

describe('corner deck parts in the Lager', () => {
  it('kind is ordered and labelled, size not shown', () => {
    expect(KIND_ORDER).toContain('cornerDeck');
    expect(KIND_LABEL.cornerDeck).toBe('Eckböden');
    const inv = ensureComponentParts(defaultInventory());
    const adj = inv.parts.find((p) => p.id === componentPartId('standard', 'cornerDeck', 61))!;
    expect(adj).toMatchObject({ name: 'Eckboden verstellbar', articleNo: '3819.000' });
    expect(partSize(adj)).toBe('');
  });

  it('stored corner deck stock survives a reload', () => {
    const inv = ensureComponentParts(defaultInventory());
    const id = componentPartId('standard', 'cornerDeck', 61);
    const stored = { ...inv, mode: 'components' as const, stock: [{ partId: id, count: 4 }] };
    const defaults = { inventory: defaultInventory() } as unknown as AppState;
    const state = parseState({ version: 4, state: { inventory: stored } }, defaults);
    expect(state.inventory.parts.some((p) => p.id === id)).toBe(true);
    expect(state.inventory.stock).toEqual([{ partId: id, count: 4 }]);
  });
});

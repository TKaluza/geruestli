/**
 * Tiny persistence layer for the app state. Currently localStorage under a versioned key;
 * the interface (load / scheduleSave / flush) is kept small so it can later be swapped for
 * IndexedDB or multiple projects.
 */
import type { Cm, ScaffoldConfig } from '../domain/types';
import type { Measurement, Opening, Side, Sketch, SketchPoint, SketchWall } from '../domain/sketch';
import type { Inventory, PartKind, PartType, StockEntry } from '../domain/inventory';
import type { ScaffoldSystem } from '../domain/types';
import { parseCornerOverrides, type CornerOverrides } from './corners';

export type Mode = 'template' | 'designer';

/** Sketch view: top-down plan or isometric (rotation in 90° steps). */
export interface ViewState { kind: 'top' | 'iso'; rotation: 0 | 1 | 2 | 3 }
export const DEFAULT_VIEW: ViewState = { kind: 'top', rotation: 0 };

export interface AppState {
  mode: Mode;
  templateId: string;
  valuesByTemplate: Record<string, Record<string, Cm>>;
  config: ScaffoldConfig;
  sketch: Sketch;
  /** Selected solution index per plan wall id, separately for both modes. */
  selections: { template: Record<string, number>; designer: Record<string, number> };
  /** Warehouse: systems, part types and stock. */
  inventory: Inventory;
  /** Whether the Lager tab is shown (the drawing mode stays in `mode`). */
  lager: boolean;
  /** Sketch view (top / iso + rotation), shared by both modes. */
  view: ViewState;
  /** Corner through-run overrides (Outline.cornerThrough) per mode; keys refer to the walls of that mode's outline. */
  corners: { template: CornerOverrides; designer: CornerOverrides };
}

export const STORAGE_KEY = 'geruestli.state.v1';
/**
 * Version 2 added `inventory` and `lager`; version 3 added height/levels, per-wall heights, stock
 * mode, component parts and `view`; version 4 added the corner overrides (`corners`, config.cornerThrough) and the
 * config fields cornerGapMax, preferredOverhang and selectionMode. Older data is still loaded (missing fields → defaults).
 */
export const VERSION = 4;
const READABLE_VERSIONS = [1, 2, 3, 4];

export interface Store {
  load(): unknown;
  save(data: unknown): void;
}

export const localStore: Store = {
  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  save(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      /* quota / private mode: ignore */
    }
  },
};

// ---- Tolerant parsing ----

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isPosInt = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v > 0;

function numRecord(v: unknown): Record<string, number> | null {
  if (!isObj(v)) return null;
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(v)) if (isNum(x)) out[k] = x;
  return out;
}

const isNonNeg = (v: unknown): v is number => isNum(v) && v >= 0;

export function parseConfig(v: unknown, def: ScaffoldConfig): ScaffoldConfig {
  if (!isObj(v)) return def;
  const out: ScaffoldConfig = {
    systemId: isStr(v.systemId) ? v.systemId : def.systemId,
    deckWidth: isNum(v.deckWidth) ? v.deckWidth : def.deckWidth,
    wallGap: isNum(v.wallGap) ? v.wallGap : def.wallGap,
    maxOverhang: isNum(v.maxOverhang) ? v.maxOverhang : def.maxOverhang,
    height: isNum(v.height) && v.height > 0 ? v.height : (def.height ?? 600),
    levelsOverride: isPosInt(v.levelsOverride) ? v.levelsOverride : null,
  };
  const gap = isNonNeg(v.cornerGapMax) ? v.cornerGapMax : def.cornerGapMax;
  if (gap !== undefined) out.cornerGapMax = gap;
  const pref = isNonNeg(v.preferredOverhang) ? v.preferredOverhang : def.preferredOverhang;
  if (pref !== undefined) out.preferredOverhang = pref;
  const mode = v.selectionMode === 'fewFields' || v.selectionMode === 'minOverhang' ? v.selectionMode : def.selectionMode;
  if (mode !== undefined) out.selectionMode = mode;
  const through = parseCornerOverrides(v.cornerThrough);
  if (Object.keys(through).length > 0) out.cornerThrough = through;
  return out;
}

function parseView(v: unknown, def: ViewState): ViewState {
  if (!isObj(v)) return def;
  const r = isNum(v.rotation) && Number.isInteger(v.rotation) ? ((((v.rotation % 4) + 4) % 4) as ViewState['rotation']) : def.rotation;
  return { kind: v.kind === 'iso' ? 'iso' : v.kind === 'top' ? 'top' : def.kind, rotation: r };
}

function parseSide(v: unknown): Side {
  return v === 'left' || v === 'right' || v === 'none' ? v : 'right';
}

function parseOpening(v: unknown): Opening | null {
  if (!isObj(v) || !isStr(v.id) || !isNum(v.gapBefore) || !isNum(v.width)) return null;
  return { id: v.id, kind: v.kind === 'door' ? 'door' : 'window', gapBefore: v.gapBefore, width: v.width };
}

function parseMeasurement(v: unknown): Measurement | null {
  if (!isObj(v) || !isStr(v.id) || !isNum(v.value)) return null;
  const base = { id: v.id, ...(v.fixed === true ? { fixed: true } : {}), ...(v.assumed === true ? { assumed: true } : {}) };
  if (v.type === 'distance' && isStr(v.a) && isStr(v.b)) return { ...base, type: 'distance', a: v.a, b: v.b, value: v.value };
  if (v.type === 'pointLine' && isStr(v.point) && isStr(v.wall)) return { ...base, type: 'pointLine', point: v.point, wall: v.wall, value: v.value };
  if (v.type === 'angle' && isStr(v.wallA) && isStr(v.wallB)) return { ...base, type: 'angle', wallA: v.wallA, wallB: v.wallB, value: v.value };
  return null;
}

/** Parses a sketch; drops entries that reference unknown points/walls. Returns null if not a sketch at all. */
export function parseSketch(v: unknown): Sketch | null {
  if (!isObj(v) || !Array.isArray(v.points) || !Array.isArray(v.walls) || !Array.isArray(v.measurements)) return null;
  const points: SketchPoint[] = [];
  for (const p of v.points) if (isObj(p) && isStr(p.id) && isNum(p.x) && isNum(p.y)) points.push({ id: p.id, x: p.x, y: p.y });
  const pids = new Set(points.map((p) => p.id));
  const walls: SketchWall[] = [];
  for (const w of v.walls) {
    if (!isObj(w) || !isStr(w.id) || !isStr(w.a) || !isStr(w.b) || !pids.has(w.a) || !pids.has(w.b)) continue;
    const wall: SketchWall = {
      id: w.id,
      a: w.a,
      b: w.b,
      scaffoldSide: parseSide(w.scaffoldSide),
      openings: Array.isArray(w.openings) ? w.openings.map(parseOpening).filter((o): o is Opening => o !== null) : [],
    };
    if (isNum(w.closingGap)) wall.closingGap = w.closingGap;
    if (isNum(w.height) && w.height > 0) wall.height = w.height;
    walls.push(wall);
  }
  const wids = new Set(walls.map((w) => w.id));
  const measurements: Measurement[] = [];
  for (const raw of v.measurements) {
    const m = parseMeasurement(raw);
    if (!m) continue;
    const ok =
      m.type === 'distance' ? pids.has(m.a) && pids.has(m.b)
      : m.type === 'pointLine' ? pids.has(m.point) && wids.has(m.wall)
      : wids.has(m.wallA) && wids.has(m.wallB);
    if (ok) measurements.push(m);
  }
  return { points, walls, measurements };
}

const PART_KINDS: PartKind[] = [
  'field', 'frame', 'deck', 'guardrail', 'toeboard', 'diagonal', 'baseJack', 'anchor',
  'guardrailPost', 'endGuardrail', 'endToeboard', 'cornerDeck',
];

function cmList(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter(isPosInt))].sort((a, b) => a - b);
}

/**
 * Parses a stored inventory. Invalid systems/parts/stock entries are dropped; parts of unknown
 * systems and stock of unknown parts are removed. Returns null if no valid system remains.
 */
export function parseInventory(v: unknown): Inventory | null {
  if (!isObj(v) || !Array.isArray(v.systems) || !Array.isArray(v.parts) || !Array.isArray(v.stock)) return null;
  const systems: ScaffoldSystem[] = [];
  for (const x of v.systems) {
    if (!isObj(x) || !isStr(x.id) || typeof x.name !== 'string') continue;
    if (systems.some((s) => s.id === x.id)) continue;
    const fieldLengths = cmList(x.fieldLengths);
    const deckWidths = cmList(x.deckWidths);
    if (fieldLengths.length === 0 || deckWidths.length === 0) continue;
    systems.push({ id: x.id, name: x.name, fieldLengths, deckWidths });
  }
  if (systems.length === 0) return null;
  const sids = new Set(systems.map((s) => s.id));
  const parts: PartType[] = [];
  for (const x of v.parts) {
    if (!isObj(x) || !isStr(x.id) || !isStr(x.systemId) || !sids.has(x.systemId)) continue;
    if (!PART_KINDS.includes(x.kind as PartKind) || parts.some((p) => p.id === x.id)) continue;
    const part: PartType = { id: x.id, systemId: x.systemId, kind: x.kind as PartKind, name: typeof x.name === 'string' ? x.name : x.id };
    if (isPosInt(x.length)) part.length = x.length;
    if (isPosInt(x.width)) part.width = x.width;
    if (isPosInt(x.height)) part.height = x.height;
    if (isStr(x.articleNo)) part.articleNo = x.articleNo;
    parts.push(part);
  }
  const pids = new Set(parts.map((p) => p.id));
  const stock: StockEntry[] = [];
  for (const x of v.stock) {
    if (!isObj(x) || !isStr(x.partId) || !pids.has(x.partId) || stock.some((e) => e.partId === x.partId)) continue;
    if (x.count === null) stock.push({ partId: x.partId, count: null });
    else if (isNum(x.count) && x.count >= 0) stock.push({ partId: x.partId, count: Math.floor(x.count) });
  }
  const inv: Inventory = { systems, parts, stock };
  if (v.mode === 'components' || v.mode === 'fields') inv.mode = v.mode;
  return inv;
}

/** Merges stored data into the defaults field by field; anything invalid falls back to the default. */
export function parseState(raw: unknown, defaults: AppState): AppState {
  if (!isObj(raw) || !READABLE_VERSIONS.includes(raw.version as number) || !isObj(raw.state)) return defaults;
  const s = raw.state;
  const values: Record<string, Record<string, Cm>> = { ...defaults.valuesByTemplate };
  if (isObj(s.valuesByTemplate)) {
    for (const [k, v] of Object.entries(s.valuesByTemplate)) {
      const r = numRecord(v);
      if (r && k in values) values[k] = { ...values[k], ...r };
    }
  }
  const sel = isObj(s.selections) ? s.selections : {};
  return {
    mode: s.mode === 'designer' ? 'designer' : 'template',
    templateId: isStr(s.templateId) && s.templateId in values ? s.templateId : defaults.templateId,
    valuesByTemplate: values,
    config: parseConfig(s.config, defaults.config),
    sketch: parseSketch(s.sketch) ?? defaults.sketch,
    selections: {
      template: numRecord(sel.template) ?? {},
      designer: numRecord(sel.designer) ?? {},
    },
    inventory: parseInventory(s.inventory) ?? defaults.inventory,
    lager: s.lager === true,
    view: parseView(s.view, defaults.view),
    corners: {
      template: parseCornerOverrides(isObj(s.corners) ? s.corners.template : undefined),
      designer: parseCornerOverrides(isObj(s.corners) ? s.corners.designer : undefined),
    },
  };
}

export function loadState(defaults: AppState, store: Store = localStore): AppState {
  try {
    return parseState(store.load(), defaults);
  } catch {
    return defaults;
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;
let pending: AppState | null = null;
let pendingStore: Store = localStore;

/** Debounced save (default 400 ms). */
export function scheduleSave(state: AppState, store: Store = localStore, delay = 400): void {
  pending = state;
  pendingStore = store;
  if (timer) clearTimeout(timer);
  timer = setTimeout(flushSave, delay);
}

/** Writes a pending save immediately (e.g. on pagehide). */
export function flushSave(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!pending) return;
  pendingStore.save({ version: VERSION, state: pending });
  pending = null;
}

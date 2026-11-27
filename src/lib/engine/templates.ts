import type { Cm, Outline, ShapeTemplate, TemplateParam } from '../domain/types';

/**
 * Built-in building shape templates.
 *
 * Coordinate system as in SVG: x to the right, y downwards, all values in cm.
 * Every outline starts at the origin and has only coordinates >= 0.
 * Closed outlines are listed clockwise on screen (positive shoelace area in
 * y-down coordinates), but `deriveWalls` handles either winding.
 */

const MIN: Cm = 50;

function param(key: string, label: string, def: Cm): TemplateParam {
  return { key, label, default: def, min: MIN };
}

/** Reads a parameter: falls back to the default, rounds to whole cm, enforces `min`. */
function read(values: Record<string, Cm>, p: TemplateParam): Cm {
  const raw = values[p.key];
  const v = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : p.default;
  return Math.max(p.min, v);
}

function readAll(values: Record<string, Cm>, params: TemplateParam[]): Record<string, Cm> {
  const out: Record<string, Cm> = {};
  for (const p of params) out[p.key] = read(values, p);
  return out;
}

/** Clamps `v` into [lo, hi] (hi wins if lo > hi). */
function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

const straightParams = [param('length', 'Länge', 1000)];
const rectParams = [param('width', 'Breite', 1000), param('depth', 'Tiefe', 800)];
const lParams = [
  param('width', 'Breite', 1200),
  param('depth', 'Tiefe', 1000),
  param('cutWidth', 'Ausschnitt Breite', 500),
  param('cutDepth', 'Ausschnitt Tiefe', 400),
];
const uParams = [
  param('width', 'Breite', 1400),
  param('depth', 'Tiefe', 1000),
  param('cutWidth', 'Hof Breite', 600),
  param('cutDepth', 'Hof Tiefe', 500),
];

export const templates: ShapeTemplate[] = [
  {
    id: 'straight',
    name: 'Gerade Wand',
    params: straightParams,
    /** Open line drawn left→right; the scaffold lies below it (see deriveWalls). */
    build(values): Outline {
      const { length } = readAll(values, straightParams);
      return { closed: false, points: [{ x: 0, y: 0 }, { x: length, y: 0 }] };
    },
  },
  {
    id: 'rectangle',
    name: 'Rechteck',
    params: rectParams,
    build(values): Outline {
      const { width: w, depth: d } = readAll(values, rectParams);
      return {
        closed: true,
        points: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d }, { x: 0, y: d }],
      };
    },
  },
  {
    id: 'lshape',
    name: 'L-Form',
    params: lParams,
    /** Notch cut out of the top-right corner. */
    build(values): Outline {
      const v = readAll(values, lParams);
      const w = v.width, d = v.depth;
      const cw = clamp(v.cutWidth, 1, w - 1);
      const cd = clamp(v.cutDepth, 1, d - 1);
      return {
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: w - cw, y: 0 },
          { x: w - cw, y: cd },
          { x: w, y: cd },
          { x: w, y: d },
          { x: 0, y: d },
        ],
      };
    },
  },
  {
    id: 'ushape',
    name: 'U-Form',
    params: uParams,
    /** Courtyard notch centred on the top side. */
    build(values): Outline {
      const v = readAll(values, uParams);
      const w = v.width, d = v.depth;
      const cw = clamp(v.cutWidth, 1, w - 2);
      const cd = clamp(v.cutDepth, 1, d - 1);
      const left = Math.round((w - cw) / 2);
      return {
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: left, y: 0 },
          { x: left, y: cd },
          { x: left + cw, y: cd },
          { x: left + cw, y: 0 },
          { x: w, y: 0 },
          { x: w, y: d },
          { x: 0, y: d },
        ],
      };
    },
  },
];

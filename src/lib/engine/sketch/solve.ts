/**
 * Least-squares adjustment (Ausgleichsrechnung) of a sketch: weighted nonlinear least squares solved with
 * Gauss-Newton + Levenberg-Marquardt damping, followed by a rank analysis of the weighted Jacobian.
 *
 * Unknowns are the point coordinates. Rigid-body motion is removed by a gauge:
 * - the start point (a) of the first usable wall (first wall with two distinct, known points) is fixed at its
 *   current position;
 * - its end point (b) may only move along the wall's current direction (1 unknown instead of 2).
 * Without any usable wall, only the first point is fixed (a rotation then remains as a degree of freedom).
 */
import type { Vec } from '../../domain/types';
import type { Measurement, Sketch, SketchSolution } from '../../domain/sketch';
import { DEG, wrapDeg } from './geometry';
import { choleskySolve, symmetricEigen } from './linalg';

/** Standard deviation of a distance or point-to-line measurement (laser distance meter), cm. */
export const SIGMA_DISTANCE_CM = 1;
/**
 * Standard deviation of a measured angle, expressed as the lateral offset (cm) it causes at the adjacent walls:
 * sigma_angle = SIGMA_ANGLE_MEASURED_CM / L with L = mean length of the two walls (0.29° at 10 m, 2.9° at 1 m).
 */
export const SIGMA_ANGLE_MEASURED_CM = 5;
/** Standard deviation of an assumed (default, not measured) angle, degrees. Stiff on purpose, so closure errors show up in the lengths/diagonals. */
export const SIGMA_ANGLE_ASSUMED_DEG = 0.05;
/** `fixed` measurements get their sigma divided by this factor. */
export const FIXED_SIGMA_FACTOR = 1000;
/** Lower bound for the lever length used to scale measured angles, cm. */
const MIN_LEVER_CM = 10;
/** Relative eigenvalue threshold (λ ≤ RANK_TOL·λmax counts as zero) for the rank analysis of JᵀJ. */
export const RANK_TOL = 1e-10;
/** A point is free when its displacement in the null space exceeds this (null vectors have unit length). */
const FREE_TOL = 1e-4;
const MAX_ITER = 200;
/** Step size (cm) below which the iteration has converged. */
const STEP_TOL = 1e-7;

type Grad = [point: number, gx: number, gy: number];
interface Row {
  id: string;
  kind: Measurement['type'];
  /** 1/sigma. */
  w: number;
  /** Unweighted residual (adjusted − measured; cm, or radians for angles) and its gradient w.r.t. point coordinates. */
  eval(P: Vec[]): { r: number; g: Grad[] };
}

type PointParam = { kind: 'fixed' } | { kind: 'line'; base: number; u: Vec; i: number } | { kind: 'free'; i: number };

export function solveSketch(sketch: Sketch): SketchSolution {
  const ids = sketch.points.map((p) => p.id);
  const index = new Map<string, number>();
  ids.forEach((id, i) => { if (!index.has(id)) index.set(id, i); });
  const P0: Vec[] = sketch.points.map((p) => ({ x: Number.isFinite(p.x) ? p.x : 0, y: Number.isFinite(p.y) ? p.y : 0 }));
  const wallById = new Map(sketch.walls.map((w) => [w.id, w]));

  // --- gauge / parameterisation
  const params: PointParam[] = P0.map(() => ({ kind: 'free', i: -1 }));
  const gaugeWall = sketch.walls.find((w) => {
    const a = index.get(w.a);
    const b = index.get(w.b);
    return a !== undefined && b !== undefined && a !== b && Math.hypot(P0[b].x - P0[a].x, P0[b].y - P0[a].y) > 1e-9;
  });
  const x0: number[] = [];
  if (gaugeWall) {
    const a = index.get(gaugeWall.a)!;
    const b = index.get(gaugeWall.b)!;
    const len = Math.hypot(P0[b].x - P0[a].x, P0[b].y - P0[a].y);
    params[a] = { kind: 'fixed' };
    params[b] = { kind: 'line', base: a, u: { x: (P0[b].x - P0[a].x) / len, y: (P0[b].y - P0[a].y) / len }, i: -1 };
  } else if (P0.length > 0) {
    params[0] = { kind: 'fixed' };
  }
  params.forEach((pp, k) => {
    if (pp.kind === 'free') { pp.i = x0.length; x0.push(P0[k].x, P0[k].y); }
    else if (pp.kind === 'line') { pp.i = x0.length; x0.push((P0[k].x - P0[pp.base].x) * pp.u.x + (P0[k].y - P0[pp.base].y) * pp.u.y); }
  });
  const n = x0.length;
  const positions = (x: number[]): Vec[] => {
    const P: Vec[] = P0.map((p) => ({ ...p }));
    params.forEach((pp, k) => {
      if (pp.kind === 'free') P[k] = { x: x[pp.i], y: x[pp.i + 1] };
    });
    params.forEach((pp, k) => {
      if (pp.kind === 'line') P[k] = { x: P0[pp.base].x + pp.u.x * x[pp.i], y: P0[pp.base].y + pp.u.y * x[pp.i] };
    });
    return P;
  };

  // --- measurement rows
  const rows = buildRows(sketch, index, wallById, P0);
  const m = rows.length;

  const evalAll = (x: number[]) => {
    const P = positions(x);
    const r = new Array<number>(m);
    const J: number[][] = rows.map(() => new Array<number>(n).fill(0));
    rows.forEach((row, k) => {
      const e = row.eval(P);
      r[k] = e.r * row.w;
      for (const [pi, gx, gy] of e.g) {
        const pp = params[pi];
        if (pp.kind === 'free') { J[k][pp.i] += gx * row.w; J[k][pp.i + 1] += gy * row.w; }
        else if (pp.kind === 'line') J[k][pp.i] += (gx * pp.u.x + gy * pp.u.y) * row.w;
      }
    });
    return { r, J };
  };
  const cost = (x: number[]) => {
    const P = positions(x);
    let c = 0;
    for (const row of rows) { const v = row.eval(P).r * row.w; c += v * v; }
    return c;
  };

  // --- Levenberg-Marquardt
  let x = x0.slice();
  let converged = n === 0 || m === 0;
  let mu = 1e-3;
  let c = cost(x);
  for (let iter = 0; iter < MAX_ITER && !converged; iter++) {
    const { r, J } = evalAll(x);
    const A = normal(J, n);
    const g = new Array<number>(n).fill(0);
    for (let k = 0; k < m; k++) for (let j = 0; j < n; j++) g[j] += J[k][j] * r[k];
    const maxDiag = Math.max(1e-12, ...A.map((row, i) => row[i]));
    if (g.every((v) => v === 0)) { converged = true; break; }
    let accepted = false;
    for (let tries = 0; tries < 30; tries++) {
      const M = A.map((row, i) => row.map((v, j) => (i === j ? v + mu * (v + 1e-6 * maxDiag) : v)));
      const step = choleskySolve(M, g.map((v) => -v));
      if (!step || step.some((v) => !Number.isFinite(v))) { mu *= 10; continue; }
      const xn = x.map((v, i) => v + step[i]);
      const cn = cost(xn);
      if (cn <= c) {
        const small = Math.max(0, ...step.map(Math.abs)) < STEP_TOL || c - cn <= 1e-15 * (1 + c);
        x = xn;
        c = cn;
        mu = Math.max(mu / 3, 1e-12);
        accepted = true;
        if (small) converged = true;
        break;
      }
      mu *= 4;
    }
    // No descent possible any more: we sit in a minimum (up to rounding).
    if (!accepted) converged = true;
  }

  // --- rank analysis at the solution
  const P = positions(x);
  let rank = 0;
  const nullWeight = new Array<number>(n).fill(0);
  if (n > 0) {
    const { J } = evalAll(x);
    const { values, vectors } = symmetricEigen(normal(J, n));
    const lmax = Math.max(0, ...values);
    values.forEach((lambda, k) => {
      if (lmax > 0 && lambda > RANK_TOL * lmax) rank++;
      else vectors[k].forEach((v, j) => { nullWeight[j] += v * v; });
    });
  }
  const freePointIds: string[] = [];
  params.forEach((pp, k) => {
    if (index.get(ids[k]) !== k) return;
    let w = 0;
    if (pp.kind === 'free') w = nullWeight[pp.i] + nullWeight[pp.i + 1];
    else if (pp.kind === 'line') w = nullWeight[pp.i];
    if (Math.sqrt(w) > FREE_TOL) freePointIds.push(ids[k]);
  });

  const points: Record<string, Vec> = {};
  ids.forEach((id, k) => { if (index.get(id) === k) points[id] = { x: P[k].x + 0, y: P[k].y + 0 }; });
  const residuals: Record<string, number> = {};
  let maxDeviation = 0;
  for (const row of rows) {
    const r = row.eval(P).r;
    if (row.kind === 'angle') residuals[row.id] = r / DEG;
    else { residuals[row.id] = r; maxDeviation = Math.max(maxDeviation, Math.abs(r)); }
  }
  return { points, converged, dof: n - rank, redundancy: m - rank, freePointIds, residuals, maxDeviation };
}

/** JᵀJ. */
function normal(J: number[][], n: number): number[][] {
  const A: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (const row of J) {
    for (let i = 0; i < n; i++) {
      const ri = row[i];
      if (ri === 0) continue;
      for (let j = i; j < n; j++) A[i][j] += ri * row[j];
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) A[i][j] = A[j][i];
  return A;
}

/** Builds one residual row per usable measurement; degenerate or dangling measurements are skipped. */
function buildRows(
  sketch: Sketch,
  index: Map<string, number>,
  wallById: Map<string, Sketch['walls'][number]>,
  P0: Vec[],
): Row[] {
  const rows: Row[] = [];
  const seen = new Set<string>();
  const fixedFactor = (m: Measurement) => (m.fixed ? FIXED_SIGMA_FACTOR : 1);
  const wallIdx = (wid: string): [number, number] | null => {
    const w = wallById.get(wid);
    if (!w) return null;
    const a = index.get(w.a);
    const b = index.get(w.b);
    if (a === undefined || b === undefined || a === b) return null;
    return [a, b];
  };
  // Reference length of a wall for scaling measured angles: its distance measurement if any, else initial geometry.
  const refLength = (wid: string): number => {
    const w = wallById.get(wid)!;
    const meas = sketch.measurements.find((m) => m.type === 'distance' &&
      ((m.a === w.a && m.b === w.b) || (m.a === w.b && m.b === w.a)) && Number.isFinite(m.value));
    if (meas && meas.type === 'distance') return Math.max(MIN_LEVER_CM, meas.value);
    const [a, b] = wallIdx(wid)!;
    return Math.max(MIN_LEVER_CM, Math.hypot(P0[b].x - P0[a].x, P0[b].y - P0[a].y));
  };

  for (const meas of sketch.measurements) {
    if (seen.has(meas.id) || !Number.isFinite(meas.value)) continue;
    if (meas.type === 'distance') {
      const a = index.get(meas.a);
      const b = index.get(meas.b);
      if (a === undefined || b === undefined || a === b) continue;
      const value = meas.value;
      rows.push({
        id: meas.id, kind: 'distance', w: fixedFactor(meas) / SIGMA_DISTANCE_CM,
        eval(P) {
          const dx = P[b].x - P[a].x;
          const dy = P[b].y - P[a].y;
          const d = Math.hypot(dx, dy);
          const e = d > 1e-9 ? { x: dx / d, y: dy / d } : { x: 1, y: 0 };
          return { r: d - value, g: [[b, e.x, e.y], [a, -e.x, -e.y]] };
        },
      });
    } else if (meas.type === 'pointLine') {
      const p = index.get(meas.point);
      const ab = wallIdx(meas.wall);
      if (p === undefined || !ab || p === ab[0] || p === ab[1]) continue;
      const [a, b] = ab;
      if (Math.hypot(P0[b].x - P0[a].x, P0[b].y - P0[a].y) < 1e-9) continue;
      const signed = (P: Vec[]) => {
        const vx = P[b].x - P[a].x, vy = P[b].y - P[a].y;
        const wx = P[p].x - P[a].x, wy = P[p].y - P[a].y;
        return (vx * wy - vy * wx) / Math.max(1e-9, Math.hypot(vx, vy));
      };
      // Unsigned measured value: keep the point on its initial side of the line.
      const sgn = signed(P0) < 0 ? -1 : 1;
      const value = Math.abs(meas.value);
      rows.push({
        id: meas.id, kind: 'pointLine', w: fixedFactor(meas) / SIGMA_DISTANCE_CM,
        eval(P) {
          const vx = P[b].x - P[a].x, vy = P[b].y - P[a].y;
          const wx = P[p].x - P[a].x, wy = P[p].y - P[a].y;
          const L = Math.max(1e-9, Math.hypot(vx, vy));
          const c = vx * wy - vy * wx;
          // s = c / L; derivatives w.r.t. v = b − a and w = p − a
          const dsdvx = wy / L - (c * vx) / (L * L * L);
          const dsdvy = -wx / L - (c * vy) / (L * L * L);
          const dsdwx = -vy / L;
          const dsdwy = vx / L;
          return {
            r: (sgn * c) / L - value,
            g: [
              [p, sgn * dsdwx, sgn * dsdwy],
              [b, sgn * dsdvx, sgn * dsdvy],
              [a, -sgn * (dsdvx + dsdwx), -sgn * (dsdvy + dsdwy)],
            ],
          };
        },
      });
    } else {
      const A = wallIdx(meas.wallA);
      const B = wallIdx(meas.wallB);
      if (!A || !B || meas.wallA === meas.wallB) continue;
      if (Math.hypot(P0[A[1]].x - P0[A[0]].x, P0[A[1]].y - P0[A[0]].y) < 1e-9) continue;
      if (Math.hypot(P0[B[1]].x - P0[B[0]].x, P0[B[1]].y - P0[B[0]].y) < 1e-9) continue;
      const sigma = (meas.assumed
        ? SIGMA_ANGLE_ASSUMED_DEG * DEG
        : SIGMA_ANGLE_MEASURED_CM / ((refLength(meas.wallA) + refLength(meas.wallB)) / 2)) / fixedFactor(meas);
      const value = wrapDeg(meas.value) * DEG;
      rows.push({
        id: meas.id, kind: 'angle', w: 1 / sigma,
        eval(P) {
          const dir = ([a, b]: [number, number]) => {
            const dx = P[b].x - P[a].x, dy = P[b].y - P[a].y;
            const l2 = Math.max(1e-18, dx * dx + dy * dy);
            // dθ/d(end) = (−dy, dx)/l²
            return { th: Math.atan2(dy, dx), gx: -dy / l2, gy: dx / l2 };
          };
          const da = dir(A);
          const db = dir(B);
          let r = db.th - da.th - value;
          r = Math.atan2(Math.sin(r), Math.cos(r));
          return {
            r,
            g: [
              [B[1], db.gx, db.gy], [B[0], -db.gx, -db.gy],
              [A[1], -da.gx, -da.gy], [A[0], da.gx, da.gy],
            ],
          };
        },
      });
    }
    seen.add(meas.id);
  }
  return rows;
}

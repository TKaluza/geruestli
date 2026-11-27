import type { Cm, RunRequirement, RunSolution } from '../domain/types';

/** Longest run (cm) the solver will consider; longer requests are clamped. */
export const MAX_RUN_LENGTH: Cm = 100_000;
const MAX_FIELD_TYPES = 64;

/**
 * Finds field combinations satisfying a run requirement.
 *
 * Coin-change style dynamic programming over the total length: for every
 * reachable total T it finds the minimum number of fields (ties broken towards
 * fewer distinct field lengths, heuristically). From the totals in
 * [minLength, maxLength] it returns the Pareto front over
 * (fieldCount, overhang = total - minLength), sorted by overhang ascending.
 * If nothing fits in the range, the single solution with the smallest
 * reachable total >= minLength is returned, so the result is never empty for
 * minLength > 0 (given at least one valid field length).
 */
export function solveRun(req: RunRequirement, fieldLengths: Cm[], maxResults = 5): RunSolution[] {
  const lengths = [...new Set(
    (fieldLengths ?? [])
      .filter((f) => Number.isFinite(f))
      .map((f) => Math.round(f))
      .filter((f) => f > 0 && f <= MAX_RUN_LENGTH),
  )].sort((a, b) => b - a).slice(0, MAX_FIELD_TYPES);
  if (lengths.length === 0) return [];

  const minLength = Number.isFinite(req.minLength) ? Math.min(Math.round(req.minLength), MAX_RUN_LENGTH) : 0;
  if (minLength <= 0) return [];
  const maxLength = Number.isFinite(req.maxLength)
    ? Math.min(Math.max(minLength, Math.round(req.maxLength)), MAX_RUN_LENGTH)
    : minLength;
  const limit = Number.isFinite(maxResults) ? Math.max(1, Math.floor(maxResults)) : 5;

  // Upper bound for the fallback: some multiple of the smallest field lies in
  // [minLength, minLength + smallest).
  const smallest = lengths[lengths.length - 1];
  const upper = Math.max(maxLength, minLength + smallest);
  const k = lengths.length;

  const INF = 0xffff;
  const count = new Uint16Array(upper + 1).fill(INF);
  const distinct = new Uint16Array(upper + 1);
  const usage = new Uint16Array((upper + 1) * k); // usage[t*k + i] = number of lengths[i]
  count[0] = 0;

  for (let t = 1; t <= upper; t++) {
    let best = -1;
    let bestCount = INF;
    let bestDistinct = INF;
    for (let i = 0; i < k; i++) {
      const prev = t - lengths[i];
      if (prev < 0 || count[prev] === INF) continue;
      const c = count[prev] + 1;
      const d = distinct[prev] + (usage[prev * k + i] === 0 ? 1 : 0);
      if (c < bestCount || (c === bestCount && d < bestDistinct)) {
        best = i;
        bestCount = c;
        bestDistinct = d;
      }
    }
    if (best < 0) continue;
    count[t] = bestCount;
    distinct[t] = bestDistinct;
    const prev = t - lengths[best];
    usage.copyWithin(t * k, prev * k, prev * k + k);
    usage[t * k + best]++;
  }

  const toSolution = (t: number): RunSolution => {
    const fields: Cm[] = [];
    for (let i = 0; i < k; i++) for (let j = usage[t * k + i]; j > 0; j--) fields.push(lengths[i]);
    return { fields, totalLength: t, overhang: t - minLength, fieldCount: fields.length };
  };

  // Pareto front: walking totals by increasing overhang, keep a total only if
  // it needs strictly fewer fields than every total with less overhang.
  const front: number[] = [];
  let bestSoFar = INF;
  for (let t = minLength; t <= maxLength; t++) {
    if (count[t] < bestSoFar) {
      bestSoFar = count[t];
      front.push(t);
    }
  }

  if (front.length === 0) {
    for (let t = maxLength + 1; t <= upper; t++) if (count[t] !== INF) return [toSolution(t)];
    return [];
  }

  return spread(front, limit).map(toSolution);
}

/** Picks `limit` items evenly spread over `items`, always keeping first and last. */
function spread<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items;
  if (limit === 1) return [items[0]];
  const out: T[] = [];
  for (let i = 0; i < limit; i++) out.push(items[Math.round((i * (items.length - 1)) / (limit - 1))]);
  return out;
}

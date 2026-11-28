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
 * (fieldCount, |T − nominal|) with nominal = req.nominalLength (clamped into the
 * range; absent = minLength), sorted by that deviation ascending (on equal
 * deviation the longer total comes first). overhang = T − nominal. Without
 * nominalLength this is the front over (fieldCount, overhang = T − minLength).
 * If nothing fits in the range, the single solution with the smallest
 * reachable total > maxLength is returned, so the result is never empty for
 * minLength > 0 (given at least one valid field length). With req.hardMax the
 * fallback instead looks below minLength: the Pareto front over
 * (fieldCount, shortfall) of the totals in [minLength − smallest field, minLength)
 * (or the largest reachable total below that), each marked with
 * `shortfall = minLength − T`; only if no shorter total exists at all the
 * total above maxLength is returned.
 *
 * `limits` optionally caps the count per field length (absent length, null or
 * Infinity = unlimited; 0 = that length is unavailable). Without any finite
 * limit the unlimited algorithm above runs unchanged. With finite limits a
 * bounded DP is used (see `boundedTable`): same Pareto selection, sorting and
 * fallbacks; if the limits allow no suitable total at all, [] is returned.
 */
export function solveRun(
  req: RunRequirement,
  fieldLengths: Cm[],
  maxResults = 5,
  limits?: Map<Cm, number | null>,
): RunSolution[] {
  const all = [...new Set(
    (fieldLengths ?? [])
      .filter((f) => Number.isFinite(f))
      .map((f) => Math.round(f))
      .filter((f) => f > 0 && f <= MAX_RUN_LENGTH),
  )].sort((a, b) => b - a).slice(0, MAX_FIELD_TYPES);
  if (all.length === 0) return [];

  const minLength = Number.isFinite(req.minLength) ? Math.min(Math.round(req.minLength), MAX_RUN_LENGTH) : 0;
  if (minLength <= 0) return [];
  const maxLength = Number.isFinite(req.maxLength)
    ? Math.min(Math.max(minLength, Math.round(req.maxLength)), MAX_RUN_LENGTH)
    : minLength;
  const nominal = typeof req.nominalLength === 'number' && Number.isFinite(req.nominalLength)
    ? Math.min(maxLength, Math.max(minLength, Math.round(req.nominalLength)))
    : minLength;
  const limit = Number.isFinite(maxResults) ? Math.max(1, Math.floor(maxResults)) : 5;

  let table: Table;
  let lengths: Cm[];
  if (limits && [...limits.values()].some((v) => typeof v === 'number' && Number.isFinite(v))) {
    const caps: number[] = [];
    lengths = [];
    for (const l of all) {
      const v = limits.get(l);
      const cap = typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : Infinity;
      if (cap === 0) continue;
      lengths.push(l);
      caps.push(cap);
    }
    if (lengths.length === 0) return [];
    // If the available fields can reach >= minLength at all, adding fields one
    // by one crosses minLength by less than the largest length, so the smallest
    // such total is < minLength + largest.
    table = boundedTable(lengths, caps, Math.max(maxLength, minLength + lengths[0] - 1));
  } else {
    lengths = all;
    // Upper bound for the fallback: some multiple of the smallest field lies in
    // [minLength, minLength + smallest).
    table = unboundedTable(lengths, Math.max(maxLength, minLength + lengths[lengths.length - 1]));
  }
  const { count, upper } = table;

  const toSolution = (t: number): RunSolution => {
    const fields = table.fields(t);
    const sol: RunSolution = { fields, totalLength: t, overhang: t - nominal, fieldCount: fields.length };
    if (t < minLength) sol.shortfall = minLength - t;
    return sol;
  };

  // Pareto front: walking totals by increasing deviation from nominal, keep a
  // total only if it needs strictly fewer fields than every total closer to it.
  const front: number[] = [];
  let bestSoFar = INF;
  const consider = (t: number) => {
    if (count[t] < bestSoFar) {
      bestSoFar = count[t];
      front.push(t);
    }
  };
  for (let k = 0; nominal + k <= maxLength || nominal - k >= minLength; k++) {
    if (nominal + k <= maxLength) consider(nominal + k);
    if (k > 0 && nominal - k >= minLength) consider(nominal - k);
  }
  if (front.length > 0) return spread(front, limit).map(toSolution);

  if (req.hardMax) {
    const lower = Math.max(1, minLength - lengths[lengths.length - 1]);
    for (let t = minLength - 1; t >= lower; t--) consider(t);
    if (front.length === 0) {
      for (let t = lower - 1; t >= 1; t--) {
        if (count[t] !== INF) {
          front.push(t);
          break;
        }
      }
    }
    if (front.length > 0) return spread(front, limit).map(toSolution);
  }

  for (let t = maxLength + 1; t <= upper; t++) if (count[t] !== INF) return [toSolution(t)];
  return [];
}

const INF = 0xffff;

/** DP result: minimum field count per total 0..upper (INF = unreachable) and the fields of a reachable total. */
interface Table {
  count: Uint16Array;
  upper: number;
  fields(t: number): Cm[];
}

/** Unlimited coin-change DP (fewest fields, tie → fewer distinct lengths, heuristically). */
function unboundedTable(lengths: Cm[], upper: number): Table {
  const k = lengths.length;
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

  return {
    count,
    upper,
    fields(t) {
      const fields: Cm[] = [];
      for (let i = 0; i < k; i++) for (let j = usage[t * k + i]; j > 0; j--) fields.push(lengths[i]);
      return fields;
    },
  };
}

/**
 * Bounded variant: layered DP over the field lengths (longest first). Layer i
 * holds, for every total t, the best (fieldCount, distinct lengths) using only
 * lengths[0..i]; choice[i][t] records how many of lengths[i] were taken.
 * Bounded lengths try every count c <= min(limit, t / length) (O(T · c)),
 * unbounded ones use the O(T) coin-change recurrence. Field count is exact;
 * the distinct-length tie-break is exact for bounded lengths and heuristic
 * for unbounded ones (as in the unlimited solver).
 */
function boundedTable(lengths: Cm[], caps: number[], upper: number): Table {
  const k = lengths.length;
  const size = upper + 1;
  let prevCount = new Uint16Array(size).fill(INF);
  let prevDistinct = new Uint16Array(size);
  let curCount = new Uint16Array(size);
  let curDistinct = new Uint16Array(size);
  prevCount[0] = 0;
  const choice = new Uint16Array(size * k); // choice[i*size + t]

  for (let i = 0; i < k; i++) {
    const l = lengths[i];
    const cap = caps[i];
    const base = i * size;
    if (cap === Infinity) {
      for (let t = 0; t <= upper; t++) {
        let bc = prevCount[t];
        let bd = prevDistinct[t];
        let ch = 0;
        if (t >= l && curCount[t - l] !== INF) {
          const c = curCount[t - l] + 1;
          const d = curDistinct[t - l] + (choice[base + t - l] === 0 ? 1 : 0);
          if (c < bc || (c === bc && d < bd)) {
            bc = c;
            bd = d;
            ch = choice[base + t - l] + 1;
          }
        }
        curCount[t] = bc;
        curDistinct[t] = bd;
        choice[base + t] = ch;
      }
    } else {
      for (let t = 0; t <= upper; t++) {
        let bc = prevCount[t];
        let bd = prevDistinct[t];
        let ch = 0;
        const maxC = Math.min(cap, Math.floor(t / l));
        for (let c = 1; c <= maxC; c++) {
          const p = t - c * l;
          if (prevCount[p] === INF) continue;
          const cc = prevCount[p] + c;
          const dd = prevDistinct[p] + 1;
          if (cc < bc || (cc === bc && dd < bd)) {
            bc = cc;
            bd = dd;
            ch = c;
          }
        }
        curCount[t] = bc;
        curDistinct[t] = bd;
        choice[base + t] = ch;
      }
    }
    [prevCount, curCount] = [curCount, prevCount];
    [prevDistinct, curDistinct] = [curDistinct, prevDistinct];
  }

  return {
    count: prevCount, // final layer
    upper,
    fields(total) {
      const used = new Array<number>(k).fill(0);
      let t = total;
      for (let i = k - 1; i >= 0; i--) {
        used[i] = choice[i * size + t];
        t -= used[i] * lengths[i];
      }
      const fields: Cm[] = [];
      for (let i = 0; i < k; i++) for (let j = used[i]; j > 0; j--) fields.push(lengths[i]);
      return fields;
    },
  };
}

/** Picks `limit` items evenly spread over `items`, always keeping first and last. */
function spread<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items;
  if (limit === 1) return [items[0]];
  const out: T[] = [];
  for (let i = 0; i < limit; i++) out.push(items[Math.round((i * (items.length - 1)) / (limit - 1))]);
  return out;
}

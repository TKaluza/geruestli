import type { Cm, RunSolution } from '../domain/types';

/** Wall label shown to the user, e.g. "W1". */
export function wallLabel(index: number): string {
  return `W${index + 1}`;
}

/** "1 Feld" / "4 Felder". */
export function fieldCountText(n: number): string {
  return n === 1 ? '1 Feld' : `${n} Felder`;
}

/** Compact grouped field list, longest first: "2×307, 2×207". */
export function compactFields(fields: Cm[]): string {
  const counts = new Map<Cm, number>();
  for (const f of fields) counts.set(f, (counts.get(f) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([len, n]) => `${n}×${len}`)
    .join(', ');
}

/** "+28 cm Überstand" or "kein Überstand". */
export function overhangText(overhang: Cm): string {
  if (overhang === 0) return 'kein Überstand';
  return `${overhang > 0 ? '+' : ''}${overhang} cm Überstand`;
}

/** Summary line of a solution: "4 Felder · 1028 cm · +28 cm Überstand". */
export function solutionSummary(s: RunSolution): string {
  return `${fieldCountText(s.fieldCount)} · ${s.totalLength} cm · ${overhangText(s.overhang)}`;
}

/** Turns anything thrown into a readable message. */
export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

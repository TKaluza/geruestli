import type { Cm, RunEnd, RunRequirement, RunSolution } from '../domain/types';

/** Wall label shown to the user, e.g. "W1". */
export function wallLabel(index: number): string {
  return `W${index + 1}`;
}

/** Label of a plan wall id "w3" → "W4"; unknown formats are returned unchanged. */
export function wallIdLabel(id: string): string {
  const m = /^w(\d+)$/.exec(id);
  return m ? wallLabel(Number(m[1])) : id;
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

/** "+28 cm Überstand", "kein Überstand" or, for a run shorter than nominal, "6 cm Fuge". */
export function overhangText(overhang: Cm): string {
  if (overhang === 0) return 'kein Überstand';
  if (overhang < 0) return `${-overhang} cm Fuge`;
  return `+${overhang} cm Überstand`;
}

/** Warning for a fallback solution that is shorter than allowed: "12 cm zu kurz – kein passendes Feld". */
export function shortfallText(s: RunSolution): string | null {
  return typeof s.shortfall === 'number' && s.shortfall > 0 ? `${s.shortfall} cm zu kurz – kein passendes Feld` : null;
}

/** Summary line of a solution: "4 Felder · 1028 cm · +28 cm Überstand". */
export function solutionSummary(s: RunSolution): string {
  return `${fieldCountText(s.fieldCount)} · ${s.totalLength} cm · ${overhangText(s.overhang)}`;
}

/**
 * Required length of a run: "Soll 1092 cm (1082–1142)" with the target length (nominalLength) and the allowed range
 * when it differs; without a target the old "Gerüstlänge 1000–1050 cm".
 */
export function requirementText(req: RunRequirement): string {
  const range = req.maxLength !== req.minLength ? `${req.minLength}–${req.maxLength}` : `${req.minLength}`;
  if (typeof req.nominalLength !== 'number') return `Gerüstlänge ${range} cm`;
  if (req.minLength === req.nominalLength && req.maxLength === req.nominalLength) return `Soll ${req.nominalLength} cm`;
  return `Soll ${req.nominalLength} cm (${range})`;
}

/**
 * Short German text of an end role: "läuft durch", "stösst an", "frei". Mitre ends (skew corners) depend on the corner
 * class: "endet am Eckboden" / "endet am Rundrüstungsboden" where a corner deck closes the wedge, else
 * "endet schräg (offen)".
 */
export function endRoleText(end: RunEnd | undefined): string {
  if (!end || end.role === 'free') return 'frei';
  if (end.role === 'mitre') {
    if (end.cornerClass === 'adjustable') return 'endet am Eckboden';
    if (end.cornerClass === 'round') return 'endet am Rundrüstungsboden';
    return 'endet schräg (offen)';
  }
  if (end.role === 'through') return 'läuft durch';
  return end.corner === 'inline' ? 'stösst an (gerade)' : 'stösst an';
}

/** Both ends of a run: "Anfang bei W4: läuft durch · Ende bei W2: stösst an"; null if both ends are free / unknown. */
export function endsText(req: RunRequirement): string | null {
  const one = (name: string, e: RunEnd | undefined) =>
    `${name}${e && e.role !== 'free' && e.neighborId ? ` bei ${wallIdLabel(e.neighborId)}` : ''}: ${endRoleText(e)}`;
  if ((!req.start || req.start.role === 'free') && (!req.end || req.end.role === 'free')) return null;
  return `${one('Anfang', req.start)} · ${one('Ende', req.end)}`;
}

/** Turns anything thrown into a readable message. */
export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

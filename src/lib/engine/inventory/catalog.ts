/** Component part catalog: stable ids, names and article numbers of the component parts of a system. */
import type { PartKind, PartType } from '../../domain/inventory';
import type { Cm, CornerClass, ScaffoldSystem } from '../../domain/types';
import { DEFAULT_HEIGHT_PARAMS } from '../height';

/** Component kinds in display order (checkStock sorts by this). */
export const COMPONENT_KINDS: readonly PartKind[] = [
  'frame', 'guardrailPost', 'baseJack', 'deck', 'guardrail', 'toeboard', 'endGuardrail', 'endToeboard', 'cornerDeck',
  'diagonal', 'anchor',
];

/** Sort rank of a kind ('field' first, unknown kinds last). */
export function kindRank(kind: PartKind): number {
  if (kind === 'field') return -1;
  const i = COMPONENT_KINDS.indexOf(kind);
  return i < 0 ? COMPONENT_KINDS.length : i;
}

/** Kinds whose part depends on the deck (frame) width. */
export const WIDTH_KINDS: ReadonlySet<PartKind> = new Set<PartKind>(['frame', 'guardrailPost', 'endGuardrail', 'endToeboard']);

/** Width of a single deck board (U-Boden 32). */
export const DECK_BOARD_WIDTH: Cm = 32;

/** Shortest field length that takes a diagonal. */
export const MIN_DIAGONAL_FIELD: Cm = 157;

/** Deck boards per field and level for a deck width: 2 for 73, 3 for 109 (round(deckWidth/36), at least 1). */
export function decksPerField(deckWidth: Cm): number {
  return Math.max(1, Math.round((Number.isFinite(deckWidth) ? deckWidth : 0) / 36));
}

/**
 * Corner decks (kind 'cornerDeck') are told apart by their length: the verstellbarer Eckboden 3819.000 carries its
 * catalogue length 61 cm (recherche e-schraegwinklige-ecken.md section 3), the Rundrüstungsboden 3868.000 has no
 * length (none documented). Ids: `${systemId}:cornerDeck:61x` and `${systemId}:cornerDeck:x`.
 */
export const CORNER_DECK_ADJUSTABLE_LENGTH: Cm = 61;

/** Length of the corner deck part for a corner class ('adjustable' → 61, 'round' → undefined, others → undefined). */
export function cornerDeckLength(cls: CornerClass | undefined): Cm | undefined {
  return cls === 'adjustable' ? CORNER_DECK_ADJUSTABLE_LENGTH : undefined;
}

/** Stable id of a component part: `${systemId}:${kind}:${length ?? ''}x${width ?? ''}`. */
export function componentPartId(systemId: string, kind: PartKind, length?: Cm, width?: Cm): string {
  return `${systemId}:${kind}:${length ?? ''}x${width ?? ''}`;
}

/** Parses an id of the form `${systemId}:${kind}:${length}x${width}` (length/width may be empty). */
export function parsePartId(partId: string): { systemId: string; kind: PartKind; length?: Cm; width?: Cm } | null {
  const m = /^(.*):([A-Za-z]+):(\d*)x(\d*)$/.exec(partId);
  if (!m) return null;
  const kind = m[2] as PartKind;
  if (kind !== 'field' && !COMPONENT_KINDS.includes(kind)) return null;
  return {
    systemId: m[1],
    kind,
    length: m[3] === '' ? undefined : Number(m[3]),
    width: m[4] === '' ? undefined : Number(m[4]),
  };
}

/** Display name of a part. */
export function partName(kind: PartKind, length?: Cm, width?: Cm): string {
  const l = length ?? '?';
  const w = width ?? '?';
  switch (kind) {
    case 'field': return `Feld ${l} × ${w}`;
    case 'frame': return `Stellrahmen ${DEFAULT_HEIGHT_PARAMS.levelHeight} × ${w}`;
    case 'guardrailPost': return `Geländerstütze ${w}`;
    case 'baseJack': return 'Fussspindel';
    case 'deck': return `Boden ${l} × ${w}`;
    case 'guardrail': return `Geländer ${l}`;
    case 'toeboard': return `Bordbrett ${l}`;
    case 'endGuardrail': return `Stirngeländer ${w}`;
    case 'endToeboard': return `Stirnbordbrett ${w}`;
    case 'diagonal': return `Diagonale ${l}`;
    case 'anchor': return 'Gerüstanker';
    case 'cornerDeck': return length === CORNER_DECK_ADJUSTABLE_LENGTH ? 'Eckboden verstellbar' : 'Rundrüstungsboden';
  }
}

const LAYHER_LENGTHS = new Set([73, 109, 157, 207, 257, 307]);
const pad = (n: Cm) => String(n).padStart(3, '0');

/**
 * Layher Blitz article numbers (docs/recherche/a-bauteile.md) for the parts of the built-in 'standard' system.
 * Choices: steel LW frame with outer guardrail boxes (1773.200 / 1782.200), Fussspindel 60 (4001.060), U-Stahlboden LW 32
 * (3883.*), Einzelgeländer steel (1724/1725.*), Längsbordbrett wood (1756/1757.*), Geländerstütze steel (1773.001 / 1782.001),
 * Stirngeländer steel (1725.073 / .109), Stirnbordbrett (1757.073 / .109), Vertikaldiagonale for height 200 (1736.*),
 * Eckboden verstellbar 3819.000, Rundrüstungsboden 3868.000 (docs/recherche/e-schraegwinklige-ecken.md section 7).
 * Anchors have no single article (depends on the Gerüsthalter length), so none is given.
 */
function layherArticle(kind: PartKind, length?: Cm, width?: Cm): string | undefined {
  const byWidth = (a73: string, a109: string) => (width === 73 ? a73 : width === 109 ? a109 : undefined);
  const known = length !== undefined && LAYHER_LENGTHS.has(length);
  switch (kind) {
    case 'frame': return byWidth('1773.200', '1782.200');
    case 'guardrailPost': return byWidth('1773.001', '1782.001');
    case 'endGuardrail': return byWidth('1725.073', '1725.109');
    case 'endToeboard': return byWidth('1757.073', '1757.109');
    case 'baseJack': return '4001.060';
    case 'deck': return known && width === DECK_BOARD_WIDTH ? `3883.${pad(length)}` : undefined;
    case 'guardrail': return known ? `${length < MIN_DIAGONAL_FIELD ? '1724' : '1725'}.${pad(length)}` : undefined;
    case 'toeboard': return known ? `${length < MIN_DIAGONAL_FIELD ? '1756' : '1757'}.${pad(length)}` : undefined;
    case 'diagonal': return known && length >= MIN_DIAGONAL_FIELD ? `1736.${pad(length)}` : undefined;
    case 'cornerDeck': return length === CORNER_DECK_ADJUSTABLE_LENGTH ? '3819.000' : length === undefined ? '3868.000' : undefined;
    default: return undefined;
  }
}

/** A component part type (id, name, article number for the standard system). */
export function makePart(systemId: string, kind: PartKind, length?: Cm, width?: Cm): PartType {
  const part: PartType = { id: componentPartId(systemId, kind, length, width), systemId, kind, name: partName(kind, length, width) };
  if (length !== undefined) part.length = length;
  if (width !== undefined) part.width = width;
  if (kind === 'frame') part.height = DEFAULT_HEIGHT_PARAMS.levelHeight;
  const articleNo = systemId === 'standard' ? layherArticle(kind, length, width) : undefined;
  if (articleNo) part.articleNo = articleNo;
  return part;
}

/** All component parts of a system (lengths/widths as given by the system). */
export function componentParts(system: ScaffoldSystem): PartType[] {
  const s = system.id;
  const out: PartType[] = [];
  for (const w of system.deckWidths) out.push(makePart(s, 'frame', undefined, w));
  for (const w of system.deckWidths) out.push(makePart(s, 'guardrailPost', undefined, w));
  out.push(makePart(s, 'baseJack'));
  for (const l of system.fieldLengths) out.push(makePart(s, 'deck', l, DECK_BOARD_WIDTH));
  for (const l of system.fieldLengths) out.push(makePart(s, 'guardrail', l));
  for (const l of system.fieldLengths) out.push(makePart(s, 'toeboard', l));
  for (const w of system.deckWidths) out.push(makePart(s, 'endGuardrail', undefined, w));
  for (const w of system.deckWidths) out.push(makePart(s, 'endToeboard', undefined, w));
  out.push(makePart(s, 'cornerDeck', CORNER_DECK_ADJUSTABLE_LENGTH));
  out.push(makePart(s, 'cornerDeck'));
  for (const l of system.fieldLengths) if (l >= MIN_DIAGONAL_FIELD) out.push(makePart(s, 'diagonal', l));
  out.push(makePart(s, 'anchor'));
  return out;
}

/** Key identifying a part by its properties (to match parts whose id differs from the generated one). */
export function partKey(p: { systemId: string; kind: PartKind; length?: Cm; width?: Cm }): string {
  return `${p.systemId}|${p.kind}|${p.length ?? ''}|${p.width ?? ''}`;
}

import type { Cm } from '../domain/types';

/** One fixed colour per field length (common lengths). Mid-tone colours that work on light and dark backgrounds. */
const FIXED: Record<number, string> = {
  73: '#8e6cd8', // violett
  109: '#2f9e8f', // petrol
  157: '#d9822b', // orange
  207: '#3b82c4', // blau
  257: '#c2457a', // magenta
  307: '#5a9a2e', // grün
};

/** Fallback palette for lengths of future systems. */
const FALLBACK = ['#b8860b', '#6b7fa8', '#a0522d', '#4a8f6a', '#9b5fa0', '#7a7a2e'];

/** Colour for a field length; stable for a given length. */
export function fieldColor(length: Cm): string {
  const fixed = FIXED[length];
  if (fixed) return fixed;
  const idx = Math.abs(Math.round(length)) % FALLBACK.length;
  return FALLBACK[idx];
}

/** Colour of corner decks (Eckboden / Rundrüstungsboden) in plan and iso view; distinct from all field colours. */
export const CORNER_DECK_COLOR = '#8a7448';

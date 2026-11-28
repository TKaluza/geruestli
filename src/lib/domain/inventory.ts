/**
 * Warehouse / stock model ("Lager").
 *
 * Today a stock part is a whole field (bay) of length × deck width. Later the
 * app models scaffold height/levels and real components (frames, decks,
 * guardrails, toe boards, diagonals, base jacks, anchors), where one field
 * consumes several parts and neighbouring fields share a frame. Parts
 * therefore carry a `kind`, and a replaceable bill-of-materials rule
 * (`BomRule`) turns a Plan into part demands.
 */
import type { Cm, Plan, ScaffoldConfig, ScaffoldSystem } from './types';

/**
 * Kind of stock part. 'field' = whole bay (mode 'fields'); the others are real components (mode 'components').
 * 'cornerDeck' = corner deck at skew outer corners (Eckboden verstellbar 3819.000, Rundrüstungsboden 3868.000).
 */
export type PartKind =
  | 'field' | 'frame' | 'deck' | 'guardrail' | 'toeboard' | 'diagonal' | 'baseJack' | 'anchor'
  | 'guardrailPost' | 'endGuardrail' | 'endToeboard' | 'cornerDeck';

/** A part type that can be held in stock, belonging to one scaffold system. */
export interface PartType {
  id: string;
  systemId: string;
  kind: PartKind;
  name: string;
  /** Field length / component length. */
  length?: Cm;
  /** Deck width. */
  width?: Cm;
  /** Reserved (frame height). */
  height?: Cm;
  /** Manufacturer article number (e.g. Layher Blitz). */
  articleNo?: string;
}

/** Stock of one part. count null = unlimited. */
export interface StockEntry { partId: string; count: number | null }

/** All systems, their part types and the stock held of each. */
export interface Inventory {
  systems: ScaffoldSystem[];
  parts: PartType[];
  stock: StockEntry[];
  /** Which parts the stock counts and which BOM is active; absent = 'fields'. */
  mode?: 'fields' | 'components';
}

/** How many of a part a plan needs. */
export interface PartDemand { partId: string; count: number }

/** Bill of materials: which parts a plan consumes. Extension point for the real component model (frames, decks, … depending on levels). */
export type BomRule = (plan: Plan, config: ScaffoldConfig, inventory: Inventory) => PartDemand[];

/** One part in a stock check. available null = unlimited; missing = max(0, needed − available). */
export interface StockLine { part: PartType; needed: number; available: number | null; missing: number }

/** Result of comparing a plan's demand with the stock. ok = totalMissing === 0. */
export interface StockCheck { lines: StockLine[]; ok: boolean; totalMissing: number }

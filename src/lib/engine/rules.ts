import type { CornerRule, RunRequirement, ScaffoldConfig, Wall } from '../domain/types';

/**
 * Default corner rule: the run covers exactly the wall and may overhang by up
 * to `maxOverhang`. No corner special cases yet.
 *
 * EXTENSION POINT: corner logic (extending runs around outer corners, shortening
 * at inner corners, wallGap/deckWidth offsets, start offsets) belongs in further
 * `CornerRule` implementations that can be passed to `buildPlan`.
 */
export const simpleRule: CornerRule = (wall: Wall, config: ScaffoldConfig): RunRequirement => ({
  wallId: wall.id,
  minLength: wall.length,
  maxLength: wall.length + config.maxOverhang,
  offsetStart: 0,
});

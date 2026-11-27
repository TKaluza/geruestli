/** Wand-Designer engine API: editing helpers, least-squares solver, conversion to an Outline. */

/** Max deviation (cm) above which the UI should warn. */
export const WARN_DEVIATION_CM = 10;

export { emptySketch, appendWall, closeChain, removeLastWall, sketchFromOutline, RIGHT_ANGLE_TOLERANCE_DEG } from './edit';
export {
  solveSketch, SIGMA_DISTANCE_CM, SIGMA_ANGLE_MEASURED_CM, SIGMA_ANGLE_ASSUMED_DEG, FIXED_SIGMA_FACTOR, RANK_TOL,
} from './solve';
export { sketchToOutline, openingCheck } from './outline';

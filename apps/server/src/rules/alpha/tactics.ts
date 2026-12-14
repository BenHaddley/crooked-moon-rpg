import type { Wall } from "../vision.js";
import { blocksVision, segmentsIntersect } from "../vision.js";

export type AttackValidationReason = "valid" | "out_of_range" | "line_of_effect_blocked";

/**
 * Alpha measures grid distance in squares and counts a diagonal as one
 * square, so Chebyshev distance is the shared movement/range primitive.
 */
export function squareDistance(from: { x: number; y: number }, to: { x: number; y: number }): number {
  return Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
}

export function hasLineOfEffect(from: { x: number; y: number }, to: { x: number; y: number }, walls: Wall[]): boolean {
  const origin = { x: from.x + 0.5, y: from.y + 0.5 };
  const destination = { x: to.x + 0.5, y: to.y + 0.5 };
  return !walls.some((wall) =>
    blocksVision(wall) && segmentsIntersect(origin, destination, { x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }),
  );
}

export function validateAttackTarget(options: {
  attacker: { x: number; y: number };
  target: { x: number; y: number };
  meleeRange: number | null;
  rangedRange: number | null;
  walls: Wall[];
}): AttackValidationReason {
  const range = options.rangedRange ?? options.meleeRange ?? 0;
  if (squareDistance(options.attacker, options.target) > range) return "out_of_range";
  if (!hasLineOfEffect(options.attacker, options.target, options.walls)) return "line_of_effect_blocked";
  return "valid";
}

// The core test-resolution engine - every check, attack, resistance roll,
// and casting in Alpha reduces to "roll 2d10, apply a characteristic and
// edges/banes, read off a tier." See wiki/alpha/Core-Rules.md ("Dice &
// tests"). This module is pure and character-agnostic on purpose: it knows
// nothing about where a characteristic value or an edge/bane count comes
// from, only how to turn them into a result. Everything downstream (attack
// resolution, resistance rolls, spellcasting) calls into this rather than
// reimplementing the tier/crit/doom math.
import { rollDice } from "../dice.js";

export type Tier = 1 | 2 | 3;

export interface TestOptions {
  /** The character's score for whichever characteristic applies (e.g. Agility for a Hide test), or 0 for a flat test. */
  characteristic?: number;
  /** Count of edges the creature has on this test - not pre-collapsed to net; cancellation against banes happens inside resolveTest. */
  edges?: number;
  /** Count of banes the creature has on this test. */
  banes?: number;
  /** A valid, already-consumed expertise use raises the resolved tier once. */
  expertise?: boolean;
}

export interface TestResult {
  /** The two raw d10 results, always in roll order. */
  rolls: [number, number];
  /** rolls[0] + rolls[1], with no modifiers - this is what crit/doom check against, never the modified total. */
  unmodifiedSum: number;
  /** unmodifiedSum + characteristic + any numeric edge/bane adjustment. */
  total: number;
  tier: Tier;
  /** Unmodified sum of 19 or 20 - forces tier 3 regardless of banes or other penalties. */
  isCrit: boolean;
  /** Unmodified sum of 2 or 3 - forces tier 1 regardless of edges, expertise, or other bonuses. */
  isDoom: boolean;
}

function tierFromTotal(total: number): Tier {
  if (total <= 11) return 1;
  if (total <= 16) return 2;
  return 3;
}

function clampTier(tier: number): Tier {
  return Math.min(3, Math.max(1, tier)) as Tier;
}

/**
 * Resolves edges/banes per the source rule: a single edge or bane is a ±2
 * numeric modifier; a *double* edge or bane (2 or more, however many
 * individually contribute) instead shifts the result tier by one step
 * rather than adding to the roll. Edges and banes cancel out one level at a
 * time first (an edge+a bane, or a double edge+a double bane, resolve as a
 * plain test with neither).
 */
function resolveEdgesAndBanes(edges: number, banes: number): { numericModifier: number; tierShift: number } {
  const edgeLevel = Math.min(2, Math.max(0, edges));
  const baneLevel = Math.min(2, Math.max(0, banes));
  const net = edgeLevel - baneLevel;

  if (net === 0) return { numericModifier: 0, tierShift: 0 };
  if (Math.abs(net) === 1) return { numericModifier: net > 0 ? 2 : -2, tierShift: 0 };
  return { numericModifier: 0, tierShift: net > 0 ? 1 : -1 };
}

export function resolveTest(options: TestOptions = {}): TestResult {
  const { characteristic = 0, edges = 0, banes = 0, expertise = false } = options;

  const roll = rollDice("2d10");
  if (!roll) throw new Error("Unexpected failure rolling 2d10");
  const [a, b] = roll.rolls;
  const unmodifiedSum = a + b;

  const isCrit = unmodifiedSum === 19 || unmodifiedSum === 20;
  const isDoom = unmodifiedSum === 2 || unmodifiedSum === 3;

  const { numericModifier, tierShift } = resolveEdgesAndBanes(edges, banes);
  const total = unmodifiedSum + characteristic + numericModifier;

  let tier: Tier;
  if (isDoom) {
    // "Regardless of edges, expertise, and other bonuses" - always tier 1.
    tier = 1;
  } else if (isCrit) {
    // "Regardless of banes or other penalties" - always tier 3.
    tier = 3;
  } else {
    tier = clampTier(tierFromTotal(total) + tierShift + (expertise ? 1 : 0));
  }

  return { rolls: [a, b], unmodifiedSum, total, tier, isCrit, isDoom };
}

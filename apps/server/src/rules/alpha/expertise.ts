// See wiki/alpha/Core-Rules.md ("Dice & tests" / expertise). Spending an
// expertise bumps a test's result up one tier, to a maximum of tier 3, once
// per test. Which expertise categories apply to which kind of test is a
// caller concern (an attack only accepts a weapon expertise, a casting only
// a spellcasting expertise, most other tests take a general expertise) -
// this module only knows the tier math, not a character's actual expertise
// list or remaining uses.
import type { Tier } from "./tests.js";

export type ExpertiseCategory = "general" | "spellcasting" | "weapon";

export function applyExpertise(tier: Tier): Tier {
  return Math.min(3, tier + 1) as Tier;
}

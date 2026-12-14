import { z } from "zod";

// Free-text for now, not a compendium reference - wiki/05-Combat-and-
// Exploration/5.5-Conditions.md hasn't been transcribed yet (still a
// stub), so there's no real compendium data to validate against. Once it
// is, this should switch to referencing compendium_entries the same way
// species/class/background already do (see rules/legacy/README-equivalent
// convention) rather than silently inventing a condition list now.
export const CharacterConditionSchema = z.object({
  id: z.string().uuid(),
  characterId: z.string().uuid(),
  name: z.string().min(1).max(80),
  source: z.string().max(200).nullable(),
  // "rounds" only counts down when something explicit decrements it (a GM
  // edit, for now - no automatic round-tracker exists yet) - see the
  // characterConditions schema comment in apps/server/src/db/schema.ts.
  durationType: z.enum(["rounds", "indefinite"]),
  remainingRounds: z.number().int().min(0).nullable(),
  appliedAt: z.string().datetime(),
});
export type CharacterCondition = z.infer<typeof CharacterConditionSchema>;

export const ApplyConditionInputSchema = z.object({
  name: z.string().min(1).max(80),
  source: z.string().max(200).nullable().default(null),
  durationType: z.enum(["rounds", "indefinite"]).default("indefinite"),
  remainingRounds: z.number().int().min(0).nullable().default(null),
});
export type ApplyConditionInput = z.infer<typeof ApplyConditionInputSchema>;

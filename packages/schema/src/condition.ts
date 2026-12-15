import { z } from "zod";

// A condition on a character. `name` is normally one of the 2024 SRD
// conditions (see CONDITION_NAMES in apps/server/src/rules/dnd/conditions.ts)
// but free text is allowed for Crooked Moon curses and GM rulings.
export const CharacterConditionSchema = z.object({
  id: z.string().uuid(),
  characterId: z.string().uuid(),
  name: z.string().min(1).max(80),
  source: z.string().max(200).nullable(),
  // "rounds" counts down when something decrements it (a GM edit).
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

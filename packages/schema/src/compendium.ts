import { z } from "zod";

export const CompendiumTypeSchema = z.enum([
  "species",
  "class",
  // The Crooked Moon addition: Folk Horror subclasses (Chapter 3).
  "subclass",
  "feat",
  "trait",
  "background",
  "spell",
  "item",
  "monster",
  "condition",
  // Playtest 2 additions - see rules/playtest2/ and docs/playtest2-
  // migration.md. "condition" above is reused as-is (already correct).
  // Kept for legacy characters; Crooked Moon data uses the types above.
  "rule",
  "expertise",
  "maneuver",
  "reaction",
  "encounter",
]);
export type CompendiumType = z.infer<typeof CompendiumTypeSchema>;

// A single unconditional bonus granted by a compendium entry, e.g. a species
// score raise or a background's skill proficiency.
export const GrantSchema = z.object({
  kind: z.string().min(1),
  // Free-form payload - shape depends on `kind` (e.g. { score, amount } for
  // score_raise, { skill } for skill_proficiency). Kept loose deliberately:
  // grant *kinds* are still being discovered as more wiki pages are
  // transcribed, and locking this down now would mean re-migrating data
  // every time a new kind shows up.
  params: z.record(z.string(), z.unknown()).default({}),
});
export type Grant = z.infer<typeof GrantSchema>;

// A player decision point granted by a compendium entry, e.g. "choose 1
// language" or "choose a secondary Art".
export const ChoiceSchema = z.object({
  kind: z.string().min(1),
  count: z.number().int().min(1).default(1),
  options: z.union([z.array(z.string()), z.literal("any")]),
  // Kind-specific metadata, e.g. { amount: 1 } for an ability_score_raise
  // choice. Same "loose on purpose" reasoning as Grant.params.
  params: z.record(z.string(), z.unknown()).default({}),
});
export type Choice = z.infer<typeof ChoiceSchema>;

export const CompendiumEntrySchema = z.object({
  id: z.string().min(1),
  type: CompendiumTypeSchema,
  slug: z.string().min(1),
  name: z.string().min(1),
  sourcePage: z.number().int().min(1).nullable(),
  wikiPageRef: z.string().nullable(),
  grants: z.array(GrantSchema).default([]),
  choices: z.array(ChoiceSchema).default([]),
  // Additional type-specific data (features, description, formulas, table
  // rows, etc.) that doesn't fit the grant/choice primitives cleanly yet.
  data: z.record(z.string(), z.unknown()).default({}),
});
export type CompendiumEntry = z.infer<typeof CompendiumEntrySchema>;

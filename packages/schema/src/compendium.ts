import { z } from "zod";

export const CompendiumTypeSchema = z.enum([
  "species",
  "class",
  "subclass",
  "feat",
  "background",
  "spell",
  "item",
  "monster",
  "condition",
  // Campaign-wide systems and reference tables (e.g. the Fated Tarot
  // Reading, Chaotic Curses, the Crooked Moon spell lists).
  "rule",
]);
export type CompendiumType = z.infer<typeof CompendiumTypeSchema>;

// A single unconditional bonus granted by a compendium entry, e.g. a species
// score raise or a background's skill proficiency.
export const GrantSchema = z.object({
  kind: z.string().min(1),
  // Free-form payload - shape depends on `kind`; see rules/FORMAT.md.
  params: z.record(z.string(), z.unknown()).default({}),
});
export type Grant = z.infer<typeof GrantSchema>;

// A player decision point granted by a compendium entry, e.g. "choose 1
// language" or "choose a +2/+1 ability score increase".
export const ChoiceSchema = z.object({
  kind: z.string().min(1),
  count: z.number().int().min(1).default(1),
  options: z.union([z.array(z.string()), z.literal("any")]),
  // Kind-specific metadata (see rules/FORMAT.md), e.g. { deferred: true }.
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
  // Type-specific data (features, stat blocks, spell details, tables); the
  // shape per type is documented in rules/FORMAT.md. Always has `source`
  // ("srd-5.2" or "crooked-moon") and `summary`.
  data: z.record(z.string(), z.unknown()).default({}),
});
export type CompendiumEntry = z.infer<typeof CompendiumEntrySchema>;

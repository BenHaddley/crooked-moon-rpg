import { z } from "zod";
import { CharacterConditionSchema } from "./condition.js";

// Alpha's three characteristics - see wiki/alpha/Core-Rules.md and
// apps/server/src/rules/alpha/characteristics.ts. Replaces the old six
// D&D-style scores (str/dex/con/int/wis/cha) entirely FOR LEGACY
// CHARACTERS. Crooked Moon characters (rulesetVersion "crooked-moon")
// use the six 5e ability scores below instead - The Crooked Moon is a
// D&D 5e folk-horror campaign, so its characters are built on the
// standard six scores with proficiency, saving throws, and skills.
export const CharacteristicNameSchema = z.enum(["strength", "agility", "mind"]);

// The six D&D abilities, by full name (matches the authored core data in
// scripts/crooked-moon/authored_data.py and rules/crooked-moon/).
export const AbilityNameSchema = z.enum([
  "strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma",
]);
export type AbilityName = z.infer<typeof AbilityNameSchema>;

export const AbilityScoresSchema = z.object({
  strength: z.number().int().min(1).max(30),
  dexterity: z.number().int().min(1).max(30),
  constitution: z.number().int().min(1).max(30),
  intelligence: z.number().int().min(1).max(30),
  wisdom: z.number().int().min(1).max(30),
  charisma: z.number().int().min(1).max(30),
});
export type AbilityScores = z.infer<typeof AbilityScoresSchema>;
export type CharacteristicName = z.infer<typeof CharacteristicNameSchema>;

export const AlphaCharacteristicsSchema = z.object({
  strength: z.number().int().min(-5).max(5),
  agility: z.number().int().min(-5).max(5),
  mind: z.number().int().min(-5).max(5),
});
export type AlphaCharacteristics = z.infer<typeof AlphaCharacteristicsSchema>;

export const CharacterSchema = z.object({
  id: z.string().uuid(),
  ownerUserId: z.string().uuid(),
  campaignId: z.string().uuid().nullable(),
  name: z.string().min(1).max(80),
  // Portrait/token image, uploaded separately (see UploadInputSchema in
  // this file and POST /api/uploads/image) - a plain URL string, not a
  // blob, same pattern as a scene's mapImage.
  image: z.string().nullable(),
  // Nullable - whether species/ancestry exists as an Alpha character-
  // creation concept at all is unresolved (see docs/alpha-rules-
  // migration.md). Not required to create a character.
  speciesId: z.string().min(1).nullable(),
  backgroundId: z.string().min(1).nullable(),
  strength: z.number().int().min(-5).max(5),
  agility: z.number().int().min(-5).max(5),
  mind: z.number().int().min(-5).max(5),
  // No formula yet for what these spend on or grant - blocked on the
  // Characters playtest booklet (docs/alpha-rebuild-roadmap.md Phase 8).
  unspentXp: z.number().int().min(0),
  totalXp: z.number().int().min(0),
  pendingXp: z.number().int().min(0),
  favor: z.number().int().min(0),
  // Stamina is the character's only health resource in Alpha - there is no
  // separate HP and no Mana/MP pool. No confirmed starting-value formula
  // yet (see Phase 8), so this is set directly at creation like Favor,
  // not computed.
  currentStamina: z.number().int().min(0),
  maxStamina: z.number().int().min(0),
  // Flat currency ("gc") - no denomination tiers, unlike the old
  // pp/gp/sp/cp system.
  currentGc: z.number().int().min(0),
  // Indices (0-9) into the Backpack row that are currently wounded - see
  // apps/web/src/components/CharacterInventoryPanel.vue. The slot stays
  // usable and any item there is untouched - a wounded slot that also
  // holds an item costs Speed -1 instead (see computed.speedPenalty). The
  // 2 hand/4 belt/10 backpack slot counts match Alpha's inventory rules
  // exactly (see wiki/alpha/Core-Rules.md), so this mechanic carries over
  // as-is.
  woundedBackpackSlots: z.array(z.number().int().min(0).max(9)),
  // "legacy" = created before the Playtest 2 schema migration, so its
  // characteristics/Stamina are unset column defaults rather than real
  // values - see CharactersView.vue/CharacterSheetView.vue's legacy badge.
  // "crooked-moon" = a D&D 5e character for The Crooked Moon campaign;
  // the dnd fields below are populated and the Alpha fields are inert.
  rulesetVersion: z.enum(["legacy", "playtest2", "crooked-moon"]),
  // --- Crooked Moon (5e) fields. All optional so legacy rows (which
  // predate migration 0031) still parse; crooked-moon rows always carry
  // them. Stored flat (str/dex/...) to keep the SQLite columns simple;
  // apps/server/src/rules/dnd/sheet.ts assembles AbilityScores. ---
  str: z.number().int().min(1).max(30).optional(),
  dex: z.number().int().min(1).max(30).optional(),
  con: z.number().int().min(1).max(30).optional(),
  int: z.number().int().min(1).max(30).optional(),
  wis: z.number().int().min(1).max(30).optional(),
  cha: z.number().int().min(1).max(30).optional(),
  currentHp: z.number().int().min(0).optional(),
  maxHp: z.number().int().min(0).optional(),
  temporaryHp: z.number().int().min(0).optional(),
  armorClassOverride: z.number().int().min(0).max(40).nullable().optional(),
  inspiration: z.boolean().optional(),
  deathSaveSuccesses: z.number().int().min(0).max(3).optional(),
  deathSaveFailures: z.number().int().min(0).max(3).optional(),
  hitDiceUsed: z.number().int().min(0).optional(),
  // Five-coin currency (migration 0031); currentGc above stays for
  // legacy characters.
  currencyCp: z.number().int().min(0).optional(),
  currencySp: z.number().int().min(0).optional(),
  currencyEp: z.number().int().min(0).optional(),
  currencyGp: z.number().int().min(0).optional(),
  currencyPp: z.number().int().min(0).optional(),
  // JSON snapshots chosen at creation (validated server-side against
  // the species/class/background grants) so the sheet never has to
  // re-derive choices.
  skillProficiencies: z.array(z.string()).optional(),
  skillExpertises: z.array(z.string()).optional(),
  languageProficiencies: z.array(z.string()).optional(),
  toolProficiencies: z.array(z.string()).optional(),
  weaponProficiencies: z.array(z.string()).optional(),
  armorProficiencies: z.array(z.string()).optional(),
  // Spell slugs (compendium "spell" entries) known/prepared.
  knownSpells: z.array(z.string()).optional(),
  preparedSpells: z.array(z.string()).optional(),
  // Remaining spell slots by level, e.g. { "1": 3, "2": 2 }; maxima are
  // computed from class + level (see rules/dnd/sheet.ts).
  spellSlotsRemaining: z.record(z.string(), z.number().int().min(0)).optional(),
  alignment: z.string().max(40).nullable().optional(),
  deity: z.string().max(80).nullable().optional(),
  lifecycleStatus: z.enum(["active", "dead", "retired"]),
  retirementBenefit: z.enum(["best_steward_ever", "crow_daddy", "generous_benefactor", "master_mentor", "work_with_my_hands"]).nullable(),
  retiredAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Character = z.infer<typeof CharacterSchema>;

// Whether "class" survives as an Alpha concept at all is as unresolved as
// species - this stays purely optional and structural (a character can
// have zero class-level rows) until the Characters booklet says otherwise.
export const ClassLevelSchema = z.object({
  classId: z.string().min(1),
  levels: z.number().int().min(1).max(20),
  // Crooked Moon Folk Horror subclass slug (or any compendium subclass),
  // chosen at character creation (level 3 in the book, recorded from
  // level 1 so the sheet can preview it).
  subclassId: z.string().min(1).nullable().optional(),
});
export type ClassLevel = z.infer<typeof ClassLevelSchema>;

// Crooked Moon (5e) character-creation payload. `abilities` are the BASE
// scores before the background increase; `abilityIncreases` (from the
// background's +2/+1 or +1/+1/+1) is applied server-side. Proficiency
// choices are validated server-side against species/class/background
// grants - anything outside the granted options is rejected.
export const DndCreateInputSchema = z.object({
  abilities: z.object({
    strength: z.number().int().min(1).max(20),
    dexterity: z.number().int().min(1).max(20),
    constitution: z.number().int().min(1).max(20),
    intelligence: z.number().int().min(1).max(20),
    wisdom: z.number().int().min(1).max(20),
    charisma: z.number().int().min(1).max(20),
  }),
  abilityMethod: z.enum(["point-buy", "standard-array", "manual"]).default("point-buy"),
  abilityIncreases: z.object({
    strength: z.number().int().min(0).max(2).optional(),
    dexterity: z.number().int().min(0).max(2).optional(),
    constitution: z.number().int().min(0).max(2).optional(),
    intelligence: z.number().int().min(0).max(2).optional(),
    wisdom: z.number().int().min(0).max(2).optional(),
    charisma: z.number().int().min(0).max(2).optional(),
  }).default({}),
  skillProficiencies: z.array(z.string().min(1)).default([]),
  skillExpertises: z.array(z.string().min(1)).default([]),
  languageProficiencies: z.array(z.string().min(1)).default([]),
  toolProficiencies: z.array(z.string().min(1)).default([]),
  spellsKnown: z.array(z.string().min(1)).default([]),
  spellsPrepared: z.array(z.string().min(1)).default([]),
  // Compendium item slugs bought with starting gold (validated server-side).
  equipmentSlugs: z.array(z.string().min(1)).default([]),
  goldCp: z.number().int().min(0).default(0),
  alignment: z.string().max(40).optional(),
  deity: z.string().max(80).optional(),
});
export type DndCreateInput = z.infer<typeof DndCreateInputSchema>;

export const CreateCharacterInputSchema = z.object({
  name: z.string().min(1).max(80),
  campaignId: z.string().uuid().nullable().optional(),
  image: z.string().nullable().optional(),
  speciesId: z.string().min(1).nullable().optional(),
  backgroundId: z.string().min(1).nullable().optional(),
  // Legacy Alpha characteristics. Optional/defaulted so Crooked Moon
  // creation can omit them; when `dnd` is present the character is a
  // crooked-moon character and these are stored inert (0/0/0).
  characteristics: AlphaCharacteristicsSchema.default({ strength: 0, agility: 0, mind: 0 }),
  classLevels: z.array(ClassLevelSchema).optional(),
  // Set directly, not computed - see the comment on CharacterSchema's
  // currentStamina/maxStamina.
  maxStamina: z.number().int().min(0).default(0),
  replacementOfferId: z.string().uuid().optional(),
  // Present => create a Crooked Moon (5e) character.
  dnd: DndCreateInputSchema.optional(),
});
export type CreateCharacterInput = z.infer<typeof CreateCharacterInputSchema>;

export const CharacterWithClassesSchema = CharacterSchema.extend({
  classLevels: z.array(ClassLevelSchema),
});
export type CharacterWithClasses = z.infer<typeof CharacterWithClassesSchema>;

// Alpha has no AC/proficiency-bonus/passive-perception/initiative-bonus
// concept (attacks and checks resolve directly off a raw characteristic
// through apps/server/src/rules/alpha/tests.ts, not a precomputed derived
// stat), so this stays mostly empty. The two fields below come from the
// wound mechanic (see WoundBackpackSlotInputSchema): a wounded Backpack
// slot that also holds an item costs Speed -1, and a character dies once
// all 10 Backpack slots are wounded - see loadCharacterSheet.
export const SpellcastingSummarySchema = z.object({
  classId: z.string(),
  ability: AbilityNameSchema,
  casterType: z.enum(["full", "half", "pact", "none"]),
  attackBonus: z.number().int(),
  saveDc: z.number().int(),
});
export type SpellcastingSummary = z.infer<typeof SpellcastingSummarySchema>;

export const ComputedSheetValuesSchema = z.object({
  speedPenalty: z.number().int().min(0).default(0),
  isDead: z.boolean().default(false),
  // --- Crooked Moon (5e) derived stats; present only for crooked-moon
  // characters (see apps/server/src/rules/dnd/sheet.ts). ---
  level: z.number().int().min(0).optional(),
  proficiencyBonus: z.number().int().min(0).optional(),
  abilityModifiers: z.record(z.string(), z.number().int()).optional(),
  savingThrowBonuses: z.record(z.string(), z.number().int()).optional(),
  skillBonuses: z.record(z.string(), z.number().int()).optional(),
  passivePerception: z.number().int().optional(),
  passiveInvestigation: z.number().int().optional(),
  initiativeBonus: z.number().int().optional(),
  armorClass: z.number().int().min(0).optional(),
  speed: z.number().int().min(0).optional(),
  carryingCapacity: z.number().int().min(0).optional(),
  spellcasting: z.array(SpellcastingSummarySchema).optional(),
  // Maximum spell slots by level for the character's classes/level.
  spellSlotMaxima: z.record(z.string(), z.number().int().min(0)).optional(),
  // Total Hit Dice available (per class, e.g. { d8: 3 }).
  hitDice: z.record(z.string(), z.number().int().min(0)).optional(),
});
export type ComputedSheetValues = z.infer<typeof ComputedSheetValuesSchema>;

export const CharacterSheetSchema = CharacterWithClassesSchema.extend({
  computed: ComputedSheetValuesSchema,
  conditions: z.array(CharacterConditionSchema),
});
export type CharacterSheet = z.infer<typeof CharacterSheetSchema>;

export const AdvancementTrackSchema = z.enum(["expertise_stamina", "characteristic"]);
export const AdvancementChoiceSchema = z.enum(["expertise_3", "stamina_2", "mixed", "strength", "agility", "mind", "stamina_fallback"]);
export const CharacterAdvancementSchema = z.object({
  id: z.string().uuid(),
  characterId: z.string().uuid(),
  track: AdvancementTrackSchema,
  threshold: z.number().int().positive(),
  choice: AdvancementChoiceSchema,
  characteristic: CharacteristicNameSchema.nullable(),
  staminaGained: z.number().int().min(0),
  expertiseUsesGained: z.number().int().min(0),
  createdAt: z.string().datetime(),
});
export type CharacterAdvancement = z.infer<typeof CharacterAdvancementSchema>;

export const ExpertiseCategorySchema = z.enum(["general", "spellcasting", "weapon"]);
export const CharacterExpertiseSchema = z.object({
  id: z.string().uuid(),
  characterId: z.string().uuid(),
  name: z.string().min(1).max(80),
  category: ExpertiseCategorySchema,
  currentUses: z.number().int().min(0),
  maxUses: z.number().int().min(1),
  advancementUses: z.number().int().min(0),
  source: z.enum(["background", "advancement"]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type CharacterExpertise = z.infer<typeof CharacterExpertiseSchema>;

export const AdvancementStateSchema = z.object({
  advancements: z.array(CharacterAdvancementSchema),
  expertises: z.array(CharacterExpertiseSchema),
  unallocatedExpertiseUses: z.number().int().min(0),
  availableExpertiseStaminaThresholds: z.array(z.number().int().positive()),
  availableCharacteristicThresholds: z.array(z.number().int().positive()),
  nextExpertiseStaminaThreshold: z.number().int().positive().nullable(),
  nextCharacteristicThreshold: z.number().int().positive().nullable(),
});
export type AdvancementState = z.infer<typeof AdvancementStateSchema>;

export const AllocateExpertiseInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  uses: z.number().int().min(1).max(20).default(1),
});
export const SpendExpertiseInputSchema = z.object({ uses: z.number().int().min(1).max(20).default(1) });
export const RetireCharacterInputSchema = z.object({
  benefit: z.enum(["best_steward_ever", "crow_daddy", "generous_benefactor", "master_mentor", "work_with_my_hands"]),
});
export const ReplacementBackgroundOfferSchema = z.object({
  id: z.string().uuid(),
  predecessorCharacterId: z.string().uuid(),
  ownerUserId: z.string().uuid(),
  campaignId: z.string().uuid().nullable(),
  backgroundIds: z.array(z.string().min(1)).min(1),
  rollCount: z.number().int().positive(),
  usedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type ReplacementBackgroundOffer = z.infer<typeof ReplacementBackgroundOfferSchema>;
export const CharacterTraitSchema = z.object({
  id: z.string().uuid(), characterId: z.string().uuid(), traitId: z.string().min(1),
  source: z.enum(["background", "purchased"]), xpSpent: z.number().int().min(0), createdAt: z.string().datetime(),
});
export type CharacterTrait = z.infer<typeof CharacterTraitSchema>;
export const BuyTraitInputSchema = z.object({ traitId: z.string().min(1) });

export const AwardXpInputSchema = z.object({ amount: z.number().int().positive(), reason: z.string().trim().min(1).max(180) });
export const ClaimAdvancementInputSchema = z.object({
  track: AdvancementTrackSchema,
  threshold: z.number().int().positive(),
  choice: AdvancementChoiceSchema,
});

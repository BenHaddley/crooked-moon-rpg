import { z } from "zod";
import { CharacterConditionSchema } from "./condition.js";

// D&D 5e (2024 rules) characters for The Crooked Moon. Rules logic lives in
// apps/server/src/rules/dnd/; content (species, classes, backgrounds, feats,
// spells, items) comes from the compendium (rules/srd-5.2 and
// rules/crooked-moon).

export const ABILITY_NAMES = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"] as const;
export const AbilityNameSchema = z.enum(ABILITY_NAMES);
export type AbilityName = z.infer<typeof AbilityNameSchema>;

export const ABILITY_ABBREVIATIONS: Record<AbilityName, string> = {
  strength: "STR", dexterity: "DEX", constitution: "CON", intelligence: "INT", wisdom: "WIS", charisma: "CHA",
};

export const SKILLS = {
  acrobatics: "dexterity",
  "animal-handling": "wisdom",
  arcana: "intelligence",
  athletics: "strength",
  deception: "charisma",
  history: "intelligence",
  insight: "wisdom",
  intimidation: "charisma",
  investigation: "intelligence",
  medicine: "wisdom",
  nature: "intelligence",
  perception: "wisdom",
  performance: "charisma",
  persuasion: "charisma",
  religion: "intelligence",
  "sleight-of-hand": "dexterity",
  stealth: "dexterity",
  survival: "wisdom",
} as const satisfies Record<string, AbilityName>;
export type SkillName = keyof typeof SKILLS;
export const SKILL_NAMES = Object.keys(SKILLS) as SkillName[];
export const SkillNameSchema = z.enum(SKILL_NAMES as [SkillName, ...SkillName[]]);

// 2024 rules: every character knows Common plus two languages from this list
// (or others the GM allows).
export const STANDARD_LANGUAGES = [
  "Common", "Common Sign Language", "Draconic", "Dwarvish", "Elvish", "Giant", "Gnomish", "Goblin", "Halfling", "Orc",
] as const;
export const RARE_LANGUAGES = [
  "Abyssal", "Celestial", "Deep Speech", "Druidic", "Infernal", "Primordial", "Sylvan", "Thieves' Cant", "Undercommon",
] as const;

export const AbilityScoresSchema = z.object({
  strength: z.number().int().min(1).max(30),
  dexterity: z.number().int().min(1).max(30),
  constitution: z.number().int().min(1).max(30),
  intelligence: z.number().int().min(1).max(30),
  wisdom: z.number().int().min(1).max(30),
  charisma: z.number().int().min(1).max(30),
});
export type AbilityScores = z.infer<typeof AbilityScoresSchema>;

export const AbilityIncreasesSchema = z.object({
  strength: z.number().int().min(0).max(2).optional(),
  dexterity: z.number().int().min(0).max(2).optional(),
  constitution: z.number().int().min(0).max(2).optional(),
  intelligence: z.number().int().min(0).max(2).optional(),
  wisdom: z.number().int().min(0).max(2).optional(),
  charisma: z.number().int().min(0).max(2).optional(),
});
export type AbilityIncreases = z.infer<typeof AbilityIncreasesSchema>;

// A feat the character has, with whatever it asked the player to choose
// (e.g. Ability Score Improvement's increases, Magic Initiate's spell list).
export const CharacterFeatSchema = z.object({
  slug: z.string().min(1),
  source: z.enum(["background", "species", "class", "level-up", "other"]),
  // Class level at which it was taken, for level-up feats.
  level: z.number().int().min(1).max(20).nullable().default(null),
  choices: z.record(z.string(), z.unknown()).default({}),
});
export type CharacterFeat = z.infer<typeof CharacterFeatSchema>;

export const CharacterSchema = z.object({
  id: z.string().uuid(),
  ownerUserId: z.string().uuid(),
  campaignId: z.string().uuid().nullable(),
  name: z.string().min(1).max(80),
  // Portrait/token image (see POST /api/uploads/image) - a plain URL.
  image: z.string().nullable(),
  speciesId: z.string().min(1).nullable(),
  backgroundId: z.string().min(1).nullable(),
  ...AbilityScoresSchema.shape,
  currentHp: z.number().int().min(0),
  maxHp: z.number().int().min(0),
  temporaryHp: z.number().int().min(0),
  armorClassOverride: z.number().int().min(0).max(40).nullable(),
  heroicInspiration: z.boolean(),
  deathSaveSuccesses: z.number().int().min(0).max(3),
  deathSaveFailures: z.number().int().min(0).max(3),
  exhaustion: z.number().int().min(0).max(6),
  // Hit Point Dice spent, by die size, e.g. { "d10": 2 }.
  hitDiceUsed: z.record(z.string(), z.number().int().min(0)),
  experiencePoints: z.number().int().min(0),
  currencyCp: z.number().int().min(0),
  currencySp: z.number().int().min(0),
  currencyEp: z.number().int().min(0),
  currencyGp: z.number().int().min(0),
  currencyPp: z.number().int().min(0),
  skillProficiencies: z.array(z.string()),
  skillExpertises: z.array(z.string()),
  savingThrowProficiencies: z.array(AbilityNameSchema),
  languageProficiencies: z.array(z.string()),
  toolProficiencies: z.array(z.string()),
  weaponProficiencies: z.array(z.string()),
  armorTraining: z.array(z.string()),
  feats: z.array(CharacterFeatSchema),
  // Spell slugs. knownSpells holds cantrips plus every leveled spell the
  // character can prepare from (a Wizard's spellbook); preparedSpells is the
  // subset currently prepared. Always-prepared spells (species, subclass)
  // are computed, not stored.
  knownSpells: z.array(z.string()),
  preparedSpells: z.array(z.string()),
  // Remaining spell slots by level, e.g. { "1": 3, "2": 2 }. Pact Magic
  // slots are tracked separately under "pact".
  spellSlotsRemaining: z.record(z.string(), z.number().int().min(0)),
  // Choices made at creation that the sheet needs later (species size and
  // spellcasting ability, chosen lineage, and so on).
  creationChoices: z.record(z.string(), z.unknown()),
  alignment: z.string().max(40).nullable(),
  notes: z.string().max(20000),
  lifecycleStatus: z.enum(["active", "dead"]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Character = z.infer<typeof CharacterSchema>;

export const ClassLevelSchema = z.object({
  classId: z.string().min(1),
  levels: z.number().int().min(1).max(20),
  subclassId: z.string().min(1).nullable().default(null),
});
export type ClassLevel = z.infer<typeof ClassLevelSchema>;

export const AbilityMethodSchema = z.enum(["point-buy", "standard-array", "manual"]);
export type AbilityMethod = z.infer<typeof AbilityMethodSchema>;

// Character creation (level 1). `abilities` are the base scores before the
// origin increase; `abilityIncreases` is the +2/+1 or +1/+1/+1 from the
// background (SRD) or species (Crooked Moon). Everything is validated
// server-side against the chosen species, class and background.
export const CreateCharacterInputSchema = z.object({
  name: z.string().min(1).max(80),
  campaignId: z.string().uuid().nullable().optional(),
  image: z.string().nullable().optional(),
  speciesId: z.string().min(1),
  backgroundId: z.string().min(1),
  classId: z.string().min(1),
  abilityMethod: AbilityMethodSchema.default("point-buy"),
  abilities: AbilityScoresSchema,
  abilityIncreases: AbilityIncreasesSchema.default({}),
  // Skills picked from the class's list (and any species/background picks).
  skillProficiencies: z.array(z.string().min(1)).default([]),
  // Two languages besides Common, plus any the species/background offers.
  languages: z.array(z.string().min(1)).default([]),
  toolProficiencies: z.array(z.string().min(1)).default([]),
  // Answers to species/background/feat decision points, keyed by a stable
  // name (e.g. "size", "speciesSpellcastingAbility", "originFeat",
  // "magicInitiateList").
  choices: z.record(z.string(), z.unknown()).default({}),
  // Starting equipment: option "A" (the listed kit) or "B" (gold), for the
  // class and the background separately.
  classEquipment: z.enum(["A", "B", "C"]).default("A"),
  backgroundEquipment: z.enum(["A", "B"]).default("A"),
  cantrips: z.array(z.string().min(1)).default([]),
  spells: z.array(z.string().min(1)).default([]),
  alignment: z.string().max(40).nullable().optional(),
});
export type CreateCharacterInput = z.infer<typeof CreateCharacterInputSchema>;

export const UpdateCharacterInputSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  image: z.string().nullable().optional(),
  campaignId: z.string().uuid().nullable().optional(),
  currentHp: z.number().int().min(0).optional(),
  maxHp: z.number().int().min(1).optional(),
  temporaryHp: z.number().int().min(0).optional(),
  armorClassOverride: z.number().int().min(0).max(40).nullable().optional(),
  heroicInspiration: z.boolean().optional(),
  deathSaveSuccesses: z.number().int().min(0).max(3).optional(),
  deathSaveFailures: z.number().int().min(0).max(3).optional(),
  exhaustion: z.number().int().min(0).max(6).optional(),
  currencyCp: z.number().int().min(0).optional(),
  currencySp: z.number().int().min(0).optional(),
  currencyEp: z.number().int().min(0).optional(),
  currencyGp: z.number().int().min(0).optional(),
  currencyPp: z.number().int().min(0).optional(),
  knownSpells: z.array(z.string().min(1)).optional(),
  preparedSpells: z.array(z.string().min(1)).optional(),
  spellSlotsRemaining: z.record(z.string(), z.number().int().min(0)).optional(),
  alignment: z.string().max(40).nullable().optional(),
  notes: z.string().max(20000).optional(),
  lifecycleStatus: z.enum(["active", "dead"]).optional(),
}).strict();
export type UpdateCharacterInput = z.infer<typeof UpdateCharacterInputSchema>;

export const LevelUpInputSchema = z.object({
  classId: z.string().min(1),
  hitPoints: z.enum(["average", "roll"]).default("average"),
  // Required when the new class level is the class's subclass level.
  subclassId: z.string().min(1).optional(),
  // Required when the new class level grants Ability Score Improvement
  // (or Epic Boon): the feat taken, and its choices.
  feat: z.object({
    slug: z.string().min(1),
    abilityIncreases: AbilityIncreasesSchema.default({}),
    choices: z.record(z.string(), z.unknown()).default({}),
  }).optional(),
  // Spells learned at this level (cantrips and leveled spells).
  newSpells: z.array(z.string().min(1)).default([]),
  // First level in a new class: skill picks the multiclass grants, if any.
  skillProficiencies: z.array(z.string().min(1)).default([]),
});
export type LevelUpInput = z.infer<typeof LevelUpInputSchema>;

export const ShortRestInputSchema = z.object({
  // Hit Point Dice to spend, by die size, e.g. { "d8": 2 }.
  hitDice: z.record(z.string(), z.number().int().min(0).max(20)).default({}),
});
export type ShortRestInput = z.infer<typeof ShortRestInputSchema>;

export const AwardXpInputSchema = z.object({
  amount: z.number().int().positive(),
  reason: z.string().trim().max(180).default(""),
});

export const DamageInputSchema = z.object({
  amount: z.number().int().min(0),
  // Optional damage type; resistance/vulnerability is applied when known.
  type: z.string().max(40).optional(),
  critical: z.boolean().default(false),
});
export const HealInputSchema = z.object({ amount: z.number().int().min(0) });
export const TemporaryHpInputSchema = z.object({ amount: z.number().int().min(0) });

export const CharacterWithClassesSchema = CharacterSchema.extend({
  classLevels: z.array(ClassLevelSchema),
});
export type CharacterWithClasses = z.infer<typeof CharacterWithClassesSchema>;

export const SpellcastingSummarySchema = z.object({
  classId: z.string(),
  ability: AbilityNameSchema,
  casterType: z.enum(["full", "half", "pact", "none"]),
  attackBonus: z.number().int(),
  saveDc: z.number().int(),
  cantripsKnown: z.number().int().min(0),
  preparedSpells: z.number().int().min(0),
});
export type SpellcastingSummary = z.infer<typeof SpellcastingSummarySchema>;

export const SheetAttackSchema = z.object({
  inventoryItemId: z.string().nullable(),
  name: z.string(),
  attackBonus: z.number().int(),
  damage: z.string(),
  damageType: z.string().nullable(),
  range: z.string().nullable(),
  properties: z.array(z.string()),
  mastery: z.string().nullable(),
  ability: AbilityNameSchema,
  proficient: z.boolean(),
});
export type SheetAttack = z.infer<typeof SheetAttackSchema>;

export const ComputedSheetValuesSchema = z.object({
  level: z.number().int().min(0),
  proficiencyBonus: z.number().int().min(0),
  abilityModifiers: z.record(z.string(), z.number().int()),
  savingThrowBonuses: z.record(z.string(), z.number().int()),
  skillBonuses: z.record(z.string(), z.number().int()),
  passivePerception: z.number().int(),
  passiveInsight: z.number().int(),
  passiveInvestigation: z.number().int(),
  initiativeBonus: z.number().int(),
  armorClass: z.number().int().min(0),
  speed: z.number().int().min(0),
  size: z.string(),
  darkvision: z.number().int().min(0),
  carryingCapacity: z.number().int().min(0),
  carriedWeight: z.number().min(0),
  attacks: z.array(SheetAttackSchema),
  spellcasting: z.array(SpellcastingSummarySchema),
  // Maximum spell slots by level ("1".."9", plus "pact" for Pact Magic).
  spellSlotMaxima: z.record(z.string(), z.number().int().min(0)),
  pactSlotLevel: z.number().int().min(0),
  // Spells always prepared from species/subclass/feats, by slug.
  alwaysPreparedSpells: z.array(z.string()),
  // Total Hit Point Dice by die size and how many remain.
  hitDice: z.record(z.string(), z.number().int().min(0)),
  hitDiceRemaining: z.record(z.string(), z.number().int().min(0)),
  // XP threshold for the next level, or null at level 20.
  nextLevelXp: z.number().int().nullable(),
  canLevelUp: z.boolean(),
  isDying: z.boolean(),
  isStable: z.boolean(),
  isDead: z.boolean(),
});
export type ComputedSheetValues = z.infer<typeof ComputedSheetValuesSchema>;

export const CharacterSheetSchema = CharacterWithClassesSchema.extend({
  computed: ComputedSheetValuesSchema,
  conditions: z.array(CharacterConditionSchema),
});
export type CharacterSheet = z.infer<typeof CharacterSheetSchema>;

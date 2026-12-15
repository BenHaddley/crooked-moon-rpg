import type { AbilityName, AbilityScores, CharacterFeat, CharacterWithClasses, ClassLevel, CompendiumEntry, LevelUpInput } from "@crooked-moon/schema";
import { SKILL_NAMES } from "@crooked-moon/schema";
import { rollDie } from "../dice.js";
import { ABILITY_NAMES, ABILITY_SCORE_CAP, EPIC_BOON_ABILITY_CAP, abilityModifier, unique } from "./core.js";
import { classData, featData, spellData, subclassData, type ClassData, type ContentRepo } from "./content.js";
import { RulesError } from "./creation.js";
import { cantripsKnown, maxSpellLevelForClass, preparedSpellCount, spellSlotMaxima } from "./spellcasting.js";
import { totalLevel } from "./sheet.js";

// Proficiencies gained when taking a first level in a class as a multiclass
// (2024 Multiclassing rules).
export const MULTICLASS_PROFICIENCIES: Readonly<Record<string, { armor?: string[]; weapons?: string[]; tools?: string[]; skills?: number }>> = {
  barbarian: { armor: ["shields"], weapons: ["martial"] },
  bard: { armor: ["light"], skills: 1, tools: ["Musical Instrument"] },
  cleric: { armor: ["light", "medium", "shields"] },
  druid: { armor: ["light", "shields"] },
  fighter: { armor: ["light", "medium", "shields"], weapons: ["martial"] },
  monk: {},
  paladin: { armor: ["light", "medium", "shields"], weapons: ["martial"] },
  ranger: { armor: ["light", "medium", "shields"], weapons: ["martial"], skills: 1 },
  rogue: { armor: ["light"], skills: 1, tools: ["Thieves' Tools"] },
  sorcerer: {},
  warlock: { armor: ["light"] },
  wizard: {},
};

// Classes whose multiclass prerequisite is any one of their primary
// abilities at 13+, rather than all of them.
const ANY_PRIMARY_ABILITY = new Set(["fighter"]);

function meetsPrimary(slug: string, data: ClassData, scores: AbilityScores): boolean {
  const checks = data.primaryAbility.map((a) => scores[a] >= 13);
  return ANY_PRIMARY_ABILITY.has(slug) ? checks.some(Boolean) : checks.every(Boolean);
}

function featureLevels(data: ClassData, name: string): number[] {
  const f = data.features.find((x) => x.name === name);
  if (!f) return [];
  return f.levels ?? (f.level ? [f.level] : []);
}

export function grantsFeatAt(data: ClassData, classLevel: number): "asi" | "epic-boon" | null {
  if (featureLevels(data, "Epic Boon").includes(classLevel)) return "epic-boon";
  if (featureLevels(data, "Ability Score Improvement").includes(classLevel)) return "asi";
  return null;
}

export interface LevelUpResult {
  classLevels: ClassLevel[];
  abilities: AbilityScores;
  hpGained: number;
  maxHp: number;
  currentHp: number;
  feats: CharacterFeat[];
  knownSpells: string[];
  preparedSpells: string[];
  spellSlotsRemaining: Record<string, number>;
  skillProficiencies: string[];
  armorTraining: string[];
  weaponProficiencies: string[];
  toolProficiencies: string[];
  hitDieRoll: number | null;
}

function applyFeatIncreases(scores: AbilityScores, increases: Partial<Record<AbilityName, number>>, feat: CompendiumEntry): AbilityScores {
  const entries = Object.entries(increases).filter(([, v]) => (v ?? 0) > 0) as [AbilityName, number][];
  const total = entries.reduce((s, [, v]) => s + v, 0);
  const category = featData(feat).category;
  const isAsi = feat.slug === "ability-score-improvement";
  if (isAsi && (total !== 2 || entries.some(([, v]) => v > 2))) throw new RulesError("Ability Score Improvement: +2 to one ability or +1 to two");
  if (!isAsi && total > 1) throw new RulesError(`${feat.name} raises at most one ability by 1`);
  const cap = category === "epic-boon" ? EPIC_BOON_ABILITY_CAP : ABILITY_SCORE_CAP;
  const out = { ...scores };
  for (const [ability, amount] of entries) {
    if (out[ability] + amount > cap) throw new RulesError(`${ability} can't go above ${cap}`);
    out[ability] += amount;
  }
  return out;
}

export async function levelUp(character: CharacterWithClasses, input: LevelUpInput, content: ContentRepo): Promise<LevelUpResult> {
  const level = totalLevel(character);
  if (level >= 20) throw new RulesError("Already level 20");
  const klass = await content.get("class", input.classId);
  if (!klass) throw new RulesError(`Unknown class ${input.classId}`);
  const data = classData(klass);
  const scores: AbilityScores = Object.fromEntries(ABILITY_NAMES.map((a) => [a, character[a]])) as AbilityScores;

  const classLevels = character.classLevels.map((cl) => ({ ...cl }));
  let entry = classLevels.find((cl) => cl.classId === klass.id);
  let skillProficiencies = [...character.skillProficiencies];
  let armorTraining = [...character.armorTraining];
  let weaponProficiencies = [...character.weaponProficiencies];
  let toolProficiencies = [...character.toolProficiencies];

  if (!entry) {
    // Multiclassing: 13+ in the primary abilities of every current class and the new one.
    for (const cl of classLevels) {
      const existing = await content.get("class", cl.classId);
      if (existing && !meetsPrimary(existing.slug, classData(existing), scores)) {
        throw new RulesError(`Multiclassing needs 13+ in ${classData(existing).primaryAbility.join(" and ")} for ${existing.name}`);
      }
    }
    if (!meetsPrimary(klass.slug, data, scores)) throw new RulesError(`Multiclassing into ${klass.name} needs 13+ in ${data.primaryAbility.join(" and ")}`);
    const gains = MULTICLASS_PROFICIENCIES[klass.slug] ?? {};
    armorTraining = unique([...armorTraining, ...(gains.armor ?? [])]);
    weaponProficiencies = unique([...weaponProficiencies, ...(gains.weapons ?? [])]);
    toolProficiencies = unique([...toolProficiencies, ...(gains.tools ?? [])]);
    const newSkills = input.skillProficiencies.filter((s) => !skillProficiencies.includes(s));
    const allowed = klass.slug === "bard" ? SKILL_NAMES : data.skillChoices.options;
    if (newSkills.length > (gains.skills ?? 0) || newSkills.some((s) => !(allowed as readonly string[]).includes(s))) {
      throw new RulesError(`Multiclassing into ${klass.name} grants ${gains.skills ?? 0} skill(s) from its list`);
    }
    skillProficiencies = unique([...skillProficiencies, ...newSkills]);
    entry = { classId: klass.id, levels: 0, subclassId: null };
    classLevels.push(entry);
  }
  entry.levels += 1;
  const classLevel = entry.levels;

  // Subclass.
  if (classLevel === data.subclassLevel) {
    if (!input.subclassId) throw new RulesError(`Choose a ${klass.name} subclass`);
    const sub = await content.get("subclass", input.subclassId);
    if (!sub || subclassData(sub).class !== klass.slug) throw new RulesError(`That isn't a ${klass.name} subclass`);
    entry.subclassId = sub.id;
  } else if (input.subclassId) {
    throw new RulesError(`${klass.name}s choose a subclass at level ${data.subclassLevel}`);
  }

  // Feat (Ability Score Improvement or Epic Boon).
  let abilities = scores;
  const feats = [...character.feats];
  const featKind = grantsFeatAt(data, classLevel);
  if (featKind) {
    if (!input.feat) throw new RulesError(featKind === "epic-boon" ? "Choose an Epic Boon feat" : "Choose a feat (or Ability Score Improvement)");
    const feat = await content.get("feat", input.feat.slug);
    if (!feat) throw new RulesError(`Unknown feat ${input.feat.slug}`);
    const fd = featData(feat);
    const allowed = featKind === "epic-boon" ? ["epic-boon", "general", "dark-bargain"] : ["general", "origin", "fighting-style", "dark-bargain"];
    if (!allowed.includes(fd.category)) throw new RulesError(`${feat.name} can't be taken at this level`);
    if (!fd.repeatable && feat.slug !== "ability-score-improvement" && feats.some((f) => f.slug === feat.slug)) throw new RulesError(`You already have ${feat.name}`);
    abilities = applyFeatIncreases(scores, input.feat.abilityIncreases, feat);
    feats.push({ slug: feat.slug, source: "level-up", level: classLevel, choices: { ...input.feat.choices, abilityIncreases: input.feat.abilityIncreases } });
  } else if (input.feat) {
    throw new RulesError(`${klass.name} level ${classLevel} doesn't grant a feat`);
  }

  // Hit points: Con modifier applies to the new level; raising Con also
  // raises HP for every earlier level.
  const hitDieRoll = input.hitPoints === "roll" ? rollDie(data.hitDie) : null;
  const base = hitDieRoll ?? Math.floor(data.hitDie / 2) + 1;
  const conDelta = abilityModifier(abilities.constitution) - abilityModifier(scores.constitution);
  const hpGained = Math.max(1, base + abilityModifier(abilities.constitution)) + conDelta * level;
  const maxHp = character.maxHp + hpGained;
  const currentHp = Math.min(maxHp, character.currentHp + hpGained);

  // New spells.
  let knownSpells = [...character.knownSpells];
  const newLeveledSlugs: string[] = [];
  if (input.newSpells.length) {
    if (data.casterType === "none") throw new RulesError(`${klass.name}s don't learn spells`);
    const list = await content.spellListFor(klass.slug);
    const maxLevel = maxSpellLevelForClass(data, classLevel);
    const spells = await content.getMany(input.newSpells.map((s) => `spell.${s.replace(/^spell\./, "")}`));
    let newCantrips = 0;
    let newLeveled = 0;
    for (const raw of input.newSpells) {
      const slug = raw.replace(/^spell\./, "");
      const spell = spells.get(`spell.${slug}`);
      if (!spell) throw new RulesError(`Unknown spell ${slug}`);
      if (!list.has(slug)) throw new RulesError(`${spell.name} isn't on the ${klass.name} spell list`);
      const lvl = spellData(spell).level;
      if (lvl > maxLevel) throw new RulesError(`${spell.name} is too high level`);
      if (lvl === 0) newCantrips += 1;
      else {
        newLeveled += 1;
        newLeveledSlugs.push(slug);
      }
    }
    const cantripGain = cantripsKnown(data, classLevel) - cantripsKnown(data, classLevel - 1);
    const leveledGain = klass.slug === "wizard" ? 2 : Math.max(0, preparedSpellCount(data, classLevel) - preparedSpellCount(data, classLevel - 1));
    if (newCantrips > Math.max(0, cantripGain)) throw new RulesError(`You learn ${Math.max(0, cantripGain)} new cantrip(s) at this level`);
    if (newLeveled > leveledGain) throw new RulesError(`You gain ${leveledGain} new spell(s) at this level`);
    knownSpells = unique([...knownSpells, ...input.newSpells.map((s) => s.replace(/^spell\./, ""))]);
  }
  // Wizards add new spells to the spellbook and prepare them on a rest;
  // other casters prepare new spells straight away.
  const preparedSpells = klass.slug === "wizard" ? character.preparedSpells : unique([...character.preparedSpells, ...newLeveledSlugs]);

  // Spell slots: new maxima, gaining any newly added slots.
  const classes = new Map<string, CompendiumEntry>();
  for (const cl of classLevels) {
    const e = await content.get("class", cl.classId);
    if (e) classes.set(cl.classId, e);
  }
  const before = spellSlotMaxima(character.classLevels, classes).maxima;
  const after = spellSlotMaxima(classLevels, classes).maxima;
  const spellSlotsRemaining: Record<string, number> = {};
  for (const [key, max] of Object.entries(after)) {
    const gained = max - (before[key] ?? 0);
    spellSlotsRemaining[key] = Math.min(max, (character.spellSlotsRemaining[key] ?? 0) + Math.max(0, gained));
  }

  return {
    classLevels,
    abilities,
    hpGained,
    maxHp,
    currentHp,
    feats,
    knownSpells,
    preparedSpells,
    spellSlotsRemaining,
    skillProficiencies,
    armorTraining,
    weaponProficiencies,
    toolProficiencies,
    hitDieRoll,
  };
}

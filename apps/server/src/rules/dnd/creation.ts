import {
  SKILL_NAMES,
  type AbilityName,
  type AbilityScores,
  type CharacterFeat,
  type Choice,
  type CompendiumEntry,
  type CreateCharacterInput,
} from "@crooked-moon/schema";
import {
  ABILITY_NAMES,
  ABILITY_SCORE_CAP,
  POINT_BUY_BUDGET,
  POINT_BUY_COSTS,
  STANDARD_ARRAY,
  abilityModifier,
  isAbilityName,
  unique,
} from "./core.js";
import { backgroundData, classData, featData, speciesData, spellData, type ContentRepo } from "./content.js";
import { buildItemNameIndex, equipmentOptions, parseEquipmentList, type StartingItem } from "./equipment.js";
import { cantripsKnown, maxSpellLevelForClass, preparedSpellCount, spellSlotMaxima, wizardSpellbookSize } from "./spellcasting.js";

export class RulesError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
  }
}

export interface CreationResult {
  values: {
    speciesId: string;
    backgroundId: string;
    abilities: AbilityScores;
    maxHp: number;
    savingThrowProficiencies: AbilityName[];
    skillProficiencies: string[];
    languageProficiencies: string[];
    toolProficiencies: string[];
    weaponProficiencies: string[];
    armorTraining: string[];
    feats: CharacterFeat[];
    knownSpells: string[];
    preparedSpells: string[];
    spellSlotsRemaining: Record<string, number>;
    currencyGp: number;
    creationChoices: Record<string, unknown>;
  };
  classId: string;
  items: StartingItem[];
}

export function validateBaseAbilities(method: CreateCharacterInput["abilityMethod"], abilities: AbilityScores): void {
  const scores = ABILITY_NAMES.map((a) => abilities[a]);
  if (method === "point-buy") {
    if (scores.some((s) => s < 8 || s > 15)) throw new RulesError("Point buy scores must be between 8 and 15");
    const cost = scores.reduce((sum, s) => sum + POINT_BUY_COSTS[s]!, 0);
    if (cost > POINT_BUY_BUDGET) throw new RulesError(`Point buy costs ${cost} points; the budget is ${POINT_BUY_BUDGET}`);
  } else if (method === "standard-array") {
    const sorted = [...scores].sort((a, b) => b - a);
    if (sorted.join(",") !== STANDARD_ARRAY.join(",")) throw new RulesError("Standard array must use 15, 14, 13, 12, 10 and 8 once each");
  } else if (scores.some((s) => s < 3 || s > 18)) {
    throw new RulesError("Rolled or manual scores must be between 3 and 18");
  }
}

// The +2/+1 or +1/+1/+1 origin increase. The SRD puts it on the background;
// The Crooked Moon puts it on the species (backgrounds list no abilities).
export function originAbilityOptions(species: CompendiumEntry, background: CompendiumEntry): AbilityName[] {
  const fromBackground = backgroundData(background).abilityScores ?? [];
  if (fromBackground.length) return fromBackground;
  const choice = species.choices.find((c) => c.kind === "ability_score_increase");
  if (choice && Array.isArray(choice.options)) return choice.options.filter(isAbilityName);
  return [...ABILITY_NAMES];
}

export function applyOriginIncreases(base: AbilityScores, increases: Partial<Record<AbilityName, number>>, allowed: AbilityName[]): AbilityScores {
  const entries = Object.entries(increases).filter(([, v]) => (v ?? 0) > 0) as [AbilityName, number][];
  for (const [ability] of entries) {
    if (!allowed.includes(ability)) throw new RulesError(`Your origin can't increase ${ability}`);
  }
  const pattern = entries.map(([, v]) => v).sort((a, b) => b - a).join(",");
  if (pattern !== "2,1" && pattern !== "1,1,1") throw new RulesError("Choose +2 and +1 to two abilities, or +1 to three abilities");
  const out = { ...base };
  for (const [ability, amount] of entries) out[ability] = Math.min(ABILITY_SCORE_CAP, out[ability] + amount);
  return out;
}

interface Pool { label: string; options: Set<string>; count: number; required: boolean }

// Assigns each pick to a pool that offers it (backtracking; pools are tiny).
function assignPicks(picks: string[], pools: Pool[]): boolean {
  const remaining = pools.map((p) => p.count);
  const place = (i: number): boolean => {
    if (i === picks.length) return true;
    for (let p = 0; p < pools.length; p += 1) {
      if (remaining[p]! > 0 && pools[p]!.options.has(picks[i]!)) {
        remaining[p]! -= 1;
        if (place(i + 1)) return true;
        remaining[p]! += 1;
      }
    }
    return false;
  };
  return place(0);
}

function choiceOptions(choice: Choice, all: readonly string[]): Set<string> {
  return new Set(choice.options === "any" ? all : choice.options);
}

function isDeferred(choice: Choice): boolean {
  return choice.params?.deferred === true;
}

function normalizeLanguage(value: string): string {
  return value.trim().replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function buildNewCharacter(input: CreateCharacterInput, content: ContentRepo): Promise<CreationResult> {
  const species = await content.get("species", input.speciesId);
  if (!species) throw new RulesError(`Unknown species ${input.speciesId}`);
  const background = await content.get("background", input.backgroundId);
  if (!background) throw new RulesError(`Unknown background ${input.backgroundId}`);
  const klass = await content.get("class", input.classId);
  if (!klass) throw new RulesError(`Unknown class ${input.classId}`);
  const sp = speciesData(species);
  const bg = backgroundData(background);
  const cls = classData(klass);
  const choices: Record<string, unknown> = { ...input.choices };

  // Ability scores.
  validateBaseAbilities(input.abilityMethod, input.abilities);
  const abilities = applyOriginIncreases(input.abilities, input.abilityIncreases, originAbilityOptions(species, background));

  // Species decisions.
  if (sp.size.length > 1) {
    if (typeof choices.size !== "string" || !sp.size.includes(choices.size)) throw new RulesError(`Choose a size: ${sp.size.join(" or ")}`);
  } else {
    choices.size = sp.size[0] ?? "Medium";
  }
  const lineage = species.choices.find((c) => c.kind === "lineage");
  if (lineage && (typeof choices.lineage !== "string" || !choiceOptions(lineage, []).has(choices.lineage))) {
    throw new RulesError(`Choose your ${String(lineage.params?.trait ?? "lineage")}: ${(lineage.options as string[]).join(", ")}`);
  }
  if (sp.spellcastingAbility?.length) {
    const pick = choices.speciesSpellcastingAbility;
    if (sp.spellcastingAbility.length === 1) choices.speciesSpellcastingAbility = sp.spellcastingAbility[0];
    else if (typeof pick !== "string" || !sp.spellcastingAbility.includes(pick as AbilityName)) {
      throw new RulesError(`Choose your ${species.name} spellcasting ability: ${sp.spellcastingAbility.join(", ")}`);
    }
  }

  // Skills.
  const originChoices = [...species.choices, ...background.choices];
  const grantedSkills = unique([
    ...(bg.skillProficiencies ?? []),
    ...[...species.grants, ...background.grants].filter((g) => g.kind === "skill_proficiency").map((g) => String(g.params.skill)),
  ]);
  const skillPools: Pool[] = [{ label: `${klass.name} skills`, options: new Set(cls.skillChoices.options), count: cls.skillChoices.count, required: true }];
  for (const c of originChoices) {
    if (c.kind === "skill_proficiency") skillPools.push({ label: "origin skill", options: choiceOptions(c, SKILL_NAMES), count: c.count, required: !isDeferred(c) });
    if (c.kind === "skill_or_tool_proficiency" && Array.isArray(c.options)) {
      const opts = c.options.filter((o) => o.startsWith("skill:")).map((o) => o.slice(6));
      skillPools.push({ label: "origin skill or tool", options: new Set(opts), count: c.count, required: false });
    }
  }
  const picks = unique(input.skillProficiencies).filter((s) => !grantedSkills.includes(s));
  for (const s of picks) if (!(SKILL_NAMES as string[]).includes(s)) throw new RulesError(`Unknown skill ${s}`);
  if (!assignPicks(picks, skillPools)) throw new RulesError("Those skill choices aren't allowed by your class, species and background");
  const requiredSkillPicks = skillPools.filter((p) => p.required).reduce((sum, p) => sum + p.count, 0);
  if (picks.length < requiredSkillPicks) throw new RulesError(`Choose ${requiredSkillPicks} skills (you chose ${picks.length})`);
  const skillOrToolUsedAsSkill = Math.max(0, picks.length - skillPools.filter((p) => p.label !== "origin skill or tool").reduce((s, p) => s + p.count, 0));

  // Languages: Common, two more, plus whatever species/background grant or offer.
  const grantedLanguages = [...species.grants, ...background.grants]
    .filter((g) => g.kind === "language")
    .map((g) => normalizeLanguage(String(g.params.language)));
  const languageChoiceCount = 2 + originChoices.filter((c) => c.kind === "language").reduce((s, c) => s + c.count, 0);
  const fixedLanguages = unique(["Common", ...grantedLanguages]);
  const chosenLanguages = unique(input.languages.map(normalizeLanguage)).filter((l) => !fixedLanguages.includes(l));
  if (chosenLanguages.length > languageChoiceCount) throw new RulesError(`Choose at most ${languageChoiceCount} languages besides Common`);

  // Tools.
  const bgTool = bg.toolProficiency;
  const fixedTools = [...cls.toolProficiencies];
  let toolChoiceCount = originChoices.filter((c) => c.kind === "tool_proficiency").reduce((s, c) => s + c.count, 0);
  if (bgTool && /^choose/i.test(bgTool)) toolChoiceCount = Math.max(toolChoiceCount, 1);
  else if (bgTool) fixedTools.push(bgTool);
  for (const c of originChoices) if (c.kind === "skill_or_tool_proficiency") toolChoiceCount += Math.max(0, c.count - skillOrToolUsedAsSkill);
  for (const g of [...species.grants, ...background.grants]) if (g.kind === "tool_proficiency") fixedTools.push(String(g.params.tool));
  const chosenTools = unique(input.toolProficiencies).filter((t) => !fixedTools.includes(t));
  if (chosenTools.length > toolChoiceCount) throw new RulesError(`Choose at most ${toolChoiceCount} tool proficiencies`);

  // Origin feat.
  let featSlug = bg.feat;
  if (!featSlug) {
    const featChoice = background.choices.find((c) => c.kind === "feat");
    const pick = choices.originFeat;
    if (featChoice) {
      if (typeof pick !== "string" || !choiceOptions(featChoice, []).has(pick)) throw new RulesError(`Choose an origin feat for ${background.name}`);
      featSlug = pick;
    }
  }
  const feats: CharacterFeat[] = [];
  if (featSlug) {
    const feat = await content.get("feat", featSlug.replace(/-(cleric|druid|wizard)$/, "")) ?? (await content.get("feat", featSlug));
    if (!feat) throw new RulesError(`Unknown origin feat ${featSlug}`);
    const featChoices = (choices.originFeatChoices ?? {}) as Record<string, unknown>;
    feats.push({ slug: feat.slug, source: "background", level: null, choices: featChoices });
    if (featData(feat).category !== "origin") throw new RulesError(`${feat.name} isn't an origin feat`);
  }

  // A species that grants a feat (the SRD Human's Versatile).
  const speciesFeatChoice = species.choices.find((c) => c.kind === "feat");
  if (speciesFeatChoice) {
    const pick = choices.speciesFeat;
    if (typeof pick !== "string" || !choiceOptions(speciesFeatChoice, []).has(pick)) throw new RulesError(`Choose an origin feat for ${species.name}`);
    if (feats.some((f) => f.slug === pick) && pick !== "skilled" && pick !== "magic-initiate") throw new RulesError(`You already have ${pick} from your background`);
    feats.push({ slug: pick, source: "species", level: null, choices: (choices.speciesFeatChoices ?? {}) as Record<string, unknown> });
  }

  // Spells.
  const cantripCap = cantripsKnown(cls, 1);
  const leveledCap = klass.slug === "wizard" ? wizardSpellbookSize(1) : preparedSpellCount(cls, 1);
  if (cls.casterType === "none" && (input.cantrips.length || input.spells.length)) throw new RulesError(`${klass.name}s don't cast spells at level 1`);
  if (input.cantrips.length > cantripCap) throw new RulesError(`${klass.name}s know ${cantripCap} cantrips at level 1`);
  if (input.spells.length > leveledCap) throw new RulesError(`${klass.name}s get ${leveledCap} level 1 spells`);
  if (input.cantrips.length || input.spells.length) {
    const list = await content.spellListFor(klass.slug);
    const maxLevel = maxSpellLevelForClass(cls, 1);
    const spells = await content.getMany([...input.cantrips, ...input.spells].map((s) => `spell.${s.replace(/^spell\./, "")}`));
    for (const [slugs, wantCantrip] of [[input.cantrips, true], [input.spells, false]] as const) {
      for (const raw of slugs) {
        const slug = raw.replace(/^spell\./, "");
        const spell = spells.get(`spell.${slug}`);
        if (!spell) throw new RulesError(`Unknown spell ${slug}`);
        if (!list.has(slug)) throw new RulesError(`${spell.name} isn't on the ${klass.name} spell list`);
        const lvl = spellData(spell).level;
        if (wantCantrip ? lvl !== 0 : lvl < 1 || lvl > maxLevel) throw new RulesError(`${spell.name} can't be chosen there`);
      }
    }
  }
  const leveled = unique(input.spells.map((s) => s.replace(/^spell\./, "")));
  const cantrips = unique(input.cantrips.map((s) => s.replace(/^spell\./, "")));
  const prepared = klass.slug === "wizard" ? leveled.slice(0, preparedSpellCount(cls, 1)) : leveled;

  // Equipment.
  const items: StartingItem[] = [];
  let gp = 0;
  const allItems = await content.list("item");
  const index = buildItemNameIndex(allItems);
  for (const [text, option, what] of [
    [cls.startingEquipment, input.classEquipment, `${klass.name} equipment`],
    [bg.equipment, input.backgroundEquipment, `${background.name} equipment`],
  ] as const) {
    const options = equipmentOptions(text ?? "");
    if (!Object.keys(options).length) continue;
    const chosen = options[option];
    if (!chosen) throw new RulesError(`${what} has no option ${option}`);
    const parsed = parseEquipmentList(chosen, index);
    gp += parsed.gp;
    items.push(...parsed.items);
  }

  const maxHp = Math.max(1, cls.hitDie + abilityModifier(abilities.constitution));
  const slots = spellSlotMaxima([{ classId: klass.id, levels: 1, subclassId: null }], new Map([[klass.id, klass]]));

  return {
    values: {
      speciesId: species.id,
      backgroundId: background.id,
      abilities,
      maxHp,
      savingThrowProficiencies: cls.savingThrows,
      skillProficiencies: unique([...grantedSkills, ...picks]),
      languageProficiencies: unique([...fixedLanguages, ...chosenLanguages]),
      toolProficiencies: unique([...fixedTools, ...chosenTools]),
      weaponProficiencies: cls.weaponProficiencies,
      armorTraining: cls.armorTraining,
      feats,
      knownSpells: unique([...cantrips, ...leveled]),
      preparedSpells: prepared,
      spellSlotsRemaining: slots.maxima,
      currencyGp: gp,
      creationChoices: choices,
    },
    classId: klass.id,
    items,
  };
}

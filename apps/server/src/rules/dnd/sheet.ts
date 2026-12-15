import {
  SKILLS,
  SKILL_NAMES,
  UNARMED_STRIKE_WEAPON_ID,
  type AbilityName,
  type CharacterWithClasses,
  type CompendiumEntry,
  type ComputedSheetValues,
  type SheetAttack,
  type SpellcastingSummary,
} from "@crooked-moon/schema";
import { ABILITY_NAMES, abilityModifiers, nextLevelXp, proficiencyBonusForLevel } from "./core.js";
import { classData, itemData, speciesData, subclassData, type ContentRepo, type WeaponData } from "./content.js";
import { cantripsKnown, preparedSpellCount, spellSlotMaxima } from "./spellcasting.js";

export interface SheetInventoryItem {
  id: string;
  label: string;
  quantity: number;
  equipped: boolean;
  weight: number;
  acBonus: number;
  item?: CompendiumEntry | null;
}

export interface SheetContext {
  species: CompendiumEntry | null;
  classes: Map<string, CompendiumEntry>;
  subclasses: Map<string, CompendiumEntry>;
}

export async function loadSheetContext(content: ContentRepo, character: CharacterWithClasses): Promise<SheetContext> {
  const species = await content.get("species", character.speciesId);
  const classes = new Map<string, CompendiumEntry>();
  const subclasses = new Map<string, CompendiumEntry>();
  for (const cl of character.classLevels) {
    const entry = await content.get("class", cl.classId);
    if (entry) classes.set(cl.classId, entry);
    if (cl.subclassId) {
      const sub = await content.get("subclass", cl.subclassId);
      if (sub) subclasses.set(cl.subclassId, sub);
    }
  }
  return { species, classes, subclasses };
}

export function totalLevel(character: Pick<CharacterWithClasses, "classLevels">): number {
  return character.classLevels.reduce((sum, cl) => sum + cl.levels, 0);
}

function classSlug(classId: string): string {
  return classId.replace(/^class\./, "");
}

// Is the character proficient with this weapon? Proficiencies are stored as
// "simple", "martial", "martial:light", "martial:finesse-or-light" or a
// weapon slug.
export function isWeaponProficient(proficiencies: string[], weapon: WeaponData, slug: string | null): boolean {
  if (proficiencies.includes(weapon.category)) return true;
  if (slug && proficiencies.includes(slug)) return true;
  if (weapon.category === "martial") {
    const props = weapon.properties;
    if (proficiencies.includes("martial:light") && props.includes("light")) return true;
    if (proficiencies.includes("martial:finesse-or-light") && (props.includes("light") || props.includes("finesse"))) return true;
  }
  return false;
}

function attackFor(
  inv: SheetInventoryItem,
  weapon: WeaponData,
  mods: Record<AbilityName, number>,
  pb: number,
  weaponProficiencies: string[],
): SheetAttack {
  const finesse = weapon.properties.includes("finesse");
  const ability: AbilityName = weapon.type === "ranged" ? "dexterity" : finesse && mods.dexterity > mods.strength ? "dexterity" : "strength";
  const proficient = isWeaponProficient(weaponProficiencies, weapon, inv.item?.slug ?? null);
  const mod = mods[ability];
  return {
    inventoryItemId: inv.id,
    name: inv.label,
    attackBonus: mod + (proficient ? pb : 0),
    damage: `${weapon.damage}${mod === 0 ? "" : mod > 0 ? ` + ${mod}` : ` - ${-mod}`}`,
    damageType: weapon.damageType,
    range: weapon.range,
    properties: weapon.properties,
    mastery: weapon.mastery,
    ability,
    proficient,
  };
}

export function computeSheet(
  character: CharacterWithClasses,
  inventory: SheetInventoryItem[],
  ctx: SheetContext,
): ComputedSheetValues {
  const level = totalLevel(character);
  const pb = proficiencyBonusForLevel(level);
  const mods = abilityModifiers(character);
  const species = ctx.species ? speciesData(ctx.species) : null;

  const savingThrowBonuses: Record<string, number> = {};
  for (const a of ABILITY_NAMES) {
    savingThrowBonuses[a] = mods[a] + (character.savingThrowProficiencies.includes(a) ? pb : 0);
  }
  const skillBonuses: Record<string, number> = {};
  for (const skill of SKILL_NAMES) {
    const expertise = character.skillExpertises.includes(skill);
    const proficient = expertise || character.skillProficiencies.includes(skill);
    skillBonuses[skill] = mods[SKILLS[skill]] + (expertise ? 2 * pb : proficient ? pb : 0);
  }

  const featSlugs = new Set(character.feats.map((f) => f.slug));
  const initiativeBonus = mods.dexterity + (featSlugs.has("alert") ? pb : 0);

  // Armor Class: worn armor, shield, unarmored defense, flat item bonuses.
  const equipped = inventory.filter((i) => i.equipped);
  const armorItem = equipped.find((i) => {
    const a = i.item ? itemData(i.item).armor : null;
    return a && a.category !== "shield";
  });
  const shieldItem = equipped.find((i) => i.item && itemData(i.item).armor?.category === "shield");
  const classSlugs = character.classLevels.map((cl) => classSlug(cl.classId));
  let armorClass: number;
  if (armorItem) {
    const armor = itemData(armorItem.item!).armor!;
    const dex = armor.dexCap === null ? mods.dexterity : Math.min(mods.dexterity, armor.dexCap);
    armorClass = armor.baseAc + dex;
  } else {
    const options = [10 + mods.dexterity];
    if (classSlugs.includes("barbarian")) options.push(10 + mods.dexterity + mods.constitution);
    if (classSlugs.includes("monk") && !shieldItem) options.push(10 + mods.dexterity + mods.wisdom);
    armorClass = Math.max(...options);
  }
  if (shieldItem) armorClass += itemData(shieldItem.item!).armor!.baseAc;
  armorClass += equipped.reduce((sum, i) => sum + i.acBonus, 0);
  if (character.armorClassOverride !== null) armorClass = character.armorClassOverride;

  // Speed: species speed, heavy armor without the Strength, Exhaustion.
  let speed = species?.speed ?? 30;
  if (armorItem) {
    const armor = itemData(armorItem.item!).armor!;
    if (armor.strength && character.strength < armor.strength) speed -= 10;
  }
  speed = Math.max(0, speed - 5 * character.exhaustion);

  const sizeChoice = character.creationChoices.size;
  const size = typeof sizeChoice === "string" ? sizeChoice : species?.size?.[0] ?? "Medium";
  const sizeFactor = size === "Tiny" ? 0.5 : size === "Large" ? 2 : size === "Huge" ? 4 : size === "Gargantuan" ? 8 : 1;
  const carryingCapacity = Math.floor(character.strength * 15 * sizeFactor);
  const carriedWeight = Math.round(inventory.reduce((sum, i) => sum + i.weight * i.quantity, 0) * 100) / 100;

  // Attacks: equipped weapons plus an Unarmed Strike.
  const attacks: SheetAttack[] = [];
  for (const inv of equipped) {
    const weapon = inv.item ? itemData(inv.item).weapon : null;
    if (weapon) attacks.push(attackFor(inv, weapon, mods, pb, character.weaponProficiencies));
  }
  attacks.push({
    inventoryItemId: UNARMED_STRIKE_WEAPON_ID,
    name: "Unarmed Strike",
    attackBonus: mods.strength + pb,
    damage: String(Math.max(0, 1 + mods.strength)),
    damageType: "bludgeoning",
    range: null,
    properties: [],
    mastery: null,
    ability: "strength",
    proficient: true,
  });

  // Spellcasting per class, slots, always-prepared spells.
  const spellcasting: SpellcastingSummary[] = [];
  const alwaysPrepared = new Set<string>();
  for (const cl of character.classLevels) {
    const entry = ctx.classes.get(cl.classId);
    if (!entry) continue;
    const data = classData(entry);
    if (data.casterType !== "none" && data.spellcastingAbility) {
      const ability = data.spellcastingAbility;
      spellcasting.push({
        classId: cl.classId,
        ability,
        casterType: data.casterType,
        attackBonus: mods[ability] + pb,
        saveDc: 8 + mods[ability] + pb,
        cantripsKnown: cantripsKnown(data, cl.levels),
        preparedSpells: preparedSpellCount(data, cl.levels),
      });
    }
    const sub = cl.subclassId ? ctx.subclasses.get(cl.subclassId) : null;
    if (sub) {
      for (const [lvl, spells] of Object.entries(subclassData(sub).spells ?? {})) {
        if (cl.levels >= Number(lvl)) spells.forEach((s) => alwaysPrepared.add(s));
      }
    }
  }
  for (const s of species?.spells ?? []) {
    if (level >= s.level) alwaysPrepared.add(s.spell);
  }
  const speciesAbility = character.creationChoices.speciesSpellcastingAbility;
  if (species?.spells?.length && typeof speciesAbility === "string" && (ABILITY_NAMES as readonly string[]).includes(speciesAbility)) {
    const ability = speciesAbility as AbilityName;
    spellcasting.push({
      classId: character.speciesId ?? "species",
      ability,
      casterType: "none",
      attackBonus: mods[ability] + pb,
      saveDc: 8 + mods[ability] + pb,
      cantripsKnown: 0,
      preparedSpells: 0,
    });
  }
  const slots = spellSlotMaxima(character.classLevels, ctx.classes);

  // Hit Point Dice.
  const hitDice: Record<string, number> = {};
  for (const cl of character.classLevels) {
    const entry = ctx.classes.get(cl.classId);
    if (!entry) continue;
    const die = `d${classData(entry).hitDie}`;
    hitDice[die] = (hitDice[die] ?? 0) + cl.levels;
  }
  const hitDiceRemaining = Object.fromEntries(
    Object.entries(hitDice).map(([die, total]) => [die, Math.max(0, total - (character.hitDiceUsed[die] ?? 0))]),
  );

  const nextXp = nextLevelXp(level);
  const isDead = character.lifecycleStatus === "dead" || character.deathSaveFailures >= 3;
  const atZero = character.currentHp === 0 && character.maxHp > 0;

  return {
    level,
    proficiencyBonus: pb,
    abilityModifiers: mods,
    savingThrowBonuses,
    skillBonuses,
    passivePerception: 10 + skillBonuses.perception!,
    passiveInsight: 10 + skillBonuses.insight!,
    passiveInvestigation: 10 + skillBonuses.investigation!,
    initiativeBonus,
    armorClass,
    speed,
    size,
    darkvision: species?.darkvision ?? 0,
    carryingCapacity,
    carriedWeight,
    attacks,
    spellcasting,
    spellSlotMaxima: slots.maxima,
    pactSlotLevel: slots.pactSlotLevel,
    alwaysPreparedSpells: [...alwaysPrepared],
    hitDice,
    hitDiceRemaining,
    nextLevelXp: nextXp,
    canLevelUp: nextXp !== null && character.experiencePoints >= nextXp && !isDead,
    isDying: atZero && !isDead && character.deathSaveSuccesses < 3,
    isStable: atZero && !isDead && character.deathSaveSuccesses >= 3,
    isDead,
  };
}

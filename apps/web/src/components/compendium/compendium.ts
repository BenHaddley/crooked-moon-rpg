import { reactive, shallowRef } from "vue";
import type { CompendiumEntry, CompendiumType, AbilityName } from "@crooked-moon/schema";
import { ABILITY_NAMES, ABILITY_ABBREVIATIONS } from "@crooked-moon/schema";
import { api } from "../../api/client.js";

// Shared, module-level compendium state. The routed view is re-keyed on every
// path change (App.vue), so selecting an entry remounts CompendiumView; the
// entry list, filters and scroll position live here so they survive that.

// ---------------------------------------------------------------------------
// Typed views of `data` (mirrors rules/FORMAT.md and the server's content.ts)
// ---------------------------------------------------------------------------

export type Source = "srd-5.2" | "crooked-moon";
export interface Feature { name: string; level?: number; levels?: number[]; text: string }
export interface NamedText { name: string; text: string }

export interface ClassData {
  source: Source; summary?: string;
  hitDie: number; primaryAbility: AbilityName[]; savingThrows: AbilityName[];
  skillChoices: { count: number; options: string[] };
  weaponProficiencies: string[]; armorTraining: string[]; toolProficiencies: string[];
  startingEquipment: string; casterType: "full" | "half" | "pact" | "none";
  spellcastingAbility: AbilityName | null; subclassLevel: number;
  table: Record<string, ClassTableRow>;
  features: Feature[];
}
export interface ClassTableRow {
  proficiencyBonus: number; slots?: number[]; cantrips?: number; preparedSpells?: number;
  pactSlots?: number; pactSlotLevel?: number; [key: string]: unknown;
}
export interface SubclassData { source: Source; summary?: string; class: string; features: Feature[]; spells?: Record<string, string[]> }
export interface SpeciesData {
  source: Source; summary?: string; creatureType: string; size: string[]; speed: number;
  otherSpeeds?: Record<string, number>; darkvision?: number; traits: Feature[];
  spells?: { spell: string; level: number }[]; spellcastingAbility?: AbilityName[];
}
export interface BackgroundData {
  source: Source; summary?: string; abilityScores: AbilityName[]; feat: string | null; featDetail?: string;
  skillProficiencies: string[]; toolProficiency: string | null; equipment: string; features?: Feature[];
}
export interface FeatData {
  source: Source; summary?: string; category: string; prerequisite: string | null; repeatable: boolean;
  description?: string; benefits: Feature[];
}
export interface SpellData {
  source: Source; summary?: string; level: number; school: string; castingTime: string; ritual: boolean;
  range: string; components: { verbal: boolean; somatic: boolean; material: string | null };
  duration: string; concentration: boolean; classes: string[]; description: string;
  higherLevels: string | null; attackRoll: string | null; savingThrow: string | null;
  damage: { dice: string; types: string[] } | null;
}
export interface WeaponData {
  category: string; type: "melee" | "ranged"; damage: string; damageType: string; versatile: string | null;
  range: string | null; properties: string[]; mastery: string | null;
}
export interface ArmorData { category: string; baseAc: number; dexCap: number | null; strength: number | null; stealthDisadvantage: boolean }
export interface ItemData {
  source: Source; summary?: string; category: string; rarity: string | null; attunement: boolean | string | null;
  costGp: number | null; weightLb: number | null; weapon: WeaponData | null; armor: ArmorData | null;
  charges?: { max: number; recharge?: string } | null; description?: string;
}
export interface MonsterData {
  source: Source; summary?: string; size: string; creatureType: string; alignment: string; creatureTags?: string[];
  armorClass: number; armorDetail: string | null; hitPoints: number; hitDice: string;
  speed: Record<string, number>; speedNote?: string;
  abilities: Record<AbilityName, number>; savingThrows: Partial<Record<AbilityName, number>>; skills: Record<string, number>;
  damageVulnerabilities: string[]; damageResistances: string[]; damageImmunities: string[]; conditionImmunities: string[];
  resistanceNote?: string; conditionImmunityNote?: string;
  senses: string; languages: string; challengeRating: string; experiencePoints: number; proficiencyBonus: number;
  initiativeBonus?: number | null;
  traits: NamedText[]; actions: NamedText[]; bonusActions?: NamedText[]; reactions?: NamedText[];
  legendaryActions: { uses: number; text: string; actions: NamedText[] } | null;
  lair?: { text: string; actions?: NamedText[] } | null;
  familiar?: boolean; familiarRules?: string;
}
export interface ConditionData { source: Source; summary?: string; effects: string[] }
export interface RuleData { source: Source; summary?: string; category: string; text: string; lists?: Record<string, string[]> }

export const classData = (e: CompendiumEntry) => e.data as unknown as ClassData;
export const subclassData = (e: CompendiumEntry) => e.data as unknown as SubclassData;
export const speciesData = (e: CompendiumEntry) => e.data as unknown as SpeciesData;
export const backgroundData = (e: CompendiumEntry) => e.data as unknown as BackgroundData;
export const featData = (e: CompendiumEntry) => e.data as unknown as FeatData;
export const spellData = (e: CompendiumEntry) => e.data as unknown as SpellData;
export const itemData = (e: CompendiumEntry) => e.data as unknown as ItemData;
export const monsterData = (e: CompendiumEntry) => e.data as unknown as MonsterData;
export const conditionData = (e: CompendiumEntry) => e.data as unknown as ConditionData;
export const ruleData = (e: CompendiumEntry) => e.data as unknown as RuleData;
export const sourceOf = (e: CompendiumEntry): Source => (e.data.source === "crooked-moon" ? "crooked-moon" : "srd-5.2");
export const summaryOf = (e: CompendiumEntry): string => (typeof e.data.summary === "string" ? e.data.summary : "");

// ---------------------------------------------------------------------------
// Labels and formatting
// ---------------------------------------------------------------------------

export const TYPES: { id: CompendiumType; label: string; singular: string; icon: string }[] = [
  { id: "species", label: "Species", singular: "Species", icon: "♜" },
  { id: "class", label: "Classes", singular: "Class", icon: "⚔" },
  { id: "subclass", label: "Subclasses", singular: "Subclass", icon: "⚜" },
  { id: "background", label: "Backgrounds", singular: "Background", icon: "⌂" },
  { id: "feat", label: "Feats", singular: "Feat", icon: "✧" },
  { id: "spell", label: "Spells", singular: "Spell", icon: "☾" },
  { id: "item", label: "Items", singular: "Item", icon: "◇" },
  { id: "monster", label: "Monsters", singular: "Monster", icon: "☠" },
  { id: "condition", label: "Conditions", singular: "Condition", icon: "☩" },
  { id: "rule", label: "Rules", singular: "Rule", icon: "❧" },
];
export const typeInfo = (type: string) => TYPES.find((t) => t.id === type);
export const SOURCE_LABELS: Record<Source, string> = { "srd-5.2": "SRD 5.2", "crooked-moon": "Crooked Moon" };

export const titleize = (value: string) =>
  value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
export const abilityLabel = (a: string) => titleize(a);
export const abilityAbbr = (a: string) => ABILITY_ABBREVIATIONS[a as AbilityName] ?? a.slice(0, 3).toUpperCase();
export { ABILITY_NAMES };
export const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
export const abilityMod = (score: number) => Math.floor((score - 10) / 2);
export const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
};
export const spellLevelLabel = (level: number) => (level === 0 ? "Cantrip" : `${ordinal(level)} level`);
export const spellLevelShort = (level: number) => (level === 0 ? "Cantrip" : ordinal(level));
export const crValue = (cr: string) => {
  const [a, b] = cr.split("/");
  return b ? Number(a) / Number(b) : Number(a);
};
export const formatCost = (gp: number | null | undefined) => {
  if (gp == null) return "—";
  const cp = Math.round(gp * 100);
  if (cp % 100 === 0) return `${(cp / 100).toLocaleString()} GP`;
  if (cp < 100 && cp % 10 === 0) return `${cp / 10} SP`;
  if (cp < 100) return `${cp} CP`;
  return `${(cp / 100).toLocaleString()} GP`;
};
export const formatWeight = (lb: number | null | undefined) => (lb == null ? "—" : `${lb} lb.`);
export const rarityLabel = (r: string | null | undefined) => (r ? titleize(r) : "—");
export const attunementLabel = (a: unknown) =>
  a === true ? "Requires attunement" : typeof a === "string" && a ? a : null;

// ---------------------------------------------------------------------------
// Loading and indexes
// ---------------------------------------------------------------------------

export const entries = shallowRef<CompendiumEntry[]>([]);
export const byId = shallowRef(new Map<string, CompendiumEntry>());
// Lower-cased entry name -> entry, for linking *Spell Name* style references
// in rules text. Spells win over items, items over monsters.
export const byName = shallowRef(new Map<string, CompendiumEntry>());
// Spell slug -> class slugs added by the Crooked Moon spell-list rule entry.
export const listAdditions = shallowRef(new Map<string, string[]>());
let loading: Promise<CompendiumEntry[]> | null = null;

function index(list: CompendiumEntry[]) {
  const ids = new Map<string, CompendiumEntry>();
  const names = new Map<string, CompendiumEntry>();
  const priority: Partial<Record<CompendiumType, number>> = { spell: 4, item: 3, monster: 2, condition: 1 };
  for (const e of list) {
    ids.set(e.id, e);
    const p = priority[e.type];
    if (!p) continue;
    const key = e.name.toLowerCase();
    const existing = names.get(key);
    if (!existing || (priority[existing.type] ?? 0) < p) names.set(key, e);
  }
  const additions = new Map<string, string[]>();
  const lists = ids.get("rule.crooked-moon-spell-lists");
  if (lists) {
    for (const [cls, slugs] of Object.entries(ruleData(lists).lists ?? {})) {
      for (const slug of slugs) additions.set(slug, [...(additions.get(slug) ?? []), cls]);
    }
  }
  entries.value = list;
  byId.value = ids;
  byName.value = names;
  listAdditions.value = additions;
}

export function loadCompendium(force = false): Promise<CompendiumEntry[]> {
  if (loading && !force) return loading;
  loading = api.get<CompendiumEntry[]>("/compendium").then(
    (list) => {
      index(list);
      return list;
    },
    (err) => {
      loading = null;
      throw err;
    },
  );
  return loading;
}

export const lookup = (type: string, slug: string | null | undefined) =>
  slug ? byId.value.get(slug.includes(".") ? slug : `${type}.${slug}`) : undefined;

/** Class slugs whose spell list includes this spell (own `classes` plus Crooked Moon additions). */
export function spellClasses(e: CompendiumEntry): { cls: string; added: boolean }[] {
  const own = spellData(e).classes ?? [];
  const extra = (listAdditions.value.get(e.slug) ?? []).filter((c) => !own.includes(c));
  return [...own.map((cls) => ({ cls, added: false })), ...extra.map((cls) => ({ cls, added: true }))];
}

export const entryRoute = (e: { type: string; slug: string }) => ({
  name: "compendium-entry",
  params: { type: e.type, slug: e.slug },
});

// ---------------------------------------------------------------------------
// Persistent browse state
// ---------------------------------------------------------------------------

export interface BrowseFilters {
  search: string;
  source: "" | Source;
  spellLevel: string;
  spellSchool: string;
  spellClass: string;
  spellFlag: "" | "ritual" | "concentration";
  crMin: string;
  crMax: string;
  monsterType: string;
  itemCategory: string;
  itemRarity: string;
  featCategory: string;
  subclassClass: string;
  ruleCategory: string;
}

export const emptyFilters = (): BrowseFilters => ({
  search: "", source: "", spellLevel: "", spellSchool: "", spellClass: "", spellFlag: "",
  crMin: "", crMax: "", monsterType: "", itemCategory: "", itemRarity: "", featCategory: "",
  subclassClass: "", ruleCategory: "",
});

export const browse = reactive({
  type: "spell" as CompendiumType | "all",
  filters: emptyFilters(),
  sortKey: "name",
  sortDir: 1 as 1 | -1,
  limit: 150,
  scrollTop: 0,
});

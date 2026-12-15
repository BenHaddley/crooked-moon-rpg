import { inArray, eq } from "drizzle-orm";
import { CompendiumEntrySchema, type CompendiumEntry, type CompendiumType, type AbilityName } from "@crooked-moon/schema";
import type { Db } from "../../db/client.js";
import { compendiumEntries } from "../../db/schema.js";

// Typed views of compendium `data` (see rules/FORMAT.md). The compendium is
// loosely typed JSON; these accessors are the one place that knows its shape.

export interface Feature { name: string; level?: number; levels?: number[]; text: string }

export interface ClassData {
  hitDie: number;
  primaryAbility: AbilityName[];
  savingThrows: AbilityName[];
  skillChoices: { count: number; options: string[] };
  weaponProficiencies: string[];
  armorTraining: string[];
  toolProficiencies: string[];
  startingEquipment: string;
  casterType: "full" | "half" | "pact" | "none";
  spellcastingAbility: AbilityName | null;
  subclassLevel: number;
  table: Record<string, { proficiencyBonus: number; slots: number[]; cantrips?: number; preparedSpells?: number; pactSlots?: number; pactSlotLevel?: number; [key: string]: unknown }>;
  features: Feature[];
}

export interface SubclassData { class: string; features: Feature[]; spells?: Record<string, string[]> }

export interface SpeciesData {
  creatureType: string;
  size: string[];
  speed: number;
  otherSpeeds?: Record<string, number>;
  darkvision?: number;
  traits: Feature[];
  spells?: { spell: string; level: number }[];
  spellcastingAbility?: AbilityName[];
}

export interface BackgroundData {
  abilityScores: AbilityName[];
  feat: string | null;
  skillProficiencies: string[];
  toolProficiency: string | null;
  equipment: string;
  features?: Feature[];
}

export interface FeatData { category: string; prerequisite: string | null; repeatable: boolean; benefits: Feature[] }

export interface WeaponData { category: string; type: "melee" | "ranged"; damage: string; damageType: string; versatile: string | null; range: string | null; properties: string[]; mastery: string | null }
export interface ArmorData { category: "light" | "medium" | "heavy" | "shield"; baseAc: number; dexCap: number | null; strength: number | null; stealthDisadvantage: boolean }
export interface ItemData { category: string; rarity: string | null; attunement: unknown; costGp: number | null; weightLb: number | null; weapon: WeaponData | null; armor: ArmorData | null; charges?: { max: number; recharge?: string } | null }

export interface SpellData { level: number; school: string; classes: string[]; ritual: boolean; concentration: boolean }

export interface MonsterAction { name: string; text: string }
export interface MonsterData {
  size: string;
  armorClass: number;
  hitPoints: number;
  hitDice: string;
  abilities: Record<AbilityName, number>;
  savingThrows: Partial<Record<AbilityName, number>>;
  skills: Record<string, number>;
  damageVulnerabilities: string[];
  damageResistances: string[];
  damageImmunities: string[];
  challengeRating: string;
  proficiencyBonus: number;
  initiativeBonus?: number | null;
  actions: MonsterAction[];
  bonusActions?: MonsterAction[];
}

export const classData = (e: CompendiumEntry) => e.data as unknown as ClassData;
export const subclassData = (e: CompendiumEntry) => e.data as unknown as SubclassData;
export const speciesData = (e: CompendiumEntry) => e.data as unknown as SpeciesData;
export const backgroundData = (e: CompendiumEntry) => e.data as unknown as BackgroundData;
export const featData = (e: CompendiumEntry) => e.data as unknown as FeatData;
export const itemData = (e: CompendiumEntry) => e.data as unknown as ItemData;
export const spellData = (e: CompendiumEntry) => e.data as unknown as SpellData;
export const monsterData = (e: CompendiumEntry) => e.data as unknown as MonsterData;

// Ids are "<type>.<slug>"; callers may pass either form.
export function toId(type: CompendiumType, idOrSlug: string): string {
  return idOrSlug.startsWith(`${type}.`) ? idOrSlug : `${type}.${idOrSlug}`;
}
export function toSlug(idOrSlug: string): string {
  const dot = idOrSlug.indexOf(".");
  return dot === -1 ? idOrSlug : idOrSlug.slice(dot + 1);
}

// Per-request cache of compendium lookups.
export class ContentRepo {
  private readonly byId = new Map<string, CompendiumEntry | null>();
  private readonly byType = new Map<CompendiumType, CompendiumEntry[]>();

  constructor(private readonly db: Db) {}

  async get(type: CompendiumType, idOrSlug: string | null | undefined): Promise<CompendiumEntry | null> {
    if (!idOrSlug) return null;
    const id = toId(type, idOrSlug);
    if (this.byId.has(id)) return this.byId.get(id)!;
    const [row] = await this.db.select().from(compendiumEntries).where(eq(compendiumEntries.id, id)).limit(1);
    const entry = row && row.type === type ? CompendiumEntrySchema.parse(row) : null;
    this.byId.set(id, entry);
    return entry;
  }

  async getMany(ids: string[]): Promise<Map<string, CompendiumEntry>> {
    const missing = [...new Set(ids)].filter((id) => !this.byId.has(id));
    if (missing.length) {
      const rows = await this.db.select().from(compendiumEntries).where(inArray(compendiumEntries.id, missing));
      for (const id of missing) this.byId.set(id, null);
      for (const row of rows) this.byId.set(row.id, CompendiumEntrySchema.parse(row));
    }
    const out = new Map<string, CompendiumEntry>();
    for (const id of ids) {
      const entry = this.byId.get(id);
      if (entry) out.set(id, entry);
    }
    return out;
  }

  async list(type: CompendiumType): Promise<CompendiumEntry[]> {
    const cached = this.byType.get(type);
    if (cached) return cached;
    const rows = await this.db.select().from(compendiumEntries).where(eq(compendiumEntries.type, type));
    const entries = rows.map((row) => CompendiumEntrySchema.parse(row));
    for (const entry of entries) this.byId.set(entry.id, entry);
    this.byType.set(type, entries);
    return entries;
  }

  // Spell slugs on a class's list: SRD/Crooked Moon spells naming the class,
  // plus whatever the Crooked Moon spell-list rule adds.
  async spellListFor(classSlug: string): Promise<Set<string>> {
    const spells = await this.list("spell");
    const out = new Set(spells.filter((s) => spellData(s).classes?.includes(classSlug)).map((s) => s.slug));
    const lists = await this.get("rule", "crooked-moon-spell-lists");
    const extra = (lists?.data.lists as Record<string, string[]> | undefined)?.[classSlug] ?? [];
    for (const slug of extra) out.add(slug);
    return out;
  }
}

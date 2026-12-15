// Client-side helpers for 5e (2024) character views: typed views of
// compendium `data`, a small per-session compendium cache, and formatting.
// The server (apps/server/src/rules/dnd) stays the source of truth; these
// only mirror what the builder and sheet need to present choices.
import type { AbilityName, CompendiumEntry, CompendiumType } from "@crooked-moon/schema";
import { ABILITY_NAMES, SKILL_NAMES } from "@crooked-moon/schema";
import { api } from "../../api/client.js";

export interface Feature { name?: string; level?: number; levels?: number[]; text: string }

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
  table: Record<string, { proficiencyBonus: number; slots: number[]; cantrips?: number; preparedSpells?: number; pactSlots?: number; pactSlotLevel?: number }>;
  features: Feature[];
  summary?: string;
}
export interface SubclassData { class: string; features: Feature[]; spells?: Record<string, string[]>; summary?: string }
export interface SpeciesData {
  creatureType: string;
  size: string[];
  speed: number;
  darkvision?: number;
  traits: Feature[];
  spells?: { spell: string; level: number }[];
  spellcastingAbility?: AbilityName[];
  summary?: string;
}
export interface BackgroundData {
  abilityScores: AbilityName[];
  feat: string | null;
  featDetail?: string;
  skillProficiencies: string[];
  toolProficiency: string | null;
  equipment: string;
  features?: Feature[];
  summary?: string;
}
export interface FeatData { category: string; prerequisite: string | null; repeatable: boolean; benefits: Feature[]; summary?: string }
export interface SpellData {
  level: number;
  school: string;
  classes: string[];
  ritual: boolean;
  concentration: boolean;
  castingTime?: string;
  range?: string;
  duration?: string;
  description?: string;
  summary?: string;
  higherLevels?: string | null;
}

export const classData = (e: CompendiumEntry) => e.data as unknown as ClassData;
export const subclassData = (e: CompendiumEntry) => e.data as unknown as SubclassData;
export const speciesData = (e: CompendiumEntry) => e.data as unknown as SpeciesData;
export const backgroundData = (e: CompendiumEntry) => e.data as unknown as BackgroundData;
export const featData = (e: CompendiumEntry) => e.data as unknown as FeatData;
export const spellData = (e: CompendiumEntry) => e.data as unknown as SpellData;

// --- Compendium cache (lists are static for a session) ---
const listCache = new Map<CompendiumType, Promise<CompendiumEntry[]>>();
export function loadCompendium(type: CompendiumType): Promise<CompendiumEntry[]> {
  let hit = listCache.get(type);
  if (!hit) {
    hit = api.get<CompendiumEntry[]>(`/compendium?type=${type}`).then((list) => [...list].sort((a, b) => a.name.localeCompare(b.name)));
    hit.catch(() => listCache.delete(type));
    listCache.set(type, hit);
  }
  return hit;
}
const entryCache = new Map<string, Promise<CompendiumEntry | null>>();
export function loadEntry(type: CompendiumType, idOrSlug: string | null | undefined): Promise<CompendiumEntry | null> {
  if (!idOrSlug) return Promise.resolve(null);
  const slug = toSlug(idOrSlug);
  const key = `${type}.${slug}`;
  let hit = entryCache.get(key);
  if (!hit) {
    hit = api.get<CompendiumEntry>(`/compendium/${type}/${encodeURIComponent(slug)}`).catch(() => null);
    entryCache.set(key, hit);
  }
  return hit;
}

// Spell slugs on a class's spell list: spells naming the class plus the
// Crooked Moon spell-list additions (mirrors ContentRepo.spellListFor).
export async function spellListFor(classSlug: string): Promise<Set<string>> {
  const [spells, lists] = await Promise.all([loadCompendium("spell"), loadEntry("rule", "crooked-moon-spell-lists")]);
  const out = new Set(spells.filter((s) => spellData(s).classes?.includes(classSlug)).map((s) => s.slug));
  const extra = (lists?.data.lists as Record<string, string[]> | undefined)?.[classSlug] ?? [];
  for (const slug of extra) out.add(slug);
  return out;
}

// --- Rules constants mirrored from rules/dnd/core.ts ---
export const POINT_BUY_COSTS: Readonly<Record<number, number>> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
export const POINT_BUY_BUDGET = 27;
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;
export const ALIGNMENTS = [
  "Lawful Good", "Neutral Good", "Chaotic Good", "Lawful Neutral", "Neutral", "Chaotic Neutral", "Lawful Evil", "Neutral Evil", "Chaotic Evil", "Unaligned",
];
// Skills a first level in these classes grants when multiclassing.
export const MULTICLASS_SKILLS: Readonly<Record<string, number>> = { bard: 1, ranger: 1, rogue: 1 };

export const abilityModifier = (score: number) => Math.floor((score - 10) / 2);
export const fmtMod = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
export const isAbilityName = (v: unknown): v is AbilityName => typeof v === "string" && (ABILITY_NAMES as readonly string[]).includes(v);

export function toSlug(idOrSlug: string): string {
  const dot = idOrSlug.indexOf(".");
  return dot === -1 ? idOrSlug : idOrSlug.slice(dot + 1);
}
// "class.animal-handling" -> "Animal Handling"
export function prettySlug(value: string | null | undefined): string {
  if (!value) return "";
  return toSlug(value).split("-").filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ");
}
export const abilityLabel = (a: string) => a[0]!.toUpperCase() + a.slice(1);

// Normalizes a skill-choice option list from class data into real skill
// names. Unknown words (e.g. "skills") mean "any skill".
export function normalizeSkillOptions(options: string[] | "any"): string[] {
  if (options === "any") return [...SKILL_NAMES];
  const fixed = options.map((o) => o.replace(/-/g, "") === "nature" ? "nature" : o);
  const valid = fixed.filter((o) => (SKILL_NAMES as string[]).includes(o));
  return valid.length ? valid : [...SKILL_NAMES];
}

// Starting equipment strings: "Choose A or B: (A) ...; or (B) 75 GP".
export function equipmentOptions(text: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of (text ?? "").matchAll(/\(([A-Z])\)\s*([^;]+)/g)) out[m[1]!] = m[2]!.replace(/^\s*or\s+/i, "").trim();
  return out;
}

// Tool names from compendium tool items, in the "Gaming Set (dice)" form
// the rules use: "Gaming Set, Dice" -> "Gaming Set (dice)",
// "Mason's Tools (10 GP)" -> "Mason's Tools".
export function toolNames(items: CompendiumEntry[]): string[] {
  const names = items
    .filter((i) => i.data.category === "tool")
    .map((i) => {
      const base = i.name.replace(/\s*\(\d+\s*GP\)\s*$/i, "");
      const comma = /^(Gaming Set|Musical Instrument),\s*(.+)$/.exec(base);
      return comma ? `${comma[1]} (${comma[2]!.toLowerCase()})` : base;
    });
  return [...new Set(names)].sort();
}
// Filters tool names by a choice option ("gaming-set", "musical-instrument",
// "artisans-tools", "any") or free text from background data.
export function toolsMatching(all: string[], hint: string): string[] {
  const h = hint.toLowerCase();
  if (h.includes("gaming")) return all.filter((t) => t.startsWith("Gaming Set"));
  if (h.includes("musical") && h.includes("artisan")) return all.filter((t) => t.startsWith("Musical Instrument") || /(Tools|Supplies|Utensils)$/.test(t));
  if (h.includes("musical")) return all.filter((t) => t.startsWith("Musical Instrument"));
  if (h.includes("artisan")) return all.filter((t) => /(Tools|Supplies|Utensils)$/.test(t) && !/Thieves|Navigator/.test(t));
  return all;
}

export function featureLevel(f: Feature): number {
  return f.levels?.length ? Math.min(...f.levels) : f.level ?? 1;
}

export function errorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "message" in err && typeof (err as { message: unknown }).message === "string") {
    const e = err as { message: string; details?: unknown };
    const details = e.details as { fieldErrors?: Record<string, string[]>; formErrors?: string[] } | undefined;
    const extra = details ? [...(details.formErrors ?? []), ...Object.entries(details.fieldErrors ?? {}).map(([k, v]) => `${k}: ${v.join(", ")}`)] : [];
    return extra.length ? `${e.message} — ${extra.join("; ")}` : e.message || fallback;
  }
  return fallback;
}

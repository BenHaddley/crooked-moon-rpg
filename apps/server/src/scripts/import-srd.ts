// Builds rules/srd-5.2/*.json from the System Reference Document 5.2
// (D&D 5e 2024 core rules, CC-BY-4.0) as published in machine-readable form
// by Open5e (https://api.open5e.com/v2/, document key "srd-2024").
//
// Usage:
//   tsx src/scripts/import-srd.ts [rawDir]
//
// rawDir caches the raw Open5e responses (default: ./data/cache/open5e-srd-2024).
// Missing files are downloaded; delete the folder to re-download. The output
// files are generated - don't hand-edit them, re-run this script instead.
// See rules/FORMAT.md for the output shape.

import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CompendiumEntry } from "@crooked-moon/schema";
import { SRD_CONDITIONS } from "../rules/dnd/conditions.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../../..");
const outDir = resolve(repoRoot, "rules/srd-5.2");
const rawDir = resolve(process.argv[2] ?? "./data/cache/open5e-srd-2024");
const SOURCE = "srd-5.2";

type Raw = Record<string, any>;

const ENDPOINTS = ["classes", "species", "backgrounds", "feats", "spells", "creatures", "items", "weapons", "armor", "magicitems", "rules"] as const;

async function fetchAll(endpoint: string): Promise<Raw[]> {
  let url: string | null = `https://api.open5e.com/v2/${endpoint}/?document__key=srd-2024&limit=100&format=json`;
  const out: Raw[] = [];
  while (url) {
    const res = await fetch(url, { headers: { "User-Agent": "crooked-moon-rpg srd importer" } });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const body = (await res.json()) as { results: Raw[]; next: string | null };
    out.push(...body.results);
    url = body.next;
  }
  return out;
}

async function load(endpoint: (typeof ENDPOINTS)[number]): Promise<Raw[]> {
  const file = join(rawDir, `${endpoint}.json`);
  if (!existsSync(file)) {
    console.log(`Downloading ${endpoint}...`);
    writeFileSync(file, JSON.stringify(await fetchAll(endpoint)));
  }
  return JSON.parse(readFileSync(file, "utf8")) as Raw[];
}

const slugOf = (key: string) => key.replace(/^srd-2024_/, "");
const ABILITIES = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"] as const;
const abilityName = (s: string) => {
  const lower = s.trim().toLowerCase();
  const hit = ABILITIES.find((a) => lower.startsWith(a.slice(0, 3)));
  if (!hit) throw new Error(`Unknown ability '${s}'`);
  return hit;
};
const KNOWN_SKILLS = ["acrobatics", "animal-handling", "arcana", "athletics", "deception", "history", "insight", "intimidation", "investigation", "medicine", "nature", "perception", "performance", "persuasion", "religion", "sleight-of-hand", "stealth", "survival"];
// The source text splits some words across lines ("In sight", "Na ture"), so
// match the slug against the real skill list ignoring stray separators.
const skillSlug = (s: string) => {
  const slug = s.trim().replace(/\s+/g, " ").toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
  if (!slug || KNOWN_SKILLS.includes(slug)) return slug;
  const squashed = slug.replace(/-/g, "");
  return KNOWN_SKILLS.find((k) => k.replace(/-/g, "") === squashed) ?? slug;
};
const firstSentence = (text: string) => {
  const plain = text.replace(/\*\*|__|\*|_/g, "").replace(/\s+/g, " ").trim();
  const m = /^(.{20,}?[.!?])(\s|$)/.exec(plain);
  return (m ? m[1] : plain).slice(0, 300);
};
const titleCase = (s: string) => s.replace(/(^|[\s-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

function entry(type: CompendiumEntry["type"], slug: string, name: string, data: Record<string, unknown>, extra: Partial<CompendiumEntry> = {}): CompendiumEntry {
  return { id: `${type}.${slug}`, type, slug, name, sourcePage: null, wikiPageRef: null, grants: [], choices: [], data: { source: SOURCE, ...data }, ...extra };
}

// "|Primary Ability|Intelligence|" markdown table -> { "Primary Ability": "Intelligence" }
function parseCoreTraits(desc: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of desc.split("\n")) {
    const cells = line.split("|").map((c) => c.trim()).filter(Boolean);
    if (cells.length >= 2 && !/^-+$/.test(cells[0])) out[cells[0]] = cells.slice(1).join(" | ");
  }
  return out;
}

// "Simple weapons and Martial weapons that have the Finesse or Light property"
// -> ["simple", "martial:finesse-or-light"]. A bare "martial" means all of them.
function weaponProficiencies(text: string | undefined): string[] {
  const lower = (text ?? "").toLowerCase();
  const out: string[] = [];
  if (lower.includes("simple")) out.push("simple");
  const restricted = /martial weapons that have the ([a-z ]+?) property/.exec(lower);
  if (restricted) out.push(`martial:${restricted[1].trim().replace(/\s+/g, "-")}`);
  else if (lower.includes("martial")) out.push("martial");
  return out;
}

const SPELLCASTING_ABILITY: Record<string, string> = {
  bard: "charisma", cleric: "wisdom", druid: "wisdom", paladin: "charisma", ranger: "wisdom", sorcerer: "charisma", warlock: "charisma", wizard: "intelligence",
};
const SLOT_COLUMNS = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th"];

function convertClass(raw: Raw): CompendiumEntry {
  const slug = slugOf(raw.key);
  const core = parseCoreTraits(raw.features.find((f: Raw) => f.feature_type === "CORE_TRAITS_TABLE")?.desc ?? "");
  const skillsText = core["Skill Proficiencies"] ?? "";
  const skillMatch = /Choose (\w+):?\s*(.*)$/i.exec(skillsText);
  const countWords: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, "1": 1, "2": 2, "3": 3, "4": 4 };
  const anySkill = /any/i.test(skillMatch?.[2] ?? "");
  const skillOptions = anySkill ? "any" : (skillMatch?.[2] ?? "").replace(/\bor\b/g, ",").split(",").map(skillSlug).filter(Boolean);

  const listOf = (text: string | undefined) =>
    (text ?? "").toLowerCase().replace(/\bweapons?\b|\barmor\b|\band\b|\bnone\b/g, ",").split(/[,;]/).map((s) => s.trim()).filter(Boolean);

  const table: Record<string, Record<string, unknown>> = {};
  for (let level = 1; level <= 20; level++) table[level] = { proficiencyBonus: Math.ceil(level / 4) + 1, slots: [0, 0, 0, 0, 0, 0, 0, 0, 0] };
  const features: { name: string; level: number; levels?: number[]; text: string }[] = [];
  for (const f of raw.features as Raw[]) {
    if (f.feature_type === "CORE_TRAITS_TABLE") continue;
    for (const col of f.data_for_class_table ?? []) {
      const row = table[col.level];
      if (!row) continue;
      const value = String(col.column_value ?? "").trim();
      const slotIndex = SLOT_COLUMNS.indexOf(f.name);
      if (slotIndex >= 0) (row.slots as number[])[slotIndex] = Number.parseInt(value, 10) || 0;
      else if (f.name === "Proficiency Bonus") row.proficiencyBonus = Number.parseInt(value, 10);
      else if (f.name === "Cantrips") row.cantrips = Number.parseInt(value, 10) || 0;
      else if (f.name === "Prepared Spells") row.preparedSpells = Number.parseInt(value, 10) || 0;
      else if (f.name === "Spell Slots") row.pactSlots = Number.parseInt(value, 10) || 0;
      else if (f.name === "Slot Level") row.pactSlotLevel = Number.parseInt(value, 10) || 0;
      else row[f.name] = value;
    }
    const levels = ((f.gained_at ?? []) as Raw[]).map((g) => g.level as number).sort((a, b) => a - b);
    if (levels.length === 0 || SLOT_COLUMNS.includes(f.name) || f.name === "Proficiency Bonus") continue;
    features.push({ name: f.name, level: levels[0], ...(levels.length > 1 ? { levels } : {}), text: f.desc ?? "" });
  }
  // Warlock Pact Magic stores slots as count+level columns; normalise into slots[].
  for (const row of Object.values(table)) {
    if (typeof row.pactSlots === "number" && typeof row.pactSlotLevel === "number" && row.pactSlotLevel > 0) {
      (row.slots as number[])[row.pactSlotLevel - 1] = row.pactSlots;
    }
  }
  features.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));

  const casterType = slug === "warlock" ? "pact" : ({ FULL: "full", HALF: "half", NONE: "none" } as Record<string, string>)[raw.caster_type] ?? "none";
  const hitDie = Number.parseInt(String(raw.hit_dice ?? "").replace(/\D/g, ""), 10);
  return entry("class", slug, raw.name, {
    summary: `${raw.name}: d${hitDie} hit die, ${casterType === "none" ? "no spellcasting" : `${casterType} spellcaster`}.`,
    hitDie,
    primaryAbility: (core["Primary Ability"] ?? "").split(/,|\bor\b|\band\b/).map((s) => s.trim()).filter(Boolean).map(abilityName),
    // The core-traits table is authoritative; Open5e's saving_throws field
    // is wrong for some classes (it gives the Fighter Dexterity).
    savingThrows: core["Saving Throw Proficiencies"]
      ? core["Saving Throw Proficiencies"].split(/\s*(?:,|\band\b)\s*/).filter(Boolean).map((s) => abilityName(s.trim()))
      : (raw.saving_throws as Raw[]).map((s) => abilityName(s.name)),
    skillChoices: { count: countWords[(skillMatch?.[1] ?? "2").toLowerCase()] ?? 2, options: skillOptions },
    weaponProficiencies: weaponProficiencies(core["Weapon Proficiencies"]),
    armorTraining: listOf(core["Armor Training"]).map((a) => (a.startsWith("shield") ? "shields" : a)),
    toolProficiencies: core["Tool Proficiencies"] && !/none/i.test(core["Tool Proficiencies"]) ? [core["Tool Proficiencies"]] : [],
    // The source text has a few words split across a line break ("Ar mor").
    startingEquipment: (core["Starting Equipment"] ?? "").replace(/\bAr (mor|rows|cane)\b/g, "Ar$1"),
    casterType,
    spellcastingAbility: SPELLCASTING_ABILITY[slug] ?? null,
    subclassLevel: 3,
    table,
    features,
  });
}

function convertSubclass(raw: Raw): CompendiumEntry {
  const features = (raw.features as Raw[])
    .filter((f) => (f.gained_at ?? []).length > 0)
    .map((f) => ({ name: f.name as string, level: Math.min(...(f.gained_at as Raw[]).map((g) => g.level as number)), text: f.desc as string }))
    .sort((a, b) => a.level - b.level);
  return entry("subclass", slugOf(raw.key), raw.name, {
    summary: firstSentence(raw.desc || features[0]?.text || raw.name),
    class: slugOf(raw.subclass_of.key),
    features,
  });
}

// Decisions the SRD species traits ask for, which the Open5e data only has
// as prose. Choice kinds are the ones rules/FORMAT.md and character
// creation understand: "lineage" (choices.lineage), "feat"
// (choices.speciesFeat), "skill_proficiency".
const ORIGIN_FEATS = ["alert", "magic-initiate", "savage-attacker", "skilled"];
const SPELL_ABILITIES = ["intelligence", "wisdom", "charisma"];
const SPECIES_EXTRAS: Record<string, { choices?: CompendiumEntry["choices"]; spellcastingAbility?: string[] }> = {
  human: {
    choices: [
      { kind: "skill_proficiency", count: 1, options: "any", params: { trait: "Skillful" } },
      { kind: "feat", count: 1, options: ORIGIN_FEATS, params: { trait: "Versatile" } },
    ],
  },
  elf: {
    choices: [
      { kind: "lineage", count: 1, options: ["drow", "high-elf", "wood-elf"], params: { trait: "Elven Lineage" } },
      { kind: "skill_proficiency", count: 1, options: ["insight", "perception", "survival"], params: { trait: "Keen Senses" } },
    ],
    spellcastingAbility: SPELL_ABILITIES,
  },
  gnome: {
    choices: [{ kind: "lineage", count: 1, options: ["forest-gnome", "rock-gnome"], params: { trait: "Gnomish Lineage" } }],
    spellcastingAbility: SPELL_ABILITIES,
  },
  tiefling: {
    choices: [{ kind: "lineage", count: 1, options: ["abyssal", "chthonic", "infernal"], params: { trait: "Fiendish Legacy" } }],
    spellcastingAbility: SPELL_ABILITIES,
  },
  dragonborn: {
    choices: [{ kind: "lineage", count: 1, options: ["black", "blue", "brass", "bronze", "copper", "gold", "green", "red", "silver", "white"], params: { trait: "Draconic Ancestry" } }],
  },
  goliath: {
    choices: [{ kind: "lineage", count: 1, options: ["cloud", "fire", "frost", "hill", "stone", "storm"], params: { trait: "Giant Ancestry" } }],
  },
};

function convertSpecies(raw: Raw): CompendiumEntry {
  const traits = (raw.traits as Raw[]).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const sizeTrait = traits.find((t) => t.type === "SIZE")?.desc ?? "Medium";
  const speedTrait = traits.find((t) => t.type === "SPEED")?.desc ?? "30 feet";
  const darkvision = traits.find((t) => /darkvision/i.test(t.name));
  const dvRange = darkvision ? Number(/(\d+)\s*feet/.exec(darkvision.desc)?.[1] ?? 60) : undefined;
  return entry("species", slugOf(raw.key), raw.name, {
    summary: firstSentence(raw.desc || `${raw.name} species traits.`),
    creatureType: "Humanoid",
    size: ["Small", "Medium"].filter((s) => sizeTrait.includes(s)),
    speed: Number(/(\d+)/.exec(speedTrait)?.[1] ?? 30),
    ...(dvRange ? { darkvision: dvRange } : {}),
    traits: traits.filter((t) => t.type !== "SIZE" && t.type !== "SPEED").map((t) => ({ name: t.name, text: t.desc })),
    ...(SPECIES_EXTRAS[slugOf(raw.key)]?.spellcastingAbility ? { spellcastingAbility: SPECIES_EXTRAS[slugOf(raw.key)]!.spellcastingAbility } : {}),
  }, { choices: SPECIES_EXTRAS[slugOf(raw.key)]?.choices ?? [] });
}

function convertBackground(raw: Raw): CompendiumEntry {
  const benefit = (type: string) => (raw.benefits as Raw[]).find((b) => b.type === type)?.desc as string | undefined;
  const featText = benefit("feat") ?? "";
  const featSlug = featText.replace(/\(.*?\)/g, "").trim().toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
  return entry("background", slugOf(raw.key), raw.name, {
    summary: firstSentence(raw.desc || `The ${raw.name} background.`),
    abilityScores: (benefit("ability_score") ?? "").split(",").map((s) => abilityName(s)),
    feat: featSlug,
    featDetail: featText,
    skillProficiencies: (benefit("skill_proficiency") ?? "").split(/,|\band\b/).map(skillSlug).filter(Boolean),
    toolProficiency: benefit("tool_proficiency") ?? null,
    equipment: (benefit("equipment") ?? "").replace(/\*/g, ""),
  });
}

function convertFeat(raw: Raw): CompendiumEntry {
  const category = ({ Origin: "origin", General: "general", "Fighting Style": "fighting-style", "Epic Boon": "epic-boon" } as Record<string, string>)[raw.type] ?? "general";
  const benefits = (raw.benefits as Raw[]).map((b) => ({ text: b.desc as string }));
  return entry("feat", slugOf(raw.key), raw.name, {
    summary: firstSentence(raw.desc || benefits[0]?.text || raw.name),
    category,
    prerequisite: raw.prerequisite || null,
    repeatable: benefits.some((b) => /more than once/i.test(b.text)),
    description: raw.desc || "",
    benefits,
  });
}

function convertSpell(raw: Raw): CompendiumEntry {
  const castingTime = String(raw.casting_time ?? "").replace(/_/g, " ");
  const damage = raw.damage_roll ? { dice: raw.damage_roll as string, types: raw.damage_types as string[] } : null;
  return entry("spell", slugOf(raw.key), raw.name, {
    summary: firstSentence(raw.desc ?? ""),
    level: raw.level,
    school: raw.school?.key ?? raw.school,
    castingTime: titleCase(castingTime) + (raw.reaction_condition ? `, ${raw.reaction_condition}` : ""),
    ritual: !!raw.ritual,
    range: raw.range_text ?? "",
    components: { verbal: !!raw.verbal, somatic: !!raw.somatic, material: raw.material ? (raw.material_specified || "a material component") : null },
    duration: titleCase(String(raw.duration ?? "")),
    concentration: !!raw.concentration,
    classes: (raw.classes as Raw[]).map((c) => slugOf(c.key)),
    description: raw.desc ?? "",
    higherLevels: raw.higher_level || null,
    attackRoll: raw.attack_roll ? (/melee/i.test(raw.desc ?? "") && !/ranged/i.test(raw.desc ?? "") ? "melee" : "ranged") : null,
    savingThrow: raw.saving_throw_ability ? abilityName(raw.saving_throw_ability) : null,
    damage,
  });
}

const CR_XP: Record<string, number> = { "0": 10, "1/8": 25, "1/4": 50, "1/2": 100 };
function crString(cr: number): string {
  if (cr === 0.125) return "1/8";
  if (cr === 0.25) return "1/4";
  if (cr === 0.5) return "1/2";
  return String(cr);
}

function convertMonster(raw: Raw): CompendiumEntry {
  const ri = raw.resistances_and_immunities ?? {};
  const listNames = (v: unknown) => ((v as Raw[] | undefined) ?? []).map((x) => (typeof x === "string" ? x : x.name)).filter(Boolean);
  const senses = [
    raw.blindsight_range ? `blindsight ${raw.blindsight_range} ft.` : null,
    raw.darkvision_range ? `darkvision ${raw.darkvision_range} ft.` : null,
    raw.tremorsense_range ? `tremorsense ${raw.tremorsense_range} ft.` : null,
    raw.truesight_range ? `truesight ${raw.truesight_range} ft.` : null,
    `passive Perception ${raw.passive_perception}`,
  ].filter(Boolean).join(", ");
  const usage = (a: Raw) => {
    const u = a.usage_limits;
    if (!u) return "";
    if (u.type === "PER_DAY") return ` (${u.param}/Day)`;
    if (u.type === "RECHARGE_ON_ROLL") return ` (Recharge ${u.param}${u.param < 6 ? "–6" : ""})`;
    if (u.type === "RECHARGE_AFTER_REST") return " (Recharges after a Short or Long Rest)";
    return "";
  };
  const byType = (type: string) =>
    (raw.actions as Raw[]).filter((a) => a.action_type === type).sort((a, b) => (a.order_in_statblock ?? 0) - (b.order_in_statblock ?? 0))
      .map((a) => ({ name: `${a.name}${usage(a)}${a.legendary_action_cost > 1 ? ` (Costs ${a.legendary_action_cost} Actions)` : ""}`, text: a.desc as string }));
  const legendary = byType("LEGENDARY_ACTION");
  const speed = Object.fromEntries(Object.entries(raw.speed ?? {}).filter(([k, v]) => k !== "unit" && typeof v === "number" && v > 0));
  const cr = crString(Number(raw.challenge_rating));
  return entry("monster", slugOf(raw.key), raw.name, {
    summary: `${raw.size?.name ?? ""} ${raw.type?.name ?? ""}, CR ${cr}.`.trim(),
    size: raw.size?.name ?? "Medium",
    creatureType: raw.type?.name ?? "",
    alignment: titleCase(raw.alignment ?? ""),
    armorClass: raw.armor_class,
    armorDetail: raw.armor_detail || null,
    hitPoints: raw.hit_points,
    hitDice: raw.hit_dice ?? "",
    speed,
    abilities: raw.ability_scores,
    savingThrows: raw.saving_throws ?? {},
    skills: Object.fromEntries(Object.entries(raw.skill_bonuses ?? {}).map(([k, v]) => [skillSlug(k.replace(/_/g, " ")), v])),
    damageVulnerabilities: listNames(ri.damage_vulnerabilities),
    damageResistances: listNames(ri.damage_resistances),
    damageImmunities: listNames(ri.damage_immunities),
    conditionImmunities: listNames(ri.condition_immunities),
    senses,
    languages: raw.languages?.as_string ?? "",
    challengeRating: cr,
    experiencePoints: raw.experience_points ?? CR_XP[cr] ?? 0,
    proficiencyBonus: raw.proficiency_bonus ?? Math.max(2, Math.ceil(Math.max(1, Number(raw.challenge_rating)) / 4) + 1),
    initiativeBonus: raw.initiative_bonus ?? null,
    traits: ((raw.traits as Raw[]) ?? []).map((t) => ({ name: t.name as string, text: t.desc as string })),
    actions: byType("ACTION"),
    bonusActions: byType("BONUS_ACTION"),
    reactions: byType("REACTION"),
    legendaryActions: legendary.length ? { uses: 3, text: "", actions: legendary } : null,
    lair: null,
  });
}

const ITEM_CATEGORY: Record<string, string> = {
  "adventuring-gear": "gear", ammunition: "ammunition", armor: "armor", "equipment-pack": "pack", "land-vehicle": "vehicle", mount: "mount",
  potion: "potion", scroll: "magic-item", "spellcasting-focus": "focus", tools: "tool", "waterborne-vehicle": "vehicle", weapon: "weapon",
  "wondrous-item": "magic-item", ring: "magic-item", rod: "magic-item", staff: "magic-item", wand: "magic-item", "trade-good": "trade-good",
};
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

function weaponData(w: Raw | undefined) {
  if (!w) return null;
  const props = (w.properties as Raw[]) ?? [];
  const mastery = props.find((p) => p.property?.type === "Mastery")?.property?.name?.toLowerCase() ?? null;
  const plain = props.filter((p) => p.property?.type !== "Mastery");
  const versatile = plain.find((p) => /versatile/i.test(p.property?.name))?.detail ?? null;
  const ranged = plain.some((p) => /ammunition/i.test(p.property?.name)) || (w.range && !plain.some((p) => /thrown/i.test(p.property?.name)));
  return {
    category: w.is_simple ? "simple" : "martial",
    type: ranged ? "ranged" : "melee",
    damage: w.damage_dice,
    damageType: w.damage_type?.key ?? null,
    versatile: versatile ? String(versatile).replace(/[()]/g, "") : null,
    range: w.range ? `${w.range}/${w.long_range}` : null,
    properties: plain.map((p) => (p.property.name as string).toLowerCase()),
    mastery,
  };
}

function armorData(a: Raw | undefined) {
  if (!a) return null;
  const isShield = /shield/i.test(String(a.key ?? a.name ?? ""));
  return {
    category: isShield ? "shield" : a.category,
    baseAc: a.ac_base,
    dexCap: isShield ? 0 : a.ac_add_dexmod ? (a.ac_cap_dexmod ?? null) : 0,
    strength: a.strength_score_required ?? null,
    stealthDisadvantage: !!a.grants_stealth_disadvantage,
  };
}

function convertItem(raw: Raw, weapons: Map<string, Raw>, armor: Map<string, Raw>): CompendiumEntry {
  const category = ITEM_CATEGORY[raw.category?.key] ?? "gear";
  const armorRaw = raw.armor ? { ...raw.armor, key: raw.armor.key } : armor.get(raw.key);
  return entry("item", slugOf(raw.key), raw.name, {
    summary: firstSentence(raw.desc || raw.name),
    category,
    rarity: raw.rarity?.key ?? null,
    attunement: raw.requires_attunement ? (raw.attunement_detail || true) : null,
    costGp: num(raw.cost) || null,
    weightLb: num(raw.weight),
    weapon: weaponData(raw.weapon ? weapons.get(raw.weapon.key) ?? raw.weapon : weapons.get(raw.key)),
    armor: armorData(armorRaw),
    charges: null,
    description: raw.desc ?? "",
  });
}

function convertRules(rules: Raw[]): CompendiumEntry[] {
  return rules.map((r) => {
    const category = slugOf(r.ruleset?.key ?? r.ruleset ?? "rules");
    const slug = `${category}-${String(r.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
    return entry("rule", slug, r.name, { category, summary: firstSentence(r.desc ?? ""), text: r.desc ?? "" });
  });
}

function write(file: string, entries: CompendiumEntry[]) {
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.id)) throw new Error(`Duplicate id ${e.id} in ${file}`);
    seen.add(e.id);
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  writeFileSync(join(outDir, file), `${JSON.stringify(entries, null, 1)}\n`);
  console.log(`${file}: ${entries.length}`);
}

mkdirSync(rawDir, { recursive: true });
mkdirSync(outDir, { recursive: true });
const raw = Object.fromEntries(await Promise.all(ENDPOINTS.map(async (e) => [e, await load(e)] as const))) as Record<(typeof ENDPOINTS)[number], Raw[]>;

const weapons = new Map(raw.weapons.map((w) => [w.key as string, w]));
const armor = new Map(raw.armor.map((a) => [a.key as string, a]));

write("classes.json", raw.classes.filter((c) => !c.subclass_of).map(convertClass));
write("subclasses.json", raw.classes.filter((c) => c.subclass_of).map(convertSubclass));
write("species.json", raw.species.filter((s) => !s.is_subspecies).map(convertSpecies));
write("backgrounds.json", raw.backgrounds.map(convertBackground));
write("feats.json", raw.feats.map(convertFeat));
write("spells.json", raw.spells.map(convertSpell));
write("monsters.json", raw.creatures.map(convertMonster));
write("items.json", raw.items.map((i) => convertItem(i, weapons, armor)));
write("magic-items.json", raw.magicitems.map((i) => ({ ...convertItem(i, weapons, armor), id: `item.${slugOf(i.key)}` })).filter((e, i, all) => all.findIndex((x) => x.id === e.id) === i && !raw.items.some((it) => slugOf(it.key) === e.slug)));
write("conditions.json", SRD_CONDITIONS.map((c) => entry("condition", c.slug, c.name, { summary: c.summary, effects: c.effects })));
write("rules.json", convertRules(raw.rules));

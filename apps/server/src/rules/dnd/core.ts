import { ABILITY_NAMES, type AbilityName, type AbilityScores } from "@crooked-moon/schema";

export { ABILITY_NAMES };
export type { AbilityName, AbilityScores };

export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function proficiencyBonusForLevel(level: number): number {
  return 2 + Math.floor((Math.max(1, level) - 1) / 4);
}

// Experience points needed to reach each level (index = level).
export const XP_THRESHOLDS = [0, 0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000] as const;

export function nextLevelXp(level: number): number | null {
  return level >= 20 ? null : XP_THRESHOLDS[level + 1]!;
}

export const POINT_BUY_COSTS: Readonly<Record<number, number>> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
export const POINT_BUY_BUDGET = 27;
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

export const ABILITY_SCORE_CAP = 20;
export const EPIC_BOON_ABILITY_CAP = 30;

export function abilityScores(source: AbilityScores): AbilityScores {
  return {
    strength: source.strength,
    dexterity: source.dexterity,
    constitution: source.constitution,
    intelligence: source.intelligence,
    wisdom: source.wisdom,
    charisma: source.charisma,
  };
}

export function abilityModifiers(scores: AbilityScores): Record<AbilityName, number> {
  return Object.fromEntries(ABILITY_NAMES.map((a) => [a, abilityModifier(scores[a])])) as Record<AbilityName, number>;
}

export function isAbilityName(value: unknown): value is AbilityName {
  return typeof value === "string" && (ABILITY_NAMES as readonly string[]).includes(value);
}

// Monster XP by challenge rating.
export const CR_XP: Readonly<Record<string, number>> = {
  "0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450, "3": 700, "4": 1100, "5": 1800, "6": 2300, "7": 2900,
  "8": 3900, "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000, "14": 11500, "15": 13000, "16": 15000,
  "17": 18000, "18": 20000, "19": 22000, "20": 25000, "21": 33000, "22": 41000, "23": 50000, "24": 62000,
  "25": 75000, "26": 90000, "27": 105000, "28": 120000, "29": 135000, "30": 155000,
};

export function slugify(value: string): string {
  return value.normalize("NFKD").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function unique<T>(values: Iterable<T>): T[] {
  return [...new Set(values)];
}

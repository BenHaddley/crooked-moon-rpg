import type { CompendiumEntry, ClassLevel } from "@crooked-moon/schema";
import { classData, type ClassData } from "./content.js";

// Multiclass Spellcaster table: spell slots per slot level by caster level.
export const MULTICLASS_SLOTS: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 0, 0, 0, 0, 0, 0],
  [3, 0, 0, 0, 0, 0, 0, 0, 0],
  [4, 2, 0, 0, 0, 0, 0, 0, 0],
  [4, 3, 0, 0, 0, 0, 0, 0, 0],
  [4, 3, 2, 0, 0, 0, 0, 0, 0],
  [4, 3, 3, 0, 0, 0, 0, 0, 0],
  [4, 3, 3, 1, 0, 0, 0, 0, 0],
  [4, 3, 3, 2, 0, 0, 0, 0, 0],
  [4, 3, 3, 3, 1, 0, 0, 0, 0],
  [4, 3, 3, 3, 2, 0, 0, 0, 0],
  [4, 3, 3, 3, 2, 1, 0, 0, 0],
  [4, 3, 3, 3, 2, 1, 0, 0, 0],
  [4, 3, 3, 3, 2, 1, 1, 0, 0],
  [4, 3, 3, 3, 2, 1, 1, 0, 0],
  [4, 3, 3, 3, 2, 1, 1, 1, 0],
  [4, 3, 3, 3, 2, 1, 1, 1, 0],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

export interface SlotSummary {
  // "1".."9" for regular slots, "pact" for Pact Magic slots.
  maxima: Record<string, number>;
  pactSlotLevel: number;
}

function row(data: ClassData, level: number) {
  return data.table[String(Math.min(20, Math.max(1, level)))];
}

export function spellSlotMaxima(classLevels: ClassLevel[], classes: Map<string, CompendiumEntry>): SlotSummary {
  const maxima: Record<string, number> = {};
  let pactSlotLevel = 0;
  const casters: { data: ClassData; levels: number }[] = [];
  for (const cl of classLevels) {
    const entry = classes.get(cl.classId);
    if (!entry) continue;
    const data = classData(entry);
    if (data.casterType === "pact") {
      const r = row(data, cl.levels);
      const slots = Number(r?.pactSlots ?? 0);
      pactSlotLevel = Number(r?.pactSlotLevel ?? 0);
      if (slots > 0) maxima.pact = slots;
    } else if (data.casterType === "full" || data.casterType === "half") {
      casters.push({ data, levels: cl.levels });
    }
  }

  let slots: readonly number[] = [];
  if (casters.length === 1) {
    slots = row(casters[0]!.data, casters[0]!.levels)?.slots ?? [];
  } else if (casters.length > 1) {
    // 2024: all levels in full casters plus half of Paladin/Ranger levels,
    // rounded up.
    const casterLevel = casters.reduce((sum, c) => sum + (c.data.casterType === "full" ? c.levels : Math.ceil(c.levels / 2)), 0);
    slots = MULTICLASS_SLOTS[Math.min(20, casterLevel)]!;
  }
  slots.forEach((count, i) => {
    if (count > 0) maxima[String(i + 1)] = count;
  });
  return { maxima, pactSlotLevel };
}

// Highest spell level a class can learn/prepare at a given class level.
export function maxSpellLevelForClass(data: ClassData, classLevel: number): number {
  const r = row(data, classLevel);
  if (!r) return 0;
  if (data.casterType === "pact") return Number(r.pactSlotLevel ?? 0);
  let max = 0;
  (r.slots ?? []).forEach((count, i) => {
    if (count > 0) max = i + 1;
  });
  return max;
}

export function cantripsKnown(data: ClassData, classLevel: number): number {
  return Number(row(data, classLevel)?.cantrips ?? 0);
}

export function preparedSpellCount(data: ClassData, classLevel: number): number {
  return Number(row(data, classLevel)?.preparedSpells ?? 0);
}

// A Wizard's spellbook starts with six level 1 spells and gains two per
// Wizard level; other classes simply prepare from their list.
export function wizardSpellbookSize(classLevel: number): number {
  return 6 + 2 * (classLevel - 1);
}

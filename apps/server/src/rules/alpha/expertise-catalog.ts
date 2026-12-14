type ExpertiseCategory = "general" | "spellcasting" | "weapon";

const CATALOG = {
  general: ["Alchemy", "Athletics", "Blacksmithing", "Enchanting", "Endurance", "Gymnastics", "Handle Pet", "Historical Lore", "Lift", "Magic Lore", "Monster Lore", "Nature Lore", "Navigate", "Religious Lore", "Search", "Stealth", "Thievery"],
  spellcasting: ["Alteration", "Benefaction", "Conjuration", "Elemental", "Illusion", "Necromancy"],
  weapon: ["Bashing", "Bow", "Chopping", "Slashing", "Stabbing", "Unarmed"],
} as const satisfies Record<ExpertiseCategory, readonly string[]>;

export const EXPERTISE_CATALOG = Object.entries(CATALOG).flatMap(([category, names]) =>
  names.map((name) => ({ name, category: category as ExpertiseCategory })),
);

export function expertiseCategory(name: string): ExpertiseCategory | null {
  return EXPERTISE_CATALOG.find((entry) => entry.name.toLowerCase() === name.trim().toLowerCase())?.category ?? null;
}

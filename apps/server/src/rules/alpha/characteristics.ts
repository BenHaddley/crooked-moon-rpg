// Alpha's three player characteristics - see wiki/alpha/Core-Rules.md.
// Replaces the old six-score (STR/DEX/CON/INT/WIS/CHA) model entirely.
export type Characteristic = "agility" | "mind" | "strength";

export const CHARACTERISTIC_MIN = -5;
export const CHARACTERISTIC_MAX = 5;
// The highest a characteristic can be at character creation without magical
// help - a validation rule, not a stored-data constraint (a later magic
// effect can legitimately push a score above this).
export const MAX_UNAUGMENTED_CHARACTERISTIC = 4;

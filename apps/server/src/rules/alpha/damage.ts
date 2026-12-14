// Damage/Armor Defense pipeline - see wiki/alpha/Core-Rules.md's "Damage,
// Stamina, and Wounds" section: damage hits Armor Defense first (unless
// piercing, which skips straight to Stamina), then Stamina.
//
// Simplification, flagged deliberately: Armor Defense is recomputed fresh
// as the sum of currently-equipped armor/shield items' AD each time damage
// is applied, rather than tracked as a depleting-and-repaired resource on
// the item itself (the real rule: "reduces armor... to 0 AD" implies AD is
// a persistent pool that needs repair). Modeling that needs a schema change
// (a currentAd/maxAd pair per inventory item - see docs/playtest2-migration.md
// row 46's already-flagged acBonus -> armorDefense rename) that hasn't been
// done yet. This gets combat working correctly hit-to-hit; armor "wearing
// down" over a fight is the known gap.
import type { CompendiumEntry, InventoryItem } from "@crooked-moon/schema";

export interface ArmorPiece {
  item: InventoryItem;
  ad: number;
}

// Any inventory item (any slot) whose linked compendium entry is armor -
// see damage.ts's module comment for why this doesn't require a specific
// "worn" slot the way the book's hand-slot-for-shields / backpack-slots-
// for-suits distinction implies.
export function equippedArmorDefense(inventory: InventoryItem[]): number {
  let total = 0;
  for (const invItem of inventory) {
    const data = invItem.item?.data as Record<string, unknown> | undefined;
    if (data?.category === "armor" && typeof data.ad === "number") total += data.ad;
  }
  return total;
}

export interface DamageResult {
  armorAbsorbed: number;
  staminaLost: number;
  previousStamina: number;
  newStamina: number;
}

// Applies incoming damage through the AD -> Stamina chain. Never goes
// below 0 Stamina (the real rule's "take a wound instead" branch is a
// player-chosen action via the existing wound routes, not auto-applied
// here - see routes/characters.ts's wound routes and the wound-coexistence
// fix already shipped this session).
export function applyDamageChain(totalAd: number, currentStamina: number, rawDamage: number, piercing: boolean): DamageResult {
  const previousStamina = currentStamina;
  let remaining = rawDamage;
  let armorAbsorbed = 0;
  if (!piercing && totalAd > 0) {
    armorAbsorbed = Math.min(totalAd, remaining);
    remaining -= armorAbsorbed;
  }
  const newStamina = Math.max(0, currentStamina - remaining);
  return { armorAbsorbed, staminaLost: previousStamina - newStamina, previousStamina, newStamina };
}

// Resolves what a wielded weapon's attack/damage actually is, given which
// characteristic the attacker chose (for dual-characteristic weapons like
// the Hammer's "A or S") and the attack test's tier (2 or 3 - tier 1 never
// reaches this, it's a miss with no effect per the Rules Book).
export interface WeaponResolution {
  weaponName: string;
  weaponType: string;
  meleeRange: number | null;
  rangedRange: number | null;
  attackCharacteristics: string[];
  qualities: string[];
}

export function resolveWeapon(entry: CompendiumEntry): WeaponResolution | null {
  const data = entry.data as Record<string, unknown>;
  if (data.category !== "weapon") return null;
  return {
    weaponName: entry.name,
    weaponType: String(data.weaponType ?? ""),
    meleeRange: typeof data.meleeRange === "number" ? data.meleeRange : null,
    rangedRange: typeof data.rangedRange === "number" ? data.rangedRange : null,
    attackCharacteristics: Array.isArray(data.attackCharacteristics) ? (data.attackCharacteristics as string[]) : [],
    qualities: Array.isArray(data.qualities) ? (data.qualities as string[]) : [],
  };
}

// tier2Damage/tier3Damage are flat bonuses added to the SAME characteristic
// value used for the attack test (e.g. Hammer: "Attack 2d10 + A or S...
// 12-16: 2 + A or S, 17+: 4 + A or S" - the wielder picks A or S once and
// it applies to both the test and the damage).
export function weaponDamage(entry: CompendiumEntry, tier: 2 | 3, characteristicValue: number): number | null {
  const data = entry.data as Record<string, unknown>;
  if (data.category !== "weapon") return null;
  const bonus = tier === 2 ? data.tier2Damage : data.tier3Damage;
  if (typeof bonus !== "number") return null;
  return bonus + characteristicValue;
}

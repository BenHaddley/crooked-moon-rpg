import type { CompendiumEntry } from "./compendium.js";

// Icons by item category (rules/FORMAT.md item categories).
const CATEGORY_ICONS: Record<string, string> = {
  weapon: "/assets/items/fallback/weapon.png",
  ammunition: "/assets/items/generated-pixel/equipment/quiver-of-arrows.png",
  armor: "/assets/items/fallback/armor.png",
  gear: "/assets/items/fallback/gear.png",
  pack: "/assets/items/game-icons/delapouite-backpack.svg",
  tool: "/assets/items/tools/smithing.png",
  focus: "/assets/items/game-icons/lorc-crystal-wand.svg",
  potion: "/assets/items/fallback/potion.png",
  "magic-item": "/assets/items/game-icons/lorc-crystal-wand.svg",
  curio: "/assets/items/game-icons/delapouite-wooden-crate.svg",
  scroll: "/assets/items/fallback/scroll.png",
  book: "/assets/items/fallback/book.png",
};

export const GENERIC_ITEM_ICON = "/assets/items/fallback/gear.png";

// Icons by normalised item name, for items whose compendium data carries no
// `icon` (and for custom inventory items with no compendium link).
const ITEM_NAME_ICONS: Readonly<Record<string, string>> = {
  dagger: "/assets/items/weapons/knife.png",
  shield: "/assets/items/game-icons/willdabeast-round-shield.svg",
  backpack: "/assets/items/game-icons/delapouite-backpack.svg",
  crowbar: "/assets/items/game-icons/delapouite-crowbar.svg",
  rope: "/assets/items/gear/hemp-rope.png",
  torch: "/assets/items/generated-pixel/equipment/torch.png",
  rations: "/assets/items/generated-pixel/equipment/ration.png",
  waterskin: "/assets/items/game-icons/delapouite-waterskin.svg",
  "healers kit": "/assets/items/game-icons/sbed-medical-pack.svg",
  "spikes iron": "/assets/items/game-icons/sbed-spikes.svg",
  "potion of healing": "/assets/items/game-icons/lorc-potion-ball.svg",
  "spell scroll": "/assets/items/fallback/scroll.png",
  pouch: "/assets/items/gear/coin-purse.png",
  "coin purse": "/assets/items/gear/coin-purse.png",
  spellbook: "/assets/items/game-icons/delapouite-spell-book.svg",
  book: "/assets/items/books/magical-book.png",
  longsword: "/assets/items/game-icons/lorc-broadsword.svg",
  shortsword: "/assets/items/game-icons/lorc-broadsword.svg",
  greatsword: "/assets/items/game-icons/lorc-broadsword.svg",
  scimitar: "/assets/items/game-icons/lorc-broadsword.svg",
  rapier: "/assets/items/game-icons/lorc-broadsword.svg",
};

function normalizedItemLabel(value: string): string {
  return value.normalize("NFKD").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** The single icon policy shared by inventory, ground loot, and compendium UI. */
export function resolveItemIcon(item: CompendiumEntry | null | undefined): string {
  if (!item) return GENERIC_ITEM_ICON;
  const icon = item.data.icon;
  if (typeof icon === "string" && icon.trim()) return icon;
  const named = ITEM_NAME_ICONS[normalizedItemLabel(item.name)];
  if (named) return named;
  // Magic weapons and armor look like weapons and armor.
  if (item.data.weapon) return CATEGORY_ICONS.weapon!;
  const armor = item.data.armor as { category?: string } | null | undefined;
  if (armor) return armor.category === "shield" ? ITEM_NAME_ICONS.shield! : CATEGORY_ICONS.armor!;
  const category = typeof item.data.category === "string" ? item.data.category : "";
  return CATEGORY_ICONS[category] ?? GENERIC_ITEM_ICON;
}

export function itemIconUrl(item: CompendiumEntry | null | undefined): string {
  const icon = resolveItemIcon(item);
  return icon.startsWith("/") ? icon : `/assets/items/game-icons/${icon}`;
}

/** Presentation fallback for an inventory instance; item identity remains itemId. */
export function inventoryItemIconUrl(instance: { label: string; item?: CompendiumEntry | null }): string {
  if (instance.item) return itemIconUrl(instance.item);
  return ITEM_NAME_ICONS[normalizedItemLabel(instance.label)] ?? GENERIC_ITEM_ICON;
}

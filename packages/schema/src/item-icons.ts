import type { CompendiumEntry } from "./compendium.js";

const CATEGORY_ICONS: Record<string, string> = {
  weapon: "/assets/items/fallback/weapon.png",
  armor: "/assets/items/fallback/armor.png",
  gear: "/assets/items/fallback/gear.png",
  clothing: "/assets/items/fallback/gear.png",
  instrument: "/assets/items/tools/smithing.png",
  "spell-focus": "/assets/items/game-icons/lorc-crystal-wand.svg",
  tool: "/assets/items/tools/smithing.png",
  potion: "/assets/items/fallback/potion.png",
  book: "/assets/items/fallback/book.png",
  scroll: "/assets/items/fallback/scroll.png",
  craft_component: "/assets/items/fallback/gear.png",
};

export const GENERIC_ITEM_ICON = "/assets/items/fallback/gear.png";

// Reviewed name-level fallbacks keep older seeded compendium rows visually
// correct even when their stored data predates the artwork manifest. Explicit
// data.icon values still win, so this is safe to extend without overriding a
// custom or future item illustration.
const REVIEWED_ITEM_NAME_ICONS: Readonly<Record<string, string>> = {
  hammer: "/assets/items/generated-pixel/playtest2/warhammer.png",
  mace: "/assets/items/generated-pixel/playtest2/warhammer.png",
  knife: "/assets/items/weapons/knife.png",
  sword: "/assets/items/fallback/weapon.png",
  handaxe: "/assets/items/generated-pixel/playtest2/axe.png",
  axe: "/assets/items/generated-pixel/playtest2/axe.png",
  stiletto: "/assets/items/weapons/knife.png",
  spear: "/assets/items/generated-pixel/playtest2/spear.png",
  flail: "/assets/items/generated-pixel/playtest2/flail.png",
  maul: "/assets/items/generated-pixel/playtest2/warhammer.png",
  glaive: "/assets/items/generated-pixel/playtest2/spear.png",
  greatsword: "/assets/items/fallback/weapon.png",
  halberd: "/assets/items/generated-pixel/playtest2/axe.png",
  greataxe: "/assets/items/generated-pixel/playtest2/axe.png",
  pike: "/assets/items/generated-pixel/playtest2/spear.png",
  warpick: "/assets/items/generated-pixel/playtest2/warhammer.png",
  shortbow: "/assets/items/generated-pixel/playtest2/shortbow.png",
  longbow: "/assets/items/generated-pixel/playtest2/longbow.png",
  crossbow: "/assets/items/generated-pixel/playtest2/crossbow.png",
  "quiver of 20 arrows": "/assets/items/generated-pixel/playtest2/quiver-of-arrows.png",
  "case of 20 crossbow bolts": "/assets/items/generated-pixel/playtest2/quiver-of-arrows.png",
  shield: "/assets/items/game-icons/willdabeast-round-shield.svg",
  "light armor": "/assets/items/generated-pixel/playtest2/light-armor.png",
  "medium armor": "/assets/items/game-icons/lorc-armor-vest.svg",
  "heavy armor": "/assets/items/game-icons/lorc-armor-vest.svg",
};

const REVIEWED_LEGACY_LABEL_ICONS: Readonly<Record<string, string>> = {
  knife: "/assets/items/weapons/knife.png",
  rope: "/assets/items/gear/hemp-rope.png",
  "blacksmithing tools": "/assets/items/tools/smithing.png",
  "coin purse": "/assets/items/gear/coin-purse.png",
  "summon object book": "/assets/items/books/magical-book.png",
  ration: "/assets/items/generated-pixel/playtest2/ration.png",
  torch: "/assets/items/generated-pixel/playtest2/torch.png",
  spear: "/assets/items/generated-pixel/playtest2/spear.png",
  shortbow: "/assets/items/generated-pixel/playtest2/shortbow.png",
  "quiver of arrows": "/assets/items/generated-pixel/playtest2/quiver-of-arrows.png",
  "quiver of 20 arrows": "/assets/items/generated-pixel/playtest2/quiver-of-arrows.png",
  "light armor": "/assets/items/generated-pixel/playtest2/light-armor.png",
};

function normalizedItemLabel(value: string): string {
  return value.normalize("NFKD").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** The single icon policy shared by inventory, ground loot, and compendium UI. */
export function resolveItemIcon(item: CompendiumEntry | null | undefined): string {
  if (!item) return GENERIC_ITEM_ICON;
  const icon = item.data.icon;
  if (typeof icon === "string" && icon.trim()) return icon;
  const reviewedIcon = REVIEWED_ITEM_NAME_ICONS[normalizedItemLabel(item.name)];
  if (reviewedIcon) return reviewedIcon;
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
  return REVIEWED_LEGACY_LABEL_ICONS[normalizedItemLabel(instance.label)] ?? GENERIC_ITEM_ICON;
}

import { z } from "zod";
import { CompendiumEntrySchema } from "./compendium.js";

// Fixed slot ids matching the inventory panel's physical layout - see
// apps/web/src/components/CharacterInventoryPanel.vue. Kept as a plain
// string union rather than free-floating positions so the UI's slot grid
// and the stored data always agree on what "slot 3 of the backpack" means.
//
// Hands (2), Belt (4), Backpack (10) - a deliberately physical model rather
// than a generic "Equipped" section: what you're holding, what's on your
// belt, and what's stowed in your pack, matching how a wound can occupy a
// literal backpack slot (see characters.woundedBackpackSlots in
// apps/server/src/db/schema.ts) but never a hand or belt slot.
export const HAND_SLOT_COUNT = 2;
export const BELT_SLOT_COUNT = 4;
export const BACKPACK_SLOT_COUNT = 10;
export const HAND_SLOT_IDS = Array.from({ length: HAND_SLOT_COUNT }, (_, i) => `hand:${i}` as const);
export const BELT_SLOT_IDS = Array.from({ length: BELT_SLOT_COUNT }, (_, i) => `belt:${i}` as const);
export const BACKPACK_SLOT_IDS = Array.from({ length: BACKPACK_SLOT_COUNT }, (_, i) => `backpack:${i}` as const);
export const INVENTORY_SLOT_IDS = [...HAND_SLOT_IDS, ...BELT_SLOT_IDS, ...BACKPACK_SLOT_IDS] as const;
export const InventorySlotIdSchema = z.enum(INVENTORY_SLOT_IDS as unknown as [string, ...string[]]);
export type InventorySlotId = (typeof INVENTORY_SLOT_IDS)[number];

// Sentinel weaponItemId for an Unarmed Strike attack - per the Rules Book,
// every character can always make one regardless of inventory, so it can't
// be resolved through the normal "must be a real character_inventory_items
// row this character owns" lookup combat:attack otherwise requires (see
// game-socket.ts's combat:attack handler, which special-cases this exact
// string instead of querying inventory). Deliberately not a UUID - lets the
// server tell "real carried weapon" and "always-available unarmed" apart
// without an extra flag on the wire.
export const UNARMED_STRIKE_WEAPON_ID = "unarmed";

// A backpack slot index (0-9) that's currently wounded - see
// characters.woundedBackpackSlots. Only backpack slots can be wounded; hands
// and belt are never affected.
export function backpackSlotIndex(slot: string): number | null {
  const m = /^backpack:(\d+)$/.exec(slot);
  return m ? Number(m[1]) : null;
}

export const InventoryItemSchema = z.object({
  id: z.string().uuid(),
  itemId: z.string().nullable().default(null),
  characterId: z.string().uuid(),
  slot: InventorySlotIdSchema,
  label: z.string().min(1).max(60),
  charges: z.number().int().min(0).nullable(),
  maxCharges: z.number().int().min(1).nullable(),
  quantity: z.number().int().min(1),
  // "10 Light bulk = 1 Bulk" per the book - fractional values are expected
  // for ordinary light gear, not just an integer count of whole Bulk.
  bulk: z.number().min(0),
  // AC is "10 + PB + Dexterity + Armor/Shield" per the book (source ~line
  // 243). There's no dedicated worn-armor slot in this physical layout, so
  // any item instance can carry a nonzero acBonus (e.g. a shield held in a
  // Hand) - loadCharacterSheet sums acBonus across the whole inventory, not
  // a fixed pair of slots.
  acBonus: z.number().int(),
  item: CompendiumEntrySchema.nullable().optional(),
});
export type InventoryItem = z.infer<typeof InventoryItemSchema>;

export const SetInventoryItemInputSchema = z.object({
  itemId: z.string().nullable().default(null),
  label: z.string().min(1).max(60),
  charges: z.number().int().min(0).nullable().default(null),
  maxCharges: z.number().int().min(1).nullable().default(null),
  quantity: z.number().int().min(1).default(1),
  bulk: z.number().min(0).default(0),
  acBonus: z.number().int().default(0),
});
export type SetInventoryItemInput = z.infer<typeof SetInventoryItemInputSchema>;

// A wound has been taken and the player has chosen a Backpack slot to carry
// it. The slot stays fully usable - any item already there is untouched -
// but a wounded slot that also holds an item costs the character Speed -1
// (see loadCharacterSheet's computed.speedPenalty). A character dies when
// every one of its 10 Backpack slots is wounded (see wound routes in
// apps/server/src/routes/characters.ts).
export const WoundBackpackSlotInputSchema = z.object({
  slot: InventorySlotIdSchema,
});
export type WoundBackpackSlotInput = z.infer<typeof WoundBackpackSlotInputSchema>;

export const DropItemInputSchema = z.object({
  sceneId: z.string().uuid(),
});
export type DropItemInput = z.infer<typeof DropItemInputSchema>;

// World loot: an item instance sitting on a scene's map, either dropped
// deliberately or forced off a character by a wound. Never deleted on
// drop - only on pickup (moved back into a character's inventory) or GM
// cleanup.
export const DroppedItemSchema = z.object({
  id: z.string().uuid(),
  itemId: z.string().nullable().default(null),
  sceneId: z.string().uuid(),
  x: z.number(),
  y: z.number(),
  droppedByCharacterId: z.string().uuid().nullable(),
  droppedByName: z.string().nullable(),
  label: z.string().min(1).max(60),
  charges: z.number().int().min(0).nullable(),
  maxCharges: z.number().int().min(1).nullable(),
  bulk: z.number().min(0),
  acBonus: z.number().int(),
  quantity: z.number().int().min(1),
  createdAt: z.string().datetime(),
  item: CompendiumEntrySchema.nullable().optional(),
});
export type DroppedItem = z.infer<typeof DroppedItemSchema>;

export const PickUpItemInputSchema = z.object({
  characterId: z.string().uuid(),
  slot: InventorySlotIdSchema,
});
export type PickUpItemInput = z.infer<typeof PickUpItemInputSchema>;

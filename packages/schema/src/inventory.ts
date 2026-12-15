import { z } from "zod";
import { CompendiumEntrySchema } from "./compendium.js";

// D&D 5e inventory: a flat list of carried items. Anything can be carried;
// `equipped` marks worn armor, a held shield and weapons in hand (the sheet
// computes AC and attacks from equipped items), and `attuned` marks magic
// items the character is attuned to (at most 3).
export const MAX_ATTUNED_ITEMS = 3;

// Sentinel weaponItemId for an Unarmed Strike: every character can always
// make one, so it doesn't refer to a carried item.
export const UNARMED_STRIKE_WEAPON_ID = "unarmed";

export const InventoryItemSchema = z.object({
  id: z.string().uuid(),
  // Compendium item id (e.g. "item.longsword"), or null for a custom item.
  itemId: z.string().nullable().default(null),
  characterId: z.string().uuid(),
  label: z.string().min(1).max(80),
  quantity: z.number().int().min(1),
  equipped: z.boolean(),
  attuned: z.boolean(),
  charges: z.number().int().min(0).nullable(),
  maxCharges: z.number().int().min(1).nullable(),
  // Weight of one unit in pounds (from the compendium item when linked).
  weight: z.number().min(0),
  // Extra AC from this item when equipped, on top of what the compendium
  // item gives (e.g. a custom +1 shield, a Ring of Protection).
  acBonus: z.number().int(),
  notes: z.string().max(2000),
  sortOrder: z.number().int(),
  item: CompendiumEntrySchema.nullable().optional(),
});
export type InventoryItem = z.infer<typeof InventoryItemSchema>;

export const AddInventoryItemInputSchema = z.object({
  itemId: z.string().nullable().default(null),
  // Defaults to the compendium item's name.
  label: z.string().min(1).max(80).optional(),
  quantity: z.number().int().min(1).default(1),
  equipped: z.boolean().default(false),
  charges: z.number().int().min(0).nullable().default(null),
  maxCharges: z.number().int().min(1).nullable().default(null),
  weight: z.number().min(0).optional(),
  acBonus: z.number().int().default(0),
  notes: z.string().max(2000).default(""),
});
export type AddInventoryItemInput = z.infer<typeof AddInventoryItemInputSchema>;

export const UpdateInventoryItemInputSchema = z.object({
  label: z.string().min(1).max(80).optional(),
  quantity: z.number().int().min(1).optional(),
  equipped: z.boolean().optional(),
  attuned: z.boolean().optional(),
  charges: z.number().int().min(0).nullable().optional(),
  maxCharges: z.number().int().min(1).nullable().optional(),
  weight: z.number().min(0).optional(),
  acBonus: z.number().int().optional(),
  notes: z.string().max(2000).optional(),
  sortOrder: z.number().int().optional(),
}).strict();
export type UpdateInventoryItemInput = z.infer<typeof UpdateInventoryItemInputSchema>;

export const DropItemInputSchema = z.object({
  sceneId: z.string().uuid(),
  // How many of a stack to drop; defaults to all of it.
  quantity: z.number().int().min(1).optional(),
});
export type DropItemInput = z.infer<typeof DropItemInputSchema>;

// World loot: an item sitting on a scene's map, dropped by a character or
// placed by the GM. Removed when picked up or cleaned up by the GM.
export const DroppedItemSchema = z.object({
  id: z.string().uuid(),
  itemId: z.string().nullable().default(null),
  sceneId: z.string().uuid(),
  x: z.number(),
  y: z.number(),
  droppedByCharacterId: z.string().uuid().nullable(),
  droppedByName: z.string().nullable(),
  label: z.string().min(1).max(80),
  charges: z.number().int().min(0).nullable(),
  maxCharges: z.number().int().min(1).nullable(),
  weight: z.number().min(0),
  acBonus: z.number().int(),
  quantity: z.number().int().min(1),
  createdAt: z.string().datetime(),
  item: CompendiumEntrySchema.nullable().optional(),
});
export type DroppedItem = z.infer<typeof DroppedItemSchema>;

export const PickUpItemInputSchema = z.object({
  characterId: z.string().uuid(),
});
export type PickUpItemInput = z.infer<typeof PickUpItemInputSchema>;

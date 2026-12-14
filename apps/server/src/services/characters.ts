import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { CharacterWithClasses, CharacterSheet, DroppedItem } from "@crooked-moon/schema";
import { BACKPACK_SLOT_COUNT, backpackSlotIndex } from "@crooked-moon/schema";
import { characters, characterClassLevels, characterConditions, characterInventoryItems, sceneDroppedItems } from "../db/schema.js";
import { findCharacterTokenPosition } from "./scenes.js";

// Moves an item instance out of a character's inventory slot and onto a
// scene's map as world loot at that character's own token position. Used
// both by a voluntary drop and by wounding an occupied Backpack slot -
// either way the item must not be deleted, just relocated. Returns null
// (leaving the slot's contents untouched) when the slot is empty or the
// character has no token in that scene to drop from.
export async function dropInventoryItemToScene(
  fastify: FastifyInstance,
  characterId: string,
  characterName: string,
  slot: string,
  sceneId: string,
): Promise<DroppedItem | "empty" | "no-token"> {
  const position = await findCharacterTokenPosition(fastify, sceneId, characterId);
  if (!position) return "no-token";

  const [existing] = await fastify.db
    .select()
    .from(characterInventoryItems)
    .where(and(eq(characterInventoryItems.characterId, characterId), eq(characterInventoryItems.slot, slot)))
    .limit(1);
  if (!existing) return "empty";

  const dropped: DroppedItem = {
    id: randomUUID(),
    itemId: existing.itemId,
    sceneId,
    x: position.x,
    y: position.y,
    droppedByCharacterId: characterId,
    droppedByName: characterName,
    label: existing.label,
    charges: existing.charges,
    maxCharges: existing.maxCharges,
    bulk: existing.bulk,
    acBonus: existing.acBonus,
    quantity: existing.quantity,
    createdAt: new Date().toISOString(),
  };
  await fastify.db.insert(sceneDroppedItems).values(dropped);
  await fastify.db.delete(characterInventoryItems).where(eq(characterInventoryItems.id, existing.id));
  return dropped;
}

export async function loadCharacterWithClasses(
  fastify: FastifyInstance,
  characterId: string,
): Promise<CharacterWithClasses | null> {
  const rows = await fastify.db.select().from(characters).where(eq(characters.id, characterId)).limit(1);
  const character = rows[0];
  if (!character) return null;

  const classRows = await fastify.db
    .select({ classId: characterClassLevels.classId, levels: characterClassLevels.levels })
    .from(characterClassLevels)
    .where(eq(characterClassLevels.characterId, characterId));

  return { ...character, classLevels: classRows };
}

// A wounded Backpack slot stays usable and any item there is untouched -
// but if the slot also holds an item, that costs Speed -1 (see
// WoundBackpackSlotInputSchema). A character dies once every Backpack slot
// is wounded.
export async function loadCharacterSheet(fastify: FastifyInstance, characterId: string): Promise<CharacterSheet | null> {
  const character = await loadCharacterWithClasses(fastify, characterId);
  if (!character) return null;

  const conditions = await fastify.db
    .select()
    .from(characterConditions)
    .where(eq(characterConditions.characterId, characterId));

  const woundedSlots = character.woundedBackpackSlots;
  let speedPenalty = 0;
  if (woundedSlots.length > 0) {
    const inventory = await fastify.db
      .select({ slot: characterInventoryItems.slot })
      .from(characterInventoryItems)
      .where(eq(characterInventoryItems.characterId, characterId));
    const occupiedBackpackSlots = new Set(inventory.map((row) => backpackSlotIndex(row.slot)).filter((i): i is number => i !== null));
    speedPenalty = woundedSlots.filter((i) => occupiedBackpackSlots.has(i)).length;
  }

  return {
    ...character,
    computed: { speedPenalty, isDead: character.lifecycleStatus === "dead" || woundedSlots.length >= BACKPACK_SLOT_COUNT },
    conditions,
  };
}

import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { CharacterFeatSchema, type CharacterSheet, type CharacterWithClasses, type DroppedItem, type InventoryItem } from "@crooked-moon/schema";
import { characters, characterClassLevels, characterConditions, characterInventoryItems, sceneDroppedItems } from "../db/schema.js";
import { findCharacterTokenPosition } from "./scenes.js";
import { resolveItemDefinitions } from "./items.js";
import { ContentRepo } from "../rules/dnd/content.js";
import { computeSheet, loadSheetContext } from "../rules/dnd/sheet.js";

type CharacterRow = typeof characters.$inferSelect;

export function rowToCharacter(row: CharacterRow): Omit<CharacterWithClasses, "classLevels"> {
  return {
    ...row,
    savingThrowProficiencies: row.savingThrowProficiencies as CharacterWithClasses["savingThrowProficiencies"],
    feats: row.feats.map((f) => CharacterFeatSchema.parse(f)),
  };
}

export async function loadCharacterWithClasses(fastify: FastifyInstance, characterId: string): Promise<CharacterWithClasses | null> {
  const [row] = await fastify.db.select().from(characters).where(eq(characters.id, characterId)).limit(1);
  if (!row) return null;
  const classRows = await fastify.db
    .select({ classId: characterClassLevels.classId, levels: characterClassLevels.levels, subclassId: characterClassLevels.subclassId })
    .from(characterClassLevels)
    .where(eq(characterClassLevels.characterId, characterId))
    .orderBy(asc(characterClassLevels.position));
  return { ...rowToCharacter(row), classLevels: classRows };
}

export async function loadInventory(fastify: FastifyInstance, characterId: string): Promise<InventoryItem[]> {
  const rows = await fastify.db
    .select()
    .from(characterInventoryItems)
    .where(eq(characterInventoryItems.characterId, characterId))
    .orderBy(asc(characterInventoryItems.sortOrder));
  return resolveItemDefinitions(fastify, rows);
}

export async function loadCharacterSheet(fastify: FastifyInstance, characterId: string, content = new ContentRepo(fastify.db)): Promise<CharacterSheet | null> {
  const character = await loadCharacterWithClasses(fastify, characterId);
  if (!character) return null;
  const [conditions, inventory, ctx] = await Promise.all([
    fastify.db.select().from(characterConditions).where(eq(characterConditions.characterId, characterId)),
    loadInventory(fastify, characterId),
    loadSheetContext(content, character),
  ]);
  return { ...character, computed: computeSheet(character, inventory, ctx), conditions };
}

// Moves (part of) an inventory stack onto a scene's map at the character's
// token. Returns "missing" when the item isn't this character's, "no-token"
// when the character has no token in that scene.
export async function dropInventoryItemToScene(
  fastify: FastifyInstance,
  characterId: string,
  characterName: string,
  inventoryItemId: string,
  sceneId: string,
  quantity?: number,
): Promise<DroppedItem | "missing" | "no-token"> {
  const [existing] = await fastify.db
    .select()
    .from(characterInventoryItems)
    .where(and(eq(characterInventoryItems.characterId, characterId), eq(characterInventoryItems.id, inventoryItemId)))
    .limit(1);
  if (!existing) return "missing";
  const position = await findCharacterTokenPosition(fastify, sceneId, characterId);
  if (!position) return "no-token";

  const count = Math.min(existing.quantity, quantity ?? existing.quantity);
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
    weight: existing.weight,
    acBonus: existing.acBonus,
    quantity: count,
    createdAt: new Date().toISOString(),
  };
  await fastify.db.insert(sceneDroppedItems).values(dropped);
  if (count >= existing.quantity) {
    await fastify.db.delete(characterInventoryItems).where(eq(characterInventoryItems.id, existing.id));
  } else {
    await fastify.db.update(characterInventoryItems).set({ quantity: existing.quantity - count }).where(eq(characterInventoryItems.id, existing.id));
  }
  return dropped;
}

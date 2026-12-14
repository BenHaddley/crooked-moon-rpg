import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import {
  CreateCharacterInputSchema,
  ApplyConditionInputSchema,
  SetInventoryItemInputSchema,
  WoundBackpackSlotInputSchema,
  DropItemInputSchema,
  AwardXpInputSchema,
  ClaimAdvancementInputSchema,
  AllocateExpertiseInputSchema,
  SpendExpertiseInputSchema,
  RetireCharacterInputSchema,
  BuyTraitInputSchema,
  INVENTORY_SLOT_IDS,
  backpackSlotIndex,
  type CharacterWithClasses,
  type CharacterSheet,
  type InventoryItem,
  type CompendiumEntry,
  type CharacterAdvancement,
  type CharacterExpertise,
} from "@crooked-moon/schema";
import { characters, characterClassLevels, characterConditions, characterInventoryItems, characterXpLedger, characterAdvancements, characterExpertises, characterTraits, replacementBackgroundOffers, campaignMembers, compendiumEntries, tokens } from "../db/schema.js";
import { resolveItemDefinitions, resolveItemDefinition } from "../services/items.js";
import { requireAuth } from "../auth/plugin.js";
import { findCompendiumEntry } from "../rules/compendium.js";
import { loadCharacterWithClasses, loadCharacterSheet, dropInventoryItemToScene } from "../services/characters.js";
import { broadcastToScene, broadcastCharacterUpdate } from "./game-socket.js";
import { rollDice } from "../rules/dice.js";
import { advancementState } from "../rules/alpha/advancement.js";
import { EXPERTISE_CATALOG, expertiseCategory } from "../rules/alpha/expertise-catalog.js";

// Every PC gets these regardless of Background (Crow Creation step 3,
// "Equipment Cards": "Every PC has an empty coin purse, a knife, a rope,
// six rations, and 3d6 gc" - see rules/playtest2/backgrounds.json's
// data.startingEquipment for the Background-specific half). The coin purse
// itself isn't a separate inventory row - currentGc already models money
// directly.
const UNIVERSAL_STARTING_EQUIPMENT: { label: string; itemId: string | null; quantity: number }[] = [
  { label: "Knife", itemId: "item.knife", quantity: 1 },
  { label: "Rope", itemId: null, quantity: 1 },
  { label: "Ration", itemId: null, quantity: 6 },
];

// Parses a Background's data.startingEquipment ({label, itemId}[], see
// rules/playtest2/backgrounds.json) into real inventory rows, filling
// slots in the character's fixed hand/belt/backpack layout in order and
// silently dropping anything past the 16 available slots rather than
// failing character creation over it. Pulls a "50 gold coins"-style entry
// out into a currentGc bonus instead of an inventory row, and skips a
// "(pet)"-suffixed entry entirely - there's no pet-ownership model yet
// (Tier 5 of docs/characters-book-roadmap.md), so nothing plausible-looking
// gets silently half-modeled.
function planStartingEquipment(
  characterId: string,
  entries: { label: string; itemId: string | null; quantity?: number }[],
): { inventoryRows: (typeof characterInventoryItems.$inferInsert)[]; goldBonus: number } {
  const inventoryRows: (typeof characterInventoryItems.$inferInsert)[] = [];
  let goldBonus = 0;
  let slotIndex = 0;
  for (const { label, itemId, quantity: fixedQuantity } of entries) {
    const goldMatch = /^(\d+)\s+(?:extra\s+)?gold\s+coins?$/i.exec(label);
    if (goldMatch) {
      goldBonus += Number(goldMatch[1]);
      continue;
    }
    if (/\(pet\)$/i.test(label)) continue;
    if (slotIndex >= INVENTORY_SLOT_IDS.length) continue;

    const quantityMatch = fixedQuantity === undefined ? /^(.*?)\s*\((\d+)\)$/.exec(label) : null;
    const cleanLabel = quantityMatch ? quantityMatch[1] : label;
    const quantity = fixedQuantity ?? (quantityMatch ? Number(quantityMatch[2]) : 1);

    inventoryRows.push({
      id: randomUUID(),
      itemId,
      characterId,
      slot: INVENTORY_SLOT_IDS[slotIndex++],
      label: cleanLabel.slice(0, 60),
      charges: null,
      maxCharges: null,
      quantity,
      bulk: 0,
      acBonus: 0,
    });
  }
  return { inventoryRows, goldBonus };
}

async function ensureBackgroundExpertises(fastify: FastifyInstance, character: CharacterWithClasses) {
  if (!character.backgroundId) return;
  const existing = await fastify.db.select().from(characterExpertises).where(eq(characterExpertises.characterId, character.id));
  if (existing.some((entry) => entry.source === "background")) return;
  const background = await findCompendiumEntry(fastify.db, "background", character.backgroundId);
  const grants = (background?.data.startingExpertises as { name: string; uses: number }[] | undefined) ?? [];
  const now = new Date().toISOString();
  for (const grant of grants) {
    const category = expertiseCategory(grant.name);
    if (!category || grant.uses < 1) continue;
    await fastify.db.insert(characterExpertises).values({
      id: randomUUID(), characterId: character.id, name: grant.name, category,
      currentUses: grant.uses, maxUses: grant.uses, advancementUses: 0, source: "background", createdAt: now, updatedAt: now,
    }).onConflictDoNothing();
  }
}

async function ensureBackgroundTrait(fastify: FastifyInstance, character: CharacterWithClasses) {
  if (!character.backgroundId) return;
  const existing = await fastify.db.select().from(characterTraits).where(eq(characterTraits.characterId, character.id)).limit(1);
  if (existing.some((entry) => entry.source === "background")) return;
  const background = await findCompendiumEntry(fastify.db, "background", character.backgroundId);
  const grant = background?.data.startingTrait as { tree?: string; name?: string } | undefined;
  if (!grant?.name) return;
  const [trait] = await fastify.db.select().from(compendiumEntries).where(and(eq(compendiumEntries.type, "trait"), eq(compendiumEntries.name, grant.name))).limit(1);
  if (!trait) return;
  await fastify.db.insert(characterTraits).values({ id: randomUUID(), characterId: character.id, traitId: trait.id, source: "background", xpSpent: 0, createdAt: new Date().toISOString() }).onConflictDoNothing();
}

const INVENTORY_SLOT_SET = new Set<string>(INVENTORY_SLOT_IDS);

const UpdateCharacterInputSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  image: z.string().nullable().optional(),
  strength: z.number().int().min(-5).max(5).optional(),
  agility: z.number().int().min(-5).max(5).optional(),
  mind: z.number().int().min(-5).max(5).optional(),
  favor: z.number().int().min(0).optional(),
  currentStamina: z.number().int().min(0).optional(),
  maxStamina: z.number().int().min(0).optional(),
  currentGc: z.number().int().min(0).optional(),
  // Assigns (or clears, if null) which campaign this character plays in -
  // lets a player who already owns a character bring it into a new
  // campaign instead of being forced through character creation again.
  campaignId: z.string().uuid().nullable().optional(),
}).strict();

// Owner or the campaign's GM - matches the brief's "characters are normally
// editable only by their owner and authorised GMs" (viewing and managing
// share this same rule; there's no read-only-for-GM tier here).
export async function canManage(fastify: FastifyInstance, userId: string, character: CharacterWithClasses): Promise<boolean> {
  if (character.ownerUserId === userId) return true;
  if (!character.campaignId) return false;

  const membership = await fastify.db
    .select()
    .from(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, character.campaignId), eq(campaignMembers.userId, userId)))
    .limit(1);
  return membership[0]?.role === "gm";
}

export default async function characterRoutes(fastify: FastifyInstance) {
  fastify.post("/api/characters", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = CreateCharacterInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    }
    const input = parsed.data;
    const [replacementOffer] = input.replacementOfferId
      ? await fastify.db.select().from(replacementBackgroundOffers).where(eq(replacementBackgroundOffers.id, input.replacementOfferId)).limit(1)
      : [];
    if (input.replacementOfferId && (!replacementOffer || replacementOffer.ownerUserId !== request.user!.id || replacementOffer.usedAt)) {
      return reply.code(409).send({ error: "That replacement offer is invalid or has already been used" });
    }
    if (replacementOffer && (!input.backgroundId || !replacementOffer.backgroundIds.includes(input.backgroundId))) {
      return reply.code(400).send({ error: "Choose one of the Backgrounds rolled for this replacement character" });
    }
    if (replacementOffer && (input.campaignId ?? null) !== replacementOffer.campaignId) {
      return reply.code(400).send({ error: "The replacement character must remain in the predecessor's campaign" });
    }

    if (input.campaignId) {
      const membership = await fastify.db
        .select()
        .from(campaignMembers)
        .where(and(eq(campaignMembers.campaignId, input.campaignId), eq(campaignMembers.userId, request.user!.id)))
        .limit(1);
      if (membership.length === 0) {
        return reply.code(403).send({ error: "You are not a member of that campaign" });
      }
    }

    // Species and class are both unconfirmed as Alpha character-creation
    // concepts (see docs/alpha-rules-migration.md) - validated against the
    // compendium only when actually supplied, never required.
    if (input.speciesId) {
      const species = await findCompendiumEntry(fastify.db, "species", input.speciesId);
      if (!species) {
        return reply.code(400).send({ error: `Unknown species '${input.speciesId}'` });
      }
    }
    let background: CompendiumEntry | null = null;
    if (input.backgroundId) {
      background = await findCompendiumEntry(fastify.db, "background", input.backgroundId);
      if (!background) {
        return reply.code(400).send({ error: `Unknown background '${input.backgroundId}'` });
      }
    }
    for (const cl of input.classLevels ?? []) {
      const classEntry = await findCompendiumEntry(fastify.db, "class", cl.classId);
      if (!classEntry) {
        return reply.code(400).send({ error: `Unknown class '${cl.classId}'` });
      }
    }

    // Crow Creation's universal "3d6 gc" (see UNIVERSAL_STARTING_EQUIPMENT's
    // comment) - rolled server-side, same as every other roll in this app,
    // rather than trusted from the client. A Background's own gold bonus
    // (e.g. Merchant/Noble's "50 extra gold coins") adds on top, below.
    const startingGc = input.backgroundId ? rollDice("3d6")?.total ?? 0 : 0;

    const now = new Date().toISOString();
    const character = {
      id: randomUUID(),
      ownerUserId: request.user!.id,
      campaignId: input.campaignId ?? null,
      name: input.name,
      image: input.image ?? null,
      speciesId: input.speciesId ?? null,
      backgroundId: input.backgroundId ?? null,
      strength: input.characteristics.strength,
      agility: input.characteristics.agility,
      mind: input.characteristics.mind,
      unspentXp: 0,
      totalXp: 0,
      pendingXp: 0,
      favor: 0,
      // No confirmed starting-Stamina formula yet (blocked on the
      // Characters booklet - see docs/alpha-rebuild-roadmap.md Phase 8),
      // so it's set directly like Favor rather than computed.
      currentStamina: input.maxStamina,
      maxStamina: input.maxStamina,
      currentGc: startingGc,
      woundedBackpackSlots: [],
      rulesetVersion: "playtest2" as const,
      lifecycleStatus: "active" as const,
      retirementBenefit: null,
      retiredAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await fastify.db.insert(characters).values(character);
    const classLevels = input.classLevels ?? [];
    if (classLevels.length > 0) {
      await fastify.db.insert(characterClassLevels).values(
        classLevels.map((cl) => ({
          id: randomUUID(),
          characterId: character.id,
          classId: cl.classId,
          levels: cl.levels,
        })),
      );
    }

    if (background) {
      const backgroundEquipment = (background.data.startingEquipment as { label: string; itemId: string | null }[] | undefined) ?? [];
      const { inventoryRows, goldBonus } = planStartingEquipment(character.id, [...UNIVERSAL_STARTING_EQUIPMENT, ...backgroundEquipment]);
      if (inventoryRows.length > 0) await fastify.db.insert(characterInventoryItems).values(inventoryRows);
      if (goldBonus > 0) {
        character.currentGc += goldBonus;
        await fastify.db.update(characters).set({ currentGc: character.currentGc }).where(eq(characters.id, character.id));
      }
    }

    await ensureBackgroundExpertises(fastify, { ...character, classLevels });
    await ensureBackgroundTrait(fastify, { ...character, classLevels });
    if (replacementOffer) {
      await fastify.db.update(replacementBackgroundOffers).set({ usedAt: now }).where(and(eq(replacementBackgroundOffers.id, replacementOffer.id), isNull(replacementBackgroundOffers.usedAt)));
    }

    const result: CharacterSheet = { ...character, classLevels, computed: { speedPenalty: 0, isDead: false }, conditions: [] };
    return reply.code(201).send(result);
  });

  fastify.get("/api/characters", { preHandler: requireAuth }, async (request, reply) => {
    const rows = await fastify.db.select().from(characters).where(eq(characters.ownerUserId, request.user!.id));
    const sheets = await Promise.all(rows.map((row) => loadCharacterSheet(fastify, row.id)));
    return reply.send(sheets.filter((c): c is CharacterSheet => c !== null));
  });

  fastify.get("/api/characters/:id", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || !(await canManage(fastify, request.user!.id, character))) {
      return reply.code(404).send({ error: "Character not found" });
    }
    const sheet = await loadCharacterSheet(fastify, id);
    return reply.send(sheet);
  });

  fastify.post("/api/characters/:id/duplicate", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await loadCharacterWithClasses(fastify, id);
    if (!existing || !(await canManage(fastify, request.user!.id, existing))) {
      return reply.code(404).send({ error: "Character not found" });
    }
    const sheet = await loadCharacterSheet(fastify, id);
    if (!sheet) return reply.code(404).send({ error: "Character not found" });
    const copyId = randomUUID();
    const now = new Date().toISOString();
    await fastify.db.insert(characters).values({
      id: copyId,
      ownerUserId: request.user!.id,
      campaignId: null,
      name: `${sheet.name} Copy`.slice(0, 80),
      image: sheet.image,
      speciesId: sheet.speciesId,
      backgroundId: sheet.backgroundId,
      strength: sheet.strength,
      agility: sheet.agility,
      mind: sheet.mind,
      unspentXp: sheet.unspentXp,
      totalXp: sheet.totalXp,
      pendingXp: sheet.pendingXp,
      favor: sheet.favor,
      currentStamina: sheet.currentStamina,
      maxStamina: sheet.maxStamina,
      currentGc: sheet.currentGc,
      woundedBackpackSlots: [],
      // A duplicate of a legacy character is still legacy - it copies the
      // same meaningless zeroed characteristics, not real Playtest 2 ones.
      rulesetVersion: sheet.rulesetVersion,
      lifecycleStatus: "active",
      retirementBenefit: null,
      retiredAt: null,
      createdAt: now,
      updatedAt: now,
    });
    await fastify.db.insert(characterClassLevels).values(
      sheet.classLevels.map((cl) => ({ id: randomUUID(), characterId: copyId, classId: cl.classId, levels: cl.levels })),
    );
    const inventory = await fastify.db.select().from(characterInventoryItems).where(eq(characterInventoryItems.characterId, id));
    if (inventory.length) {
      await fastify.db.insert(characterInventoryItems).values(
        inventory.map(({ id: _itemId, ...item }) => ({ ...item, id: randomUUID(), characterId: copyId })),
      );
    }
    return reply.code(201).send(await loadCharacterSheet(fastify, copyId));
  });

  fastify.delete("/api/characters/:id", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await loadCharacterWithClasses(fastify, id);
    if (!existing || !(await canManage(fastify, request.user!.id, existing))) {
      return reply.code(404).send({ error: "Character not found" });
    }
    await fastify.db.update(tokens).set({ characterId: null }).where(eq(tokens.characterId, id));
    await fastify.db.delete(characterInventoryItems).where(eq(characterInventoryItems.characterId, id));
    await fastify.db.delete(characterConditions).where(eq(characterConditions.characterId, id));
    await fastify.db.delete(characterXpLedger).where(eq(characterXpLedger.characterId, id));
    await fastify.db.delete(characterAdvancements).where(eq(characterAdvancements.characterId, id));
    await fastify.db.delete(characterExpertises).where(eq(characterExpertises.characterId, id));
    await fastify.db.delete(characterTraits).where(eq(characterTraits.characterId, id));
    await fastify.db.delete(replacementBackgroundOffers).where(eq(replacementBackgroundOffers.predecessorCharacterId, id));
    await fastify.db.delete(characterClassLevels).where(eq(characterClassLevels.characterId, id));
    await fastify.db.delete(characters).where(eq(characters.id, id));
    return reply.code(204).send();
  });

  fastify.patch("/api/characters/:id", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = UpdateCharacterInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    }

    const existing = await loadCharacterWithClasses(fastify, id);
    if (!existing || !(await canManage(fastify, request.user!.id, existing))) {
      return reply.code(404).send({ error: "Character not found" });
    }

    // Reassigning which campaign a character belongs to is an owner
    // decision, not something a GM should be able to do to someone else's
    // character just because canManage() lets them adjust its HP/Favor -
    // and joining a campaign requires actually being a member of it.
    if (parsed.data.campaignId !== undefined) {
      if (existing.ownerUserId !== request.user!.id) {
        return reply.code(403).send({ error: "Only this character's owner can change its campaign" });
      }
      if (parsed.data.campaignId) {
        const membership = await fastify.db
          .select()
          .from(campaignMembers)
          .where(and(eq(campaignMembers.campaignId, parsed.data.campaignId), eq(campaignMembers.userId, request.user!.id)))
          .limit(1);
        if (membership.length === 0) {
          return reply.code(403).send({ error: "You are not a member of that campaign" });
        }
      }
    }

    await fastify.db
      .update(characters)
      .set({ ...parsed.data, updatedAt: new Date().toISOString() })
      .where(eq(characters.id, id));

    const updated = await loadCharacterSheet(fastify, id);
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.send(updated);
  });

  fastify.get("/api/characters/:id/advancement", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || !(await canManage(fastify, request.user!.id, character))) return reply.code(404).send({ error: "Character not found" });
    await ensureBackgroundExpertises(fastify, character);
    const [rows, expertises] = await Promise.all([
      fastify.db.select().from(characterAdvancements).where(eq(characterAdvancements.characterId, id)),
      fastify.db.select().from(characterExpertises).where(eq(characterExpertises.characterId, id)),
    ]);
    return reply.send(advancementState(character.totalXp, rows as CharacterAdvancement[], expertises as CharacterExpertise[]));
  });

  fastify.get("/api/expertises", { preHandler: requireAuth }, async (_request, reply) => reply.send(EXPERTISE_CATALOG));

  fastify.get("/api/characters/:id/traits", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || !(await canManage(fastify, request.user!.id, character))) return reply.code(404).send({ error: "Character not found" });
    await ensureBackgroundTrait(fastify, character);
    const owned = await fastify.db.select().from(characterTraits).where(eq(characterTraits.characterId, id));
    const definitions = await fastify.db.select().from(compendiumEntries).where(eq(compendiumEntries.type, "trait"));
    return reply.send(owned.map((row) => ({ ...row, trait: definitions.find((entry) => entry.id === row.traitId) ?? null })));
  });

  fastify.post("/api/characters/:id/traits", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = BuyTraitInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || character.ownerUserId !== request.user!.id) return reply.code(404).send({ error: "Character not found" });
    if (character.lifecycleStatus !== "active") return reply.code(409).send({ error: "Only an active character can buy traits" });
    await ensureBackgroundTrait(fastify, character);
    const [trait] = await fastify.db.select().from(compendiumEntries).where(and(eq(compendiumEntries.type, "trait"), eq(compendiumEntries.id, parsed.data.traitId))).limit(1);
    if (!trait) return reply.code(404).send({ error: "Trait not found" });
    const data = trait.data as { tree: string; tier: number; xpCost: number; prerequisite: { minimumOwnedTier: number } };
    if (character.unspentXp < data.xpCost) return reply.code(409).send({ error: "Not enough unspent XP" });
    const owned = await fastify.db.select().from(characterTraits).where(eq(characterTraits.characterId, id));
    if (owned.some((entry) => entry.traitId === trait.id)) return reply.code(409).send({ error: "That trait is already owned" });
    const definitions = await fastify.db.select().from(compendiumEntries).where(eq(compendiumEntries.type, "trait"));
    const connected = owned.some((entry) => {
      const definition = definitions.find((candidate) => candidate.id === entry.traitId);
      const ownedData = definition?.data as { tree?: string; tier?: number } | undefined;
      return ownedData?.tree === data.tree && (ownedData.tier ?? 0) >= data.prerequisite.minimumOwnedTier;
    });
    if (!connected) return reply.code(409).send({ error: "That trait is not connected to one you own" });
    const now = new Date().toISOString();
    const row = { id: randomUUID(), characterId: id, traitId: trait.id, source: "purchased" as const, xpSpent: data.xpCost, createdAt: now };
    fastify.db.transaction((tx) => {
      tx.insert(characterTraits).values(row).run();
      tx.update(characters).set({ unspentXp: character.unspentXp - data.xpCost, updatedAt: now }).where(eq(characters.id, id)).run();
      tx.insert(characterXpLedger).values({ id: randomUUID(), characterId: id, amount: -data.xpCost, state: "spent", reason: `Trait: ${trait.name}`, createdBy: request.user!.id, createdAt: now }).run();
    });
    void broadcastCharacterUpdate(fastify, id);
    return reply.code(201).send({ ...row, trait, remainingXp: character.unspentXp - data.xpCost });
  });

  fastify.post("/api/characters/:id/expertises", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = AllocateExpertiseInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || character.ownerUserId !== request.user!.id) return reply.code(404).send({ error: "Character not found" });
    await ensureBackgroundExpertises(fastify, character);
    const category = expertiseCategory(parsed.data.name);
    if (!category) return reply.code(400).send({ error: "Unknown expertise" });
    const [advancements, expertises] = await Promise.all([
      fastify.db.select().from(characterAdvancements).where(eq(characterAdvancements.characterId, id)),
      fastify.db.select().from(characterExpertises).where(eq(characterExpertises.characterId, id)),
    ]);
    const state = advancementState(character.totalXp, advancements as CharacterAdvancement[], expertises as CharacterExpertise[]);
    if (parsed.data.uses > state.unallocatedExpertiseUses) return reply.code(409).send({ error: "Not enough unallocated expertise uses" });
    const existing = expertises.find((entry) => entry.name.toLowerCase() === parsed.data.name.toLowerCase());
    const now = new Date().toISOString();
    if (existing) {
      await fastify.db.update(characterExpertises).set({
        maxUses: existing.maxUses + parsed.data.uses,
        currentUses: existing.currentUses + parsed.data.uses,
        advancementUses: existing.advancementUses + parsed.data.uses,
        updatedAt: now,
      }).where(eq(characterExpertises.id, existing.id));
    } else {
      await fastify.db.insert(characterExpertises).values({
        id: randomUUID(), characterId: id, name: EXPERTISE_CATALOG.find((entry) => entry.name.toLowerCase() === parsed.data.name.toLowerCase())!.name,
        category, currentUses: parsed.data.uses, maxUses: parsed.data.uses, advancementUses: parsed.data.uses, source: "advancement", createdAt: now, updatedAt: now,
      });
    }
    const updated = await fastify.db.select().from(characterExpertises).where(eq(characterExpertises.characterId, id));
    return reply.code(201).send(advancementState(character.totalXp, advancements as CharacterAdvancement[], updated as CharacterExpertise[]));
  });

  fastify.post("/api/characters/:id/expertises/:expertiseId/spend", { preHandler: requireAuth }, async (request, reply) => {
    const { id, expertiseId } = request.params as { id: string; expertiseId: string };
    const parsed = SpendExpertiseInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || character.ownerUserId !== request.user!.id) return reply.code(404).send({ error: "Character not found" });
    const [expertise] = await fastify.db.select().from(characterExpertises).where(and(eq(characterExpertises.id, expertiseId), eq(characterExpertises.characterId, id))).limit(1);
    if (!expertise) return reply.code(404).send({ error: "Expertise not found" });
    if (expertise.currentUses < parsed.data.uses) return reply.code(409).send({ error: "That expertise has no uses remaining" });
    await fastify.db.update(characterExpertises).set({ currentUses: expertise.currentUses - parsed.data.uses, updatedAt: new Date().toISOString() }).where(eq(characterExpertises.id, expertise.id));
    return reply.send({ ...expertise, currentUses: expertise.currentUses - parsed.data.uses });
  });

  // Only a campaign GM can certify recovered treasure as XP. It remains
  // pending until the party completes a rest; players cannot PATCH XP.
  fastify.post("/api/characters/:id/xp", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = AwardXpInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character?.campaignId) return reply.code(404).send({ error: "Character not found" });
    const [membership] = await fastify.db.select().from(campaignMembers).where(and(eq(campaignMembers.campaignId, character.campaignId), eq(campaignMembers.userId, request.user!.id))).limit(1);
    if (membership?.role !== "gm") return reply.code(403).send({ error: "Only the campaign GM can award recovered XP" });
    const now = new Date().toISOString();
    fastify.db.transaction((tx) => {
      tx.insert(characterXpLedger).values({ id: randomUUID(), characterId: id, amount: parsed.data.amount, state: "pending", reason: parsed.data.reason, createdBy: request.user!.id, createdAt: now }).run();
      tx.update(characters).set({ pendingXp: character.pendingXp + parsed.data.amount, updatedAt: now }).where(eq(characters.id, id)).run();
    });
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.code(201).send(await loadCharacterSheet(fastify, id));
  });

  // Optional Ref ruling from "Starting With More": a newly created Crow
  // may start at the lowest TXP already in the party and receive half that
  // amount as equipment-only gold. This is deliberately explicit and
  // one-shot; it never happens silently during character creation.
  fastify.post("/api/characters/:id/replacement-catchup", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character?.campaignId) return reply.code(404).send({ error: "Character not found" });
    const [membership] = await fastify.db.select().from(campaignMembers).where(and(eq(campaignMembers.campaignId, character.campaignId), eq(campaignMembers.userId, request.user!.id))).limit(1);
    if (membership?.role !== "gm") return reply.code(403).send({ error: "Only the campaign GM can grant replacement catch-up" });
    const [existing] = await fastify.db.select().from(characterXpLedger).where(and(eq(characterXpLedger.characterId, id), eq(characterXpLedger.reason, "Replacement character starting TXP"))).limit(1);
    if (existing) return reply.code(409).send({ error: "Replacement catch-up was already granted" });
    const party = (await fastify.db.select().from(characters).where(eq(characters.campaignId, character.campaignId))).filter(c => c.id !== id && c.lifecycleStatus === "active");
    if (!party.length || party.some(c => c.totalXp < 5000)) return reply.code(409).send({ error: "Every other active Crow must have at least 5,000 TXP" });
    const startingXp = Math.min(...party.map(c => c.totalXp));
    const equipmentGc = Math.floor(startingXp / 2), now = new Date().toISOString();
    fastify.db.transaction(tx => {
      tx.update(characters).set({ totalXp: startingXp, unspentXp: startingXp, currentGc: character.currentGc + equipmentGc, updatedAt: now }).where(eq(characters.id, id)).run();
      tx.insert(characterXpLedger).values({ id: randomUUID(), characterId: id, amount: startingXp, state: "adjustment", reason: "Replacement character starting TXP", createdBy: request.user!.id, createdAt: now }).run();
    });
    return reply.send({ character: await loadCharacterSheet(fastify, id), startingXp, equipmentGc, equipmentRestriction: "This gold can buy equipment but cannot upgrade village institutions." });
  });

  // This is the first server-authoritative rest seam. Later rest activities
  // plug into the same transaction instead of inventing another XP gate.
  fastify.post("/api/characters/:id/rest", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || !(await canManage(fastify, request.user!.id, character))) return reply.code(404).send({ error: "Character not found" });
    if (character.lifecycleStatus !== "active") return reply.code(409).send({ error: `A ${character.lifecycleStatus} character cannot rest` });
    const now = new Date().toISOString();
    const woundedBackpackSlots = character.woundedBackpackSlots.slice(0, Math.max(0, character.woundedBackpackSlots.length - 1));
    fastify.db.transaction((tx) => {
      tx.update(characters).set({
        pendingXp: 0,
        unspentXp: character.unspentXp + character.pendingXp,
        totalXp: character.totalXp + character.pendingXp,
        currentStamina: character.maxStamina,
        woundedBackpackSlots,
        updatedAt: now,
      }).where(eq(characters.id, id)).run();
      tx.update(characterXpLedger).set({ state: "settled" }).where(and(eq(characterXpLedger.characterId, id), eq(characterXpLedger.state, "pending"))).run();
      tx.update(characterExpertises).set({ currentUses: characterExpertises.maxUses, updatedAt: now }).where(eq(characterExpertises.characterId, id)).run();
    });
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.send(await loadCharacterSheet(fastify, id));
  });

  fastify.post("/api/characters/:id/advancement/claim", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = ClaimAdvancementInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || character.ownerUserId !== request.user!.id) return reply.code(404).send({ error: "Character not found" });
    const rows = await fastify.db.select().from(characterAdvancements).where(eq(characterAdvancements.characterId, id));
    const expertises = await fastify.db.select().from(characterExpertises).where(eq(characterExpertises.characterId, id));
    const state = advancementState(character.totalXp, rows as CharacterAdvancement[], expertises as CharacterExpertise[]);
    const available = parsed.data.track === "expertise_stamina" ? state.availableExpertiseStaminaThresholds : state.availableCharacteristicThresholds;
    if (!available.includes(parsed.data.threshold)) return reply.code(409).send({ error: "That advancement is not available" });

    let staminaGained = 0;
    let expertiseUsesGained = 0;
    let characteristic: "strength" | "agility" | "mind" | null = null;
    if (parsed.data.track === "expertise_stamina") {
      if (parsed.data.choice === "stamina_2") staminaGained = 2;
      else if (parsed.data.choice === "expertise_3") expertiseUsesGained = 3;
      else if (parsed.data.choice === "mixed") { staminaGained = 1; expertiseUsesGained = 1; }
      else return reply.code(400).send({ error: "Invalid choice for this advancement" });
    } else {
      if (!["strength", "agility", "mind"].includes(parsed.data.choice)) return reply.code(400).send({ error: "Choose a characteristic" });
      characteristic = parsed.data.choice as "strength" | "agility" | "mind";
      if (character[characteristic] >= 4) return reply.code(409).send({ error: "That characteristic is already at its maximum" });
    }
    const now = new Date().toISOString();
    const entry = { id: randomUUID(), characterId: id, track: parsed.data.track, threshold: parsed.data.threshold, choice: parsed.data.choice, characteristic, staminaGained, expertiseUsesGained, createdAt: now };
    fastify.db.transaction((tx) => {
      tx.insert(characterAdvancements).values(entry).run();
      const changes: Partial<typeof characters.$inferInsert> = { updatedAt: now };
      if (staminaGained) { changes.maxStamina = character.maxStamina + staminaGained; changes.currentStamina = character.currentStamina + staminaGained; }
      if (characteristic) changes[characteristic] = character[characteristic] + 1;
      tx.update(characters).set(changes).where(eq(characters.id, id)).run();
    });
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.code(201).send({ character: await loadCharacterSheet(fastify, id), advancement: entry });
  });

  fastify.post("/api/characters/:id/retire", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = RetireCharacterInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || character.ownerUserId !== request.user!.id) return reply.code(404).send({ error: "Character not found" });
    if (character.lifecycleStatus !== "active") return reply.code(409).send({ error: "Only an active character can retire" });
    if (character.totalXp < 60_000) return reply.code(409).send({ error: "Retirement requires at least 60,000 total XP" });
    const now = new Date().toISOString();
    await fastify.db.update(characters).set({ lifecycleStatus: "retired", retirementBenefit: parsed.data.benefit, retiredAt: now, updatedAt: now }).where(eq(characters.id, id));
    await fastify.db.update(tokens).set({ characterId: null }).where(eq(tokens.characterId, id));
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character retirement broadcast failed"));
    return reply.send(await loadCharacterSheet(fastify, id));
  });

  fastify.post("/api/characters/:id/replacement-offer", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || character.ownerUserId !== request.user!.id) return reply.code(404).send({ error: "Character not found" });
    if (character.lifecycleStatus !== "dead") return reply.code(409).send({ error: "Replacement Background rolls require a dead predecessor" });
    const previous = await fastify.db.select().from(replacementBackgroundOffers).where(and(eq(replacementBackgroundOffers.predecessorCharacterId, id), eq(replacementBackgroundOffers.ownerUserId, request.user!.id))).limit(1);
    if (previous[0] && !previous[0].usedAt) return reply.send(previous[0]);
    const bonuses = await fastify.db.select().from(characterAdvancements).where(eq(characterAdvancements.characterId, id));
    const rollCount = 1 + bonuses.length;
    const backgrounds = await fastify.db.select().from(compendiumEntries).where(eq(compendiumEntries.type, "background"));
    const backgroundIds: string[] = [];
    for (let i = 0; i < rollCount; i += 1) {
      const row = rollDice("1d6")?.total;
      const col = rollDice("1d6")?.total;
      const match = backgrounds.find((entry) => {
        const data = entry.data as { rollRow?: number; rollCol?: number };
        return data.rollRow === row && data.rollCol === col;
      });
      if (match && !backgroundIds.includes(match.slug)) backgroundIds.push(match.slug);
    }
    if (!backgroundIds.length) return reply.code(409).send({ error: "Background table is unavailable" });
    const offer = { id: randomUUID(), predecessorCharacterId: id, ownerUserId: request.user!.id, campaignId: character.campaignId, backgroundIds, rollCount, usedAt: null, createdAt: new Date().toISOString() };
    await fastify.db.insert(replacementBackgroundOffers).values(offer);
    return reply.code(201).send(offer);
  });

  fastify.post("/api/characters/:id/conditions", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || !(await canManage(fastify, request.user!.id, character))) {
      return reply.code(404).send({ error: "Character not found" });
    }

    const parsed = ApplyConditionInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    }

    const condition = {
      id: randomUUID(),
      characterId: id,
      name: parsed.data.name,
      source: parsed.data.source,
      appliedAt: new Date().toISOString(),
    };
    await fastify.db.insert(characterConditions).values(condition);
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.code(201).send(condition);
  });

  fastify.delete("/api/characters/:id/conditions/:conditionId", { preHandler: requireAuth }, async (request, reply) => {
    const { id, conditionId } = request.params as { id: string; conditionId: string };
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || !(await canManage(fastify, request.user!.id, character))) {
      return reply.code(404).send({ error: "Character not found" });
    }

    await fastify.db
      .delete(characterConditions)
      .where(and(eq(characterConditions.id, conditionId), eq(characterConditions.characterId, id)));
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.code(204).send();
  });

  fastify.get("/api/characters/:id/inventory", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || !(await canManage(fastify, request.user!.id, character))) {
      return reply.code(404).send({ error: "Character not found" });
    }
    const items: InventoryItem[] = await fastify.db
      .select()
      .from(characterInventoryItems)
      .where(eq(characterInventoryItems.characterId, id));
    return reply.send(await resolveItemDefinitions(fastify, items));
  });

  // Upsert-by-slot: PUT always fully replaces whatever is in that slot (or
  // creates it), so "move an item to an empty slot" and "swap two slots"
  // are just two of these calls from the client - no separate move/swap
  // endpoint needed, matching how the slot UI already thinks about state.
  fastify.put("/api/characters/:id/inventory/:slot", { preHandler: requireAuth }, async (request, reply) => {
    const { id, slot } = request.params as { id: string; slot: string };
    if (!INVENTORY_SLOT_SET.has(slot)) return reply.code(400).send({ error: `Unknown inventory slot '${slot}'` });

    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || !(await canManage(fastify, request.user!.id, character))) {
      return reply.code(404).send({ error: "Character not found" });
    }

    const parsed = SetInventoryItemInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    if (parsed.data.itemId && !(await resolveItemDefinition(fastify, parsed.data.itemId))) {
      return reply.code(400).send({ error: "Unknown Compendium item" });
    }

    const existing = await fastify.db
      .select({ id: characterInventoryItems.id })
      .from(characterInventoryItems)
      .where(and(eq(characterInventoryItems.characterId, id), eq(characterInventoryItems.slot, slot)))
      .limit(1);

    const item: InventoryItem = { id: existing[0]?.id ?? randomUUID(), characterId: id, slot: slot as InventoryItem["slot"], ...parsed.data };
    if (existing[0]) {
      await fastify.db.update(characterInventoryItems).set(item).where(eq(characterInventoryItems.id, item.id));
    } else {
      await fastify.db.insert(characterInventoryItems).values(item);
    }
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.send({ ...item, item: await resolveItemDefinition(fastify, item.itemId) });
  });

  fastify.delete("/api/characters/:id/inventory/:slot", { preHandler: requireAuth }, async (request, reply) => {
    const { id, slot } = request.params as { id: string; slot: string };
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || !(await canManage(fastify, request.user!.id, character))) {
      return reply.code(404).send({ error: "Character not found" });
    }
    await fastify.db
      .delete(characterInventoryItems)
      .where(and(eq(characterInventoryItems.characterId, id), eq(characterInventoryItems.slot, slot)));
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.code(204).send();
  });

  // Spends one Charge - the book's real mechanic for tools like a Healer's
  // Bag or Handyman's Tools ("Contain 10 charges"), not the earlier
  // "usage dice" mockup. 404s if the slot is empty or already has no
  // charges to track (a plain item with maxCharges: null), 409s if it's
  // at 0 - both distinct from a generic 400 so the client can tell "this
  // item can't be used this way" from "it's used up".
  fastify.post("/api/characters/:id/inventory/:slot/use", { preHandler: requireAuth }, async (request, reply) => {
    const { id, slot } = request.params as { id: string; slot: string };
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || !(await canManage(fastify, request.user!.id, character))) {
      return reply.code(404).send({ error: "Character not found" });
    }
    const rows = await fastify.db
      .select()
      .from(characterInventoryItems)
      .where(and(eq(characterInventoryItems.characterId, id), eq(characterInventoryItems.slot, slot)))
      .limit(1);
    const item = rows[0];
    if (!item || item.charges === null) return reply.code(404).send({ error: "That slot has no chargeable item" });
    if (item.charges <= 0) return reply.code(409).send({ error: "No charges remaining" });

    const charges = item.charges - 1;
    await fastify.db.update(characterInventoryItems).set({ charges }).where(eq(characterInventoryItems.id, item.id));
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.send({ ...item, charges, item: await resolveItemDefinition(fastify, item.itemId) });
  });

  // A voluntary drop (as opposed to a wound forcing one) - any occupied
  // Hand/Belt/Backpack slot can be dropped to the ground, not just Backpack.
  fastify.post("/api/characters/:id/inventory/:slot/drop", { preHandler: requireAuth }, async (request, reply) => {
    const { id, slot } = request.params as { id: string; slot: string };
    if (!INVENTORY_SLOT_SET.has(slot)) return reply.code(400).send({ error: `Unknown inventory slot '${slot}'` });

    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || !(await canManage(fastify, request.user!.id, character))) {
      return reply.code(404).send({ error: "Character not found" });
    }

    const parsed = DropItemInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    const result = await dropInventoryItemToScene(fastify, id, character.name, slot, parsed.data.sceneId);
    if (result === "empty") return reply.code(404).send({ error: "That slot is empty" });
    if (result === "no-token") return reply.code(400).send({ error: "This character has no token in that scene" });

    broadcastToScene(parsed.data.sceneId, { type: "dropped-item:created", item: result });
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.code(201).send(result);
  });

  // Wounds a Backpack slot: the slot stays usable and any item already
  // there is untouched (see WoundBackpackSlotInputSchema) - a wound just
  // marks the slot, and loadCharacterSheet derives the Speed -1 penalty and
  // death (all 10 slots wounded) from it. 409s if that slot is already
  // wounded, since re-wounding it is meaningless.
  fastify.post("/api/characters/:id/wounds", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || !(await canManage(fastify, request.user!.id, character))) {
      return reply.code(404).send({ error: "Character not found" });
    }

    const parsed = WoundBackpackSlotInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    const slotIndex = backpackSlotIndex(parsed.data.slot);
    if (slotIndex === null) return reply.code(400).send({ error: "Only a Backpack slot can be wounded" });

    const [row] = await fastify.db.select({ woundedBackpackSlots: characters.woundedBackpackSlots }).from(characters).where(eq(characters.id, id)).limit(1);
    const wounded = row?.woundedBackpackSlots ?? [];
    if (wounded.includes(slotIndex)) return reply.code(409).send({ error: "That slot is already wounded" });

    const nextWounds = [...wounded, slotIndex];
    await fastify.db
      .update(characters)
      .set({ woundedBackpackSlots: nextWounds, lifecycleStatus: nextWounds.length >= 10 ? "dead" : character.lifecycleStatus, updatedAt: new Date().toISOString() })
      .where(eq(characters.id, id));

    const updated = await loadCharacterSheet(fastify, id);
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.send(updated);
  });

  // Heals a wounded Backpack slot. Death itself is permanent; removing a
  // wound after the tenth slot does not reactivate the character.
  fastify.delete("/api/characters/:id/wounds/:slot", { preHandler: requireAuth }, async (request, reply) => {
    const { id, slot } = request.params as { id: string; slot: string };
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || !(await canManage(fastify, request.user!.id, character))) {
      return reply.code(404).send({ error: "Character not found" });
    }

    const slotIndex = backpackSlotIndex(slot);
    if (slotIndex === null) return reply.code(400).send({ error: "Only a Backpack slot can be healed" });

    const [row] = await fastify.db.select({ woundedBackpackSlots: characters.woundedBackpackSlots }).from(characters).where(eq(characters.id, id)).limit(1);
    const wounded = row?.woundedBackpackSlots ?? [];
    if (!wounded.includes(slotIndex)) return reply.code(404).send({ error: "That slot isn't wounded" });

    await fastify.db
      .update(characters)
      .set({ woundedBackpackSlots: wounded.filter((i) => i !== slotIndex), updatedAt: new Date().toISOString() })
      .where(eq(characters.id, id));

    const updated = await loadCharacterSheet(fastify, id);
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.send(updated);
  });
}

import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { and, desc, eq, isNotNull, or } from "drizzle-orm";
import {
  CreateSceneInputSchema,
  CreateTokenInputSchema,
  UpdateWallsInputSchema,
  UpdateGridInputSchema,
  UpdateSceneInputSchema,
  UpdateFogInputSchema,
  PickUpItemInputSchema,
  type Scene,
  type Token,
  type DroppedItem,
  type InventoryItem,
} from "@crooked-moon/schema";
import { scenes, tokens, sceneDroppedItems, characters, characterInventoryItems } from "../db/schema.js";
import { resolveItemDefinitions, resolveItemDefinition } from "../services/items.js";
import { requireAuth } from "../auth/plugin.js";
import { getMembershipRole } from "../services/campaigns.js";
import { getSceneCampaignId, playerCanAccessScene } from "../services/scenes.js";
import { revealFromToken } from "../services/fog.js";
import { broadcastCharacterUpdate, broadcastToScene, broadcastToSceneByRole, scenePlayersOnline } from "./game-socket.js";
import { loadCharacterWithClasses, loadCharacterSheet } from "../services/characters.js";
import { canManage } from "./characters.js";
import { ContentRepo, monsterData } from "../rules/dnd/content.js";
import { tokenSizeFor } from "../rules/dnd/monsters.js";

export default async function sceneRoutes(fastify: FastifyInstance) {
  fastify.post("/api/campaigns/:campaignId/scenes", { preHandler: requireAuth }, async (request, reply) => {
    const { campaignId } = request.params as { campaignId: string };
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Campaign not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can create scenes" });

    const parsed = CreateSceneInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    const scene: Scene = {
      id: randomUUID(),
      campaignId,
      createdAt: new Date().toISOString(),
      walls: [],
      revealedCells: [],
      gridOffsetX: 0,
      gridOffsetY: 0,
      gridOpacity: 100,
      gridVisible: true,
      snapToGrid: true,
      feetPerCell: 5,
      ...parsed.data,
    };
    await fastify.db.insert(scenes).values(scene);
    return reply.code(201).send(scene);
  });

  fastify.patch("/api/scenes/:id", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, id);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can edit scene settings" });

    const parsed = UpdateSceneInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    if (Object.keys(parsed.data).length === 0) return reply.code(400).send({ error: "No fields to update" });

    await fastify.db.update(scenes).set(parsed.data).where(eq(scenes.id, id));
    broadcastToScene(id, { type: "scene:updated", ...parsed.data });
    return reply.send(parsed.data);
  });

  fastify.get("/api/campaigns/:campaignId/scenes", { preHandler: requireAuth }, async (request, reply) => {
    const { campaignId } = request.params as { campaignId: string };
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Campaign not found" });

    const rows = role === "gm"
      ? await fastify.db.select().from(scenes).where(eq(scenes.campaignId, campaignId))
      : await fastify.db
          .select({ scene: scenes })
          .from(scenes)
          .innerJoin(tokens, and(eq(tokens.sceneId, scenes.id), eq(tokens.ownerUserId, request.user!.id)))
          .where(eq(scenes.campaignId, campaignId))
          .orderBy(desc(scenes.createdAt))
          .limit(1)
          .then((matches) => matches.map(({ scene }) => scene));
    if (role !== "gm") return reply.send(rows);

    // Which scenes hold the party: player-character tokens placed there,
    // plus players connected to the scene right now.
    const occupied = await fastify.db
      .select({ sceneId: tokens.sceneId, name: tokens.name })
      .from(tokens)
      .innerJoin(scenes, eq(scenes.id, tokens.sceneId))
      .where(and(eq(scenes.campaignId, campaignId), or(isNotNull(tokens.characterId), isNotNull(tokens.ownerUserId))));
    const namesByScene = new Map<string, string[]>();
    for (const { sceneId, name } of occupied) namesByScene.set(sceneId, [...(namesByScene.get(sceneId) ?? []), name]);
    return reply.send(rows.map((scene) => ({
      ...scene,
      playerTokens: namesByScene.get(scene.id) ?? [],
      playersOnline: scenePlayersOnline(scene.id),
    })));
  });

  fastify.get("/api/scenes/:id", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, id);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm" && !(await playerCanAccessScene(fastify, id, request.user!.id))) {
      return reply.code(404).send({ error: "Scene not found" });
    }

    const [scene] = await fastify.db.select().from(scenes).where(eq(scenes.id, id)).limit(1);
    const tokenRows = await fastify.db.select().from(tokens).where(eq(tokens.sceneId, id));
    // GM-only tokens (hidden monsters, etc.) are invisible to everyone else.
    const visibleTokens = role === "gm" ? tokenRows : tokenRows.filter((t) => !t.gmOnly);

    return reply.send({ ...scene, role, tokens: visibleTokens });
  });

  fastify.post("/api/scenes/:id/tokens", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, id);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can add tokens" });

    const parsed = CreateTokenInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    let ownerUserId = parsed.data.ownerUserId;
    if (parsed.data.characterId) {
      const [character] = await fastify.db
        .select({ ownerUserId: characters.ownerUserId, campaignId: characters.campaignId, image: characters.image })
        .from(characters)
        .where(eq(characters.id, parsed.data.characterId))
        .limit(1);
      if (!character || character.campaignId !== campaignId) {
        return reply.code(400).send({ error: "Character does not belong to this campaign" });
      }
      // Character ownership is authoritative. A GM browser can retain stale
      // party data after an account transfer; trusting its ownerUserId would
      // create a correctly linked token that the real player still cannot see.
      ownerUserId = character.ownerUserId;
      parsed.data.image = character.image;
    }

    // A monster token takes its HP, AC and size from the stat block unless
    // the GM gave them.
    let monsterFields = { monsterId: null as string | null, currentHp: parsed.data.currentHp ?? null, maxHp: parsed.data.maxHp ?? null, armorClass: parsed.data.armorClass ?? null };
    let size = parsed.data.size;
    if (parsed.data.monsterId) {
      const monster = await new ContentRepo(fastify.db).get("monster", parsed.data.monsterId);
      if (!monster) return reply.code(400).send({ error: "Unknown monster" });
      const data = monsterData(monster);
      const maxHp = parsed.data.maxHp ?? data.hitPoints;
      monsterFields = { monsterId: monster.id, maxHp, currentHp: parsed.data.currentHp ?? maxHp, armorClass: parsed.data.armorClass ?? data.armorClass };
      if (request.body && (request.body as { size?: unknown }).size === undefined) size = tokenSizeFor(data.size);
    }

    const token: Token = { id: randomUUID(), sceneId: id, ...parsed.data, size, ...monsterFields, ownerUserId };
    await fastify.db.insert(tokens).values(token);
    // A GM always learns about a new token (hidden or not); a player only
    // if it's visible to them - mirrors the GET /scenes/:id filter.
    broadcastToSceneByRole(id, (viewerRole) => (viewerRole === "gm" || !token.gmOnly ? { type: "token:created", token } : null));

    const revealedCells = await revealFromToken(fastify, id, token);
    if (revealedCells) broadcastToScene(id, { type: "fog:updated", revealedCells });

    return reply.code(201).send(token);
  });

  fastify.patch("/api/scenes/:id/walls", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, id);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can edit walls" });

    const parsed = UpdateWallsInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    await fastify.db.update(scenes).set({ walls: parsed.data.walls }).where(eq(scenes.id, id));
    broadcastToScene(id, { type: "walls:updated", walls: parsed.data.walls });
    return reply.send({ walls: parsed.data.walls });
  });

  fastify.patch("/api/scenes/:id/fog", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, id);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can edit fog" });

    const parsed = UpdateFogInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    await fastify.db.update(scenes).set({ revealedCells: parsed.data.revealedCells }).where(eq(scenes.id, id));
    broadcastToScene(id, { type: "fog:updated", revealedCells: parsed.data.revealedCells });
    return reply.send({ revealedCells: parsed.data.revealedCells });
  });

  fastify.patch("/api/scenes/:id/grid", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, id);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can edit the grid" });

    const parsed = UpdateGridInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    if (Object.keys(parsed.data).length === 0) return reply.code(400).send({ error: "No fields to update" });

    await fastify.db.update(scenes).set(parsed.data).where(eq(scenes.id, id));
    broadcastToScene(id, { type: "scene:updated", ...parsed.data });
    return reply.send(parsed.data);
  });

  fastify.get("/api/scenes/:id/dropped-items", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, id);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm" && !(await playerCanAccessScene(fastify, id, request.user!.id))) {
      return reply.code(404).send({ error: "Scene not found" });
    }

    const items: DroppedItem[] = await fastify.db.select().from(sceneDroppedItems).where(eq(sceneDroppedItems.sceneId, id));
    return reply.send(await resolveItemDefinitions(fastify, items));
  });

  // Moves world loot back into a character's inventory. The acting user
  // must control the destination character (owner or campaign GM).
  fastify.post("/api/scenes/:id/dropped-items/:itemId/pickup", { preHandler: requireAuth }, async (request, reply) => {
    const { id, itemId } = request.params as { id: string; itemId: string };
    const campaignId = await getSceneCampaignId(fastify, id);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });

    const parsed = PickUpItemInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    const character = await loadCharacterWithClasses(fastify, parsed.data.characterId);
    if (!character || !(await canManage(fastify, request.user!.id, character))) {
      return reply.code(404).send({ error: "Character not found" });
    }

    const [item] = await fastify.db.select().from(sceneDroppedItems).where(and(eq(sceneDroppedItems.id, itemId), eq(sceneDroppedItems.sceneId, id))).limit(1);
    if (!item) return reply.code(404).send({ error: "Dropped item not found" });

    const inventoryItem: InventoryItem = {
      id: randomUUID(),
      itemId: item.itemId,
      characterId: parsed.data.characterId,
      label: item.label,
      quantity: item.quantity,
      equipped: false,
      attuned: false,
      charges: item.charges,
      maxCharges: item.maxCharges,
      weight: item.weight,
      acBonus: item.acBonus,
      notes: "",
      sortOrder: Date.now() % 1_000_000_000,
    };
    await fastify.db.insert(characterInventoryItems).values(inventoryItem);
    await fastify.db.delete(sceneDroppedItems).where(eq(sceneDroppedItems.id, itemId));

    broadcastToScene(id, { type: "dropped-item:removed", itemId });
    void broadcastCharacterUpdate(fastify, character.id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.send({ ...inventoryItem, item: await resolveItemDefinition(fastify, inventoryItem.itemId) });
  });

  // GM cleanup - discard a dropped item entirely (e.g. it fell somewhere
  // nobody can reach, or the GM wants to tidy up after a fight).
  fastify.delete("/api/scenes/:id/dropped-items/:itemId", { preHandler: requireAuth }, async (request, reply) => {
    const { id, itemId } = request.params as { id: string; itemId: string };
    const campaignId = await getSceneCampaignId(fastify, id);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can remove dropped items" });

    await fastify.db.delete(sceneDroppedItems).where(and(eq(sceneDroppedItems.id, itemId), eq(sceneDroppedItems.sceneId, id)));
    broadcastToScene(id, { type: "dropped-item:removed", itemId });
    return reply.code(204).send();
  });
}

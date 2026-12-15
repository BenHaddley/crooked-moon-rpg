import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { StartCombatInputSchema, AddCombatParticipantInputSchema } from "@crooked-moon/schema";
import { combatEncounters, combatParticipants } from "../db/schema.js";
import { requireAuth } from "../auth/plugin.js";
import { getMembershipRole } from "../services/campaigns.js";
import { getSceneCampaignId, playerCanAccessScene } from "../services/scenes.js";
import { loadActiveEncounter, rollInitiativeFor } from "../services/combat.js";
import { broadcastToScene } from "./game-socket.js";

export default async function combatRoutes(fastify: FastifyInstance) {
  fastify.post("/api/scenes/:id/combat", { preHandler: requireAuth }, async (request, reply) => {
    const { id: sceneId } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, sceneId);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can start combat" });

    const parsed = StartCombatInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    // Only one active encounter per scene - starting a new one ends the old.
    await fastify.db
      .update(combatEncounters)
      .set({ status: "ended" })
      .where(and(eq(combatEncounters.sceneId, sceneId), eq(combatEncounters.status, "active")));

    const encounterId = randomUUID();
    await fastify.db.insert(combatEncounters).values({
      id: encounterId,
      sceneId,
      round: 1,
      turnIndex: 0,
      status: "active",
      createdAt: new Date().toISOString(),
    });
    await fastify.db.insert(combatParticipants).values(
      await Promise.all(
        parsed.data.participants.map(async (p) => ({
          id: randomUUID(),
          encounterId,
          tokenId: p.tokenId,
          initiative: p.initiative ?? (await rollInitiativeFor(fastify, p.tokenId)),
        })),
      ),
    );

    const encounter = await loadActiveEncounter(fastify, sceneId);
    broadcastToScene(sceneId, { type: "combat:updated", encounter });
    return reply.code(201).send(encounter);
  });

  fastify.get("/api/scenes/:id/combat", { preHandler: requireAuth }, async (request, reply) => {
    const { id: sceneId } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, sceneId);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm" && !(await playerCanAccessScene(fastify, sceneId, request.user!.id))) {
      return reply.code(404).send({ error: "Scene not found" });
    }

    return reply.send(await loadActiveEncounter(fastify, sceneId));
  });

  fastify.post("/api/scenes/:id/combat/participants", { preHandler: requireAuth }, async (request, reply) => {
    const { id: sceneId } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, sceneId);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can add combatants" });

    const parsed = AddCombatParticipantInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    const encounter = await loadActiveEncounter(fastify, sceneId);
    if (!encounter) return reply.code(404).send({ error: "No active combat" });
    if (encounter.participants.some((p) => p.tokenId === parsed.data.tokenId)) {
      return reply.code(400).send({ error: "Token is already in this combat" });
    }

    await fastify.db.insert(combatParticipants).values({
      id: randomUUID(),
      encounterId: encounter.id,
      tokenId: parsed.data.tokenId,
      initiative: parsed.data.initiative ?? (await rollInitiativeFor(fastify, parsed.data.tokenId)),
    });

    const updated = await loadActiveEncounter(fastify, sceneId);
    broadcastToScene(sceneId, { type: "combat:updated", encounter: updated });
    return reply.code(201).send(updated);
  });

  fastify.post("/api/scenes/:id/combat/next", { preHandler: requireAuth }, async (request, reply) => {
    const { id: sceneId } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, sceneId);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can advance the turn" });

    const encounter = await loadActiveEncounter(fastify, sceneId);
    if (!encounter) return reply.code(404).send({ error: "No active combat" });

    const nextIndex = encounter.turnIndex + 1;
    const wrapped = nextIndex >= encounter.participants.length;
    await fastify.db
      .update(combatEncounters)
      .set({ turnIndex: wrapped ? 0 : nextIndex, round: wrapped ? encounter.round + 1 : encounter.round })
      .where(eq(combatEncounters.id, encounter.id));

    const updated = await loadActiveEncounter(fastify, sceneId);
    broadcastToScene(sceneId, { type: "combat:updated", encounter: updated });
    return reply.send(updated);
  });

  fastify.delete("/api/scenes/:id/combat", { preHandler: requireAuth }, async (request, reply) => {
    const { id: sceneId } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, sceneId);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can end combat" });

    await fastify.db
      .update(combatEncounters)
      .set({ status: "ended" })
      .where(and(eq(combatEncounters.sceneId, sceneId), eq(combatEncounters.status, "active")));

    broadcastToScene(sceneId, { type: "combat:updated", encounter: null });
    return reply.code(204).send();
  });
}

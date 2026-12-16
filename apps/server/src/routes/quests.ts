import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { CreateQuestInputSchema, UpdateQuestInputSchema, type Quest } from "@crooked-moon/schema";
import { quests } from "../db/schema.js";
import { requireAuth } from "../auth/plugin.js";
import { getMembershipRole } from "../services/campaigns.js";
import { broadcastToCampaign } from "./game-socket.js";

export default async function questRoutes(fastify: FastifyInstance) {
  fastify.post("/api/campaigns/:campaignId/quests", { preHandler: requireAuth }, async (request, reply) => {
    const { campaignId } = request.params as { campaignId: string };
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Campaign not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can add quests" });

    const parsed = CreateQuestInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    const now = new Date().toISOString();
    const quest: Quest = {
      id: randomUUID(),
      campaignId,
      title: parsed.data.title,
      status: "active",
      description: parsed.data.description,
      objectives: parsed.data.objectives,
      createdAt: now,
      updatedAt: now,
    };
    await fastify.db.insert(quests).values(quest);
    broadcastToCampaign(campaignId, { type: "quests:changed" });
    return reply.code(201).send(quest);
  });

  fastify.get("/api/campaigns/:campaignId/quests", { preHandler: requireAuth }, async (request, reply) => {
    const { campaignId } = request.params as { campaignId: string };
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Campaign not found" });

    const rows = await fastify.db.select().from(quests).where(eq(quests.campaignId, campaignId));
    return reply.send(rows);
  });

  fastify.patch("/api/campaigns/:campaignId/quests/:id", { preHandler: requireAuth }, async (request, reply) => {
    const { campaignId, id } = request.params as { campaignId: string; id: string };
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Campaign not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can edit quests" });

    const parsed = UpdateQuestInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    const existing = await fastify.db
      .select()
      .from(quests)
      .where(and(eq(quests.id, id), eq(quests.campaignId, campaignId)))
      .limit(1);
    if (!existing[0]) return reply.code(404).send({ error: "Quest not found" });

    await fastify.db
      .update(quests)
      .set({ ...parsed.data, updatedAt: new Date().toISOString() })
      .where(eq(quests.id, id));

    const [updated] = await fastify.db.select().from(quests).where(eq(quests.id, id)).limit(1);
    broadcastToCampaign(campaignId, { type: "quests:changed" });
    return reply.send(updated);
  });
}

import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { CreateNpcInputSchema, UpdateNpcInputSchema, type Npc } from "@crooked-moon/schema";
import { npcs } from "../db/schema.js";
import { requireAuth } from "../auth/plugin.js";
import { getMembershipRole } from "../services/campaigns.js";

function toPublic(npc: Npc) {
  const { gmNotes: _gmNotes, isSecret: _isSecret, ...rest } = npc;
  return rest;
}

export default async function npcRoutes(fastify: FastifyInstance) {
  fastify.post("/api/campaigns/:campaignId/npcs", { preHandler: requireAuth }, async (request, reply) => {
    const { campaignId } = request.params as { campaignId: string };
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Campaign not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can add NPCs" });

    const parsed = CreateNpcInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    const now = new Date().toISOString();
    const npc: Npc = {
      id: randomUUID(),
      campaignId,
      name: parsed.data.name,
      description: parsed.data.description,
      statBlock: parsed.data.statBlock,
      gmNotes: parsed.data.gmNotes,
      isSecret: parsed.data.isSecret,
      createdAt: now,
      updatedAt: now,
    };
    await fastify.db.insert(npcs).values(npc);
    return reply.code(201).send(npc);
  });

  fastify.get("/api/campaigns/:campaignId/npcs", { preHandler: requireAuth }, async (request, reply) => {
    const { campaignId } = request.params as { campaignId: string };
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Campaign not found" });

    const rows = await fastify.db.select().from(npcs).where(eq(npcs.campaignId, campaignId));
    if (role === "gm") return reply.send(rows);
    return reply.send(rows.filter((n) => !n.isSecret).map(toPublic));
  });

  fastify.patch("/api/campaigns/:campaignId/npcs/:id", { preHandler: requireAuth }, async (request, reply) => {
    const { campaignId, id } = request.params as { campaignId: string; id: string };
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Campaign not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can edit NPCs" });

    const parsed = UpdateNpcInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    const existing = await fastify.db
      .select()
      .from(npcs)
      .where(and(eq(npcs.id, id), eq(npcs.campaignId, campaignId)))
      .limit(1);
    if (!existing[0]) return reply.code(404).send({ error: "NPC not found" });

    await fastify.db
      .update(npcs)
      .set({ ...parsed.data, updatedAt: new Date().toISOString() })
      .where(eq(npcs.id, id));

    const [updated] = await fastify.db.select().from(npcs).where(eq(npcs.id, id)).limit(1);
    return reply.send(updated);
  });
}

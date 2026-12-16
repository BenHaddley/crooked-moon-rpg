import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { CreateJournalEntryInputSchema, UpdateJournalEntryInputSchema, publicJournalBody, type JournalEntry } from "@crooked-moon/schema";
import { journalEntries } from "../db/schema.js";
import { requireAuth } from "../auth/plugin.js";
import { getMembershipRole } from "../services/campaigns.js";

export default async function journalRoutes(fastify: FastifyInstance) {
  fastify.post("/api/campaigns/:campaignId/journal", { preHandler: requireAuth }, async (request, reply) => {
    const { campaignId } = request.params as { campaignId: string };
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Campaign not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can add journal entries" });

    const parsed = CreateJournalEntryInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    const now = new Date().toISOString();
    const entry: JournalEntry = {
      id: randomUUID(),
      campaignId,
      title: parsed.data.title,
      body: parsed.data.body,
      visibility: parsed.data.visibility,
      authorId: request.user!.id,
      createdAt: now,
      updatedAt: now,
    };
    await fastify.db.insert(journalEntries).values(entry);
    return reply.code(201).send(entry);
  });

  fastify.get("/api/campaigns/:campaignId/journal", { preHandler: requireAuth }, async (request, reply) => {
    const { campaignId } = request.params as { campaignId: string };
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Campaign not found" });

    const rows = await fastify.db.select().from(journalEntries).where(eq(journalEntries.campaignId, campaignId));
    if (role === "gm") return reply.send(rows);
    // Inline [[...]] checks keep their roll and label for players but lose
    // the DC, outcome texts and condition (resolved server-side on a roll).
    return reply.send(rows.filter((r) => r.visibility === "all").map((r) => ({ ...r, body: publicJournalBody(r.body) })));
  });

  fastify.patch("/api/campaigns/:campaignId/journal/:id", { preHandler: requireAuth }, async (request, reply) => {
    const { campaignId, id } = request.params as { campaignId: string; id: string };
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Campaign not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can edit journal entries" });

    const parsed = UpdateJournalEntryInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    const existing = await fastify.db
      .select()
      .from(journalEntries)
      .where(and(eq(journalEntries.id, id), eq(journalEntries.campaignId, campaignId)))
      .limit(1);
    if (!existing[0]) return reply.code(404).send({ error: "Journal entry not found" });

    await fastify.db
      .update(journalEntries)
      .set({ ...parsed.data, updatedAt: new Date().toISOString() })
      .where(eq(journalEntries.id, id));

    const [updated] = await fastify.db.select().from(journalEntries).where(eq(journalEntries.id, id)).limit(1);
    return reply.send(updated);
  });
}

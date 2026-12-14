import type { FastifyInstance } from "fastify";
import { and, desc, eq } from "drizzle-orm";
import { campaignAuditEvents, tokens, users } from "../db/schema.js";
import { requireAuth } from "../auth/plugin.js";
import { getMembershipRole } from "../services/campaigns.js";
import { recordAuditEvent } from "../services/audit.js";
import { broadcastToSceneByRole } from "./game-socket.js";

export default async function auditRoutes(fastify: FastifyInstance) {
  fastify.get("/api/campaigns/:campaignId/audit", { preHandler: requireAuth }, async (request, reply) => {
    const { campaignId } = request.params as { campaignId: string };
    if (await getMembershipRole(fastify, campaignId, request.user!.id) !== "gm") return reply.code(404).send({ error: "Campaign not found" });
    const rows = await fastify.db.select({ event: campaignAuditEvents, actorName: users.displayName }).from(campaignAuditEvents)
      .innerJoin(users, eq(users.id, campaignAuditEvents.actorUserId)).where(eq(campaignAuditEvents.campaignId, campaignId))
      .orderBy(desc(campaignAuditEvents.createdAt)).limit(100);
    return reply.send(rows.map(({ event, actorName }) => ({ ...event, actorName })));
  });

  fastify.post("/api/campaigns/:campaignId/audit/:eventId/undo", { preHandler: requireAuth }, async (request, reply) => {
    const { campaignId, eventId } = request.params as { campaignId: string; eventId: string };
    if (await getMembershipRole(fastify, campaignId, request.user!.id) !== "gm") return reply.code(404).send({ error: "Campaign not found" });
    const [event] = await fastify.db.select().from(campaignAuditEvents).where(and(eq(campaignAuditEvents.id, eventId), eq(campaignAuditEvents.campaignId, campaignId))).limit(1);
    if (!event || !event.undoable || event.undoneAt || !event.before || !event.after) return reply.code(409).send({ error: "This change cannot be undone" });
    if (event.entityType !== "token" || !["token.move", "token.update"].includes(event.action)) return reply.code(409).send({ error: "Undo is not implemented for this change yet" });
    const [current] = await fastify.db.select().from(tokens).where(eq(tokens.id, event.entityId)).limit(1);
    if (!current) return reply.code(409).send({ error: "The token no longer exists" });
    const keys = Object.keys(event.after);
    if (keys.some((key) => JSON.stringify((current as unknown as Record<string, unknown>)[key]) !== JSON.stringify(event.after![key]))) {
      return reply.code(409).send({ error: "The token changed again after this event; undo would overwrite newer work" });
    }
    const restore = Object.fromEntries(keys.map((key) => [key, event.before![key]]));
    const now = new Date().toISOString();
    fastify.db.transaction((tx) => {
      tx.update(tokens).set(restore).where(eq(tokens.id, current.id)).run();
      tx.update(campaignAuditEvents).set({ undoneAt: now, undoneBy: request.user!.id }).where(eq(campaignAuditEvents.id, event.id)).run();
    });
    const updated = { ...current, ...restore };
    await recordAuditEvent(fastify, { campaignId, sceneId: current.sceneId, actorUserId: request.user!.id, action: "audit.undo", entityType: "token", entityId: current.id, summary: `Undid: ${event.summary}`, before: event.after, after: event.before });
    broadcastToSceneByRole(current.sceneId, (role) => role === "gm" || !updated.gmOnly ? { type: "token:updated", token: updated } : null);
    return reply.send(updated);
  });
}

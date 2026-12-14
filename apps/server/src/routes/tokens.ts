import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { UpdateTokenInputSchema, type Token } from "@crooked-moon/schema";
import { tokens, combatParticipants } from "../db/schema.js";
import { requireAuth } from "../auth/plugin.js";
import { getMembershipRole } from "../services/campaigns.js";
import { getSceneCampaignId } from "../services/scenes.js";
import { broadcastToSceneByRole } from "./game-socket.js";
import { recordAuditEvent } from "../services/audit.js";

async function tokenSceneAndCampaign(fastify: FastifyInstance, tokenId: string) {
  const [token] = await fastify.db.select().from(tokens).where(eq(tokens.id, tokenId)).limit(1);
  if (!token) return null;
  const campaignId = await getSceneCampaignId(fastify, token.sceneId);
  if (!campaignId) return null;
  return { token, campaignId };
}

export default async function tokenRoutes(fastify: FastifyInstance) {
  fastify.patch("/api/tokens/:id", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const found = await tokenSceneAndCampaign(fastify, id);
    if (!found) return reply.code(404).send({ error: "Token not found" });
    const role = await getMembershipRole(fastify, found.campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Token not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can edit tokens" });

    const parsed = UpdateTokenInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    if (Object.keys(parsed.data).length === 0) return reply.code(400).send({ error: "No fields to update" });

    await fastify.db.update(tokens).set(parsed.data).where(eq(tokens.id, id));
    const updated: Token = { ...found.token, ...parsed.data };
    const changedKeys = Object.keys(parsed.data) as (keyof typeof parsed.data)[];
    await recordAuditEvent(fastify, {
      campaignId: found.campaignId, sceneId: found.token.sceneId, actorUserId: request.user!.id,
      action: "token.update", entityType: "token", entityId: id, summary: `Updated ${found.token.name}`,
      before: Object.fromEntries(changedKeys.map((key) => [key, found.token[key]])),
      after: Object.fromEntries(changedKeys.map((key) => [key, updated[key]])), undoable: true,
    });
    // A GM always sees the true token state. A player only sees it while
    // it's visible - if this update just hid it, a player who could
    // already see it needs a delete (they have no prior record to merge an
    // update into), not the update a GM gets.
    const justHidden = updated.gmOnly && !found.token.gmOnly;
    broadcastToSceneByRole(found.token.sceneId, (role) => {
      if (role === "gm") return { type: "token:updated", token: updated };
      if (justHidden) return { type: "token:deleted", tokenId: id };
      return updated.gmOnly ? null : { type: "token:updated", token: updated };
    });
    return reply.send(updated);
  });

  fastify.delete("/api/tokens/:id", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const found = await tokenSceneAndCampaign(fastify, id);
    if (!found) return reply.code(404).send({ error: "Token not found" });
    const role = await getMembershipRole(fastify, found.campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Token not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can delete tokens" });

    // combat_participants rows are only ever inserted, never cleaned up
    // (not on combat end, not individually) - so a token that was ever
    // added to any encounter, even one long since ended, would otherwise
    // still have a row referencing it and fail this delete with a foreign
    // key constraint violation (foreign_keys=ON in db/client.ts).
    await fastify.db.delete(combatParticipants).where(eq(combatParticipants.tokenId, id));
    await fastify.db.delete(tokens).where(eq(tokens.id, id));
    // Everyone who could ever see this token needs to be told: a GM always
    // could; a player only if it wasn't hidden from them.
    broadcastToSceneByRole(found.token.sceneId, (role) => (role === "gm" || !found.token.gmOnly ? { type: "token:deleted", tokenId: id } : null));
    return reply.code(204).send();
  });
}

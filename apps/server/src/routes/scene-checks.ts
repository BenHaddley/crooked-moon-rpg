import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import {
  CreateSceneCheckInputSchema,
  UpdateSceneCheckInputSchema,
  toGmSceneCheck,
  type CheckLogEntry,
} from "@crooked-moon/schema";
import { sceneCheckAttempts, sceneChecks, scenes } from "../db/schema.js";
import { requireAuth } from "../auth/plugin.js";
import { getMembershipRole } from "../services/campaigns.js";
import { getSceneCampaignId, playerCanAccessScene } from "../services/scenes.js";
import { broadcastToSceneByRole } from "./game-socket.js";
import { attemptsByCheck, broadcastCheck, checkViewsFor, noticeHiddenChecks, toSceneCheck } from "../services/scene-checks.js";

export { toSceneCheck };

export default async function sceneCheckRoutes(fastify: FastifyInstance) {
  async function gmCheckFor(checkId: string, userId: string) {
    const [row] = await fastify.db.select().from(sceneChecks).where(eq(sceneChecks.id, checkId)).limit(1);
    if (!row) return { status: 404 as const, row: null };
    const campaignId = await getSceneCampaignId(fastify, row.sceneId);
    const role = campaignId ? await getMembershipRole(fastify, campaignId, userId) : null;
    if (!role) return { status: 404 as const, row: null };
    if (role !== "gm") return { status: 403 as const, row: null };
    return { status: 200 as const, row };
  }

  async function gmView(checkId: string) {
    const [row] = await fastify.db.select().from(sceneChecks).where(eq(sceneChecks.id, checkId)).limit(1);
    const attempts = (await attemptsByCheck(fastify, [checkId])).get(checkId) ?? [];
    return toGmSceneCheck(toSceneCheck(row!), attempts);
  }

  fastify.get("/api/scenes/:id/checks", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, id);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm" && !(await playerCanAccessScene(fastify, id, request.user!.id))) {
      return reply.code(404).send({ error: "Scene not found" });
    }
    const rows = await fastify.db.select().from(sceneChecks).where(eq(sceneChecks.sceneId, id));
    return reply.send(await checkViewsFor(fastify, rows, role));
  });

  fastify.post("/api/scenes/:id/checks", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, id);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can place checks" });

    const parsed = CreateSceneCheckInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const row = { id: randomUUID(), sceneId: id, createdAt: new Date().toISOString(), resolvedAt: null, resolvedSuccess: null, ...parsed.data };
    await fastify.db.insert(sceneChecks).values(row);
    await broadcastCheck(fastify, row.id);
    // A hidden check dropped right next to a sharp-eyed character is spotted at once.
    await noticeHiddenChecks(fastify, id);
    return reply.code(201).send(await gmView(row.id));
  });

  fastify.patch("/api/scenes/checks/:checkId", { preHandler: requireAuth }, async (request, reply) => {
    const { checkId } = request.params as { checkId: string };
    const found = await gmCheckFor(checkId, request.user!.id);
    if (!found.row) return reply.code(found.status).send({ error: found.status === 403 ? "Only a GM can edit checks" : "Check not found" });

    const parsed = UpdateSceneCheckInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    if (Object.keys(parsed.data).length === 0) return reply.code(400).send({ error: "No fields to update" });
    await fastify.db.update(sceneChecks).set(parsed.data).where(eq(sceneChecks.id, checkId));
    await broadcastCheck(fastify, checkId);
    await noticeHiddenChecks(fastify, found.row.sceneId);
    return reply.send(await gmView(checkId));
  });

  // GM: forget every attempt at a check so it can be tried afresh (a new
  // approach, a changed situation, or a check placed by mistake).
  fastify.post("/api/scenes/checks/:checkId/reset", { preHandler: requireAuth }, async (request, reply) => {
    const { checkId } = request.params as { checkId: string };
    const found = await gmCheckFor(checkId, request.user!.id);
    if (!found.row) return reply.code(found.status).send({ error: found.status === 403 ? "Only a GM can reset checks" : "Check not found" });
    await fastify.db.delete(sceneCheckAttempts).where(eq(sceneCheckAttempts.checkId, checkId));
    await fastify.db.update(sceneChecks).set({ resolvedAt: null, resolvedSuccess: null }).where(eq(sceneChecks.id, checkId));
    await broadcastCheck(fastify, checkId);
    return reply.send(await gmView(checkId));
  });

  fastify.delete("/api/scenes/checks/:checkId", { preHandler: requireAuth }, async (request, reply) => {
    const { checkId } = request.params as { checkId: string };
    const found = await gmCheckFor(checkId, request.user!.id);
    if (!found.row) return reply.code(found.status).send({ error: found.status === 403 ? "Only a GM can delete checks" : "Check not found" });
    await fastify.db.delete(sceneChecks).where(eq(sceneChecks.id, checkId));
    // The discovery log keeps its rows: what was found stays found.
    broadcastToSceneByRole(found.row.sceneId, () => ({ type: "scene-check:deleted", checkId }));
    return reply.code(204).send();
  });

  // The discovery log: every check roll in the campaign, newest first. The
  // GM sees everything; a player sees who tried what and whether it
  // worked, plus the DC and outcome text of their own rolls and of group
  // checks' party results.
  fastify.get("/api/campaigns/:campaignId/check-log", { preHandler: requireAuth }, async (request, reply) => {
    const { campaignId } = request.params as { campaignId: string };
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Campaign not found" });
    const rows = await fastify.db
      .select({ attempt: sceneCheckAttempts, sceneName: scenes.name })
      .from(sceneCheckAttempts)
      .leftJoin(scenes, eq(scenes.id, sceneCheckAttempts.sceneId))
      .where(eq(sceneCheckAttempts.campaignId, campaignId))
      // A group check settles in the same instant as its last roll: the
      // party result goes first.
      .orderBy(desc(sceneCheckAttempts.at), desc(sceneCheckAttempts.partyResult))
      .limit(300);
    const userId = request.user!.id;
    const log: CheckLogEntry[] = rows.map(({ attempt: a, sceneName }) => {
      const privileged = role === "gm" || a.userId === userId || a.partyResult;
      return {
        id: a.id,
        sceneId: a.sceneId,
        sceneName: sceneName ?? null,
        checkId: a.checkId,
        label: a.label,
        tokenName: a.tokenName,
        total: a.total,
        dc: privileged ? a.dc : null,
        success: a.success,
        outcomeText: privileged ? a.outcomeText : null,
        conditionApplied: a.conditionApplied,
        helpedBy: a.helpedBy,
        partyResult: a.partyResult,
        at: a.at,
      };
    });
    return reply.send(log);
  });
}

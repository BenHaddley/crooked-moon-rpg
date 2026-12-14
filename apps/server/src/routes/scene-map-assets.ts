import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { CreateMapAssetInputSchema, UpdateMapAssetInputSchema, AssetFileSchema, type SceneMapAsset } from "@crooked-moon/schema";
import { sceneMapAssets, assetFiles } from "../db/schema.js";
import { requireAuth } from "../auth/plugin.js";
import { getMembershipRole } from "../services/campaigns.js";
import { getSceneCampaignId, playerCanAccessScene } from "../services/scenes.js";
import { broadcastToScene } from "./game-socket.js";

/** Hydrates map-asset rows with their asset_files definition, same pattern as resolveItemDefinitions. */
async function resolveMapAssets(fastify: FastifyInstance, rows: (typeof sceneMapAssets.$inferSelect)[]): Promise<SceneMapAsset[]> {
  const ids = [...new Set(rows.map((row) => row.assetFileId))];
  const withoutLegacyScale = (row: typeof sceneMapAssets.$inferSelect) => {
    const { scale: _legacyScale, ...canonical } = row;
    return canonical;
  };
  if (!ids.length) return rows.map((row) => ({ ...withoutLegacyScale(row), assetFile: undefined }));
  const files = await fastify.db.select().from(assetFiles).where(inArray(assetFiles.id, ids));
  const byId = new Map(files.map((file) => [file.id, AssetFileSchema.parse(file)]));
  return rows.map((row) => ({ ...withoutLegacyScale(row), assetFile: byId.get(row.assetFileId) }));
}

export default async function sceneMapAssetRoutes(fastify: FastifyInstance) {
  fastify.get("/api/scenes/:id/map-assets", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, id);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm" && !(await playerCanAccessScene(fastify, id, request.user!.id))) {
      return reply.code(404).send({ error: "Scene not found" });
    }

    const rows = await fastify.db.select().from(sceneMapAssets).where(eq(sceneMapAssets.sceneId, id));
    return reply.send(await resolveMapAssets(fastify, rows));
  });

  fastify.post("/api/scenes/:id/map-assets", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, id);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can place map assets" });

    const parsed = CreateMapAssetInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    const { scale, ...input } = parsed.data;
    const row = { id: randomUUID(), sceneId: id, createdAt: new Date().toISOString(), scale: 1, ...input,
      scaleX: scale ?? input.scaleX, scaleY: scale ?? input.scaleY };
    await fastify.db.insert(sceneMapAssets).values(row);
    const [mapAsset] = await resolveMapAssets(fastify, [row]);
    broadcastToScene(id, { type: "map-asset:created", mapAsset });
    return reply.code(201).send(mapAsset);
  });

  fastify.patch("/api/scenes/map-assets/:mapAssetId", { preHandler: requireAuth }, async (request, reply) => {
    const { mapAssetId } = request.params as { mapAssetId: string };
    const [existing] = await fastify.db.select().from(sceneMapAssets).where(eq(sceneMapAssets.id, mapAssetId)).limit(1);
    if (!existing) return reply.code(404).send({ error: "Map asset not found" });
    const campaignId = await getSceneCampaignId(fastify, existing.sceneId);
    if (!campaignId) return reply.code(404).send({ error: "Map asset not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can move map assets" });

    const parsed = UpdateMapAssetInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    if (Object.keys(parsed.data).length === 0) return reply.code(400).send({ error: "No fields to update" });
    if (existing.locked && parsed.data.locked !== false) {
      return reply.code(409).send({ error: "Unlock this map asset before transforming it" });
    }

    await fastify.db.update(sceneMapAssets).set(parsed.data).where(eq(sceneMapAssets.id, mapAssetId));
    const [mapAsset] = await resolveMapAssets(fastify, [{ ...existing, ...parsed.data }]);
    broadcastToScene(existing.sceneId, { type: "map-asset:updated", mapAsset });
    return reply.send(mapAsset);
  });

  fastify.delete("/api/scenes/map-assets/:mapAssetId", { preHandler: requireAuth }, async (request, reply) => {
    const { mapAssetId } = request.params as { mapAssetId: string };
    const [existing] = await fastify.db.select().from(sceneMapAssets).where(eq(sceneMapAssets.id, mapAssetId)).limit(1);
    if (!existing) return reply.code(404).send({ error: "Map asset not found" });
    const campaignId = await getSceneCampaignId(fastify, existing.sceneId);
    if (!campaignId) return reply.code(404).send({ error: "Map asset not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can delete map assets" });
    if (existing.locked) return reply.code(409).send({ error: "Unlock this map asset before deleting it" });

    await fastify.db.delete(sceneMapAssets).where(eq(sceneMapAssets.id, mapAssetId));
    broadcastToScene(existing.sceneId, { type: "map-asset:deleted", mapAssetId });
    return reply.code(204).send();
  });
}

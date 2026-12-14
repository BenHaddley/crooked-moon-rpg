import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { unlink, rename } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { createWriteStream } from "node:fs";
import { eq } from "drizzle-orm";
import { scenes } from "../db/schema.js";
import { requireAuth } from "../auth/plugin.js";
import { getMembershipRole } from "../services/campaigns.js";
import { getSceneCampaignId } from "../services/scenes.js";
import { broadcastToScene } from "./game-socket.js";
import { assertStorageAvailable, StorageFullError } from "../services/storage-health.js";

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
// Matches the global @fastify/multipart fileSize limit registered in
// app.ts - used here only as an upper bound for the storage preflight
// check, not to re-enforce the limit itself (multipart already does that).
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export default async function mapUploadRoutes(fastify: FastifyInstance) {
  fastify.post("/api/scenes/:id/map", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaignId = await getSceneCampaignId(fastify, id);
    if (!campaignId) return reply.code(404).send({ error: "Scene not found" });
    const role = await getMembershipRole(fastify, campaignId, request.user!.id);
    if (!role) return reply.code(404).send({ error: "Scene not found" });
    if (role !== "gm") return reply.code(403).send({ error: "Only a GM can upload a map" });

    // Refuse before ever touching the filesystem rather than partially
    // writing a file that then can't be recorded - see StorageFullError,
    // caught by app.ts's global error handler.
    await assertStorageAvailable(fastify, MAX_UPLOAD_BYTES);

    const file = await request.file();
    if (!file) return reply.code(400).send({ error: "No file uploaded" });

    const ext = ALLOWED_MIME_TO_EXT[file.mimetype];
    if (!ext) {
      return reply.code(400).send({ error: `Unsupported file type '${file.mimetype}' - use JPG, PNG, or WebP` });
    }

    const filename = `${randomUUID()}.${ext}`;
    const destPath = join(fastify.config.uploadsDir, filename);
    const tmpPath = `${destPath}.tmp-${randomUUID()}`;

    try {
      await pipeline(file.file, createWriteStream(tmpPath));
    } catch (err) {
      await unlink(tmpPath).catch(() => {});
      if ((err as { code?: string }).code === "ENOSPC") throw new StorageFullError();
      return reply.code(400).send({ error: "Upload failed - the file may exceed the size limit" });
    }
    // @fastify/multipart signals an oversized stream by truncating and
    // setting this flag rather than throwing, so the pipeline above
    // "succeeds" with a partial, useless file - check for it explicitly,
    // before the file is ever visible at its final name.
    if (file.file.truncated) {
      await unlink(tmpPath).catch(() => {});
      return reply.code(400).send({ error: "File too large (max 15MB)" });
    }
    // Only becomes visible at its real filename once fully written and
    // validated - a mid-write crash or a disk that fills up partway
    // through leaves an orphaned .tmp file, never a scene pointing at a
    // truncated/corrupt map image.
    try {
      await rename(tmpPath, destPath);
    } catch {
      await unlink(tmpPath).catch(() => {});
      throw new StorageFullError();
    }

    const [existing] = await fastify.db.select({ mapImage: scenes.mapImage }).from(scenes).where(eq(scenes.id, id)).limit(1);
    const mapImage = `/uploads/${filename}`;
    await fastify.db.update(scenes).set({ mapImage }).where(eq(scenes.id, id));

    if (existing?.mapImage?.startsWith("/uploads/")) {
      const oldPath = join(fastify.config.uploadsDir, existing.mapImage.replace("/uploads/", ""));
      await unlink(oldPath).catch(() => {});
    }

    broadcastToScene(id, { type: "scene:updated", mapImage });
    return reply.send({ mapImage });
  });
}

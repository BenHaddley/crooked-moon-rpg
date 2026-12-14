import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { unlink, rename } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { createWriteStream } from "node:fs";
import { requireAuth } from "../auth/plugin.js";
import { assertStorageAvailable, StorageFullError } from "../services/storage-health.js";

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

// A generic image upload, not scoped to any existing record - unlike a
// scene's map (uploaded onto a scene that already exists), a character
// portrait needs to be uploadable DURING the creation wizard, before the
// character itself exists yet. Returns a plain URL the caller then stores
// wherever it belongs (character.image, token.image, ...), same as
// map-upload.ts's response shape.
export default async function uploadRoutes(fastify: FastifyInstance) {
  fastify.post("/api/uploads/image", { preHandler: requireAuth }, async (request, reply) => {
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
    if (file.file.truncated) {
      await unlink(tmpPath).catch(() => {});
      return reply.code(400).send({ error: "File too large (max 15MB)" });
    }
    try {
      await rename(tmpPath, destPath);
    } catch {
      await unlink(tmpPath).catch(() => {});
      throw new StorageFullError();
    }

    return reply.send({ url: `/uploads/${filename}` });
  });
}

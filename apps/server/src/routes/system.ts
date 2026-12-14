import type { FastifyInstance } from "fastify";
import { requireAuth } from "../auth/plugin.js";
import { getStorageHealth } from "../services/storage-health.js";

// Authenticated (not public, unlike /ready's coarse status) since the byte
// count is meant for a GM's low-storage banner, not for anyone probing the
// deployment from outside.
export default async function systemRoutes(fastify: FastifyInstance) {
  fastify.get("/api/system/storage", { preHandler: requireAuth }, async (_request, reply) => {
    const health = await getStorageHealth(fastify);
    return reply.send(health);
  });
}

import { existsSync } from "node:fs";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import fastifyMultipart from "@fastify/multipart";
import type { Db } from "./db/client.js";
import type { AppConfig } from "./types.js";
import authPlugin from "./auth/plugin.js";
import authRoutes from "./routes/auth.js";
import campaignRoutes from "./routes/campaigns.js";
import characterRoutes from "./routes/characters.js";
import compendiumRoutes from "./routes/compendium.js";
import journalRoutes from "./routes/journal.js";
import questRoutes from "./routes/quests.js";
import npcRoutes from "./routes/npcs.js";
import sceneRoutes from "./routes/scenes.js";
import tokenRoutes from "./routes/tokens.js";
import gameSocketRoutes from "./routes/game-socket.js";
import campaignPresenceRoutes from "./routes/campaign-presence.js";
import combatRoutes from "./routes/combat.js";
import mapUploadRoutes from "./routes/map-upload.js";
import uploadRoutes from "./routes/uploads.js";
import assetLibraryRoutes from "./routes/asset-libraries.js";
import assetLibraryProgressRoutes from "./routes/asset-library-progress.js";
import sceneMapAssetRoutes from "./routes/scene-map-assets.js";
import systemRoutes from "./routes/system.js";
import auditRoutes from "./routes/audit.js";
import villageRoutes from "./routes/village.js";
import craftingCompanionRoutes from "./routes/crafting-companions.js";
import { sql } from "drizzle-orm";
import { getStorageHealth, isStorageSqliteError, StorageFullError } from "./services/storage-health.js";

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export async function buildApp(db: Db, config: AppConfig) {
  const fastify = Fastify({ logger: true });

  fastify.decorate("db", db);
  fastify.decorate("config", config);

  // Registered before any route plugin - Fastify's error-handler lookup is
  // resolved when a route's encapsulated context is sealed at registration
  // time, not per-request, so a setErrorHandler call placed after
  // fastify.register(...) calls silently never applies to those routes
  // (confirmed the hard way: it just falls through to Fastify's default
  // error serialization instead).
  fastify.setErrorHandler((error, request, reply) => {
    if (error instanceof StorageFullError || isStorageSqliteError(error)) {
      fastify.log.error(
        { event: "sqlite.full", operation: request.method + " " + request.routeOptions?.url, sqliteCode: (error as { code?: string }).code },
        "STORAGE_CRITICAL",
      );
      return reply.code(507).send({ code: "STORAGE_FULL", message: "Server storage is temporarily unavailable." });
    }
    reply.send(error);
  });

  await fastify.register(cookie);
  if (config.frontendOrigins?.length) {
    const allowedOrigins = new Set(config.frontendOrigins);
    await fastify.register(cors, {
      credentials: true,
      origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin.replace(/\/$/, ""))),
    });
  }
  await fastify.register(fastifyWebsocket);
  await fastify.register(fastifyMultipart, { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
  await fastify.register(authPlugin);

  // Uploaded map images - always registered (uploadsDir always exists),
  // separate from the SPA static root below so the two don't fight over
  // Fastify's single sendFile/sendFile-adjacent reply decorators.
  await fastify.register(fastifyStatic, { root: config.uploadsDir, prefix: "/uploads/", decorateReply: false });
  // Imported asset-library files (e.g. Forgotten Adventures) - a separate
  // root/prefix from uploads, same decorateReply:false reasoning.
  await fastify.register(fastifyStatic, { root: config.assetLibraryDir, prefix: "/asset-library/", decorateReply: false });

  await fastify.register(authRoutes);
  await fastify.register(campaignRoutes);
  await fastify.register(characterRoutes);
  await fastify.register(compendiumRoutes);
  await fastify.register(journalRoutes);
  await fastify.register(questRoutes);
  await fastify.register(npcRoutes);
  await fastify.register(sceneRoutes);
  await fastify.register(tokenRoutes);
  await fastify.register(gameSocketRoutes);
  await fastify.register(campaignPresenceRoutes);
  await fastify.register(combatRoutes);
  await fastify.register(mapUploadRoutes);
  await fastify.register(uploadRoutes);
  await fastify.register(assetLibraryRoutes);
  await fastify.register(assetLibraryProgressRoutes);
  await fastify.register(sceneMapAssetRoutes);
  await fastify.register(systemRoutes);
  await fastify.register(auditRoutes);
  await fastify.register(villageRoutes);
  await fastify.register(craftingCompanionRoutes);

  const health = async () => ({ status: "ok" as const });
  fastify.get("/health", health);
  fastify.get("/api/health", health);
  fastify.get("/ready", async (_request, reply) => {
    try {
      await fastify.db.run(sql`select 1`);
    } catch {
      return reply.code(503).send({ status: "not_ready" });
    }
    // Coarse status only - no byte counts or filesystem paths on this
    // unauthenticated endpoint. GMs get the detailed number via
    // /api/system/storage instead (see routes/system.ts).
    const { status } = await getStorageHealth(fastify);
    if (status === "critical-storage" || status === "storage-unavailable") {
      return reply.code(503).send({ status: "not_ready", storage: status });
    }
    return { status: "ready", storage: status };
  });

  // In production the built frontend (apps/web/dist) is served from the
  // same process/port - one Docker image, no separate frontend server. In
  // dev, Vite's own dev server + proxy handles this instead (see
  // apps/web/vite.config.ts), so this is a no-op if the dist folder isn't
  // there yet.
  if (config.webDistPath && existsSync(config.webDistPath)) {
    await fastify.register(fastifyStatic, { root: config.webDistPath });
    fastify.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith("/api")) {
        return reply.code(404).send({ error: "Not found" });
      }
      return reply.sendFile("index.html");
    });
  }

  return fastify;
}

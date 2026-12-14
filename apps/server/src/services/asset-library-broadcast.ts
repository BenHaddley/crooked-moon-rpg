// Live progress for asset-library operations (scan/import/reindex/add
// folder/local upload) - these are server-wide background jobs, not scoped
// to any scene or campaign, so they get their own single global room
// rather than reusing game-socket.ts's per-scene rooms or campaign-
// presence.ts's per-campaign ones. Anyone with the Settings > Asset
// Libraries page open joins it; every meaningful DB change broadcasts the
// full current library list (same shape GET /api/asset-libraries already
// returns) so the page updates live instead of needing to poll and reload.
import type { WebSocket } from "ws";
import type { FastifyInstance } from "fastify";
import { eq, count } from "drizzle-orm";
import type { AssetLibrarySummary } from "@crooked-moon/schema";
import { assetArchives, assetFiles, assetLibraries } from "../db/schema.js";

const room = new Set<WebSocket>();

export function joinAssetLibraryRoom(socket: WebSocket): void {
  room.add(socket);
}
export function leaveAssetLibraryRoom(socket: WebSocket): void {
  room.delete(socket);
}

export async function buildAssetLibrarySummaries(fastify: FastifyInstance): Promise<AssetLibrarySummary[]> {
  const libraries = await fastify.db.select().from(assetLibraries);
  const summaries: AssetLibrarySummary[] = [];
  for (const library of libraries) {
    const archives = await fastify.db.select().from(assetArchives).where(eq(assetArchives.libraryId, library.id));
    const [{ value: indexedAssetCount }] = await fastify.db
      .select({ value: count() })
      .from(assetFiles)
      .where(eq(assetFiles.libraryId, library.id));
    summaries.push({ ...library, archives, indexedAssetCount });
  }
  return summaries;
}

// Skips the query entirely when nobody's listening - a big folder walk
// calls this every ~200 files, and there's no point re-querying the whole
// library list on every batch if the Settings page isn't even open.
export async function broadcastAssetLibraries(fastify: FastifyInstance): Promise<void> {
  if (room.size === 0) return;
  const summaries = await buildAssetLibrarySummaries(fastify);
  const payload = JSON.stringify({ type: "libraries:updated", libraries: summaries });
  for (const socket of room) {
    if (socket.readyState === socket.OPEN) socket.send(payload);
  }
}

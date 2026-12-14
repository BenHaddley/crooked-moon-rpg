import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { scenes } from "../db/schema.js";
import { computeVisibleCells } from "../rules/vision.js";

// Recomputes what a token can see from its current position and merges any
// newly-seen cells into the scene's permanently-revealed set. Returns the
// updated revealedCells list if anything changed, or null if the token
// doesn't contribute to fog (no visionRadius) or nothing new was revealed -
// callers use null to skip a pointless broadcast.
export async function revealFromToken(
  fastify: FastifyInstance,
  sceneId: string,
  token: { x: number; y: number; visionRadius: number | null },
): Promise<string[] | null> {
  if (token.visionRadius === null) return null;

  const [scene] = await fastify.db.select().from(scenes).where(eq(scenes.id, sceneId)).limit(1);
  if (!scene) return null;

  const visible = computeVisibleCells(Math.round(token.x), Math.round(token.y), token.visionRadius, scene.walls);
  const before = new Set(scene.revealedCells);
  let changed = false;
  for (const cell of visible) {
    if (!before.has(cell)) {
      before.add(cell);
      changed = true;
    }
  }
  if (!changed) return null;

  const revealedCells = [...before];
  await fastify.db.update(scenes).set({ revealedCells }).where(eq(scenes.id, sceneId));
  return revealedCells;
}

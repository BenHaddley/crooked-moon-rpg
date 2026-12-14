import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { scenes, tokens } from "../db/schema.js";

export async function getSceneCampaignId(fastify: FastifyInstance, sceneId: string): Promise<string | null> {
  const [scene] = await fastify.db.select({ campaignId: scenes.campaignId }).from(scenes).where(eq(scenes.id, sceneId)).limit(1);
  return scene?.campaignId ?? null;
}

/** A non-GM may enter only a scene containing a token they control. */
export async function playerCanAccessScene(fastify: FastifyInstance, sceneId: string, userId: string): Promise<boolean> {
  const [ownedToken] = await fastify.db
    .select({ id: tokens.id })
    .from(tokens)
    .where(and(eq(tokens.sceneId, sceneId), eq(tokens.ownerUserId, userId)))
    .limit(1);
  return !!ownedToken;
}

// Token move permission: a GM can move anything; anyone else can only move
// a token they own. Ownership is the token's ownerUserId, separate from
// whether the token is linked to a character - a GM can hand a player a
// monster token to puppet without transferring the underlying character.
export async function canMoveToken(fastify: FastifyInstance, tokenId: string, userId: string, isGm: boolean): Promise<boolean> {
  if (isGm) return true;
  const [token] = await fastify.db.select({ ownerUserId: tokens.ownerUserId }).from(tokens).where(eq(tokens.id, tokenId)).limit(1);
  return token?.ownerUserId === userId;
}

// Where to place a dropped/wound-ejected item: the character's own token in
// this scene, if it has one. A character can have at most one token per
// scene in practice (nothing enforces it, but nothing creates more than
// one), so the first match is unambiguous.
export async function findCharacterTokenPosition(
  fastify: FastifyInstance,
  sceneId: string,
  characterId: string,
): Promise<{ x: number; y: number } | null> {
  const [token] = await fastify.db
    .select({ x: tokens.x, y: tokens.y })
    .from(tokens)
    .where(and(eq(tokens.sceneId, sceneId), eq(tokens.characterId, characterId)))
    .limit(1);
  return token ?? null;
}

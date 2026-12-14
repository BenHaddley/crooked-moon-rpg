import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { campaignMembers } from "../db/schema.js";
import type { CampaignRole } from "@crooked-moon/schema";

export async function getMembershipRole(
  fastify: FastifyInstance,
  campaignId: string,
  userId: string,
): Promise<CampaignRole | null> {
  const rows = await fastify.db
    .select({ role: campaignMembers.role })
    .from(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, userId)))
    .limit(1);
  return rows[0]?.role ?? null;
}

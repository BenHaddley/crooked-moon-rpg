import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { and, eq, like, inArray } from "drizzle-orm";
import {
  CreateCampaignInputSchema,
  AddCampaignMemberInputSchema,
  UpdateCampaignSessionInputSchema,
  UpdateCampaignInputSchema,
  JoinCampaignInputSchema,
  type CampaignWithRole,
  type CampaignMemberWithUser,
  type CharacterSheet,
  type PublicCampaign,
} from "@crooked-moon/schema";
import { campaigns, campaignMembers, users, characters, scenes } from "../db/schema.js";
import { requireAuth } from "../auth/plugin.js";
import { loadCharacterSheet } from "../services/characters.js";
import { broadcastSessionUpdate } from "./campaign-presence.js";
import { hashPassword, verifyPassword } from "../auth/password.js";

// The stored row always carries joinPasswordHash (and the legacy isPublic
// column - see the comment on campaigns.visibility in db/schema.ts) -
// neither ever belongs in an API response, so every response path goes
// through this rather than risk a `{...row, role}` spread leaking the hash.
function toCampaignWithRole(
  row: typeof campaigns.$inferSelect,
  role: CampaignWithRole["role"],
): CampaignWithRole {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    ownerUserId: row.ownerUserId,
    sessionStatus: row.sessionStatus,
    sessionStartedAt: row.sessionStartedAt,
    currentSceneId: row.currentSceneId,
    visibility: row.visibility,
    createdAt: row.createdAt,
    role,
  };
}

export default async function campaignRoutes(fastify: FastifyInstance) {
  fastify.post("/api/campaigns", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = CreateCampaignInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    }
    if (parsed.data.visibility === "public_password" && !parsed.data.joinPassword) {
      return reply.code(400).send({ error: "A join password is required for a password-protected campaign" });
    }
    const now = new Date().toISOString();
    const campaign = {
      id: randomUUID(),
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      ownerUserId: request.user!.id,
      sessionStatus: "offline" as const,
      sessionStartedAt: null,
      currentSceneId: null,
      visibility: parsed.data.visibility,
      joinPasswordHash: parsed.data.visibility === "public_password" ? await hashPassword(parsed.data.joinPassword!) : null,
      isPublic: parsed.data.visibility !== "private",
      createdAt: now,
    };
    await fastify.db.insert(campaigns).values(campaign);
    await fastify.db.insert(campaignMembers).values({
      campaignId: campaign.id,
      userId: request.user!.id,
      role: "gm",
      joinedAt: now,
    });

    return reply.code(201).send(toCampaignWithRole(campaign, "gm"));
  });

  // Self-service join via the short code already shown on the campaign
  // page - the "⌘ Campaign Code" label there is only useful if someone can
  // actually use it, and until this route existed, they couldn't.
  fastify.post("/api/campaigns/join", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = JoinCampaignInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    const [campaign] = await fastify.db
      .select()
      .from(campaigns)
      .where(like(campaigns.id, `${parsed.data.code.toLowerCase()}%`))
      .limit(1);
    if (!campaign) return reply.code(404).send({ error: "No campaign found with that code" });

    const [existing] = await fastify.db
      .select()
      .from(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, campaign.id), eq(campaignMembers.userId, request.user!.id)))
      .limit(1);
    if (existing) {
      // Already a member - re-entering the code (or clicking Join again
      // from Discover) just confirms membership, no password re-check.
      return reply.send(toCampaignWithRole(campaign, existing.role));
    }

    // "private" is code-only by design (possessing the code/link IS the
    // credential); "public" needs neither code-secrecy nor a password.
    // Only "public_password" gates on the password too.
    if (campaign.visibility === "public_password") {
      const ok = campaign.joinPasswordHash && parsed.data.password && (await verifyPassword(parsed.data.password, campaign.joinPasswordHash));
      if (!ok) return reply.code(403).send({ error: "Incorrect join password" });
    }

    await fastify.db.insert(campaignMembers).values({
      campaignId: campaign.id,
      userId: request.user!.id,
      role: "player",
      joinedAt: new Date().toISOString(),
    });
    return reply.code(201).send(toCampaignWithRole(campaign, "player"));
  });

  fastify.get("/api/campaigns", { preHandler: requireAuth }, async (request, reply) => {
    const rows = await fastify.db
      .select({
        id: campaigns.id,
        name: campaigns.name,
        description: campaigns.description,
        ownerUserId: campaigns.ownerUserId,
        sessionStatus: campaigns.sessionStatus,
        sessionStartedAt: campaigns.sessionStartedAt,
        currentSceneId: campaigns.currentSceneId,
        visibility: campaigns.visibility,
        createdAt: campaigns.createdAt,
        role: campaignMembers.role,
      })
      .from(campaignMembers)
      .innerJoin(campaigns, eq(campaigns.id, campaignMembers.campaignId))
      .where(eq(campaignMembers.userId, request.user!.id));

    return reply.send(rows satisfies CampaignWithRole[]);
  });

  // Public browse list - only campaigns whose GM opted in via Campaign
  // Settings, and only ones the requester isn't already a member of (those
  // belong in "Your Campaigns", not a discovery list).
  fastify.get("/api/campaigns/public", { preHandler: requireAuth }, async (request, reply) => {
    const rows = await fastify.db
      .select({
        id: campaigns.id,
        name: campaigns.name,
        description: campaigns.description,
        sessionStatus: campaigns.sessionStatus,
        visibility: campaigns.visibility,
        createdAt: campaigns.createdAt,
        memberUserId: campaignMembers.userId,
        memberRole: campaignMembers.role,
        memberDisplayName: users.displayName,
      })
      .from(campaigns)
      .innerJoin(campaignMembers, eq(campaignMembers.campaignId, campaigns.id))
      .innerJoin(users, eq(users.id, campaignMembers.userId))
      .where(inArray(campaigns.visibility, ["public", "public_password"]));

    const byId = new Map<string, { campaign: (typeof rows)[number]; gmDisplayName: string | null; playerCount: number; isMember: boolean }>();
    for (const row of rows) {
      if (!byId.has(row.id)) byId.set(row.id, { campaign: row, gmDisplayName: null, playerCount: 0, isMember: false });
      const entry = byId.get(row.id)!;
      if (row.memberRole === "gm") entry.gmDisplayName = row.memberDisplayName;
      if (row.memberRole === "player") entry.playerCount += 1;
      if (row.memberUserId === request.user!.id) entry.isMember = true;
    }

    const result: PublicCampaign[] = [...byId.values()]
      .filter((entry) => !entry.isMember)
      .map(({ campaign, gmDisplayName, playerCount }) => ({
        id: campaign.id,
        name: campaign.name,
        description: campaign.description,
        gmDisplayName: gmDisplayName ?? "Unknown",
        sessionStatus: campaign.sessionStatus,
        playerCount,
        requiresPassword: campaign.visibility === "public_password",
        createdAt: campaign.createdAt,
      }));
    return reply.send(result);
  });

  // GM-only campaign settings - name/description/visibility(+password).
  fastify.patch("/api/campaigns/:id", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = UpdateCampaignInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    if (Object.keys(parsed.data).length === 0) return reply.code(400).send({ error: "No fields to update" });

    const [membership] = await fastify.db.select().from(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, id), eq(campaignMembers.userId, request.user!.id))).limit(1);
    if (membership?.role !== "gm") return reply.code(403).send({ error: "Only a GM can edit campaign settings" });

    const [existing] = await fastify.db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!existing) return reply.code(404).send({ error: "Campaign not found" });

    const { visibility: visibilityInput, joinPassword, ...rest } = parsed.data;
    const nextVisibility = visibilityInput ?? existing.visibility;
    let joinPasswordHash = existing.joinPasswordHash;
    if (nextVisibility === "public_password") {
      if (joinPassword) {
        joinPasswordHash = await hashPassword(joinPassword);
      } else if (!joinPasswordHash) {
        return reply.code(400).send({ error: "A join password is required for a password-protected campaign" });
      }
      // else: keeping the existing password unchanged.
    } else {
      // Not password-protected anymore - don't leave a stale hash sitting
      // around for a future re-enable to silently reuse.
      joinPasswordHash = null;
    }

    await fastify.db.update(campaigns).set({
      ...rest,
      visibility: nextVisibility,
      joinPasswordHash,
      isPublic: nextVisibility !== "private",
    }).where(eq(campaigns.id, id));
    const [updated] = await fastify.db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!updated) return reply.code(404).send({ error: "Campaign not found" });
    return reply.send(toCampaignWithRole(updated, membership.role));
  });

  fastify.patch("/api/campaigns/:id/session", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = UpdateCampaignSessionInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });

    const [membership] = await fastify.db.select().from(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, id), eq(campaignMembers.userId, request.user!.id))).limit(1);
    if (membership?.role !== "gm") return reply.code(403).send({ error: "Only a GM can control the session" });

    if (parsed.data.currentSceneId) {
      const [scene] = await fastify.db.select({ id: scenes.id }).from(scenes)
        .where(and(eq(scenes.id, parsed.data.currentSceneId), eq(scenes.campaignId, id))).limit(1);
      if (!scene) return reply.code(400).send({ error: "Scene does not belong to this campaign" });
    }
    const [existing] = await fastify.db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!existing) return reply.code(404).send({ error: "Campaign not found" });
    const startedAt = parsed.data.status === "offline" ? null
      : existing.sessionStartedAt ?? new Date().toISOString();
    await fastify.db.update(campaigns).set({
      sessionStatus: parsed.data.status,
      sessionStartedAt: startedAt,
      ...(parsed.data.currentSceneId !== undefined ? { currentSceneId: parsed.data.currentSceneId } : {}),
    }).where(eq(campaigns.id, id));
    const [updated] = await fastify.db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    broadcastSessionUpdate(id, {
      sessionStatus: updated.sessionStatus,
      sessionStartedAt: updated.sessionStartedAt,
      currentSceneId: updated.currentSceneId,
    });
    return reply.send(toCampaignWithRole(updated, membership.role));
  });

  fastify.get("/api/campaigns/:id", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };

    const membership = await fastify.db
      .select()
      .from(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, id), eq(campaignMembers.userId, request.user!.id)))
      .limit(1);
    if (membership.length === 0) {
      return reply.code(404).send({ error: "Campaign not found" });
    }

    const rows = await fastify.db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    const campaign = rows[0];
    if (!campaign) {
      return reply.code(404).send({ error: "Campaign not found" });
    }

    const result: CampaignWithRole = { ...campaign, role: membership[0].role };
    return reply.send(result);
  });

  // Minimal stand-in for real invitations (Phase 6). GM-only.
  fastify.post("/api/campaigns/:id/members", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = AddCampaignMemberInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    }

    const requesterMembership = await fastify.db
      .select()
      .from(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, id), eq(campaignMembers.userId, request.user!.id)))
      .limit(1);
    if (requesterMembership[0]?.role !== "gm") {
      return reply.code(403).send({ error: "Only a GM can add members" });
    }

    const targetUsers = await fastify.db.select().from(users).where(eq(users.email, parsed.data.email)).limit(1);
    const targetUser = targetUsers[0];
    if (!targetUser) {
      return reply.code(404).send({ error: "No user with that email" });
    }

    const member = {
      campaignId: id,
      userId: targetUser.id,
      role: parsed.data.role,
      joinedAt: new Date().toISOString(),
    };
    await fastify.db
      .insert(campaignMembers)
      .values(member)
      .onConflictDoUpdate({ target: [campaignMembers.campaignId, campaignMembers.userId], set: { role: member.role } });

    return reply.code(201).send(member);
  });

  fastify.get("/api/campaigns/:id/members", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };

    const requesterMembership = await fastify.db
      .select()
      .from(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, id), eq(campaignMembers.userId, request.user!.id)))
      .limit(1);
    if (requesterMembership.length === 0) {
      return reply.code(404).send({ error: "Campaign not found" });
    }

    const rows = await fastify.db
      .select({
        userId: campaignMembers.userId,
        displayName: users.displayName,
        role: campaignMembers.role,
        joinedAt: campaignMembers.joinedAt,
      })
      .from(campaignMembers)
      .innerJoin(users, eq(users.id, campaignMembers.userId))
      .where(eq(campaignMembers.campaignId, id));

    return reply.send(rows satisfies CampaignMemberWithUser[]);
  });

  // Every campaign member may see the party roster. Character mutation
  // routes still enforce owner/GM permissions separately.
  fastify.get("/api/campaigns/:id/characters", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };

    const requesterMembership = await fastify.db
      .select()
      .from(campaignMembers)
      .where(and(eq(campaignMembers.campaignId, id), eq(campaignMembers.userId, request.user!.id)))
      .limit(1);
    if (requesterMembership.length === 0) {
      return reply.code(404).send({ error: "Campaign not found" });
    }

    const rows = await fastify.db.select().from(characters).where(eq(characters.campaignId, id));

    const sheets = await Promise.all(rows.map((row) => loadCharacterSheet(fastify, row.id)));
    return reply.send(sheets.filter((c): c is CharacterSheet => c !== null));
  });
}

import { z } from "zod";

export const CampaignRoleSchema = z.enum(["gm", "player", "observer"]);
export type CampaignRole = z.infer<typeof CampaignRoleSchema>;

export const CampaignSessionStatusSchema = z.enum(["offline", "live", "paused"]);
export type CampaignSessionStatus = z.infer<typeof CampaignSessionStatusSchema>;

// public: listed in the browse list, anyone with an account can join
// straight away. public_password: also listed, but joining (by code or
// from the browse list) requires the join password the GM set. private:
// never listed - joinable only by someone who already has the code/link,
// which is itself the access control, so no separate password applies.
export const CampaignVisibilitySchema = z.enum(["public", "public_password", "private"]);
export type CampaignVisibility = z.infer<typeof CampaignVisibilitySchema>;

export const CampaignSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  description: z.string().max(4000).nullable(),
  ownerUserId: z.string().uuid(),
  sessionStatus: CampaignSessionStatusSchema,
  sessionStartedAt: z.string().datetime().nullable(),
  currentSceneId: z.string().uuid().nullable(),
  visibility: CampaignVisibilitySchema,
  createdAt: z.string().datetime(),
});
export type Campaign = z.infer<typeof CampaignSchema>;

export const CreateCampaignInputSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(4000).optional(),
  visibility: CampaignVisibilitySchema.default("private"),
  // Required (and only meaningful) when visibility is "public_password" -
  // validated together in the route, since a schema-level refinement can't
  // see "did the GM already have one set" for the PATCH case anyway.
  joinPassword: z.string().min(1).max(200).optional(),
});
export type CreateCampaignInput = z.infer<typeof CreateCampaignInputSchema>;

export const UpdateCampaignInputSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(4000).nullable().optional(),
  visibility: CampaignVisibilitySchema.optional(),
  // Omit to leave an existing password unchanged; only used when
  // visibility ends up "public_password".
  joinPassword: z.string().min(1).max(200).optional(),
});
export type UpdateCampaignInput = z.infer<typeof UpdateCampaignInputSchema>;

// A public campaign's browse-list card - deliberately not a
// CampaignWithRole, since the viewer isn't a member yet and has no role.
// Player counts exclude the GM so "3 players" means 3 seats, not "the GM
// plus 2 others." Never carries the password itself, just whether one's
// required, so the browse list can show a lock icon without leaking it.
export const PublicCampaignSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  gmDisplayName: z.string(),
  sessionStatus: CampaignSessionStatusSchema,
  playerCount: z.number().int().min(0),
  requiresPassword: z.boolean(),
  createdAt: z.string().datetime(),
});
export type PublicCampaign = z.infer<typeof PublicCampaignSchema>;

// Minimal stand-in for real invitations (Phase 6 - time-limited invite
// codes). A GM can add an existing user by email directly for now.
export const AddCampaignMemberInputSchema = z.object({
  email: z.string().email(),
  role: CampaignRoleSchema.exclude(["gm"]).default("player"),
});
export type AddCampaignMemberInput = z.infer<typeof AddCampaignMemberInputSchema>;

// Self-service join, using the same short code already shown on the
// campaign page (the first 8 hex characters of its id) - lets anyone who
// already has an account join as a player without the GM needing their
// exact email up front.
export const JoinCampaignInputSchema = z.object({
  code: z.string().min(8).max(8),
  // Only checked when the resolved campaign's visibility is
  // "public_password" - ignored (not required) for "public" and "private",
  // since a private campaign's code is itself the credential.
  password: z.string().optional(),
});
export type JoinCampaignInput = z.infer<typeof JoinCampaignInputSchema>;

export const CampaignMemberSchema = z.object({
  campaignId: z.string().uuid(),
  userId: z.string().uuid(),
  role: CampaignRoleSchema,
  joinedAt: z.string().datetime(),
});
export type CampaignMember = z.infer<typeof CampaignMemberSchema>;

export const CampaignWithRoleSchema = CampaignSchema.extend({
  role: CampaignRoleSchema,
});
export type CampaignWithRole = z.infer<typeof CampaignWithRoleSchema>;

export const CampaignMemberWithUserSchema = z.object({
  userId: z.string().uuid(),
  displayName: z.string(),
  role: CampaignRoleSchema,
  joinedAt: z.string().datetime(),
});
export type CampaignMemberWithUser = z.infer<typeof CampaignMemberWithUserSchema>;

export const CampaignAuditEventSchema = z.object({
  id: z.string().uuid(), campaignId: z.string().uuid(), sceneId: z.string().uuid().nullable(),
  actorUserId: z.string().uuid(), actorName: z.string(), action: z.string(), entityType: z.string(), entityId: z.string(),
  summary: z.string(), before: z.record(z.unknown()).nullable(), after: z.record(z.unknown()).nullable(),
  undoable: z.boolean(), undoneAt: z.string().datetime().nullable(), undoneBy: z.string().uuid().nullable(), createdAt: z.string().datetime(),
});
export type CampaignAuditEvent = z.infer<typeof CampaignAuditEventSchema>;

export const UpdateCampaignSessionInputSchema = z.object({
  status: CampaignSessionStatusSchema,
  currentSceneId: z.string().uuid().nullable().optional(),
});
export type UpdateCampaignSessionInput = z.infer<typeof UpdateCampaignSessionInputSchema>;

export const CampaignPresenceMemberSchema = z.object({
  userId: z.string().uuid(),
  displayName: z.string(),
  role: CampaignRoleSchema,
  ready: z.boolean(),
});
export type CampaignPresenceMember = z.infer<typeof CampaignPresenceMemberSchema>;

export const ClientCampaignPresenceMessageSchema = z.object({ type: z.literal("presence:ready"), ready: z.boolean() });
export type ClientCampaignPresenceMessage = z.infer<typeof ClientCampaignPresenceMessageSchema>;

export const ServerCampaignPresenceEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("presence:update"),
    members: z.array(CampaignPresenceMemberSchema),
  }),
  // Pushed whenever a GM starts/pauses/ends the session or changes the
  // current scene, so anyone already sitting on the campaign lobby page
  // sees it live instead of a stale status until their next page load.
  z.object({
    type: z.literal("session:updated"),
    sessionStatus: CampaignSessionStatusSchema,
    sessionStartedAt: z.string().datetime().nullable(),
    currentSceneId: z.string().uuid().nullable(),
  }),
]);
export type ServerCampaignPresenceEvent = z.infer<typeof ServerCampaignPresenceEventSchema>;

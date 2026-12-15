import { z } from "zod";

// The row as stored - never carries the raw code, only its hash (see the
// schema comment on campaignInvites in apps/server/src/db/schema.ts).
export const CampaignInviteSchema = z.object({
  id: z.string().uuid(),
  campaignId: z.string().uuid(),
  createdBy: z.string().uuid(),
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime().nullable(),
  maxUses: z.number().int().min(1),
  uses: z.number().int().min(0),
  revokedAt: z.string().datetime().nullable(),
});
export type CampaignInvite = z.infer<typeof CampaignInviteSchema>;

// Only returned once, from the create-invite response - the raw code
// itself is never retrievable again afterward, matching how a password-
// reset link works.
export const CreatedCampaignInviteSchema = CampaignInviteSchema.extend({
  code: z.string(),
});
export type CreatedCampaignInvite = z.infer<typeof CreatedCampaignInviteSchema>;

export const CreateInviteInputSchema = z.object({
  // Hours until expiry, or null for no expiry. 24h default matches the
  // roadmap's mockup ("Invite expires: [24 hours]").
  expiresInHours: z.number().int().min(1).max(24 * 30).nullable().default(24),
  maxUses: z.number().int().min(1).max(100).default(1),
});
export type CreateInviteInput = z.infer<typeof CreateInviteInputSchema>;

// What GET /api/invites/:code (unauthenticated preview) and the redeem
// route return - just enough for "Invite to The Crooked Moon, GM: Sam, Players:
// 3" without exposing the invite's internal id/hash/creator to a browser
// that hasn't redeemed it yet.
export const InvitePreviewSchema = z.object({
  campaignId: z.string().uuid(),
  campaignName: z.string(),
  gmDisplayName: z.string(),
  memberCount: z.number().int().min(0),
  valid: z.boolean(),
  reason: z.enum(["expired", "revoked", "exhausted"]).nullable(),
});
export type InvitePreview = z.infer<typeof InvitePreviewSchema>;

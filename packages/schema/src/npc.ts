import { z } from "zod";

export const NpcSchema = z.object({
  id: z.string().uuid(),
  campaignId: z.string().uuid(),
  name: z.string().min(1).max(120),
  description: z.string().max(10000),
  statBlock: z.record(z.string(), z.unknown()),
  gmNotes: z.string().max(10000),
  isSecret: z.boolean(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Npc = z.infer<typeof NpcSchema>;

// Same shape, minus GM-only fields - what a non-GM member receives.
export const PublicNpcSchema = NpcSchema.omit({ gmNotes: true, isSecret: true });
export type PublicNpc = z.infer<typeof PublicNpcSchema>;

export const CreateNpcInputSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(10000).default(""),
  statBlock: z.record(z.string(), z.unknown()).default({}),
  gmNotes: z.string().max(10000).default(""),
  isSecret: z.boolean().default(false),
});
export type CreateNpcInput = z.infer<typeof CreateNpcInputSchema>;

export const UpdateNpcInputSchema = CreateNpcInputSchema.partial();
export type UpdateNpcInput = z.infer<typeof UpdateNpcInputSchema>;

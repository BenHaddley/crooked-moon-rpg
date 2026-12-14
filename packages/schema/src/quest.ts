import { z } from "zod";

export const QuestStatusSchema = z.enum(["active", "completed", "failed"]);
export type QuestStatus = z.infer<typeof QuestStatusSchema>;

export const QuestObjectiveSchema = z.object({
  text: z.string().min(1).max(300),
  done: z.boolean().default(false),
});
export type QuestObjective = z.infer<typeof QuestObjectiveSchema>;

export const QuestSchema = z.object({
  id: z.string().uuid(),
  campaignId: z.string().uuid(),
  title: z.string().min(1).max(160),
  status: QuestStatusSchema,
  description: z.string().max(10000),
  objectives: z.array(QuestObjectiveSchema),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Quest = z.infer<typeof QuestSchema>;

export const CreateQuestInputSchema = z.object({
  title: z.string().min(1).max(160),
  description: z.string().max(10000).default(""),
  objectives: z.array(QuestObjectiveSchema).default([]),
});
export type CreateQuestInput = z.infer<typeof CreateQuestInputSchema>;

export const UpdateQuestInputSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  description: z.string().max(10000).optional(),
  status: QuestStatusSchema.optional(),
  objectives: z.array(QuestObjectiveSchema).optional(),
});
export type UpdateQuestInput = z.infer<typeof UpdateQuestInputSchema>;

import { z } from "zod";

export const JournalVisibilitySchema = z.enum(["gm_only", "all"]);
export type JournalVisibility = z.infer<typeof JournalVisibilitySchema>;

// Bodies go up to 100k characters so a book location's full text fits in one
// scene note ("Scene notes · <scene name>").
export const JournalEntrySchema = z.object({
  id: z.string().uuid(),
  campaignId: z.string().uuid(),
  title: z.string().min(1).max(160),
  body: z.string().max(100000),
  visibility: JournalVisibilitySchema,
  authorId: z.string().uuid(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type JournalEntry = z.infer<typeof JournalEntrySchema>;

export const CreateJournalEntryInputSchema = z.object({
  title: z.string().min(1).max(160),
  body: z.string().max(100000),
  visibility: JournalVisibilitySchema.default("all"),
});
export type CreateJournalEntryInput = z.infer<typeof CreateJournalEntryInputSchema>;

export const UpdateJournalEntryInputSchema = CreateJournalEntryInputSchema.partial();
export type UpdateJournalEntryInput = z.infer<typeof UpdateJournalEntryInputSchema>;

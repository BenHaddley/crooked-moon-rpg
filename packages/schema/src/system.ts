import { z } from "zod";

export const StorageStatusSchema = z.enum(["healthy", "low-storage", "critical-storage", "storage-unavailable"]);
export type StorageStatus = z.infer<typeof StorageStatusSchema>;

export const StorageHealthSchema = z.object({
  status: StorageStatusSchema,
  availableBytes: z.number().nullable(),
});
export type StorageHealth = z.infer<typeof StorageHealthSchema>;

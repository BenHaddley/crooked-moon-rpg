import { z } from "zod";

export const VILLAGE_INSTITUTIONS = ["Alchemist", "Auction House", "Barracks", "Beacon", "Blacksmith", "Bookseller", "Crypt", "Enchanter", "General Store", "Inn", "Stables", "Temple"] as const;
export const VillageInstitutionNameSchema = z.enum(VILLAGE_INSTITUTIONS);
export type VillageInstitutionName = z.infer<typeof VillageInstitutionNameSchema>;

export const VillageInstitutionSchema = z.object({ name: VillageInstitutionNameSchema, level: z.number().int().min(0).max(4) });
export const VillageEventSchema = z.object({ id: z.string().uuid(), campaignId: z.string().uuid(), roll: z.number().int().min(1).max(100), title: z.string(), description: z.string(), createdAt: z.string().datetime() });
export const VillageNpcConnectionSchema = z.object({ id: z.string().uuid(), campaignId: z.string().uuid(), characterId: z.string().uuid(), npcId: z.string().uuid().nullable(), connectionType: z.string(), notes: z.string().nullable() });
export const VillageSchema = z.object({ campaignId: z.string().uuid(), prosperity: z.number().int().min(-10).max(10), salePercentage: z.number().int(), day: z.number().int().min(1), institutions: z.array(VillageInstitutionSchema), events: z.array(VillageEventSchema), connections: z.array(VillageNpcConnectionSchema) });
export type Village = z.infer<typeof VillageSchema>;

export const UpdateVillageInputSchema = z.object({ prosperity: z.number().int().min(-10).max(10).optional(), day: z.number().int().min(1).optional() });
export const UpdateVillageInstitutionInputSchema = z.object({ level: z.number().int().min(0).max(4) });
export const CreateVillageConnectionInputSchema = z.object({ characterId: z.string().uuid(), npcId: z.string().uuid().nullable().default(null), connectionType: z.string().min(1).max(120), notes: z.string().max(1000).nullable().default(null) });

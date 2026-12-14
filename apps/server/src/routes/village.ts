import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { CreateVillageConnectionInputSchema, UpdateVillageInputSchema, UpdateVillageInstitutionInputSchema, VILLAGE_INSTITUTIONS, type Village } from "@crooked-moon/schema";
import { campaignMembers, characters, npcs, villageEvents, villageInstitutions, villageNpcConnections, villages } from "../db/schema.js";
import { requireAuth } from "../auth/plugin.js";

const STARTING = new Set(["Blacksmith", "Crypt", "General Store", "Inn", "Temple"]);
const EVENT_TEXT: Record<number, [string, string]> = {
  [-9]: ["Monster Attack", "A monster attack destroys an institution."], [-8]: ["Serious Monster Attack", "Two institutions lose 1 level; if both were level 1, destroy one."],
  [-7]: ["Bandit Raid", "Bandits raid an institution. It loses 1 level, or is destroyed if it was level 1."], [-6]: ["Devastating Attack", "Decrease Prosperity by 1; at -10, destroy an institution instead."],
  [-5]: ["Village Blames the Party", "Institutions refuse the PCs' business until they found a new institution."], [-4]: ["Vandalized Quarters", "A mundane item in a PC's storage or possession is destroyed."],
  [-3]: ["Slight Recession", "Sale percentage is reduced by 5% this cycle."], [-2]: ["Steward Murdered", "An institution ceases operations for the next cycle."],
  [-1]: ["Artisan Vandalized", "An artisan cannot craft or sell crafting tools/materials this cycle."], [0]: ["Devastating Robbery", "A merchant institution counts as 3 levels lower this cycle."],
  [1]: ["Small Thefts", "A merchant institution counts as 1 level lower this cycle."], [2]: ["Small Thefts", "A merchant institution counts as 1 level lower this cycle."],
  [3]: ["Low Supplies", "A merchant has a 30% chance not to stock a requested item this cycle."], [4]: ["Low Supplies", "A merchant has a 30% chance not to stock a requested item this cycle."],
  [5]: ["Low Stock", "As Low Supplies; its purchase percentage also increases by 5%."], [6]: ["Low Stock", "As Low Supplies; its purchase percentage also increases by 5%."],
  [7]: ["Small Surplus", "A merchant institution counts as 1 level higher this cycle."], [8]: ["Small Surplus", "A merchant institution counts as 1 level higher this cycle."],
  [9]: ["Grateful Villagers", "Each PC receives 6 rations for their next outing."], [10]: ["Grateful Villagers", "Each PC receives 6 rations for their next outing."],
  [11]: ["Merchant Surplus", "A merchant institution counts as 2 levels higher this cycle."], [12]: ["Merchant Reward", "Each PC receives 100 gc credit at one merchant institution this cycle."],
  [13]: ["Artisan Hires Help", "An artisan makes two crafting rolls per day this cycle."], [14]: ["Healing Gifts", "The villagers buy each PC a healing potion."],
  [15]: ["Economic Boom", "Sale percentage increases by 5% this cycle."], [16]: ["Merchant Festival", "Each merchant institution counts as 1 level higher this cycle."],
  [17]: ["Prosperous Cycle", "Increase Prosperity by 1; at 10, sale percentage increases by 10% this cycle."], [18]: ["Major Merchant Reward", "Each PC receives 500 gc credit at one merchant institution this cycle."],
  [19]: ["Institution Growth", "An institution below level 4 increases by 1 level."], [20]: ["Community Investment", "Villagers ask the PCs which new institution they should found."],
};

function salePercentage(prosperity: number) { return prosperity === -10 ? 30 : prosperity <= -6 ? 40 : prosperity <= -2 ? 45 : prosperity <= 1 ? 50 : prosperity <= 5 ? 55 : prosperity <= 9 ? 60 : 70; }
async function roleFor(fastify: FastifyInstance, campaignId: string, userId: string) { const [row] = await fastify.db.select().from(campaignMembers).where(and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, userId))).limit(1); return row?.role ?? null; }
async function ensureVillage(fastify: FastifyInstance, campaignId: string) {
  await fastify.db.insert(villages).values({ campaignId, prosperity: 0, day: 1 }).onConflictDoNothing();
  for (const name of VILLAGE_INSTITUTIONS) await fastify.db.insert(villageInstitutions).values({ campaignId, name, level: STARTING.has(name) ? 1 : 0 }).onConflictDoNothing();
}
async function loadVillage(fastify: FastifyInstance, campaignId: string): Promise<Village> {
  await ensureVillage(fastify, campaignId); const [village] = await fastify.db.select().from(villages).where(eq(villages.campaignId, campaignId)).limit(1);
  const [institutions, events, connections] = await Promise.all([
    fastify.db.select().from(villageInstitutions).where(eq(villageInstitutions.campaignId, campaignId)),
    fastify.db.select().from(villageEvents).where(eq(villageEvents.campaignId, campaignId)).orderBy(desc(villageEvents.createdAt)).limit(20),
    fastify.db.select().from(villageNpcConnections).where(eq(villageNpcConnections.campaignId, campaignId)),
  ]);
  return { campaignId, prosperity: village!.prosperity, salePercentage: salePercentage(village!.prosperity), day: village!.day, institutions: institutions.map(i => ({ name: i.name as Village["institutions"][number]["name"], level: i.level })), events, connections };
}

export default async function villageRoutes(fastify: FastifyInstance) {
  fastify.get("/api/campaigns/:id/village", { preHandler: requireAuth }, async (request, reply) => { const { id } = request.params as { id: string }; if (!await roleFor(fastify, id, request.user!.id)) return reply.code(404).send({ error: "Campaign not found" }); return reply.send(await loadVillage(fastify, id)); });
  fastify.patch("/api/campaigns/:id/village", { preHandler: requireAuth }, async (request, reply) => { const { id } = request.params as { id: string }; if (await roleFor(fastify, id, request.user!.id) !== "gm") return reply.code(403).send({ error: "Only the GM can manage the village" }); const parsed = UpdateVillageInputSchema.safeParse(request.body); if (!parsed.success) return reply.code(400).send({ error: "Invalid input" }); await ensureVillage(fastify, id); await fastify.db.update(villages).set(parsed.data).where(eq(villages.campaignId, id)); return reply.send(await loadVillage(fastify, id)); });
  fastify.put("/api/campaigns/:id/village/institutions/:name", { preHandler: requireAuth }, async (request, reply) => { const { id, name } = request.params as { id: string; name: string }; if (await roleFor(fastify, id, request.user!.id) !== "gm") return reply.code(403).send({ error: "Only the GM can manage institutions" }); if (!(VILLAGE_INSTITUTIONS as readonly string[]).includes(name)) return reply.code(404).send({ error: "Institution not found" }); const parsed = UpdateVillageInstitutionInputSchema.safeParse(request.body); if (!parsed.success) return reply.code(400).send({ error: "Invalid input" }); await ensureVillage(fastify, id); await fastify.db.update(villageInstitutions).set({ level: parsed.data.level }).where(and(eq(villageInstitutions.campaignId, id), eq(villageInstitutions.name, name))); return reply.send(await loadVillage(fastify, id)); });
  fastify.post("/api/campaigns/:id/village/events/roll", { preHandler: requireAuth }, async (request, reply) => { const { id } = request.params as { id: string }; if (await roleFor(fastify, id, request.user!.id) !== "gm") return reply.code(403).send({ error: "Only the GM can roll village events" }); await ensureVillage(fastify, id); const [village] = await fastify.db.select().from(villages).where(eq(villages.campaignId, id)).limit(1); const die = Math.floor(Math.random() * 10) + 1; const result = die + village!.prosperity; const [title, description] = EVENT_TEXT[result]!; const event = { id: randomUUID(), campaignId: id, roll: result, title, description, createdAt: new Date().toISOString() }; await fastify.db.insert(villageEvents).values(event); return reply.code(201).send(event); });
  fastify.post("/api/campaigns/:id/village/connections", { preHandler: requireAuth }, async (request, reply) => { const { id } = request.params as { id: string }; if (await roleFor(fastify, id, request.user!.id) !== "gm") return reply.code(403).send({ error: "Only the GM can assign NPC connections" }); const parsed = CreateVillageConnectionInputSchema.safeParse(request.body); if (!parsed.success) return reply.code(400).send({ error: "Invalid input" }); const [character] = await fastify.db.select().from(characters).where(and(eq(characters.id, parsed.data.characterId), eq(characters.campaignId, id))).limit(1); if (!character) return reply.code(400).send({ error: "Character is not in this campaign" }); if (parsed.data.npcId) { const [npc] = await fastify.db.select().from(npcs).where(and(eq(npcs.id, parsed.data.npcId), eq(npcs.campaignId, id))).limit(1); if (!npc) return reply.code(400).send({ error: "NPC is not in this campaign" }); } const row = { id: randomUUID(), campaignId: id, ...parsed.data }; await fastify.db.insert(villageNpcConnections).values(row); return reply.code(201).send(row); });
}

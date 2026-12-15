import type { FastifyInstance } from "fastify";
import { and, eq, desc } from "drizzle-orm";
import type { CombatEncounterWithParticipants } from "@crooked-moon/schema";
import { combatEncounters, combatParticipants } from "../db/schema.js";

export async function loadActiveEncounter(
  fastify: FastifyInstance,
  sceneId: string,
): Promise<CombatEncounterWithParticipants | null> {
  const [encounter] = await fastify.db
    .select()
    .from(combatEncounters)
    .where(and(eq(combatEncounters.sceneId, sceneId), eq(combatEncounters.status, "active")))
    .limit(1);
  if (!encounter) return null;

  const participants = await fastify.db
    .select()
    .from(combatParticipants)
    .where(eq(combatParticipants.encounterId, encounter.id))
    .orderBy(desc(combatParticipants.initiative));

  return { ...encounter, participants };
}

/**
 * Returns whether a token may take a turn-bound action right now. Actions
 * remain available outside combat; during combat only the participant at the
 * encounter's authoritative turn index may act.
 */
export async function tokenHasCurrentTurn(
  fastify: FastifyInstance,
  sceneId: string,
  tokenId: string,
): Promise<boolean> {
  const encounter = await loadActiveEncounter(fastify, sceneId);
  if (!encounter) return true;
  return encounter.participants[encounter.turnIndex]?.tokenId === tokenId;
}

// Initiative: d20 + the token's initiative bonus (Dexterity, plus Proficiency
// with the Alert feat; a monster's listed initiative), minus Exhaustion.
export { rollInitiative as rollInitiativeFor } from "./combatants.js";

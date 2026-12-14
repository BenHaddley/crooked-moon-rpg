import type { FastifyInstance } from "fastify";
import { and, eq, desc } from "drizzle-orm";
import type { CombatEncounterWithParticipants } from "@crooked-moon/schema";
import { combatEncounters, combatParticipants } from "../db/schema.js";
import { rollDice } from "../rules/dice.js";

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

// STOPGAP, confirmed wrong model: Alpha's actual initiative is side-based
// (one 1d10 roll per round for PCs+allies vs. enemies, 6+ = PCs/allies go
// first, order within a side is chosen freely - see wiki/alpha/Core-
// Rules.md and docs/playtest2-migration.md) - not a per-token d20+bonus
// roll like this. Left as a flat 1d20 (no bonus - there's no
// initiativeBonus concept in Alpha) purely so the existing turn-order
// machinery keeps compiling and functioning until Phase 5's combat
// rebuild replaces this with the real side-based roll.
export async function rollInitiativeFor(): Promise<number> {
  const roll = rollDice("1d20");
  return roll?.total ?? 0;
}

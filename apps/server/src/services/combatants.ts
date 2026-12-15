import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import type { AbilityName, CharacterSheet, CompendiumEntry } from "@crooked-moon/schema";
import { characters, tokens } from "../db/schema.js";
import { ContentRepo, monsterData } from "../rules/dnd/content.js";
import { loadCharacterSheet } from "./characters.js";
import { monsterCheckBonus, monsterDefenses, monsterInitiativeBonus } from "../rules/dnd/monsters.js";
import { applyDamage, applyHealing, adjustDamage } from "../rules/dnd/hit-points.js";
import { broadcastCharacterUpdate, broadcastToScene } from "../routes/game-socket.js";
import { rollD20, type RollMode } from "../rules/dice.js";

type TokenRow = typeof tokens.$inferSelect;

// A token as something that can roll, be attacked and take damage: either
// a linked character (sheet) or a monster stat block (token HP/AC).
export interface Combatant {
  token: TokenRow;
  sheet: CharacterSheet | null;
  monster: CompendiumEntry | null;
  armorClass: number | null;
}

export async function loadCombatant(fastify: FastifyInstance, token: TokenRow, content = new ContentRepo(fastify.db)): Promise<Combatant> {
  const sheet = token.characterId ? await loadCharacterSheet(fastify, token.characterId, content) : null;
  const monster = !sheet && token.monsterId ? await content.get("monster", token.monsterId) : null;
  const armorClass = sheet ? sheet.computed.armorClass : token.armorClass ?? (monster ? monsterData(monster).armorClass : null);
  return { token, sheet, monster, armorClass };
}

export function checkBonus(c: Combatant, ability: AbilityName, opts: { skill?: string; savingThrow?: boolean }): number {
  if (opts.skill === "initiative") return initiativeBonus(c);
  if (c.sheet) {
    const comp = c.sheet.computed;
    if (opts.savingThrow) return comp.savingThrowBonuses[ability] ?? 0;
    if (opts.skill) return comp.skillBonuses[opts.skill] ?? comp.abilityModifiers[ability] ?? 0;
    return comp.abilityModifiers[ability] ?? 0;
  }
  if (c.monster) return monsterCheckBonus(c.monster, ability, opts);
  return 0;
}

export function initiativeBonus(c: Combatant): number {
  if (c.sheet) return c.sheet.computed.initiativeBonus;
  if (c.monster) return monsterInitiativeBonus(c.monster);
  return 0;
}

// 2024 Exhaustion: -2 per level to every d20 test.
export function d20Penalty(c: Combatant): number {
  return c.sheet ? 2 * c.sheet.exhaustion : 0;
}

export async function rollInitiative(fastify: FastifyInstance, tokenId: string, mode: RollMode = "normal"): Promise<number> {
  const [token] = await fastify.db.select().from(tokens).where(eq(tokens.id, tokenId)).limit(1);
  const { chosen } = rollD20(mode);
  if (!token) return chosen;
  const c = await loadCombatant(fastify, token);
  return chosen + initiativeBonus(c) - d20Penalty(c);
}

export interface HpChange {
  adjustedAmount: number;
  temporaryHpLost: number;
  previousHp: number;
  newHp: number;
  maxHp: number;
}

// Applies damage (or healing) to whatever the token represents and pushes
// the update to the scene. Returns null when the token has no HP to track.
export async function changeTokenHp(
  fastify: FastifyInstance,
  c: Combatant,
  amount: number,
  opts: { healing?: boolean; damageType?: string | null; critical?: boolean },
): Promise<HpChange | null> {
  const now = new Date().toISOString();
  if (c.sheet) {
    const sheet = c.sheet;
    if (opts.healing) {
      if (sheet.lifecycleStatus === "dead") return null;
      const out = applyHealing(sheet, amount);
      await fastify.db.update(characters).set({ currentHp: out.currentHp, deathSaveSuccesses: out.deathSaveSuccesses, deathSaveFailures: out.deathSaveFailures, updatedAt: now }).where(eq(characters.id, sheet.id));
      void broadcastCharacterUpdate(fastify, sheet.id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
      return { adjustedAmount: amount, temporaryHpLost: 0, previousHp: sheet.currentHp, newHp: out.currentHp, maxHp: sheet.maxHp };
    }
    const out = applyDamage(sheet, amount, { critical: opts.critical, isCharacter: true });
    await fastify.db.update(characters).set({
      currentHp: out.currentHp,
      temporaryHp: out.temporaryHp,
      deathSaveSuccesses: out.deathSaveSuccesses,
      deathSaveFailures: out.deathSaveFailures,
      lifecycleStatus: out.killed ? "dead" : sheet.lifecycleStatus,
      updatedAt: now,
    }).where(eq(characters.id, sheet.id));
    void broadcastCharacterUpdate(fastify, sheet.id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return { adjustedAmount: amount, temporaryHpLost: out.temporaryHpLost, previousHp: sheet.currentHp, newHp: out.currentHp, maxHp: sheet.maxHp };
  }

  const token = c.token;
  const maxHp = token.maxHp ?? (c.monster ? monsterData(c.monster).hitPoints : null);
  if (maxHp === null) return null;
  const current = token.currentHp ?? maxHp;
  let next: number;
  let adjusted = amount;
  if (opts.healing) {
    next = Math.min(maxHp, current + amount);
  } else {
    adjusted = c.monster ? adjustDamage(amount, opts.damageType, monsterDefenses(c.monster)) : amount;
    next = Math.max(0, current - adjusted);
  }
  await fastify.db.update(tokens).set({ currentHp: next, maxHp }).where(eq(tokens.id, token.id));
  const [updated] = await fastify.db.select().from(tokens).where(eq(tokens.id, token.id)).limit(1);
  if (updated) broadcastToScene(token.sceneId, { type: "token:updated", token: updated });
  return { adjustedAmount: adjusted, temporaryHpLost: 0, previousHp: current, newHp: next, maxHp };
}

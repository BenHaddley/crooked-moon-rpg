// Map checks beyond create/edit: who has tried them, group checks settling,
// passive scores noticing hidden checks. Shared by the REST routes
// (routes/scene-checks.ts) and the scene WebSocket (routes/game-socket.ts).
import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  PASSIVE_NOTICE_FEET,
  SceneCheckSchema,
  toGmSceneCheck,
  toPublicSceneCheck,
  type CampaignRole,
  type SceneCheck,
  type SceneCheckAttempt,
  type SceneCheckView,
} from "@crooked-moon/schema";
import { sceneCheckAttempts, sceneChecks, scenes, tokens } from "../db/schema.js";
import { tokenDistanceFeet } from "../rules/dnd/combat.js";
import { isMovementBlocked } from "../rules/vision.js";
import { checkBonus, d20Penalty, loadCombatant } from "./combatants.js";
import { broadcastToScene, broadcastToSceneByRole } from "../routes/game-socket.js";

type TokenRow = typeof tokens.$inferSelect;
type CheckRow = typeof sceneChecks.$inferSelect;

export function toSceneCheck(row: CheckRow): SceneCheck {
  return SceneCheckSchema.parse(row);
}

// Each check's individual attempts, oldest first (party-result rows left out).
export async function attemptsByCheck(fastify: FastifyInstance, checkIds: string[]): Promise<Map<string, SceneCheckAttempt[]>> {
  const byCheck = new Map<string, SceneCheckAttempt[]>(checkIds.map((id) => [id, []]));
  if (!checkIds.length) return byCheck;
  const rows = await fastify.db
    .select()
    .from(sceneCheckAttempts)
    .where(and(inArray(sceneCheckAttempts.checkId, checkIds), eq(sceneCheckAttempts.partyResult, false)))
    .orderBy(asc(sceneCheckAttempts.at));
  for (const row of rows) {
    if (!row.tokenId) continue;
    byCheck.get(row.checkId)?.push({ tokenId: row.tokenId, tokenName: row.tokenName, success: row.success, at: row.at });
  }
  return byCheck;
}

// What one role may see of these checks: GMs everything; players only
// visible checks, without DC/outcomes/passive flag.
export async function checkViewsFor(fastify: FastifyInstance, rows: CheckRow[], role: CampaignRole): Promise<SceneCheckView[]> {
  const visible = role === "gm" ? rows : rows.filter((r) => !r.hidden);
  const attempts = await attemptsByCheck(fastify, visible.map((r) => r.id));
  return visible.map((row) => {
    const check = toSceneCheck(row);
    const list = attempts.get(row.id) ?? [];
    return role === "gm" ? toGmSceneCheck(check, list) : toPublicSceneCheck(check, list);
  });
}

// Push a check's current state (with attempts) to the scene. A hidden
// check goes to players as a delete so it leaves their map.
export async function broadcastCheck(fastify: FastifyInstance, checkId: string): Promise<SceneCheck | null> {
  const [row] = await fastify.db.select().from(sceneChecks).where(eq(sceneChecks.id, checkId)).limit(1);
  if (!row) return null;
  const check = toSceneCheck(row);
  const attempts = (await attemptsByCheck(fastify, [checkId])).get(checkId) ?? [];
  broadcastToSceneByRole(check.sceneId, (role) => {
    if (role === "gm") return { type: "scene-check:upserted", check: toGmSceneCheck(check, attempts) };
    if (check.hidden) return { type: "scene-check:deleted", checkId: check.id };
    return { type: "scene-check:upserted", check: toPublicSceneCheck(check, attempts) };
  });
  return check;
}

// The party for group checks: visible player-owned character tokens.
export async function partyTokens(fastify: FastifyInstance, sceneId: string): Promise<TokenRow[]> {
  const rows = await fastify.db.select().from(tokens).where(eq(tokens.sceneId, sceneId));
  return rows.filter((t) => !!t.characterId && !!t.ownerUserId && !t.gmOnly);
}

export function distanceToCheckFeet(token: Pick<TokenRow, "x" | "y" | "size">, check: Pick<SceneCheck, "x" | "y">, feetPerCell: number): number {
  return tokenDistanceFeet(token, { x: Math.floor(check.x), y: Math.floor(check.y), size: 1 }, feetPerCell);
}

// Settle a group check: at least half of those who rolled succeeded. Waits
// until every party token on the map has rolled unless `force` (the GM's
// "Settle now"). Returns false when there is nothing to settle yet.
export async function settleGroupCheck(fastify: FastifyInstance, checkId: string, campaignId: string, force: boolean): Promise<boolean> {
  const [row] = await fastify.db.select().from(sceneChecks).where(eq(sceneChecks.id, checkId)).limit(1);
  if (!row || !row.groupCheck || row.resolvedAt) return false;
  const attempts = (await attemptsByCheck(fastify, [checkId])).get(checkId) ?? [];
  if (!attempts.length) return false;
  if (!force) {
    const party = await partyTokens(fastify, row.sceneId);
    const rolled = new Set(attempts.map((a) => a.tokenId));
    if (party.some((t) => !rolled.has(t.id))) return false;
  }
  const successes = attempts.filter((a) => a.success).length;
  const success = successes * 2 >= attempts.length;
  const at = new Date().toISOString();
  const outcomeText = (success ? row.successText : row.failureText) || null;
  await fastify.db.update(sceneChecks).set({ resolvedAt: at, resolvedSuccess: success }).where(eq(sceneChecks.id, checkId));
  await fastify.db.insert(sceneCheckAttempts).values({
    id: randomUUID(),
    campaignId,
    sceneId: row.sceneId,
    checkId,
    label: row.label,
    tokenId: null,
    tokenName: "The party",
    userId: null,
    total: successes,
    dc: row.dc,
    success,
    outcomeText,
    conditionApplied: null,
    helpedBy: null,
    partyResult: true,
    at,
  });
  broadcastToScene(row.sceneId, { type: "scene-check:group-result", checkId, label: row.label, successes, attempts: attempts.length, success, outcomeText, at });
  await broadcastCheck(fastify, checkId);
  return true;
}

// Hidden checks with passive reveal on: any visible party character within
// PASSIVE_NOTICE_FEET, with no wall between, whose passive score (10 + the
// check's bonus) meets the DC spots it. The check is revealed to everyone.
// `onlyToken` limits the search to one token (the one that just moved).
export async function noticeHiddenChecks(fastify: FastifyInstance, sceneId: string, onlyToken?: TokenRow): Promise<string[]> {
  const hiddenChecks = (await fastify.db.select().from(sceneChecks).where(and(eq(sceneChecks.sceneId, sceneId), eq(sceneChecks.hidden, true), eq(sceneChecks.passiveReveal, true))))
    .filter((c) => !c.savingThrow);
  if (!hiddenChecks.length) return [];
  const [scene] = await fastify.db.select({ walls: scenes.walls, feetPerCell: scenes.feetPerCell }).from(scenes).where(eq(scenes.id, sceneId)).limit(1);
  if (!scene) return [];
  const watchers = onlyToken ? (onlyToken.characterId && !onlyToken.gmOnly ? [onlyToken] : []) : await partyTokens(fastify, sceneId);
  const noticed: string[] = [];
  for (const watcher of watchers) {
    const near = hiddenChecks.filter((c) => !noticed.includes(c.id)
      && distanceToCheckFeet(watcher, c, scene.feetPerCell) <= PASSIVE_NOTICE_FEET
      && !isMovementBlocked({ x: watcher.x + watcher.size / 2, y: watcher.y + watcher.size / 2 }, { x: Math.floor(c.x) + 0.5, y: Math.floor(c.y) + 0.5 }, scene.walls));
    if (!near.length) continue;
    const combatant = await loadCombatant(fastify, watcher);
    if (!combatant.sheet || combatant.sheet.lifecycleStatus === "dead") continue;
    for (const check of near) {
      const passive = 10 + checkBonus(combatant, check.ability, { skill: check.skill ?? undefined }) - d20Penalty(combatant);
      if (passive < check.dc) continue;
      await fastify.db.update(sceneChecks).set({ hidden: false }).where(eq(sceneChecks.id, check.id));
      noticed.push(check.id);
      await broadcastCheck(fastify, check.id);
      broadcastToScene(sceneId, { type: "scene-check:noticed", checkId: check.id, label: check.label, tokenId: watcher.id, tokenName: watcher.name, at: new Date().toISOString() });
    }
  }
  return noticed;
}

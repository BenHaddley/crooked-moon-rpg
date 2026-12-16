// Server-authoritative WebSocket game channel, one room per scene.
//
// Pattern borrowed from the architecture research (Gravewright's
// CommandDispatcher, PlanarAlly's per-event server-side authorization): a
// client message is a request, never a direct state mutation. The server
// validates permission, mutates the database, then broadcasts the resulting
// event to the room. Nothing a client sends is trusted as fact - token
// position, chat authorship, and dice results all come from the server's
// own state and computation, not from client-supplied values (a client
// suggests where a token should move to, but never says "I moved" after
// the fact).
import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { ClientGameMessageSchema, SceneCheckSchema, UNARMED_STRIKE_WEAPON_ID, parseJournalChecks, type AbilityName, type ServerGameEvent, type CampaignRole } from "@crooked-moon/schema";
import { characterConditions, journalEntries, sceneCheckAttempts, sceneChecks, scenes, tokens, users } from "../db/schema.js";
import { getSceneCampaignId, canMoveToken, playerCanAccessScene } from "../services/scenes.js";
import { getMembershipRole } from "../services/campaigns.js";
import { loadCharacterSheet } from "../services/characters.js";
import { SESSION_COOKIE, verifySessionToken } from "../auth/session.js";
import { rollD20, rollDice, rollFormula } from "../rules/dice.js";
import { ContentRepo, monsterData } from "../rules/dnd/content.js";
import { monsterAttacks } from "../rules/dnd/monsters.js";
import { combineModes, hasLineOfEffect, parseActionReach, parseRange, resolveAttackRoll, tokenDistanceFeet } from "../rules/dnd/combat.js";
import { changeTokenHp, checkBonus, d20Penalty, loadCombatant } from "../services/combatants.js";
import { revealFromToken } from "../services/fog.js";
import { isMovementBlocked } from "../rules/vision.js";
import { tokenHasCurrentTurn } from "../services/combat.js";
import { recordAuditEvent } from "../services/audit.js";
import { attemptsByCheck, broadcastCheck, distanceToCheckFeet, noticeHiddenChecks, settleGroupCheck } from "../services/scene-checks.js";

interface Connection {
  socket: WebSocket;
  userId: string;
  displayName: string;
  role: CampaignRole;
  campaignId: string;
  isAlive: boolean;
}

const rooms = new Map<string, Set<Connection>>();

// Pending Help actions on map checks: the next roll of the check by a
// different token gets Advantage. In memory - a help offered just before a
// server restart is simply forgotten.
const HELP_TTL_MS = 10 * 60_000;
const pendingHelp = new Map<string, { helperTokenId: string; helperName: string; expires: number }>();

// Same reasoning as the campaign lobby's heartbeat (campaign-presence.ts):
// a clean tab close fires the WebSocket close frame and gets cleaned up
// immediately below, but a laptop sleeping, a dropped network, or a
// crashed tab doesn't - without this, that connection (and the "N online"
// count it contributes to) never goes away on its own.
const HEARTBEAT_INTERVAL_MS = 20_000;
setInterval(() => {
  for (const room of rooms.values()) {
    for (const conn of room) {
      if (!conn.isAlive) {
        conn.socket.terminate();
        continue;
      }
      conn.isAlive = false;
      conn.socket.ping();
    }
  }
}, HEARTBEAT_INTERVAL_MS).unref();

function send(socket: WebSocket, event: ServerGameEvent) {
  socket.send(JSON.stringify(event));
}

function broadcast(sceneId: string, event: ServerGameEvent) {
  const room = rooms.get(sceneId);
  if (!room) return;
  const payload = JSON.stringify(event);
  for (const conn of room) {
    if (conn.socket.readyState === conn.socket.OPEN) conn.socket.send(payload);
  }
}

// Lets REST routes (e.g. POST /scenes/:id/tokens) push a live update to
// anyone already connected to that scene's room, so state changes made
// outside the WS protocol (GM actions in particular) still reach everyone
// - no polling or manual refresh required. A no-op if nobody's connected.
export function broadcastToScene(sceneId: string, event: ServerGameEvent) {
  broadcast(sceneId, event);
}

// Every open scene of a campaign (e.g. quests changed - campaign-wide).
export function broadcastToCampaign(campaignId: string, event: ServerGameEvent) {
  const payload = JSON.stringify(event);
  for (const room of rooms.values()) {
    for (const conn of room) {
      if (conn.campaignId === campaignId && conn.socket.readyState === conn.socket.OPEN) conn.socket.send(payload);
    }
  }
}

// Role-aware variant for events where a GM and a player must see different
// things - e.g. hiding a token: a GM should keep seeing it (as an updated,
// still-there token), while a player who could see it needs it removed.
// `forRole` returning null means "send nothing to this connection".
export function broadcastToSceneByRole(sceneId: string, forRole: (role: CampaignRole) => ServerGameEvent | null) {
  const room = rooms.get(sceneId);
  if (!room) return;
  for (const conn of room) {
    const event = forRole(conn.role);
    if (event && conn.socket.readyState === conn.socket.OPEN) conn.socket.send(JSON.stringify(event));
  }
}

// Lets every REST route that mutates a character (HP, conditions,
// inventory, spell slots, ...) push the live result to whoever's
// watching, the same way token moves and combat already do - reuses the
// scene room rather than a separate per-character or per-campaign channel,
// so "a character with a token in this scene changed" naturally reaches
// exactly the GM and player(s) who'd see it at the table, with no extra
// subscription plumbing. A character with no token placed anywhere (or one
// nobody currently has open) is a no-op, same as broadcastToScene always
// has been for an empty room.
export async function broadcastCharacterUpdate(fastify: FastifyInstance, characterId: string): Promise<void> {
  const sheet = await loadCharacterSheet(fastify, characterId);
  if (!sheet) return;
  const placements = await fastify.db.selectDistinct({ sceneId: tokens.sceneId }).from(tokens).where(eq(tokens.characterId, characterId));
  for (const { sceneId } of placements) {
    broadcast(sceneId, { type: "character:updated", character: sheet });
  }
}

// How many distinct players (not GMs/observers) have this scene open now.
export function scenePlayersOnline(sceneId: string): number {
  const room = rooms.get(sceneId);
  if (!room) return 0;
  return new Set([...room].filter((c) => c.role === "player").map((c) => c.userId)).size;
}

function broadcastPresence(sceneId: string) {
  const room = rooms.get(sceneId);
  if (!room) return;
  broadcast(sceneId, { type: "presence", users: [...room].map((c) => c.displayName) });
}

export default async function gameSocketRoutes(fastify: FastifyInstance) {
  fastify.get("/api/ws/scenes/:sceneId", { websocket: true }, async (socket, request) => {
    const { sceneId } = request.params as { sceneId: string };

    const token = request.cookies[SESSION_COOKIE];
    const userId = token ? await verifySessionToken(token, fastify.config.sessionSecret) : null;
    if (!userId) return socket.close(4001, "Unauthorized");

    const campaignId = await getSceneCampaignId(fastify, sceneId);
    if (!campaignId) return socket.close(4004, "Scene not found");

    const role = await getMembershipRole(fastify, campaignId, userId);
    if (!role) return socket.close(4003, "Forbidden");
    if (role !== "gm" && !(await playerCanAccessScene(fastify, sceneId, userId))) {
      return socket.close(4004, "Scene not found");
    }

    const [user] = await fastify.db.select({ displayName: users.displayName }).from(users).where(eq(users.id, userId)).limit(1);
    const conn: Connection = { socket, userId, displayName: user?.displayName ?? "Unknown", role, campaignId, isAlive: true };

    if (!rooms.has(sceneId)) rooms.set(sceneId, new Set());
    rooms.get(sceneId)!.add(conn);
    broadcastPresence(sceneId);

    socket.on("pong", () => { conn.isAlive = true; });

    socket.on("message", async (raw: Buffer) => {
      let json: unknown;
      try {
        json = JSON.parse(raw.toString());
      } catch {
        return send(socket, { type: "error", message: "Malformed message" });
      }

      const parsed = ClientGameMessageSchema.safeParse(json);
      if (!parsed.success) {
        return send(socket, { type: "error", message: "Unrecognized message" });
      }
      const message = parsed.data;

      if (message.type === "token:move") {
        const allowed = await canMoveToken(fastify, message.tokenId, userId, role === "gm");
        if (!allowed) return send(socket, { type: "error", message: "You cannot move that token" });
        if (role !== "gm" && !(await tokenHasCurrentTurn(fastify, sceneId, message.tokenId))) {
          return send(socket, { type: "error", message: "Wait for your turn" });
        }

        // Walls only constrain players - a GM routinely needs to place
        // tokens (a monster behind a door, a hidden room) without fighting
        // the same collision a player's own token respects.
        const [current] = await fastify.db.select().from(tokens).where(eq(tokens.id, message.tokenId)).limit(1);
        if (!current) return send(socket, { type: "error", message: "Token not found" });
        if (role !== "gm") {
          const [scene] = await fastify.db.select({ walls: scenes.walls }).from(scenes).where(eq(scenes.id, sceneId)).limit(1);
          if (current && scene && isMovementBlocked({ x: current.x + 0.5, y: current.y + 0.5 }, { x: message.x + 0.5, y: message.y + 0.5 }, scene.walls)) {
            return send(socket, { type: "error", message: "A wall blocks that move" });
          }
        }

        await fastify.db.update(tokens).set({ x: message.x, y: message.y }).where(eq(tokens.id, message.tokenId));
        await recordAuditEvent(fastify, { campaignId, sceneId, actorUserId: userId, action: "token.move", entityType: "token", entityId: message.tokenId, summary: `Moved ${current.name}`, before: { x: current.x, y: current.y }, after: { x: message.x, y: message.y }, undoable: true });
        broadcast(sceneId, { type: "token:moved", tokenId: message.tokenId, x: message.x, y: message.y, movedBy: conn.displayName });

        const [movedToken] = await fastify.db.select().from(tokens).where(eq(tokens.id, message.tokenId)).limit(1);
        if (movedToken) {
          const revealedCells = await revealFromToken(fastify, sceneId, movedToken);
          if (revealedCells) broadcast(sceneId, { type: "fog:updated", revealedCells });
          await noticeHiddenChecks(fastify, sceneId, movedToken);
        }
        return;
      }

      if (message.type === "ping") {
        broadcast(sceneId, { type: "ping", x: message.x, y: message.y, authorName: conn.displayName });
        return;
      }

      if (message.type === "chat:message") {
        broadcast(sceneId, { type: "chat:message", authorName: conn.displayName, text: message.text, at: new Date().toISOString() });
        return;
      }

      if (message.type === "dice:roll") {
        const result = rollDice(message.expression, message.mode);
        if (!result) return send(socket, { type: "error", message: `Couldn't parse dice expression '${message.expression}'` });
        broadcast(sceneId, {
          type: "dice:rolled",
          authorName: conn.displayName,
          expression: message.expression,
          mode: message.mode,
          rolls: result.rolls,
          total: result.total,
          at: new Date().toISOString(),
        });
        return;
      }

      // Ability check, skill check, saving throw or initiative: the bonus
      // comes from the character sheet or the monster's stat block.
      if (message.type === "check:roll") {
        const allowed = await canMoveToken(fastify, message.tokenId, userId, role === "gm");
        if (!allowed) return send(socket, { type: "error", message: "You don't control that token" });
        const [token] = await fastify.db.select().from(tokens).where(eq(tokens.id, message.tokenId)).limit(1);
        if (!token || token.sceneId !== sceneId) return send(socket, { type: "error", message: "Token not found in this scene" });
        const c = await loadCombatant(fastify, token);
        if (c.sheet?.lifecycleStatus === "dead") return send(socket, { type: "error", message: "That character is dead" });
        const bonus = checkBonus(c, message.ability, { skill: message.skill, savingThrow: message.savingThrow }) - d20Penalty(c);
        const { rolls, chosen } = rollD20(message.mode);
        broadcast(sceneId, {
          type: "check:result",
          tokenId: token.id,
          characterName: token.name,
          label: message.label,
          ability: message.ability,
          skill: message.skill ?? null,
          savingThrow: message.savingThrow,
          bonus,
          rolls,
          total: chosen + bonus,
          isNatural20: chosen === 20,
          isNatural1: chosen === 1,
          dc: message.dc ?? null,
          success: message.dc === undefined ? null : chosen + bonus >= message.dc,
          at: new Date().toISOString(),
        });
        return;
      }

      // A clickable check placed on the map, or an inline [[...]] check in a
      // journal entry. The roll is made by one of the sender's tokens; the
      // DC/outcome text go only to the roller and GMs, and a failure can put
      // a condition on the roller's character.
      if (message.type === "scene-check:roll" || message.type === "journal-check:roll") {
        let check: {
          id: string; label: string; ability: AbilityName; skill: string | null; savingThrow: boolean; dc: number | null;
          successText: string; failureText: string; failureCondition: string | null; failureConditionRounds: number | null;
        };
        let mapCheck: typeof sceneChecks.$inferSelect | null = null;
        if (message.type === "scene-check:roll") {
          const [checkRow] = await fastify.db.select().from(sceneChecks).where(eq(sceneChecks.id, message.checkId)).limit(1);
          if (!checkRow || checkRow.sceneId !== sceneId || (checkRow.hidden && role !== "gm")) {
            return send(socket, { type: "error", message: "That check isn't here" });
          }
          mapCheck = checkRow;
          check = SceneCheckSchema.parse(checkRow);
        } else {
          const [entry] = await fastify.db.select().from(journalEntries).where(eq(journalEntries.id, message.entryId)).limit(1);
          if (!entry || entry.campaignId !== campaignId || (entry.visibility !== "all" && role !== "gm")) {
            return send(socket, { type: "error", message: "That journal entry isn't available" });
          }
          const found = parseJournalChecks(entry.body)[message.checkIndex];
          if (!found) return send(socket, { type: "error", message: "That check has changed - reopen the journal entry" });
          check = { ...found, id: `journal:${entry.id}:${found.index}` };
        }
        const allowed = await canMoveToken(fastify, message.tokenId, userId, role === "gm");
        if (!allowed) return send(socket, { type: "error", message: "You don't control that token" });
        const [token] = await fastify.db.select().from(tokens).where(eq(tokens.id, message.tokenId)).limit(1);
        if (!token || token.sceneId !== sceneId) return send(socket, { type: "error", message: "Token not found in this scene" });
        const c = await loadCombatant(fastify, token);
        if (c.sheet?.lifecycleStatus === "dead") return send(socket, { type: "error", message: "That character is dead" });

        // Map checks: settled checks are done with, each character gets one
        // try (a GM can reset the check), and a range keeps it hands-on.
        // GMs are exempt so they can roll for anyone from anywhere.
        let mode = message.mode;
        let helpedBy: string | null = null;
        if (mapCheck) {
          if (mapCheck.resolvedAt && role !== "gm") return send(socket, { type: "error", message: `${mapCheck.label} is already done` });
          const attempts = (await attemptsByCheck(fastify, [mapCheck.id])).get(mapCheck.id) ?? [];
          if (role !== "gm" && attempts.some((a) => a.tokenId === token.id)) {
            return send(socket, { type: "error", message: `${token.name} has already tried this - someone else can, or ask the GM` });
          }
          if (role !== "gm" && mapCheck.rangeFeet !== null) {
            const [sceneRow] = await fastify.db.select({ feetPerCell: scenes.feetPerCell }).from(scenes).where(eq(scenes.id, sceneId)).limit(1);
            if (sceneRow && distanceToCheckFeet(token, mapCheck, sceneRow.feetPerCell) > mapCheck.rangeFeet) {
              return send(socket, { type: "error", message: `Move within ${mapCheck.rangeFeet} ft of ${mapCheck.label} to try it` });
            }
          }
          const help = pendingHelp.get(mapCheck.id);
          if (help && help.expires > Date.now() && help.helperTokenId !== token.id && !mapCheck.groupCheck) {
            mode = combineModes(mode, "advantage");
            helpedBy = help.helperName;
            pendingHelp.delete(mapCheck.id);
          }
        }

        const bonus = checkBonus(c, check.ability, { skill: check.skill ?? undefined, savingThrow: check.savingThrow }) - d20Penalty(c);
        const { rolls, chosen } = rollD20(mode);
        const total = chosen + bonus;
        const success = check.dc === null ? null : total >= check.dc;
        const at = new Date().toISOString();

        let conditionApplied: string | null = null;
        if (success === false && check.failureCondition && token.characterId) {
          await fastify.db.insert(characterConditions).values({
            id: randomUUID(),
            characterId: token.characterId,
            name: check.failureCondition,
            source: check.label,
            durationType: check.failureConditionRounds ? "rounds" : "indefinite",
            remainingRounds: check.failureConditionRounds,
            appliedAt: at,
          });
          conditionApplied = check.failureCondition;
          void broadcastCharacterUpdate(fastify, token.characterId).catch((err) => fastify.log.error(err, "character update broadcast failed"));
        }

        // A group check's outcome text waits for the party result.
        const isGroup = !!mapCheck?.groupCheck;
        const outcomeText = success === null || isGroup ? null : (success ? check.successText : check.failureText) || null;
        await fastify.db.insert(sceneCheckAttempts).values({
          id: randomUUID(),
          campaignId,
          sceneId,
          checkId: check.id,
          label: check.label,
          tokenId: token.id,
          tokenName: token.name,
          userId,
          total,
          dc: check.dc,
          success,
          outcomeText,
          conditionApplied,
          helpedBy,
          partyResult: false,
          at,
        });
        if (mapCheck && !isGroup && success) {
          await fastify.db.update(sceneChecks).set({ resolvedAt: at, resolvedSuccess: true }).where(eq(sceneChecks.id, mapCheck.id));
        }

        const base = {
          type: "scene-check:result" as const,
          checkId: check.id,
          label: check.label,
          tokenId: token.id,
          characterName: token.name,
          ability: check.ability,
          skill: check.skill,
          savingThrow: check.savingThrow,
          mode,
          bonus,
          rolls,
          total,
          isNatural20: chosen === 20,
          isNatural1: chosen === 1,
          success,
          conditionApplied,
          rolledByUserId: userId,
          helpedBy,
          at,
        };
        const room = rooms.get(sceneId);
        for (const conn of room ?? []) {
          if (conn.socket.readyState !== conn.socket.OPEN) continue;
          const privileged = conn.role === "gm" || conn.userId === userId;
          const event: ServerGameEvent = privileged ? { ...base, dc: check.dc, outcomeText } : { ...base, dc: null, outcomeText: null };
          conn.socket.send(JSON.stringify(event));
        }
        if (mapCheck) {
          await broadcastCheck(fastify, mapCheck.id);
          if (isGroup) await settleGroupCheck(fastify, mapCheck.id, campaignId, false);
        }
        return;
      }

      // The Help action on a map check (2024: Advantage on the next check
      // made by someone else for the task). Same range rule as rolling.
      if (message.type === "scene-check:help") {
        const [checkRow] = await fastify.db.select().from(sceneChecks).where(eq(sceneChecks.id, message.checkId)).limit(1);
        if (!checkRow || checkRow.sceneId !== sceneId || (checkRow.hidden && role !== "gm")) return send(socket, { type: "error", message: "That check isn't here" });
        if (checkRow.groupCheck) return send(socket, { type: "error", message: "Everyone rolls a group check - there's no helping" });
        if (checkRow.resolvedAt) return send(socket, { type: "error", message: `${checkRow.label} is already done` });
        const allowed = await canMoveToken(fastify, message.tokenId, userId, role === "gm");
        if (!allowed) return send(socket, { type: "error", message: "You don't control that token" });
        const [token] = await fastify.db.select().from(tokens).where(eq(tokens.id, message.tokenId)).limit(1);
        if (!token || token.sceneId !== sceneId) return send(socket, { type: "error", message: "Token not found in this scene" });
        if (role !== "gm" && checkRow.rangeFeet !== null) {
          const [sceneRow] = await fastify.db.select({ feetPerCell: scenes.feetPerCell }).from(scenes).where(eq(scenes.id, sceneId)).limit(1);
          if (sceneRow && distanceToCheckFeet(token, checkRow, sceneRow.feetPerCell) > checkRow.rangeFeet) {
            return send(socket, { type: "error", message: `Move within ${checkRow.rangeFeet} ft of ${checkRow.label} to help` });
          }
        }
        pendingHelp.set(checkRow.id, { helperTokenId: token.id, helperName: token.name, expires: Date.now() + HELP_TTL_MS });
        broadcast(sceneId, { type: "scene-check:help", checkId: checkRow.id, helperTokenId: token.id, helperName: token.name });
        return;
      }

      if (message.type === "scene-check:resolve-group") {
        if (role !== "gm") return send(socket, { type: "error", message: "Only a GM can settle a group check" });
        const [checkRow] = await fastify.db.select().from(sceneChecks).where(eq(sceneChecks.id, message.checkId)).limit(1);
        if (!checkRow || checkRow.sceneId !== sceneId) return send(socket, { type: "error", message: "That check isn't here" });
        const settled = await settleGroupCheck(fastify, checkRow.id, campaignId, true);
        if (!settled) return send(socket, { type: "error", message: "Nobody has rolled that group check yet" });
        return;
      }

      // Weapon attack: d20 + attack bonus vs AC, then the damage is rolled
      // (dice doubled on a critical hit) and applied to the target.
      if (message.type === "combat:attack") {
        const allowed = await canMoveToken(fastify, message.attackerTokenId, userId, role === "gm");
        if (!allowed) return send(socket, { type: "error", message: "You don't control that token" });
        if (role !== "gm" && !(await tokenHasCurrentTurn(fastify, sceneId, message.attackerTokenId))) {
          return send(socket, { type: "error", message: "Wait for your turn" });
        }
        const [attackerToken] = await fastify.db.select().from(tokens).where(eq(tokens.id, message.attackerTokenId)).limit(1);
        const [targetToken] = await fastify.db.select().from(tokens).where(eq(tokens.id, message.targetTokenId)).limit(1);
        if (!attackerToken || !targetToken) return send(socket, { type: "error", message: "Attacker or target token not found" });
        if (attackerToken.sceneId !== sceneId || targetToken.sceneId !== sceneId) return send(socket, { type: "error", message: "Attacker and target must be in this scene" });

        const content = new ContentRepo(fastify.db);
        const attacker = await loadCombatant(fastify, attackerToken, content);
        const target = await loadCombatant(fastify, targetToken, content);
        if (attacker.sheet?.lifecycleStatus === "dead" || (attacker.sheet && attacker.sheet.currentHp === 0)) return send(socket, { type: "error", message: "That character can't attack right now" });
        if (target.armorClass === null) return send(socket, { type: "error", message: `${targetToken.name} has no Armor Class` });

        // Work out the attack: a character's weapon, or a monster action.
        let weaponName: string;
        let attackBonus: number;
        let damageParts: { dice: string; type: string | null }[];
        let reachFeet: number | null = 5;
        let range: { normal: number; long: number } | null = null;
        if (attacker.sheet) {
          const wanted = message.weaponItemId ?? UNARMED_STRIKE_WEAPON_ID;
          const attack = attacker.sheet.computed.attacks.find((a) => a.inventoryItemId === wanted);
          if (!attack) return send(socket, { type: "error", message: "Equip that weapon first" });
          weaponName = attack.name;
          attackBonus = attack.attackBonus;
          damageParts = [{ dice: attack.damage, type: attack.damageType }];
          const weaponRange = parseRange(attack.range);
          const isRanged = attack.properties.includes("ammunition") || (weaponRange !== null && !attack.properties.includes("thrown"));
          reachFeet = isRanged ? null : attack.properties.includes("reach") ? 10 : 5;
          range = weaponRange;
        } else if (attacker.monster) {
          const attacks = monsterAttacks(attacker.monster);
          const action = attacks.find((a) => a.name === message.actionName) ?? (message.actionName ? undefined : attacks[0]);
          if (!action) return send(socket, { type: "error", message: `${attackerToken.name} has no attack called ${message.actionName}` });
          const actionText = [...monsterData(attacker.monster).actions, ...(monsterData(attacker.monster).bonusActions ?? [])].find((a) => a.name === action.name)?.text ?? "";
          const reach = parseActionReach(actionText);
          weaponName = action.name;
          attackBonus = action.attackBonus;
          damageParts = action.damage;
          reachFeet = action.kind === "ranged" ? null : reach.reach ?? 5;
          range = reach.range;
        } else {
          return send(socket, { type: "error", message: "That token has no character or stat block to attack with" });
        }

        // Range and line of effect. Long range attacks have Disadvantage.
        const [scene] = await fastify.db.select({ walls: scenes.walls, feetPerCell: scenes.feetPerCell }).from(scenes).where(eq(scenes.id, sceneId)).limit(1);
        if (!scene) return send(socket, { type: "error", message: "Scene not found" });
        const distance = tokenDistanceFeet(attackerToken, targetToken, scene.feetPerCell);
        let mode = message.mode;
        if (reachFeet !== null && distance <= reachFeet) {
          // melee (or thrown weapon used in melee)
        } else if (range && distance <= range.long) {
          if (distance > range.normal) mode = combineModes(mode, "disadvantage");
        } else {
          return send(socket, { type: "error", message: `${targetToken.name} is out of range (${distance} ft.)` });
        }
        if (!hasLineOfEffect(attackerToken, targetToken, scene.walls)) return send(socket, { type: "error", message: `Line of effect to ${targetToken.name} is blocked` });

        const roll = resolveAttackRoll(attackBonus, target.armorClass, mode, d20Penalty(attacker));
        const damageRolls: number[] = [];
        let damageTotal = 0;
        if (roll.hit) {
          for (const part of damageParts) {
            const r = rollFormula(part.dice, roll.critical ? 2 : 1);
            if (!r) continue;
            damageRolls.push(...r.rolls);
            damageTotal += Math.max(0, r.total);
          }
        }
        const at = new Date().toISOString();
        const damageType = damageParts[0]?.type ?? null;
        broadcast(sceneId, {
          type: "combat:attack-result",
          attackerTokenId: attackerToken.id,
          attackerName: attackerToken.name,
          targetTokenId: targetToken.id,
          targetName: targetToken.name,
          weaponName,
          mode,
          d20Rolls: roll.rolls,
          attackBonus: attackBonus - d20Penalty(attacker),
          attackTotal: roll.total,
          targetAc: target.armorClass,
          hit: roll.hit,
          critical: roll.critical,
          damageExpression: damageParts.map((p) => `${p.dice}${p.type ? ` ${p.type}` : ""}`).join(" + ") || null,
          damageRolls,
          damageTotal,
          damageType,
          at,
        });
        if (!roll.hit || damageTotal <= 0) return;
        const change = await changeTokenHp(fastify, target, damageTotal, { damageType, critical: roll.critical });
        if (!change) return;
        broadcast(sceneId, {
          type: "combat:damage-result",
          targetTokenId: targetToken.id,
          targetName: targetToken.name,
          source: { kind: "attack", weaponName },
          healing: false,
          amount: damageTotal,
          damageType,
          ...change,
          at,
        });
        return;
      }

      // GM damage or healing from a dice expression (traps, spells, potions).
      if (message.type === "combat:damage") {
        if (role !== "gm") return send(socket, { type: "error", message: "Only a GM can apply damage" });
        const [targetToken] = await fastify.db.select().from(tokens).where(eq(tokens.id, message.targetTokenId)).limit(1);
        if (!targetToken || targetToken.sceneId !== sceneId) return send(socket, { type: "error", message: "Target token not found" });
        const result = rollFormula(message.expression);
        if (!result) return send(socket, { type: "error", message: `Couldn't parse dice expression '${message.expression}'` });
        const target = await loadCombatant(fastify, targetToken);
        const amount = Math.max(0, result.total);
        const change = await changeTokenHp(fastify, target, amount, { healing: message.healing, damageType: message.damageType ?? null });
        if (!change) return send(socket, { type: "error", message: `${targetToken.name} has no Hit Points to change` });
        broadcast(sceneId, {
          type: "combat:damage-result",
          targetTokenId: targetToken.id,
          targetName: targetToken.name,
          source: { kind: "expression", expression: message.expression, rolls: result.rolls },
          healing: message.healing,
          amount,
          damageType: message.damageType ?? null,
          ...change,
          at: new Date().toISOString(),
        });
      }
    });

    socket.on("close", () => {
      rooms.get(sceneId)?.delete(conn);
      if (rooms.get(sceneId)?.size === 0) rooms.delete(sceneId);
      broadcastPresence(sceneId);
    });
  });
}

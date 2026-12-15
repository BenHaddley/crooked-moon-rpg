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
import { ClientGameMessageSchema, UNARMED_STRIKE_WEAPON_ID, type ServerGameEvent, type CampaignRole } from "@crooked-moon/schema";
import { scenes, tokens, users } from "../db/schema.js";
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

interface Connection {
  socket: WebSocket;
  userId: string;
  displayName: string;
  role: CampaignRole;
  isAlive: boolean;
}

const rooms = new Map<string, Set<Connection>>();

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
    const conn: Connection = { socket, userId, displayName: user?.displayName ?? "Unknown", role, isAlive: true };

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
          at: new Date().toISOString(),
        });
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

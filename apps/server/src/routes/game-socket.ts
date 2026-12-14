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
import { and, eq, gte } from "drizzle-orm";
import { ClientGameMessageSchema, UNARMED_STRIKE_WEAPON_ID, type ServerGameEvent, type CampaignRole } from "@crooked-moon/schema";
import { characters, characterExpertises, characterInventoryItems, scenes, tokens, users } from "../db/schema.js";
import { getSceneCampaignId, canMoveToken, playerCanAccessScene } from "../services/scenes.js";
import { getMembershipRole } from "../services/campaigns.js";
import { loadCharacterSheet } from "../services/characters.js";
import { resolveItemDefinition, resolveItemDefinitions } from "../services/items.js";
import { SESSION_COOKIE, verifySessionToken } from "../auth/session.js";
import { rollDice } from "../rules/dice.js";
import { resolveTest } from "../rules/alpha/tests.js";
import { equippedArmorDefense, applyDamageChain, resolveWeapon, weaponDamage } from "../rules/alpha/damage.js";
import { validateAttackTarget } from "../rules/alpha/tactics.js";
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

async function consumeExpertise(
  fastify: FastifyInstance,
  characterId: string,
  expertiseId: string | undefined,
  category: "general" | "spellcasting" | "weapon",
  matchingName?: string,
) {
  if (!expertiseId) return null;
  const [expertise] = await fastify.db.select().from(characterExpertises).where(and(eq(characterExpertises.id, expertiseId), eq(characterExpertises.characterId, characterId))).limit(1);
  if (!expertise || expertise.category !== category || (matchingName && expertise.name.toLowerCase() !== matchingName.toLowerCase())) return undefined;
  const changed = await fastify.db.update(characterExpertises).set({ currentUses: expertise.currentUses - 1, updatedAt: new Date().toISOString() })
    .where(and(eq(characterExpertises.id, expertise.id), gte(characterExpertises.currentUses, 1))).run();
  return changed.changes === 1 ? expertise.name : undefined;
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
// inventory, Favor, Stamina, wounds, ...) push the live result to whoever's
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

      if (message.type === "test:roll") {
        const allowed = await canMoveToken(fastify, message.tokenId, userId, role === "gm");
        if (!allowed) return send(socket, { type: "error", message: "You don't control that token" });
        const [token] = await fastify.db.select().from(tokens).where(eq(tokens.id, message.tokenId)).limit(1);
        if (!token?.characterId || token.sceneId !== sceneId) return send(socket, { type: "error", message: "That token has no character in this scene" });
        const [character] = await fastify.db.select().from(characters).where(eq(characters.id, token.characterId)).limit(1);
        if (!character) return send(socket, { type: "error", message: "Character not found" });
        if (character.lifecycleStatus !== "active") return send(socket, { type: "error", message: `That character is ${character.lifecycleStatus}` });
        const expertiseName = await consumeExpertise(fastify, character.id, message.expertiseId, "general");
        if (expertiseName === undefined) return send(socket, { type: "error", message: "That General expertise is invalid or has no uses remaining" });
        const result = resolveTest({ characteristic: character[message.characteristic], edges: message.edges, banes: message.banes, expertise: expertiseName !== null });
        broadcast(sceneId, {
          type: "test:result", tokenId: token.id, characterName: character.name, label: message.label,
          characteristic: message.characteristic, expertiseName, rolls: result.rolls, total: result.total,
          tier: result.tier, isCrit: result.isCrit, isDoom: result.isDoom, at: new Date().toISOString(),
        });
        if (expertiseName) void broadcastCharacterUpdate(fastify, character.id);
        return;
      }

      // An attack test with a specific wielded weapon: 2d10 + characteristic
      // (rules/alpha/tests.ts), then - on a tier-2/3 hit - real damage
      // through the Armor Defense -> Stamina chain (rules/alpha/damage.ts),
      // applied automatically. Weapon damage is a fixed formula (tier bonus
      // + characteristic), not a dice roll, so there's no separate "apply
      // damage" step for a weapon hit the way GM-fiat combat:damage needs.
      if (message.type === "combat:attack") {
        const allowed = await canMoveToken(fastify, message.attackerTokenId, userId, role === "gm");
        if (!allowed) return send(socket, { type: "error", message: "You don't control that token" });
        if (role !== "gm" && !(await tokenHasCurrentTurn(fastify, sceneId, message.attackerTokenId))) {
          return send(socket, { type: "error", message: "Wait for your turn" });
        }

        const [attacker] = await fastify.db.select().from(tokens).where(eq(tokens.id, message.attackerTokenId)).limit(1);
        const [target] = await fastify.db.select().from(tokens).where(eq(tokens.id, message.targetTokenId)).limit(1);
        if (!attacker || !target) return send(socket, { type: "error", message: "Attacker or target token not found" });
        if (attacker.sceneId !== sceneId || target.sceneId !== sceneId) {
          return send(socket, { type: "error", message: "Attacker and target must be in this scene" });
        }
        if (!attacker.characterId) return send(socket, { type: "error", message: "That token has no character to attack with" });

        // Unarmed Strike is available to every character regardless of
        // inventory (Rules Book §6.3: not gated behind any item,
        // Background, or trait) - resolved directly against its fixed
        // compendium entry instead of the normal "must be a real
        // character_inventory_items row this character owns" lookup below.
        let weaponEntry;
        if (message.weaponItemId === UNARMED_STRIKE_WEAPON_ID) {
          weaponEntry = await resolveItemDefinition(fastify, "item.unarmed-strike");
          if (!weaponEntry) return send(socket, { type: "error", message: "Unarmed Strike isn't in the compendium" });
        } else {
          const [weaponRow] = await fastify.db.select().from(characterInventoryItems).where(eq(characterInventoryItems.id, message.weaponItemId)).limit(1);
          if (!weaponRow || weaponRow.characterId !== attacker.characterId) {
            return send(socket, { type: "error", message: "That weapon isn't in the attacker's inventory" });
          }
          weaponEntry = await resolveItemDefinition(fastify, weaponRow.itemId);
          if (!weaponEntry) return send(socket, { type: "error", message: "That item isn't a weapon" });
        }
        const weapon = resolveWeapon(weaponEntry);
        if (!weapon) return send(socket, { type: "error", message: "That item isn't a weapon" });

        const [activeScene] = await fastify.db.select({ walls: scenes.walls }).from(scenes).where(eq(scenes.id, sceneId)).limit(1);
        if (!activeScene) return send(socket, { type: "error", message: "Scene not found" });
        const targetValidation = validateAttackTarget({
          attacker,
          target,
          meleeRange: weapon.meleeRange,
          rangedRange: weapon.rangedRange,
          walls: activeScene.walls,
        });
        if (targetValidation === "out_of_range") return send(socket, { type: "error", message: `${target.name} is out of range` });
        if (targetValidation === "line_of_effect_blocked") return send(socket, { type: "error", message: `Line of effect to ${target.name} is blocked` });

        let characteristic: "agility" | "strength";
        if (weapon.attackCharacteristics.length === 1) {
          characteristic = weapon.attackCharacteristics[0] as "agility" | "strength";
        } else if (message.characteristic && weapon.attackCharacteristics.includes(message.characteristic)) {
          characteristic = message.characteristic;
        } else {
          return send(socket, { type: "error", message: `Choose ${weapon.attackCharacteristics.join(" or ")} for the ${weapon.weaponName}` });
        }

        const [attackerCharacter] = await fastify.db.select().from(characters).where(eq(characters.id, attacker.characterId)).limit(1);
        if (attackerCharacter?.lifecycleStatus !== "active") return send(socket, { type: "error", message: `That character is ${attackerCharacter?.lifecycleStatus ?? "unavailable"}` });
        const characteristicValue = attackerCharacter ? attackerCharacter[characteristic] : 0;
        const expertiseName = attackerCharacter
          ? await consumeExpertise(fastify, attackerCharacter.id, message.expertiseId, "weapon", String(weaponEntry.data.weaponType ?? ""))
          : null;
        if (expertiseName === undefined) return send(socket, { type: "error", message: `Choose an available ${weaponEntry.data.weaponType} expertise for this weapon` });
        const result = resolveTest({ characteristic: characteristicValue, edges: message.edges, banes: message.banes, expertise: expertiseName !== null });
        const at = new Date().toISOString();

        broadcast(sceneId, {
          type: "combat:attack-result",
          attackerTokenId: attacker.id,
          attackerName: attacker.name,
          targetTokenId: target.id,
          targetName: target.name,
          weaponName: weapon.weaponName,
          characteristic,
          expertiseName,
          rolls: result.rolls,
          total: result.total,
          tier: result.tier,
          isCrit: result.isCrit,
          isDoom: result.isDoom,
          at,
        });
        if (expertiseName && attackerCharacter) void broadcastCharacterUpdate(fastify, attackerCharacter.id);

        if (result.tier === 1 || !target.characterId) return;
        const rawDamage = weaponDamage(weaponEntry, result.tier, characteristicValue);
        if (rawDamage === null) return;

        const [targetCharacter] = await fastify.db.select().from(characters).where(eq(characters.id, target.characterId)).limit(1);
        if (!targetCharacter) return;

        const targetInventoryRows = await fastify.db.select().from(characterInventoryItems).where(eq(characterInventoryItems.characterId, target.characterId));
        const targetInventory = await resolveItemDefinitions(fastify, targetInventoryRows);
        const totalAd = equippedArmorDefense(targetInventory);
        const piercing = weapon.qualities.includes("Piercing");
        const chain = applyDamageChain(totalAd, targetCharacter.currentStamina, rawDamage, piercing);

        await fastify.db.update(characters).set({ currentStamina: chain.newStamina, updatedAt: at }).where(eq(characters.id, targetCharacter.id));

        broadcast(sceneId, {
          type: "combat:damage-result",
          targetTokenId: target.id,
          targetName: target.name,
          source: { kind: "weapon", weaponName: weapon.weaponName },
          rawDamage,
          armorAbsorbed: chain.armorAbsorbed,
          staminaLost: chain.staminaLost,
          previousStamina: chain.previousStamina,
          newStamina: chain.newStamina,
          maxStamina: targetCharacter.maxStamina,
          at,
        });
        void broadcastCharacterUpdate(fastify, targetCharacter.id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
        return;
      }

      // GM-only fiat damage (a trap, an area effect, GM adjudication) - now
      // also routed through the real Armor Defense -> Stamina chain, not a
      // flat Stamina subtraction. piercing skips the AD absorption step
      // (see rules/alpha/damage.ts).
      if (message.type === "combat:damage") {
        if (role !== "gm") return send(socket, { type: "error", message: "Only a GM can apply damage" });

        const [target] = await fastify.db.select().from(tokens).where(eq(tokens.id, message.targetTokenId)).limit(1);
        if (!target) return send(socket, { type: "error", message: "Target token not found" });
        if (!target.characterId) return send(socket, { type: "error", message: "That token isn't linked to a character with Stamina" });

        const [character] = await fastify.db.select().from(characters).where(eq(characters.id, target.characterId)).limit(1);
        if (!character) return send(socket, { type: "error", message: "Linked character not found" });

        const result = rollDice(message.expression);
        if (!result) return send(socket, { type: "error", message: `Couldn't parse dice expression '${message.expression}'` });

        const targetInventoryRows = await fastify.db.select().from(characterInventoryItems).where(eq(characterInventoryItems.characterId, target.characterId));
        const targetInventory = await resolveItemDefinitions(fastify, targetInventoryRows);
        const totalAd = equippedArmorDefense(targetInventory);
        const chain = applyDamageChain(totalAd, character.currentStamina, result.total, message.piercing);
        const at = new Date().toISOString();

        await fastify.db.update(characters).set({ currentStamina: chain.newStamina, updatedAt: at }).where(eq(characters.id, character.id));

        broadcast(sceneId, {
          type: "combat:damage-result",
          targetTokenId: target.id,
          targetName: target.name,
          source: { kind: "expression", expression: message.expression, rolls: result.rolls },
          rawDamage: result.total,
          armorAbsorbed: chain.armorAbsorbed,
          staminaLost: chain.staminaLost,
          previousStamina: chain.previousStamina,
          newStamina: chain.newStamina,
          maxStamina: character.maxStamina,
          at,
        });
        void broadcastCharacterUpdate(fastify, character.id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
      }
    });

    socket.on("close", () => {
      rooms.get(sceneId)?.delete(conn);
      if (rooms.get(sceneId)?.size === 0) rooms.delete(sceneId);
      broadcastPresence(sceneId);
    });
  });
}

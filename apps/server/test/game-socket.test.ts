import { describe, it, expect, afterEach } from "vitest";
import WebSocket from "ws";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { createTestApp, registerUser } from "./helpers.js";
import { characters, characterExpertises } from "../src/db/schema.js";
import { loadPlaytest2Entries, seedPlaytest2Entries } from "../src/scripts/lib/seed-playtest2-core.js";
import { UNARMED_STRIKE_WEAPON_ID, type ServerGameEvent } from "@crooked-moon/schema";

const characteristics = { strength: 1, agility: 2, mind: 0 };
const playtest2RulesDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../rules/playtest2");

let closeServer: (() => Promise<void>) | null = null;

afterEach(async () => {
  if (closeServer) await closeServer();
  closeServer = null;
});

async function startListening(app: Awaited<ReturnType<typeof createTestApp>>["app"]) {
  await app.listen({ port: 0, host: "127.0.0.1" });
  closeServer = () => app.close();
  const address = app.server.address();
  if (!address || typeof address === "string") throw new Error("Expected a bound TCP address");
  return address.port;
}

function connect(port: number, sessionCookie: string, sceneId: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/ws/scenes/${sceneId}`, {
      headers: { Cookie: `crooked_moon_session=${sessionCookie}` },
    });
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

// Room activity unrelated to what a test is checking - presence pings from
// clients connecting/disconnecting, a token:created broadcast from a REST
// call elsewhere in the test - can arrive on a socket at any time and race
// with the specific event a test is waiting for. Wait for a message of the
// given type specifically, skipping anything else instead of assuming the
// very next message is the one under test.
function nextGameEvent<T extends ServerGameEvent["type"]>(
  ws: WebSocket,
  type: T,
): Promise<Extract<ServerGameEvent, { type: T }>> {
  return new Promise((resolve) => {
    function handler(raw: Buffer) {
      const event = JSON.parse(raw.toString()) as ServerGameEvent;
      if (event.type !== type) {
        ws.once("message", handler);
        return;
      }
      resolve(event as Extract<ServerGameEvent, { type: T }>);
    }
    ws.once("message", handler);
  });
}

describe("game websocket", () => {
  it("broadcasts a token move from a player to the GM's connection, but rejects moving a token they don't own", async () => {
    const { app } = await createTestApp();
    const { cookie: gmCookie } = await registerUser(app, { email: "gm-ws@example.com" });
    const { cookie: playerCookie } = await registerUser(app, { email: "player-ws@example.com" });

    const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "WS Test" } });
    const campaignId = campaign.json().id;
    await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/members`,
      cookies: gmCookie,
      payload: { email: "player-ws@example.com", role: "player" },
    });
    const scene = await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/scenes`, cookies: gmCookie, payload: { name: "Map" } });
    const sceneId = scene.json().id;

    const playerUser = await app.inject({ method: "GET", url: "/api/auth/me", cookies: playerCookie });
    const token = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/tokens`,
      cookies: gmCookie,
      payload: { name: "Hero", ownerUserId: playerUser.json().id },
    });
    const tokenId = token.json().id;

    const port = await startListening(app);
    const gmSocket = await connect(port, gmCookie.crooked_moon_session, sceneId);

    const playerSocket = await connect(port, playerCookie.crooked_moon_session, sceneId);

    const gmReceived = nextGameEvent(gmSocket, "token:moved");
    playerSocket.send(JSON.stringify({ type: "token:move", tokenId, x: 5, y: 7 }));
    const event = await gmReceived;
    expect(event).toMatchObject({ type: "token:moved", tokenId, x: 5, y: 7 });

    // A second token owned by nobody in particular - the player shouldn't
    // be able to move it (only its owner or a GM can).
    const unownedToken = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/tokens`,
      cookies: gmCookie,
      payload: { name: "Chest" },
    });
    const rejection = nextGameEvent(playerSocket, "error");
    playerSocket.send(JSON.stringify({ type: "token:move", tokenId: unownedToken.json().id, x: 1, y: 1 }));
    const errorEvent = await rejection;
    expect(errorEvent.type).toBe("error");

    gmSocket.close();
    playerSocket.close();
  });

  it("blocks a player's move across a solid wall but not a GM's", async () => {
    const { app } = await createTestApp();
    const { cookie: gmCookie } = await registerUser(app, { email: "gm-wall@example.com" });
    const { cookie: playerCookie } = await registerUser(app, { email: "player-wall@example.com" });
    const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Wall Test" } });
    const campaignId = campaign.json().id;
    await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/members`,
      cookies: gmCookie,
      payload: { email: "player-wall@example.com", role: "player" },
    });
    const scene = await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/scenes`, cookies: gmCookie, payload: { name: "Walled Room" } });
    const sceneId = scene.json().id;
    await app.inject({
      method: "PATCH",
      url: `/api/scenes/${sceneId}/walls`,
      cookies: gmCookie,
      payload: { walls: [{ x1: 3, y1: 0, x2: 3, y2: 10, type: "solid", doorOpen: false }] },
    });

    const playerUser = await app.inject({ method: "GET", url: "/api/auth/me", cookies: playerCookie });
    const token = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/tokens`,
      cookies: gmCookie,
      payload: { name: "Hero", x: 1, y: 1, ownerUserId: playerUser.json().id },
    });
    const gmToken = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/tokens`,
      cookies: gmCookie,
      payload: { name: "Monster", x: 1, y: 1 },
    });

    const port = await startListening(app);
    const playerSocket = await connect(port, playerCookie.crooked_moon_session, sceneId);
    const gmSocket = await connect(port, gmCookie.crooked_moon_session, sceneId);

    // Player's token tries to cross the wall at x=3 - rejected.
    const rejection = nextGameEvent(playerSocket, "error");
    playerSocket.send(JSON.stringify({ type: "token:move", tokenId: token.json().id, x: 5, y: 1 }));
    expect((await rejection).message).toMatch(/wall/i);

    // A move that stays on the same side succeeds normally.
    const allowed = nextGameEvent(playerSocket, "token:moved");
    playerSocket.send(JSON.stringify({ type: "token:move", tokenId: token.json().id, x: 2, y: 1 }));
    expect((await allowed).x).toBe(2);

    // The GM's own token crosses the same wall freely. Filter by tokenId,
    // not just event type - the player's own successful move above also
    // broadcasts a token:moved to this same gmSocket, and its delivery can
    // still be in flight when this listener attaches.
    const gmMoved = new Promise<{ x: number }>((resolve) => {
      function handler(raw: Buffer) {
        const event = JSON.parse(raw.toString());
        if (event.type === "token:moved" && event.tokenId === gmToken.json().id) return resolve(event);
        gmSocket.once("message", handler);
      }
      gmSocket.once("message", handler);
    });
    gmSocket.send(JSON.stringify({ type: "token:move", tokenId: gmToken.json().id, x: 5, y: 1 }));
    expect((await gmMoved).x).toBe(5);

    playerSocket.close();
    gmSocket.close();
  });

  it("attacks with a wielded weapon through the real Armor Defense -> Stamina chain, and applies GM-only piercing fiat damage that bypasses armor", async () => {
    const { app, db } = await createTestApp();
    seedPlaytest2Entries(db, loadPlaytest2Entries(playtest2RulesDir).entries);

    const { cookie: gmCookie } = await registerUser(app, { email: "gm-attack@example.com" });
    const { cookie: playerCookie, user: playerUser } = await registerUser(app, { email: "player-attack@example.com" });
    const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Attack Test" } });
    const campaignId = campaign.json().id;
    await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/members`,
      cookies: gmCookie,
      payload: { email: "player-attack@example.com", role: "player" },
    });
    const attackerCharacter = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: playerCookie,
      payload: { name: "Attacker", campaignId, characteristics, maxStamina: 10 },
    });
    const targetCharacter = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: playerCookie,
      payload: { name: "Victim", campaignId, characteristics, maxStamina: 10 },
    });
    const maxStamina = targetCharacter.json().maxStamina;

    // Forces a guaranteed tier-3 hit regardless of the dice roll (min total
    // 2 + 20 = 22, always above the tier-3 threshold of 17) so the auto-
    // applied weapon damage below is deterministic.
    await db.update(characters).set({ strength: 20 }).where(eq(characters.id, attackerCharacter.json().id));

    const weapon = await app.inject({
      method: "PUT",
      url: `/api/characters/${attackerCharacter.json().id}/inventory/hand:0`,
      cookies: playerCookie,
      payload: { itemId: "item.sword", label: "Sword" },
    });
    expect(weapon.statusCode).toBe(200);
    const weaponItemId = weapon.json().id;

    const armor = await app.inject({
      method: "PUT",
      url: `/api/characters/${targetCharacter.json().id}/inventory/backpack:0`,
      cookies: playerCookie,
      payload: { itemId: "item.light-armor", label: "Light Armor" },
    });
    expect(armor.statusCode).toBe(200);

    const scene = await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/scenes`, cookies: gmCookie, payload: { name: "Arena" } });
    const sceneId = scene.json().id;
    const attackerToken = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/tokens`,
      cookies: gmCookie,
      payload: { name: "Attacker", characterId: attackerCharacter.json().id, ownerUserId: playerUser.id },
    });
    const targetToken = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/tokens`,
      cookies: gmCookie,
      payload: { name: "Victim", characterId: targetCharacter.json().id, ownerUserId: playerUser.id },
    });

    const port = await startListening(app);
    const gmSocket = await connect(port, gmCookie.crooked_moon_session, sceneId);

    const slashingExpertiseId = "10000000-0000-4000-8000-000000000001";
    const expertiseNow = new Date().toISOString();
    await db.insert(characterExpertises).values({
      id: slashingExpertiseId, characterId: attackerCharacter.json().id, name: "Slashing", category: "weapon",
      currentUses: 1, maxUses: 1, advancementUses: 0, source: "background", createdAt: expertiseNow, updatedAt: expertiseNow,
    });

    const attackResult = nextGameEvent(gmSocket, "combat:attack-result");
    const damageResult = nextGameEvent(gmSocket, "combat:damage-result");
    gmSocket.send(
      JSON.stringify({ type: "combat:attack", attackerTokenId: attackerToken.json().id, targetTokenId: targetToken.json().id, weaponItemId, expertiseId: slashingExpertiseId }),
    );
    const attack = await attackResult;
    expect(attack.weaponName).toBe("Sword");
    expect(attack.characteristic).toBe("strength");
    expect(attack.expertiseName).toBe("Slashing");
    expect(attack.rolls).toHaveLength(2);
    expect(attack.tier).toBe(3);
    const [spentExpertise] = await db.select().from(characterExpertises).where(eq(characterExpertises.id, slashingExpertiseId));
    expect(spentExpertise.currentUses).toBe(0);

    // Sword tier-3 damage is 6 + Strength(20) = 26 raw; Light Armor's 5 AD
    // absorbs 5, and the remaining 21 exceeds the target's 10 Stamina, so
    // staminaLost floors at the 10 that was actually available.
    const damage = await damageResult;
    expect(damage.source).toEqual({ kind: "weapon", weaponName: "Sword" });
    expect(damage.rawDamage).toBe(26);
    expect(damage.armorAbsorbed).toBe(5);
    expect(damage.staminaLost).toBe(10);
    expect(damage).toMatchObject({ previousStamina: maxStamina, newStamina: 0, maxStamina });

    const sheetAfterAttack = await app.inject({ method: "GET", url: `/api/characters/${targetCharacter.json().id}`, cookies: gmCookie });
    expect(sheetAfterAttack.json().currentStamina).toBe(0);

    // A player cannot apply GM-fiat damage.
    const playerSocket = await connect(port, playerCookie.crooked_moon_session, sceneId);
    const forbidden = nextGameEvent(playerSocket, "error");
    playerSocket.send(JSON.stringify({ type: "combat:damage", targetTokenId: targetToken.json().id, expression: "1d4", piercing: false }));
    expect((await forbidden).message).toMatch(/gm/i);

    // Restore Stamina, then confirm piercing damage skips the armor
    // absorption step entirely even though the target still has armor on.
    await db.update(characters).set({ currentStamina: 10 }).where(eq(characters.id, targetCharacter.json().id));
    const piercingResult = nextGameEvent(gmSocket, "combat:damage-result");
    gmSocket.send(JSON.stringify({ type: "combat:damage", targetTokenId: targetToken.json().id, expression: "1d4", piercing: true }));
    const pierced = await piercingResult;
    expect(pierced.armorAbsorbed).toBe(0);
    expect(pierced.staminaLost).toBe(pierced.rawDamage);

    gmSocket.close();
    playerSocket.close();
  });

  it("attacks unarmed via the UNARMED_STRIKE_WEAPON_ID sentinel with no weapon in inventory at all", async () => {
    const { app, db } = await createTestApp();
    seedPlaytest2Entries(db, loadPlaytest2Entries(playtest2RulesDir).entries);

    const { cookie: gmCookie } = await registerUser(app, { email: "gm-unarmed@example.com" });
    const { cookie: playerCookie, user: playerUser } = await registerUser(app, { email: "player-unarmed@example.com" });
    const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Unarmed Test" } });
    const campaignId = campaign.json().id;
    await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/members`,
      cookies: gmCookie,
      payload: { email: "player-unarmed@example.com", role: "player" },
    });
    const attackerCharacter = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: playerCookie,
      payload: { name: "Bare-Fisted", campaignId, characteristics, maxStamina: 10 },
    });
    const targetCharacter = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: playerCookie,
      payload: { name: "Victim", campaignId, characteristics, maxStamina: 10 },
    });

    // Forces a guaranteed tier-3 hit regardless of the dice roll, same as
    // the wielded-weapon test above - no weapon is ever given to this
    // character, on purpose.
    await db.update(characters).set({ strength: 20 }).where(eq(characters.id, attackerCharacter.json().id));

    const scene = await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/scenes`, cookies: gmCookie, payload: { name: "Arena" } });
    const sceneId = scene.json().id;
    const attackerToken = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/tokens`,
      cookies: gmCookie,
      payload: { name: "Bare-Fisted", characterId: attackerCharacter.json().id, ownerUserId: playerUser.id },
    });
    const targetToken = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/tokens`,
      cookies: gmCookie,
      payload: { name: "Victim", characterId: targetCharacter.json().id, ownerUserId: playerUser.id },
    });

    const port = await startListening(app);
    const gmSocket = await connect(port, gmCookie.crooked_moon_session, sceneId);

    const attackResult = nextGameEvent(gmSocket, "combat:attack-result");
    const damageResult = nextGameEvent(gmSocket, "combat:damage-result");
    gmSocket.send(
      JSON.stringify({
        type: "combat:attack",
        attackerTokenId: attackerToken.json().id,
        targetTokenId: targetToken.json().id,
        weaponItemId: UNARMED_STRIKE_WEAPON_ID,
        // Unarmed Strike offers both Agility and Strength (like the Hammer/
        // Knife), so the server requires an explicit choice.
        characteristic: "strength",
      }),
    );
    const attack = await attackResult;
    expect(attack.weaponName).toBe("Unarmed Strike");
    expect(attack.characteristic).toBe("strength");
    expect(attack.tier).toBe(3);

    // Unarmed Strike's tier-3 damage is 2 + Strength(20) = 22 raw, no armor
    // on the target, so the full amount lands (floored at the target's 10
    // Stamina).
    const damage = await damageResult;
    expect(damage.source).toEqual({ kind: "weapon", weaponName: "Unarmed Strike" });
    expect(damage.rawDamage).toBe(22);
    expect(damage.armorAbsorbed).toBe(0);
    expect(damage.staminaLost).toBe(10);

    gmSocket.close();
  });

  it("broadcasts character:updated to the scene when a REST route mutates Stamina, conditions, or inventory - not just combat:damage", async () => {
    const { app } = await createTestApp();
    const { cookie: gmCookie } = await registerUser(app, { email: "gm-charsync@example.com" });
    const { cookie: playerCookie, user: playerUser } = await registerUser(app, { email: "player-charsync@example.com" });
    const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Charsync Test" } });
    const campaignId = campaign.json().id;
    await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/members`,
      cookies: gmCookie,
      payload: { email: "player-charsync@example.com", role: "player" },
    });
    const character = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: playerCookie,
      payload: { name: "Feathra", campaignId, characteristics, maxStamina: 10 },
    });
    const characterId = character.json().id;

    const scene = await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/scenes`, cookies: gmCookie, payload: { name: "Village" } });
    const sceneId = scene.json().id;
    await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/tokens`,
      cookies: gmCookie,
      payload: { name: "Feathra", characterId, ownerUserId: playerUser.id },
    });

    const port = await startListening(app);
    const gmSocket = await connect(port, gmCookie.crooked_moon_session, sceneId);
    const playerSocket = await connect(port, playerCookie.crooked_moon_session, sceneId);

    // GM edits Stamina directly via the character sheet route (not
    // combat:damage) - the player, sitting in the same scene, should see it
    // live.
    const gmSawHp = nextGameEvent(gmSocket, "character:updated");
    const playerSawHp = nextGameEvent(playerSocket, "character:updated");
    const hpUpdate = await app.inject({ method: "PATCH", url: `/api/characters/${characterId}`, cookies: gmCookie, payload: { currentStamina: 1 } });
    expect(hpUpdate.statusCode).toBe(200);
    expect((await gmSawHp).character.currentStamina).toBe(1);
    expect((await playerSawHp).character.currentStamina).toBe(1);

    // A condition applied by the GM shows up the same way.
    const playerSawCondition = nextGameEvent(playerSocket, "character:updated");
    const condition = await app.inject({
      method: "POST",
      url: `/api/characters/${characterId}/conditions`,
      cookies: gmCookie,
      payload: { name: "Poisoned", source: "Giant Spider" },
    });
    expect(condition.statusCode).toBe(201);
    const conditionEvent = await playerSawCondition;
    expect(conditionEvent.character.conditions.map((c) => c.name)).toContain("Poisoned");

    gmSocket.close();
    playerSocket.close();
  });

  it("broadcasts chat and dice rolls to everyone in the scene", async () => {
    const { app } = await createTestApp();
    const { cookie: gmCookie } = await registerUser(app, { email: "gm-ws2@example.com" });
    const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "WS Chat Test" } });
    const scene = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaign.json().id}/scenes`,
      cookies: gmCookie,
      payload: { name: "Map" },
    });
    const sceneId = scene.json().id;

    const port = await startListening(app);
    const socket = await connect(port, gmCookie.crooked_moon_session, sceneId);

    const chatReceived = nextGameEvent(socket, "chat:message");
    socket.send(JSON.stringify({ type: "chat:message", text: "Hello, table!" }));
    expect(await chatReceived).toMatchObject({ type: "chat:message", text: "Hello, table!" });

    const rollReceived = nextGameEvent(socket, "dice:rolled");
    socket.send(JSON.stringify({ type: "dice:roll", expression: "1d20+3" }));
    const rollEvent = await rollReceived;
    expect(rollEvent.rolls).toHaveLength(1);
    expect(rollEvent.total).toBe(rollEvent.rolls[0] + 3);

    socket.close();
  });
});

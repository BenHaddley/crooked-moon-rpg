import { describe, it, expect, afterEach } from "vitest";
import WebSocket from "ws";
import { createTestApp, registerUser, validCharacterPayload } from "./helpers.js";
import type { ServerGameEvent } from "@crooked-moon/schema";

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

// Buffers every event from a socket so a test can await events in order
// without missing ones that arrive in the same burst.
function eventQueue(ws: WebSocket) {
  const buffered: ServerGameEvent[] = [];
  const waiters: { type: string; resolve: (e: ServerGameEvent) => void }[] = [];
  ws.on("message", (raw: Buffer) => {
    const event = JSON.parse(raw.toString()) as ServerGameEvent;
    const i = waiters.findIndex((w) => w.type === event.type);
    if (i >= 0) waiters.splice(i, 1)[0]!.resolve(event);
    else buffered.push(event);
  });
  return {
    next<T extends ServerGameEvent["type"]>(type: T): Promise<Extract<ServerGameEvent, { type: T }>> {
      const i = buffered.findIndex((e) => e.type === type);
      if (i >= 0) return Promise.resolve(buffered.splice(i, 1)[0] as Extract<ServerGameEvent, { type: T }>);
      return new Promise((resolve) => waiters.push({ type, resolve: resolve as (e: ServerGameEvent) => void }));
    },
  };
}

// Skip scene-check:upserted events until one whose check matches.
async function nextUpsert(queue: ReturnType<typeof eventQueue>, match: (check: Extract<ServerGameEvent, { type: "scene-check:upserted" }>["check"]) => boolean) {
  for (;;) {
    const event = await queue.next("scene-check:upserted");
    if (match(event.check)) return event;
  }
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

  // A GM, a player with a dwarf Fighter (chain mail, greatsword) and a
  // Goblin Warrior token next to the fighter.
  async function setupBattle(prefix: string) {
    const { app, db } = await createTestApp();
    const { cookie: gmCookie } = await registerUser(app, { email: `gm-${prefix}@example.com` });
    const { cookie: playerCookie, user: playerUser } = await registerUser(app, { email: `player-${prefix}@example.com` });
    const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Battle" } });
    const campaignId = campaign.json().id;
    await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/members`, cookies: gmCookie, payload: { email: `player-${prefix}@example.com`, role: "player" } });
    const character = await app.inject({ method: "POST", url: "/api/characters", cookies: playerCookie, payload: validCharacterPayload({ campaignId }) });
    expect(character.statusCode).toBe(201);
    const scene = await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/scenes`, cookies: gmCookie, payload: { name: "Field" } });
    const sceneId = scene.json().id;
    const heroToken = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/tokens`, cookies: gmCookie, payload: { name: "Brannoc", characterId: character.json().id, ownerUserId: playerUser.id, x: 2, y: 2 } });
    const goblinToken = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/tokens`, cookies: gmCookie, payload: { name: "Goblin", monsterId: "goblin-warrior", x: 3, y: 2 } });
    expect(goblinToken.json()).toMatchObject({ monsterId: "monster.goblin-warrior", maxHp: 10, currentHp: 10, armorClass: 15 });
    const port = await startListening(app);
    return { app, db, gmCookie, playerCookie, sceneId, port, character: character.json(), heroTokenId: heroToken.json().id as string, goblinTokenId: goblinToken.json().id as string };
  }

  it("resolves a character's weapon attack against a monster's AC and applies the damage to its token", async () => {
    const { playerCookie, sceneId, port, character, heroTokenId, goblinTokenId } = await setupBattle("attack");
    const greatsword = character.computed.attacks.find((a: { name: string }) => a.name === "Greatsword");
    expect(greatsword).toMatchObject({ attackBonus: 5, damage: "2d6 + 3", proficient: true }); // Str 17, PB 2
    const socket = await connect(port, playerCookie.crooked_moon_session, sceneId);
    const events = eventQueue(socket);

    let hp = 10;
    for (let i = 0; i < 40 && hp > 0; i += 1) {
      socket.send(JSON.stringify({ type: "combat:attack", attackerTokenId: heroTokenId, targetTokenId: goblinTokenId, weaponItemId: greatsword.inventoryItemId }));
      const attack = await events.next("combat:attack-result");
      expect(attack.targetAc).toBe(15);
      expect(attack.attackTotal).toBe(attack.d20Rolls[0]! + 5);
      if (!attack.hit) continue;
      expect(attack.damageRolls).toHaveLength(attack.critical ? 4 : 2);
      expect(attack.damageTotal).toBe(attack.damageRolls.reduce((s, r) => s + r, 0) + 3);
      const damage = await events.next("combat:damage-result");
      expect(damage.previousHp).toBe(hp);
      hp = damage.newHp;
      expect(hp).toBe(Math.max(0, damage.previousHp - attack.damageTotal));
    }
    expect(hp).toBe(0);
    socket.close();
  });

  it("lets a monster attack a character and pushes the character's new HP", async () => {
    const { gmCookie, sceneId, port, character, heroTokenId, goblinTokenId } = await setupBattle("monster");
    expect(character.computed.armorClass).toBe(16); // chain mail
    const socket = await connect(port, gmCookie.crooked_moon_session, sceneId);
    const events = eventQueue(socket);
    let hit = false;
    for (let i = 0; i < 60 && !hit; i += 1) {
      socket.send(JSON.stringify({ type: "combat:attack", attackerTokenId: goblinTokenId, targetTokenId: heroTokenId, actionName: "Scimitar" }));
      const attack = await events.next("combat:attack-result");
      expect(attack.attackBonus).toBe(4);
      hit = attack.hit;
      if (!hit) continue;
      const damage = await events.next("combat:damage-result");
      expect(damage.maxHp).toBe(character.maxHp);
      expect((await events.next("character:updated")).character.currentHp).toBe(damage.newHp);
    }
    expect(hit).toBe(true);
    socket.close();
  });

  it("rolls checks and saves with the sheet's bonuses, and lets the GM deal and heal damage", async () => {
    const { gmCookie, playerCookie, sceneId, port, character, heroTokenId, goblinTokenId } = await setupBattle("checks");
    const socket = await connect(port, playerCookie.crooked_moon_session, sceneId);
    const check = nextGameEvent(socket, "check:result");
    socket.send(JSON.stringify({ type: "check:roll", tokenId: heroTokenId, label: "Athletics", ability: "strength", skill: "athletics" }));
    const athletics = await check;
    expect(athletics.bonus).toBe(character.computed.skillBonuses.athletics);
    expect(athletics.bonus).toBe(5);
    const save = nextGameEvent(socket, "check:result");
    socket.send(JSON.stringify({ type: "check:roll", tokenId: heroTokenId, label: "Con save", ability: "constitution", savingThrow: true, mode: "advantage" }));
    const conSave = await save;
    expect(conSave.rolls).toHaveLength(2);
    expect(conSave.bonus).toBe(4); // Con 15 (+2) + PB 2 (Fighter save)
    socket.close();

    const gm = await connect(port, gmCookie.crooked_moon_session, sceneId);
    const hurt = nextGameEvent(gm, "combat:damage-result");
    gm.send(JSON.stringify({ type: "combat:damage", targetTokenId: goblinTokenId, expression: "4", damageType: "fire" }));
    expect(await hurt).toMatchObject({ previousHp: 10, newHp: 6, healing: false });
    const healed = nextGameEvent(gm, "combat:damage-result");
    gm.send(JSON.stringify({ type: "combat:damage", targetTokenId: goblinTokenId, expression: "10", healing: true }));
    expect(await healed).toMatchObject({ previousHp: 6, newHp: 10, healing: true });
    gm.close();
  });

  it("lets a player roll a map check: DC and outcome only to roller/GM, condition applied on failure", async () => {
    const { app, gmCookie, playerCookie, sceneId, port, character, heroTokenId } = await setupBattle("scenecheck");
    const base = { x: 3, y: 4, ability: "strength", skill: "athletics" };
    const failing = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/checks`, cookies: gmCookie, payload: {
      ...base, label: "Lift the portcullis", prompt: "Rusted iron bars.", dc: 40, successText: "It rises.", failureText: "You wrench your back.",
      failureCondition: "Poisoned", failureConditionRounds: 10,
    } });
    expect(failing.statusCode).toBe(201);
    const easy = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/checks`, cookies: gmCookie, payload: { ...base, label: "Open the door", dc: 1, successText: "It swings open." } });
    const hidden = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/checks`, cookies: gmCookie, payload: { ...base, label: "Secret lever", dc: 10, hidden: true } });

    expect((await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/checks`, cookies: playerCookie, payload: { ...base, label: "x", dc: 5 } })).statusCode).toBe(403);
    const playerList = (await app.inject({ method: "GET", url: `/api/scenes/${sceneId}/checks`, cookies: playerCookie })).json();
    expect(playerList.map((c: { label: string }) => c.label).sort()).toEqual(["Lift the portcullis", "Open the door"]);
    expect(playerList[0].dc).toBeUndefined();
    expect(playerList[0].successText).toBeUndefined();
    expect((await app.inject({ method: "GET", url: `/api/scenes/${sceneId}/checks`, cookies: gmCookie })).json()).toHaveLength(3);

    const playerSocket = await connect(port, playerCookie.crooked_moon_session, sceneId);
    const player = eventQueue(playerSocket);
    const gmSocket = await connect(port, gmCookie.crooked_moon_session, sceneId);
    const gm = eventQueue(gmSocket);
    const playerSocketRaw = await connect(port, playerCookie.crooked_moon_session, sceneId);
    const playerRaw = eventQueue(playerSocketRaw);

    playerSocketRaw.send(JSON.stringify({ type: "scene-check:roll", checkId: failing.json().id, tokenId: heroTokenId }));
    const result = await playerRaw.next("scene-check:result");
    expect(result).toMatchObject({ success: false, dc: 40, outcomeText: "You wrench your back.", conditionApplied: "Poisoned", bonus: 5 });
    expect((await gm.next("scene-check:result")).dc).toBe(40);
    const updated = await playerRaw.next("character:updated");
    expect(updated.character.id).toBe(character.id);
    expect(updated.character.conditions.map((c) => c.name)).toContain("Poisoned");

    playerSocketRaw.send(JSON.stringify({ type: "scene-check:roll", checkId: easy.json().id, tokenId: heroTokenId }));
    expect(await playerRaw.next("scene-check:result")).toMatchObject({ success: true, outcomeText: "It swings open.", conditionApplied: null });

    playerSocketRaw.send(JSON.stringify({ type: "scene-check:roll", checkId: hidden.json().id, tokenId: heroTokenId }));
    expect((await playerRaw.next("error")).message).toMatch(/isn't here/);

    // Hiding a visible check removes it from players' maps.
    await app.inject({ method: "PATCH", url: `/api/scenes/checks/${easy.json().id}`, cookies: gmCookie, payload: { hidden: true } });
    expect(await player.next("scene-check:deleted")).toMatchObject({ checkId: easy.json().id });
    expect((await nextUpsert(gm, (c) => c.id === easy.json().id && c.hidden === true)).check.hidden).toBe(true);
    gmSocket.close();
    playerSocket.close();
    playerSocketRaw.close();
  });

  it("runs map checks at the table: range, one try each, GM reset, Help, group checks, passive notice and the check log", async () => {
    const { app, gmCookie, playerCookie, sceneId, port, heroTokenId } = await setupBattle("checkflow");
    const scene = (await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: gmCookie })).json();
    const me = (await app.inject({ method: "GET", url: "/api/auth/me", cookies: playerCookie })).json();
    const post = (payload: Record<string, unknown>) => app.inject({ method: "POST", url: `/api/scenes/${sceneId}/checks`, cookies: gmCookie, payload: { ability: "strength", skill: "athletics", ...payload } });

    const playerSocket = await connect(port, playerCookie.crooked_moon_session, sceneId);
    const player = eventQueue(playerSocket);
    const gmSocket = await connect(port, gmCookie.crooked_moon_session, sceneId);
    const gm = eventQueue(gmSocket);

    // Range: the hero (2,2) is too far from a 5 ft check at (8,8) until it walks over.
    const far = (await post({ x: 8, y: 8, label: "Far door", dc: 1, successText: "Open.", rangeFeet: 5 })).json();
    expect(far.rangeFeet).toBe(5);
    playerSocket.send(JSON.stringify({ type: "scene-check:roll", checkId: far.id, tokenId: heroTokenId }));
    expect((await player.next("error")).message).toMatch(/Move within 5 ft/);
    playerSocket.send(JSON.stringify({ type: "token:move", tokenId: heroTokenId, x: 7, y: 7 }));
    await player.next("token:moved");
    playerSocket.send(JSON.stringify({ type: "scene-check:roll", checkId: far.id, tokenId: heroTokenId }));
    expect(await player.next("scene-check:result")).toMatchObject({ success: true, outcomeText: "Open." });
    // Success settles it: the marker state reaches everyone, and it can't be rolled again.
    const upserted = await nextUpsert(player, (c) => c.id === far.id && c.attempts.length > 0);
    expect(upserted.check).toMatchObject({ id: far.id, resolvedSuccess: true, attempts: [{ tokenId: heroTokenId, success: true }] });
    expect(upserted.check.dc).toBeUndefined();
    playerSocket.send(JSON.stringify({ type: "scene-check:roll", checkId: far.id, tokenId: heroTokenId }));
    expect((await player.next("error")).message).toMatch(/already done/);

    // One try per character after a failure, until the GM resets the check.
    const wall = (await post({ x: 7, y: 6, label: "Climb the wall", dc: 40, failureText: "You slip." })).json();
    playerSocket.send(JSON.stringify({ type: "scene-check:roll", checkId: wall.id, tokenId: heroTokenId }));
    expect(await player.next("scene-check:result")).toMatchObject({ success: false, outcomeText: "You slip.", helpedBy: null });
    playerSocket.send(JSON.stringify({ type: "scene-check:roll", checkId: wall.id, tokenId: heroTokenId }));
    expect((await player.next("error")).message).toMatch(/already tried/);
    const reset = await app.inject({ method: "POST", url: `/api/scenes/checks/${wall.id}/reset`, cookies: gmCookie });
    expect(reset.json().attempts).toEqual([]);
    expect((await app.inject({ method: "POST", url: `/api/scenes/checks/${wall.id}/reset`, cookies: playerCookie })).statusCode).toBe(403);

    // Help: a second token of the player's helps, so the hero rolls with Advantage.
    const sidekick = (await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/tokens`, cookies: gmCookie, payload: { name: "Sidekick", ownerUserId: me.id, x: 6, y: 6 } })).json();
    playerSocket.send(JSON.stringify({ type: "scene-check:help", checkId: wall.id, tokenId: sidekick.id }));
    expect(await gm.next("scene-check:help")).toMatchObject({ checkId: wall.id, helperName: "Sidekick" });
    playerSocket.send(JSON.stringify({ type: "scene-check:roll", checkId: wall.id, tokenId: heroTokenId }));
    const helped = await player.next("scene-check:result");
    expect(helped).toMatchObject({ mode: "advantage", helpedBy: "Sidekick" });
    expect(helped.rolls).toHaveLength(2);

    // Group check: the party (the one player character here) rolls, then it settles for everyone.
    const group = (await post({ x: 7, y: 8, label: "Sneak past", dc: 1, successText: "Nobody stirs.", groupCheck: true })).json();
    playerSocket.send(JSON.stringify({ type: "scene-check:help", checkId: group.id, tokenId: sidekick.id }));
    expect((await player.next("error")).message).toMatch(/group check/);
    playerSocket.send(JSON.stringify({ type: "scene-check:roll", checkId: group.id, tokenId: heroTokenId }));
    expect(await player.next("scene-check:result")).toMatchObject({ success: true, outcomeText: null });
    expect(await gm.next("scene-check:group-result")).toMatchObject({ checkId: group.id, success: true, successes: 1, attempts: 1, outcomeText: "Nobody stirs." });

    // Passive notice: a hidden check the hero's passive score beats shows up for everyone; a hard one stays hidden.
    const spotted = (await post({ x: 7, y: 9, label: "Loose floorboard", dc: 1, ability: "wisdom", skill: "perception", hidden: true, passiveReveal: true })).json();
    await post({ x: 8, y: 9, label: "Hairline seam", dc: 40, ability: "wisdom", skill: "perception", hidden: true, passiveReveal: true });
    expect(await player.next("scene-check:noticed")).toMatchObject({ checkId: spotted.id, tokenName: "Brannoc" });
    const playerChecks = (await app.inject({ method: "GET", url: `/api/scenes/${sceneId}/checks`, cookies: playerCookie })).json();
    expect(playerChecks.map((c: { label: string }) => c.label)).toContain("Loose floorboard");
    expect(playerChecks.map((c: { label: string }) => c.label)).not.toContain("Hairline seam");

    // The discovery log: the player's own outcome texts and the party result, newest first.
    const log = (await app.inject({ method: "GET", url: `/api/campaigns/${scene.campaignId}/check-log`, cookies: playerCookie })).json();
    expect(log[0]).toMatchObject({ label: "Sneak past", partyResult: true, outcomeText: "Nobody stirs." });
    expect(log.find((e: { label: string }) => e.label === "Far door")).toMatchObject({ tokenName: "Brannoc", success: true, outcomeText: "Open.", dc: 1 });
    expect(log.find((e: { helpedBy: string | null }) => e.helpedBy === "Sidekick")).toBeTruthy();
    // The reset forgot the first wall attempt.
    expect(log.filter((e: { label: string }) => e.label === "Climb the wall")).toHaveLength(1);

    gmSocket.close();
    playerSocket.close();
  });

  it("resolves inline journal checks server-side without leaking the DC or outcomes to players", async () => {
    const { app, gmCookie, playerCookie, sceneId, port, heroTokenId } = await setupBattle("journalcheck");
    const scene = (await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: gmCookie })).json();
    const body = "The study.\n[[Athletics DC 40 | Shift the bookcase | It slides aside. | It topples onto you. | Prone]]\n[[Perception | Look around]]";
    const entry = (await app.inject({ method: "POST", url: `/api/campaigns/${scene.campaignId}/journal`, cookies: gmCookie, payload: { title: "Study", body } })).json();
    const secret = (await app.inject({ method: "POST", url: `/api/campaigns/${scene.campaignId}/journal`, cookies: gmCookie, payload: { title: "Secret", body: "[[Insight DC 5]]", visibility: "gm_only" } })).json();

    const playerEntries = (await app.inject({ method: "GET", url: `/api/campaigns/${scene.campaignId}/journal`, cookies: playerCookie })).json();
    expect(playerEntries).toHaveLength(1);
    expect(playerEntries[0].body).toBe("The study.\n[[Athletics | Shift the bookcase]]\n[[Perception | Look around]]");
    expect((await app.inject({ method: "GET", url: `/api/campaigns/${scene.campaignId}/journal`, cookies: gmCookie })).json().find((e: { id: string }) => e.id === entry.id).body).toBe(body);

    const socket = await connect(port, playerCookie.crooked_moon_session, sceneId);
    const events = eventQueue(socket);
    socket.send(JSON.stringify({ type: "journal-check:roll", entryId: entry.id, checkIndex: 0, tokenId: heroTokenId }));
    expect(await events.next("scene-check:result")).toMatchObject({
      checkId: `journal:${entry.id}:0`, label: "Shift the bookcase", success: false, dc: 40, outcomeText: "It topples onto you.", conditionApplied: "Prone", bonus: 5,
    });
    expect((await events.next("character:updated")).character.conditions.map((c) => c.name)).toContain("Prone");

    socket.send(JSON.stringify({ type: "journal-check:roll", entryId: entry.id, checkIndex: 1, tokenId: heroTokenId }));
    expect(await events.next("scene-check:result")).toMatchObject({ label: "Look around", success: null, dc: null, outcomeText: null });

    socket.send(JSON.stringify({ type: "journal-check:roll", entryId: secret.id, checkIndex: 0, tokenId: heroTokenId }));
    expect((await events.next("error")).message).toMatch(/isn't available/);
    socket.close();
  });

  it("broadcasts character:updated when a REST route changes HP, conditions or inventory", async () => {
    const { app, playerCookie, sceneId, port, character } = await setupBattle("rest");
    const socket = await connect(port, playerCookie.crooked_moon_session, sceneId);
    const afterDamage = nextGameEvent(socket, "character:updated");
    await app.inject({ method: "POST", url: `/api/characters/${character.id}/damage`, cookies: playerCookie, payload: { amount: 3 } });
    expect((await afterDamage).character.currentHp).toBe(character.maxHp - 3);
    const afterCondition = nextGameEvent(socket, "character:updated");
    await app.inject({ method: "POST", url: `/api/characters/${character.id}/conditions`, cookies: playerCookie, payload: { name: "Frightened" } });
    expect((await afterCondition).character.conditions.map((c) => c.name)).toEqual(["Frightened"]);
    socket.close();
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

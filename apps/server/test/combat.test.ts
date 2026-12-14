import { describe, it, expect, afterEach } from "vitest";
import WebSocket from "ws";
import { createTestApp, registerUser } from "./helpers.js";
import type { ServerGameEvent } from "@crooked-moon/schema";

const characteristics = { strength: 1, agility: 2, mind: 0 };

async function setupCampaignWithCharacter(app: Awaited<ReturnType<typeof createTestApp>>["app"]) {
  const { cookie: gmCookie } = await registerUser(app, { email: "gm-combat@example.com" });
  const { cookie: playerCookie, user: playerUser } = await registerUser(app, { email: "player-combat@example.com" });
  const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Combat Test" } });
  const campaignId = campaign.json().id;
  await app.inject({
    method: "POST",
    url: `/api/campaigns/${campaignId}/members`,
    cookies: gmCookie,
    payload: { email: "player-combat@example.com", role: "player" },
  });
  const character = await app.inject({
    method: "POST",
    url: "/api/characters",
    cookies: playerCookie,
    payload: { name: "Brand", campaignId, characteristics, maxStamina: 10 },
  });
  return { gmCookie, playerCookie, playerUser, campaignId, characterId: character.json().id };
}

describe("conditions", () => {
  it("owner and GM can apply/remove conditions; a stranger cannot", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, characterId } = await setupCampaignWithCharacter(app);
    const { cookie: strangerCookie } = await registerUser(app, { email: "stranger-combat@example.com" });

    const strangerAttempt = await app.inject({
      method: "POST",
      url: `/api/characters/${characterId}/conditions`,
      cookies: strangerCookie,
      payload: { name: "Prone" },
    });
    expect(strangerAttempt.statusCode).toBe(404);

    const gmApply = await app.inject({
      method: "POST",
      url: `/api/characters/${characterId}/conditions`,
      cookies: gmCookie,
      payload: { name: "Wounded", source: "Goblin arrow" },
    });
    expect(gmApply.statusCode).toBe(201);
    const conditionId = gmApply.json().id;

    const sheet = await app.inject({ method: "GET", url: `/api/characters/${characterId}`, cookies: playerCookie });
    expect(sheet.json().conditions).toHaveLength(1);
    expect(sheet.json().conditions[0].name).toBe("Wounded");

    const removed = await app.inject({
      method: "DELETE",
      url: `/api/characters/${characterId}/conditions/${conditionId}`,
      cookies: playerCookie,
    });
    expect(removed.statusCode).toBe(204);

    const afterRemoval = await app.inject({ method: "GET", url: `/api/characters/${characterId}`, cookies: gmCookie });
    expect(afterRemoval.json().conditions).toHaveLength(0);
  });
});

function connect(port: number, sessionCookie: string, sceneId: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/ws/scenes/${sceneId}`, { headers: { Cookie: `crooked_moon_session=${sessionCookie}` } });
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

function nextGameEvent<T extends ServerGameEvent["type"]>(ws: WebSocket, type: T): Promise<Extract<ServerGameEvent, { type: T }>> {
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

describe("combat tracker", () => {
  let closeServer: (() => Promise<void>) | null = null;
  afterEach(async () => {
    if (closeServer) await closeServer();
    closeServer = null;
  });

  it("starts combat in initiative order, advances turns and rounds, and broadcasts live", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, playerUser, campaignId, characterId } = await setupCampaignWithCharacter(app);
    const scene = await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/scenes`, cookies: gmCookie, payload: { name: "Battlefield" } });
    const sceneId = scene.json().id;

    const heroToken = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/tokens`, cookies: gmCookie, payload: { name: "Hero", characterId, ownerUserId: playerUser.id } });
    const goblinToken = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/tokens`, cookies: gmCookie, payload: { name: "Goblin" } });

    const forbidden = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/combat`,
      cookies: playerCookie,
      payload: { participants: [{ tokenId: heroToken.json().id, initiative: 15 }] },
    });
    expect(forbidden.statusCode).toBe(403);

    await app.listen({ port: 0, host: "127.0.0.1" });
    closeServer = () => app.close();
    const address = app.server.address();
    if (!address || typeof address === "string") throw new Error("expected TCP address");
    const socket = await connect(address.port, playerCookie.crooked_moon_session, sceneId);

    const started = nextGameEvent(socket, "combat:updated");
    const start = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/combat`,
      cookies: gmCookie,
      payload: {
        participants: [
          { tokenId: goblinToken.json().id, initiative: 8 },
          { tokenId: heroToken.json().id, initiative: 18 },
        ],
      },
    });
    expect(start.statusCode).toBe(201);
    // Higher initiative acts first regardless of the order submitted.
    expect(start.json().participants.map((p: { tokenId: string }) => p.tokenId)).toEqual([heroToken.json().id, goblinToken.json().id]);
    expect(start.json().round).toBe(1);
    expect(start.json().turnIndex).toBe(0);
    expect((await started).encounter?.round).toBe(1);

    const advanced = nextGameEvent(socket, "combat:updated");
    const next1 = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/combat/next`, cookies: gmCookie });
    expect(next1.json()).toMatchObject({ round: 1, turnIndex: 1 });
    expect((await advanced).encounter).toMatchObject({ round: 1, turnIndex: 1 });

    // The goblin is active now. A player cannot bypass the disabled client
    // controls by sending movement or attack messages directly.
    const moveRejected = nextGameEvent(socket, "error");
    socket.send(JSON.stringify({ type: "token:move", tokenId: heroToken.json().id, x: 4, y: 4 }));
    expect((await moveRejected).message).toMatch(/turn/i);

    const attackRejected = nextGameEvent(socket, "error");
    socket.send(JSON.stringify({
      type: "combat:attack",
      attackerTokenId: heroToken.json().id,
      targetTokenId: goblinToken.json().id,
      weaponItemId: "00000000-0000-0000-0000-000000000000",
    }));
    expect((await attackRejected).message).toMatch(/turn/i);

    // Wrapping past the last participant starts a new round back at index 0.
    const wrapped = nextGameEvent(socket, "combat:updated");
    const next2 = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/combat/next`, cookies: gmCookie });
    expect(next2.json()).toMatchObject({ round: 2, turnIndex: 0 });
    expect((await wrapped).encounter).toMatchObject({ round: 2, turnIndex: 0 });

    const moveAllowed = nextGameEvent(socket, "token:moved");
    socket.send(JSON.stringify({ type: "token:move", tokenId: heroToken.json().id, x: 4, y: 4 }));
    expect(await moveAllowed).toMatchObject({ tokenId: heroToken.json().id, x: 4, y: 4 });

    const ended = nextGameEvent(socket, "combat:updated");
    const end = await app.inject({ method: "DELETE", url: `/api/scenes/${sceneId}/combat`, cookies: gmCookie });
    expect(end.statusCode).toBe(204);
    expect((await ended).encounter).toBeNull();

    const getAfterEnd = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}/combat`, cookies: playerCookie });
    expect(getAfterEnd.json()).toBeNull();

    socket.close();
  });

  it("lets a GM add a single combatant to an already-active encounter, and rejects duplicates", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, campaignId } = await setupCampaignWithCharacter(app);
    const scene = await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/scenes`, cookies: gmCookie, payload: { name: "Ambush" } });
    const sceneId = scene.json().id;
    const heroToken = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/tokens`, cookies: gmCookie, payload: { name: "Hero" } });
    const wolfToken = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/tokens`, cookies: gmCookie, payload: { name: "Wolf" } });

    const beforeCombat = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/combat/participants`,
      cookies: gmCookie,
      payload: { tokenId: wolfToken.json().id, initiative: 10 },
    });
    expect(beforeCombat.statusCode).toBe(404);

    await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/combat`,
      cookies: gmCookie,
      payload: { participants: [{ tokenId: heroToken.json().id, initiative: 15 }] },
    });

    const forbidden = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/combat/participants`,
      cookies: playerCookie,
      payload: { tokenId: wolfToken.json().id, initiative: 10 },
    });
    expect(forbidden.statusCode).toBe(403);

    const added = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/combat/participants`,
      cookies: gmCookie,
      payload: { tokenId: wolfToken.json().id, initiative: 10 },
    });
    expect(added.statusCode).toBe(201);
    expect(added.json().participants.map((p: { tokenId: string }) => p.tokenId)).toEqual([heroToken.json().id, wolfToken.json().id]);

    const duplicate = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/combat/participants`,
      cookies: gmCookie,
      payload: { tokenId: wolfToken.json().id, initiative: 3 },
    });
    expect(duplicate.statusCode).toBe(400);
  });
});

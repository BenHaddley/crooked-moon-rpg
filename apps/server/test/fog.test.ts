import { describe, it, expect, afterEach } from "vitest";
import WebSocket from "ws";
import { createTestApp, registerUser } from "./helpers.js";
import type { ServerGameEvent } from "@crooked-moon/schema";

let closeServer: (() => Promise<void>) | null = null;
afterEach(async () => {
  if (closeServer) await closeServer();
  closeServer = null;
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

describe("fog of war, walls, and pings", () => {
  it("reveals cells around a moving token, respects walls, and lets anyone ping", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { cookie: gmCookie } = await registerUser(app, { email: "gm-fog@example.com" });
    const { cookie: playerCookie } = await registerUser(app, { email: "player-fog@example.com" });

    const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Fog Test" } });
    const campaignId = campaign.json().id;
    await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/members`,
      cookies: gmCookie,
      payload: { email: "player-fog@example.com", role: "player" },
    });
    const scene = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/scenes`,
      cookies: gmCookie,
      payload: { name: "Dungeon", width: 30, height: 30 },
    });
    const sceneId = scene.json().id;

    // A wall directly east of where the token will end up, blocking that
    // direction of the reveal.
    const walls = await app.inject({
      method: "PATCH",
      url: `/api/scenes/${sceneId}/walls`,
      cookies: gmCookie,
      payload: { walls: [{ x1: 12, y1: 0, x2: 12, y2: 30 }] },
    });
    expect(walls.statusCode).toBe(200);

    const playerUser = await app.inject({ method: "GET", url: "/api/auth/me", cookies: playerCookie });
    const token = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/tokens`,
      cookies: gmCookie,
      payload: { name: "Hero", ownerUserId: playerUser.json().id, x: 5, y: 5, visionRadius: 4 },
    });
    const tokenId = token.json().id;

    await app.listen({ port: 0, host: "127.0.0.1" });
    closeServer = () => app.close();
    const address = app.server.address();
    if (!address || typeof address === "string") throw new Error("expected TCP address");
    const socket = await connect(address.port, playerCookie.crooked_moon_session, sceneId);

    // Move the token right up against the wall (at x=10, wall is at x=12).
    const fogUpdate = nextGameEvent(socket, "fog:updated");
    socket.send(JSON.stringify({ type: "token:move", tokenId, x: 10, y: 5 }));
    const revealed = new Set((await fogUpdate).revealedCells);

    expect(revealed.has("10,5")).toBe(true); // the token's own cell
    expect(revealed.has("9,5")).toBe(true); // west of the token, unobstructed
    expect(revealed.has("13,5")).toBe(false); // east, beyond the wall - blocked
    expect(revealed.has("25,5")).toBe(false); // far outside vision radius regardless

    const sceneAfter = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: playerCookie });
    expect(new Set(sceneAfter.json().revealedCells)).toEqual(revealed);
    expect(sceneAfter.json().walls).toEqual([{ x1: 12, y1: 0, x2: 12, y2: 30, type: "solid", doorOpen: false }]);

    const pingReceived = nextGameEvent(socket, "ping");
    socket.send(JSON.stringify({ type: "ping", x: 7, y: 8 }));
    const ping = await pingReceived;
    expect(ping).toMatchObject({ x: 7, y: 8 });

    socket.close();
  });
});

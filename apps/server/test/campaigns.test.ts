import { describe, it, expect } from "vitest";
import { createTestApp, registerUser } from "./helpers.js";

const characteristics = { strength: 1, agility: 2, mind: 0 };

describe("campaigns", () => {
  it("creating a campaign makes the creator its GM", async () => {
    const { app } = await createTestApp();
    const { cookie } = await registerUser(app);

    const create = await app.inject({
      method: "POST",
      url: "/api/campaigns",
      cookies: cookie,
      payload: { name: "The Hollow Crown", description: "A campaign about crows" },
    });
    expect(create.statusCode).toBe(201);
    expect(create.json().role).toBe("gm");

    const list = await app.inject({ method: "GET", url: "/api/campaigns", cookies: cookie });
    expect(list.json()).toHaveLength(1);
    expect(list.json()[0].name).toBe("The Hollow Crown");
  });

  it("a non-member gets 404 from GET /api/campaigns/:id", async () => {
    const { app } = await createTestApp();
    const { cookie: gmCookie } = await registerUser(app, { email: "gm@example.com" });
    const { cookie: strangerCookie } = await registerUser(app, { email: "stranger@example.com" });

    const create = await app.inject({
      method: "POST",
      url: "/api/campaigns",
      cookies: gmCookie,
      payload: { name: "Secret Campaign" },
    });
    const campaignId = create.json().id;

    const asStranger = await app.inject({
      method: "GET",
      url: `/api/campaigns/${campaignId}`,
      cookies: strangerCookie,
    });
    expect(asStranger.statusCode).toBe(404);
  });

  it("only a GM can add members, and only over existing users", async () => {
    const { app } = await createTestApp();
    const { cookie: gmCookie } = await registerUser(app, { email: "gm2@example.com" });
    const { cookie: playerCookie } = await registerUser(app, { email: "player2@example.com" });

    const create = await app.inject({
      method: "POST",
      url: "/api/campaigns",
      cookies: gmCookie,
      payload: { name: "Open Table" },
    });
    const campaignId = create.json().id;

    const nonGmAttempt = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/members`,
      cookies: playerCookie,
      payload: { email: "player2@example.com", role: "player" },
    });
    expect(nonGmAttempt.statusCode).toBe(403);

    const addUnknown = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/members`,
      cookies: gmCookie,
      payload: { email: "nobody@example.com", role: "player" },
    });
    expect(addUnknown.statusCode).toBe(404);

    const addPlayer = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/members`,
      cookies: gmCookie,
      payload: { email: "player2@example.com", role: "player" },
    });
    expect(addPlayer.statusCode).toBe(201);

    const asPlayer = await app.inject({
      method: "GET",
      url: `/api/campaigns/${campaignId}`,
      cookies: playerCookie,
    });
    expect(asPlayer.statusCode).toBe(200);
    expect(asPlayer.json().role).toBe("player");
  });

  it("lists members with display names", async () => {
    const { app } = await createTestApp();
    const { cookie: gmCookie } = await registerUser(app, { email: "gm5@example.com", displayName: "The GM" });
    const { cookie: playerCookie } = await registerUser(app, { email: "player5@example.com", displayName: "A Player" });

    const create = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Roster Test" } });
    const campaignId = create.json().id;
    await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/members`,
      cookies: gmCookie,
      payload: { email: "player5@example.com", role: "player" },
    });

    const members = await app.inject({ method: "GET", url: `/api/campaigns/${campaignId}/members`, cookies: playerCookie });
    expect(members.statusCode).toBe(200);
    const names = members.json().map((m: { displayName: string }) => m.displayName).sort();
    expect(names).toEqual(["A Player", "The GM"]);

    const asStranger = await app.inject({ method: "GET", url: `/api/campaigns/${campaignId}/members` });
    expect(asStranger.statusCode).toBe(401);
  });

  it("shows every campaign member the shared party roster", async () => {
    const { app } = await createTestApp();
    const { cookie: gmCookie } = await registerUser(app, { email: "gm6@example.com" });
    const { cookie: playerACookie } = await registerUser(app, { email: "playerA@example.com" });
    const { cookie: playerBCookie } = await registerUser(app, { email: "playerB@example.com" });

    const create = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Party Test" } });
    const campaignId = create.json().id;
    for (const email of ["playerA@example.com", "playerB@example.com"]) {
      await app.inject({
        method: "POST",
        url: `/api/campaigns/${campaignId}/members`,
        cookies: gmCookie,
        payload: { email, role: "player" },
      });
    }

    for (const [cookie, charName] of [[playerACookie, "Hero A"] as const, [playerBCookie, "Hero B"] as const]) {
      const create = await app.inject({
        method: "POST",
        url: "/api/characters",
        cookies: cookie,
        payload: {
          name: charName,
          campaignId,
          characteristics,
        },
      });
      expect(create.statusCode).toBe(201);
    }

    const asGm = await app.inject({ method: "GET", url: `/api/campaigns/${campaignId}/characters`, cookies: gmCookie });
    expect(asGm.json()).toHaveLength(2);

    const asPlayerA = await app.inject({ method: "GET", url: `/api/campaigns/${campaignId}/characters`, cookies: playerACookie });
    expect(asPlayerA.json()).toHaveLength(2);
    expect(asPlayerA.json().map((character: { name: string }) => character.name).sort()).toEqual(["Hero A", "Hero B"]);
  });

  it("lets only the GM control persisted session state", async () => {
    const { app } = await createTestApp();
    const { cookie: gmCookie } = await registerUser(app, { email: "session-gm@example.com" });
    const { cookie: playerCookie } = await registerUser(app, { email: "session-player@example.com" });
    const create = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Session Test" } });
    const campaignId = create.json().id;
    await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/members`, cookies: gmCookie, payload: { email: "session-player@example.com", role: "player" } });

    const forbidden = await app.inject({ method: "PATCH", url: `/api/campaigns/${campaignId}/session`, cookies: playerCookie, payload: { status: "live" } });
    expect(forbidden.statusCode).toBe(403);
    const started = await app.inject({ method: "PATCH", url: `/api/campaigns/${campaignId}/session`, cookies: gmCookie, payload: { status: "live" } });
    expect(started.statusCode).toBe(200);
    expect(started.json().sessionStatus).toBe("live");
    expect(started.json().sessionStartedAt).toBeTruthy();
    const ended = await app.inject({ method: "PATCH", url: `/api/campaigns/${campaignId}/session`, cookies: gmCookie, payload: { status: "offline" } });
    expect(ended.json().sessionStartedAt).toBeNull();
  });
});

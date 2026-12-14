import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { createTestApp, registerUser } from "./helpers.js";
import { characters } from "../src/db/schema.js";

async function setupCampaign(app: Awaited<ReturnType<typeof createTestApp>>["app"]) {
  const { cookie: gmCookie } = await registerUser(app, { email: "gm-scene@example.com" });
  const { cookie: playerCookie, user: playerUser } = await registerUser(app, { email: "player-scene@example.com" });
  const create = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Scene Test" } });
  const campaignId = create.json().id;
  await app.inject({
    method: "POST",
    url: `/api/campaigns/${campaignId}/members`,
    cookies: gmCookie,
    payload: { email: "player-scene@example.com", role: "player" },
  });
  return { gmCookie, playerCookie, playerUser, campaignId };
}

describe("scenes and tokens", () => {
  it.each([
    { x: 0, y: 0 },
    { x: 0, y: 5 },
    { x: 5, y: 0 },
    { x: 0, y: 11 },
  ])("treats a character-linked token at ($x, $y) as a valid player placement", async ({ x, y }) => {
    const { app, db } = await createTestApp();
    const { gmCookie, playerCookie, playerUser, campaignId } = await setupCampaign(app);
    const now = new Date().toISOString();
    const characterId = randomUUID();
    await db.insert(characters).values({
      id: characterId,
      ownerUserId: playerUser.id,
      campaignId,
      name: "Edge Walker",
      image: "/uploads/edge-walker.webp",
      speciesId: "akkedis",
      abilityScores: { strength: 1, dexterity: 1, constitution: 1, intelligence: 1, wisdom: 1, charisma: 1 },
      currentHp: 1,
      maxHp: 1,
      currentMp: 0,
      maxMp: 0,
      currentStamina: 0,
      maxStamina: 0,
      createdAt: now,
      updatedAt: now,
    });

    const scene = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/scenes`,
      cookies: gmCookie,
      payload: { name: "Village" },
    });
    const sceneId = scene.json().id;
    const token = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/tokens`,
      cookies: gmCookie,
      // Simulate a GM tab holding stale ownership data after an account
      // migration. The linked character, not this client field, is canonical.
      payload: { name: "Edge Walker", image: null, characterId, ownerUserId: randomUUID(), x, y, gmOnly: false },
    });
    expect(token.statusCode).toBe(201);
    expect(token.json()).toMatchObject({ characterId, ownerUserId: playerUser.id, image: "/uploads/edge-walker.webp", x, y, gmOnly: false });

    const currentScene = await app.inject({
      method: "GET",
      url: `/api/campaigns/${campaignId}/scenes`,
      cookies: playerCookie,
    });
    expect(currentScene.statusCode).toBe(200);
    expect(currentScene.json().map((candidate: { id: string }) => candidate.id)).toEqual([sceneId]);

    const loadedScene = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: playerCookie });
    expect(loadedScene.statusCode).toBe(200);
    expect(loadedScene.json().tokens).toContainEqual(expect.objectContaining({ characterId, x, y }));
  });

  it("only a GM can manage scenes; players can view only the scene containing their token", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, playerUser, campaignId } = await setupCampaign(app);

    const forbidden = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/scenes`,
      cookies: playerCookie,
      payload: { name: "Tavern" },
    });
    expect(forbidden.statusCode).toBe(403);

    const create = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/scenes`,
      cookies: gmCookie,
      payload: { name: "Tavern", gridSize: 50, width: 20, height: 15 },
    });
    expect(create.statusCode).toBe(201);
    const sceneId = create.json().id;

    const tokenAttempt = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/tokens`,
      cookies: gmCookie,
      payload: { name: "Goblin", x: 3, y: 4, ownerUserId: null, gmOnly: true },
    });
    expect(tokenAttempt.statusCode).toBe(201);

    const hiddenFromPlayer = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: playerCookie });
    expect(hiddenFromPlayer.statusCode).toBe(404);

    await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/tokens`,
      cookies: gmCookie,
      payload: { name: "Player", x: 1, y: 1, ownerUserId: playerUser.id, gmOnly: false },
    });

    const asPlayer = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: playerCookie });
    expect(asPlayer.statusCode).toBe(200);
    // gmOnly token must not leak to a non-GM member.
    expect(asPlayer.json().tokens).toHaveLength(1);

    const visibleSceneList = await app.inject({ method: "GET", url: `/api/campaigns/${campaignId}/scenes`, cookies: playerCookie });
    expect(visibleSceneList.json().map((scene: { id: string }) => scene.id)).toEqual([sceneId]);

    const asGm = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: gmCookie });
    expect(asGm.json().tokens).toHaveLength(2);
  });

  it("a non-member cannot see a campaign's scenes", async () => {
    const { app } = await createTestApp();
    const { gmCookie, campaignId } = await setupCampaign(app);
    const { cookie: outsiderCookie } = await registerUser(app, { email: "outsider-scene@example.com" });

    const create = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/scenes`,
      cookies: gmCookie,
      payload: { name: "Tavern" },
    });
    const sceneId = create.json().id;

    const attempt = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: outsiderCookie });
    expect(attempt.statusCode).toBe(404);
  });

  it("defaults a new scene's grid offset to zero and lets only a GM adjust it", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, campaignId } = await setupCampaign(app);

    const create = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/scenes`,
      cookies: gmCookie,
      payload: { name: "Grid Test" },
    });
    expect(create.json()).toMatchObject({
      gridOffsetX: 0,
      gridOffsetY: 0,
      gridOpacity: 100,
      gridVisible: true,
      snapToGrid: true,
      feetPerCell: 5,
    });
    const sceneId = create.json().id;

    const forbidden = await app.inject({
      method: "PATCH",
      url: `/api/scenes/${sceneId}/grid`,
      cookies: playerCookie,
      payload: { gridOffsetX: 12 },
    });
    expect(forbidden.statusCode).toBe(403);

    const update = await app.inject({
      method: "PATCH",
      url: `/api/scenes/${sceneId}/grid`,
      cookies: gmCookie,
      payload: { gridSize: 64, gridOffsetX: -3, gridOffsetY: 8, gridOpacity: 40, gridVisible: false, snapToGrid: false, feetPerCell: 10 },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json()).toEqual({
      gridSize: 64,
      gridOffsetX: -3,
      gridOffsetY: 8,
      gridOpacity: 40,
      gridVisible: false,
      snapToGrid: false,
      feetPerCell: 10,
    });

    const scene = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: gmCookie });
    expect(scene.json()).toMatchObject({ gridSize: 64, gridOffsetX: -3, gridOffsetY: 8, gridOpacity: 40, gridVisible: false, snapToGrid: false, feetPerCell: 10 });
  });

  it("lets only a GM rename a scene", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, campaignId } = await setupCampaign(app);
    const create = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/scenes`,
      cookies: gmCookie,
      payload: { name: "Old Name" },
    });
    const sceneId = create.json().id;

    const forbidden = await app.inject({
      method: "PATCH",
      url: `/api/scenes/${sceneId}`,
      cookies: playerCookie,
      payload: { name: "Hacked Name" },
    });
    expect(forbidden.statusCode).toBe(403);

    const renamed = await app.inject({
      method: "PATCH",
      url: `/api/scenes/${sceneId}`,
      cookies: gmCookie,
      payload: { name: "New Name" },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toEqual({ name: "New Name" });

    const scene = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: gmCookie });
    expect(scene.json()).toMatchObject({ name: "New Name" });
  });

  it("lets only a GM manually set fog (reveal/hide/reset), replacing the full set", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, campaignId } = await setupCampaign(app);
    const create = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/scenes`,
      cookies: gmCookie,
      payload: { name: "Foggy" },
    });
    const sceneId = create.json().id;

    const forbidden = await app.inject({
      method: "PATCH",
      url: `/api/scenes/${sceneId}/fog`,
      cookies: playerCookie,
      payload: { revealedCells: ["0,0"] },
    });
    expect(forbidden.statusCode).toBe(403);

    const revealed = await app.inject({
      method: "PATCH",
      url: `/api/scenes/${sceneId}/fog`,
      cookies: gmCookie,
      payload: { revealedCells: ["0,0", "1,0", "1,1"] },
    });
    expect(revealed.statusCode).toBe(200);
    expect(revealed.json()).toEqual({ revealedCells: ["0,0", "1,0", "1,1"] });

    // A second call fully replaces, not merges.
    const reset = await app.inject({
      method: "PATCH",
      url: `/api/scenes/${sceneId}/fog`,
      cookies: gmCookie,
      payload: { revealedCells: [] },
    });
    expect(reset.json()).toEqual({ revealedCells: [] });

    const scene = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: gmCookie });
    expect(scene.json().revealedCells).toEqual([]);
  });
});

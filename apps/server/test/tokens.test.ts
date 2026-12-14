import { describe, it, expect } from "vitest";
import { createTestApp, registerUser } from "./helpers.js";

async function setupSceneWithToken(app: Awaited<ReturnType<typeof createTestApp>>["app"]) {
  const { cookie: gmCookie } = await registerUser(app, { email: "gm-token@example.com" });
  const { cookie: playerCookie, user: playerUser } = await registerUser(app, { email: "player-token@example.com" });
  const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Token Test" } });
  const campaignId = campaign.json().id;
  await app.inject({
    method: "POST",
    url: `/api/campaigns/${campaignId}/members`,
    cookies: gmCookie,
    payload: { email: "player-token@example.com", role: "player" },
  });
  const scene = await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/scenes`, cookies: gmCookie, payload: { name: "Clearing" } });
  const sceneId = scene.json().id;
  const token = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/tokens`, cookies: gmCookie, payload: { name: "Goblin", ownerUserId: playerUser.id } });
  return { gmCookie, playerCookie, campaignId, sceneId, tokenId: token.json().id };
}

describe("token editing", () => {
  it("lets only a GM rename/resize a token, and a stranger gets 404 not 403", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, sceneId, tokenId } = await setupSceneWithToken(app);
    const { cookie: strangerCookie } = await registerUser(app, { email: "stranger-token@example.com" });

    const strangerAttempt = await app.inject({ method: "PATCH", url: `/api/tokens/${tokenId}`, cookies: strangerCookie, payload: { name: "Hacked" } });
    expect(strangerAttempt.statusCode).toBe(404);

    const playerAttempt = await app.inject({ method: "PATCH", url: `/api/tokens/${tokenId}`, cookies: playerCookie, payload: { name: "Hacked" } });
    expect(playerAttempt.statusCode).toBe(403);

    const renamed = await app.inject({ method: "PATCH", url: `/api/tokens/${tokenId}`, cookies: gmCookie, payload: { name: "Goblin Scout", size: 0.5 } });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ name: "Goblin Scout", size: 0.5 });

    const scene = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: gmCookie });
    expect(scene.json().tokens[0]).toMatchObject({ name: "Goblin Scout", size: 0.5 });
  });

  it("hiding a token removes it from a player's scene view; unhiding restores it", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, sceneId, tokenId } = await setupSceneWithToken(app);

    const hidden = await app.inject({ method: "PATCH", url: `/api/tokens/${tokenId}`, cookies: gmCookie, payload: { gmOnly: true } });
    expect(hidden.statusCode).toBe(200);

    const asPlayerHidden = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: playerCookie });
    expect(asPlayerHidden.json().tokens).toHaveLength(0);

    const revealed = await app.inject({ method: "PATCH", url: `/api/tokens/${tokenId}`, cookies: gmCookie, payload: { gmOnly: false } });
    expect(revealed.statusCode).toBe(200);

    const asPlayerRevealed = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: playerCookie });
    expect(asPlayerRevealed.json().tokens).toHaveLength(1);
  });

  it("lets only a GM delete a token", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, sceneId, tokenId } = await setupSceneWithToken(app);

    const forbidden = await app.inject({ method: "DELETE", url: `/api/tokens/${tokenId}`, cookies: playerCookie });
    expect(forbidden.statusCode).toBe(403);

    const deleted = await app.inject({ method: "DELETE", url: `/api/tokens/${tokenId}`, cookies: gmCookie });
    expect(deleted.statusCode).toBe(204);

    const scene = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: gmCookie });
    expect(scene.json().tokens).toHaveLength(0);
  });

  it("records token edits and lets the GM undo them without overwriting newer work", async () => {
    const { app } = await createTestApp();
    const { gmCookie, campaignId, sceneId, tokenId } = await setupSceneWithToken(app);
    await app.inject({ method: "PATCH", url: `/api/tokens/${tokenId}`, cookies: gmCookie, payload: { name: "Goblin Scout", size: 0.5 } });
    const audit = await app.inject({ method: "GET", url: `/api/campaigns/${campaignId}/audit`, cookies: gmCookie });
    expect(audit.statusCode).toBe(200);
    expect(audit.json()[0]).toMatchObject({ action: "token.update", entityId: tokenId, undoable: true, undoneAt: null });

    const undo = await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/audit/${audit.json()[0].id}/undo`, cookies: gmCookie, payload: {} });
    expect(undo.statusCode).toBe(200);
    expect(undo.json()).toMatchObject({ name: "Goblin", size: 1 });
    const scene = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: gmCookie });
    expect(scene.json().tokens[0]).toMatchObject({ name: "Goblin", size: 1 });
    const repeated = await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/audit/${audit.json()[0].id}/undo`, cookies: gmCookie, payload: {} });
    expect(repeated.statusCode).toBe(409);
  });
});

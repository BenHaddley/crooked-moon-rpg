import { describe, it, expect } from "vitest";
import { createTestApp, registerUser } from "./helpers.js";

async function setupCampaign(app: Awaited<ReturnType<typeof createTestApp>>["app"]) {
  const { cookie: gmCookie } = await registerUser(app, { email: "gm-content@example.com" });
  const { cookie: playerCookie } = await registerUser(app, { email: "player-content@example.com" });
  const create = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Content Test" } });
  const campaignId = create.json().id;
  await app.inject({
    method: "POST",
    url: `/api/campaigns/${campaignId}/members`,
    cookies: gmCookie,
    payload: { email: "player-content@example.com", role: "player" },
  });
  return { gmCookie, playerCookie, campaignId };
}

describe("journal", () => {
  it("only a GM can post, and players don't see gm_only entries", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, campaignId } = await setupCampaign(app);

    const forbidden = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/journal`,
      cookies: playerCookie,
      payload: { title: "Sneaky", body: "...", visibility: "all" },
    });
    expect(forbidden.statusCode).toBe(403);

    await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/journal`,
      cookies: gmCookie,
      payload: { title: "Public recap", body: "The party arrives in town.", visibility: "all" },
    });
    await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/journal`,
      cookies: gmCookie,
      payload: { title: "Secret plot", body: "The mayor is a doppelganger.", visibility: "gm_only" },
    });

    const asGm = await app.inject({ method: "GET", url: `/api/campaigns/${campaignId}/journal`, cookies: gmCookie });
    expect(asGm.json()).toHaveLength(2);

    const asPlayer = await app.inject({ method: "GET", url: `/api/campaigns/${campaignId}/journal`, cookies: playerCookie });
    expect(asPlayer.json()).toHaveLength(1);
    expect(asPlayer.json()[0].title).toBe("Public recap");
  });
});

describe("quests", () => {
  it("GM creates and updates a quest; player can read but not write", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, campaignId } = await setupCampaign(app);

    const create = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/quests`,
      cookies: gmCookie,
      payload: { title: "Find the crow's nest", objectives: [{ text: "Talk to the innkeeper", done: false }] },
    });
    expect(create.statusCode).toBe(201);
    expect(create.json().status).toBe("active");
    const questId = create.json().id;

    const playerAttempt = await app.inject({
      method: "PATCH",
      url: `/api/campaigns/${campaignId}/quests/${questId}`,
      cookies: playerCookie,
      payload: { status: "completed" },
    });
    expect(playerAttempt.statusCode).toBe(403);

    const gmUpdate = await app.inject({
      method: "PATCH",
      url: `/api/campaigns/${campaignId}/quests/${questId}`,
      cookies: gmCookie,
      payload: { status: "completed" },
    });
    expect(gmUpdate.json().status).toBe("completed");

    const list = await app.inject({ method: "GET", url: `/api/campaigns/${campaignId}/quests`, cookies: playerCookie });
    expect(list.json()).toHaveLength(1);
  });
});

describe("npcs", () => {
  it("hides secret NPCs and GM-only notes from non-GM members", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, campaignId } = await setupCampaign(app);

    await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/npcs`,
      cookies: gmCookie,
      payload: { name: "Innkeeper Rosa", description: "Runs the tavern.", gmNotes: "Secretly a spy." },
    });
    await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/npcs`,
      cookies: gmCookie,
      payload: { name: "The Mayor", description: "???", isSecret: true },
    });

    const asGm = await app.inject({ method: "GET", url: `/api/campaigns/${campaignId}/npcs`, cookies: gmCookie });
    expect(asGm.json()).toHaveLength(2);
    expect(asGm.json().find((n: { name: string }) => n.name === "Innkeeper Rosa").gmNotes).toBe("Secretly a spy.");

    const asPlayer = await app.inject({ method: "GET", url: `/api/campaigns/${campaignId}/npcs`, cookies: playerCookie });
    expect(asPlayer.json()).toHaveLength(1);
    expect(asPlayer.json()[0].name).toBe("Innkeeper Rosa");
    expect(asPlayer.json()[0]).not.toHaveProperty("gmNotes");
  });
});

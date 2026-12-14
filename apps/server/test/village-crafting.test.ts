import { describe, expect, it } from "vitest";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createTestApp, registerUser } from "./helpers.js";
import { loadPlaytest2Entries, seedPlaytest2Entries } from "../src/scripts/lib/seed-playtest2-core.js";

const rulesDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../rules/playtest2");
const characteristics = { strength: 1, agility: 1, mind: 1 };

describe("village, companions, and crafting", () => {
  it("creates the book starting village and protects GM changes", async () => {
    const { app } = await createTestApp();
    const gm = await registerUser(app);
    const player = await registerUser(app, { email: "village-player@example.com", displayName: "Villager" });
    const campaign = (await app.inject({ method: "POST", url: "/api/campaigns", cookies: gm.cookie, payload: { name: "Rookery" } })).json();
    await app.inject({ method: "POST", url: `/api/campaigns/${campaign.id}/members`, cookies: gm.cookie, payload: { email: "village-player@example.com", role: "player" } });
    const get = await app.inject({ method: "GET", url: `/api/campaigns/${campaign.id}/village`, cookies: player.cookie });
    expect(get.statusCode).toBe(200);
    expect(get.json()).toMatchObject({ prosperity: 0, salePercentage: 50, day: 1 });
    expect(get.json().institutions.filter((i: any) => i.level === 1).map((i: any) => i.name).sort()).toEqual(["Blacksmith", "Crypt", "General Store", "Inn", "Temple"]);
    expect((await app.inject({ method: "PATCH", url: `/api/campaigns/${campaign.id}/village`, cookies: player.cookie, payload: { prosperity: 6 } })).statusCode).toBe(403);
    const update = await app.inject({ method: "PATCH", url: `/api/campaigns/${campaign.id}/village`, cookies: gm.cookie, payload: { prosperity: 6 } });
    expect(update.json().salePercentage).toBe(60);
    const event = await app.inject({ method: "POST", url: `/api/campaigns/${campaign.id}/village/events/roll`, cookies: gm.cookie, payload: {} });
    expect(event.statusCode).toBe(201);
    expect(event.json().roll).toBeGreaterThanOrEqual(7);
    expect(event.json().roll).toBeLessThanOrEqual(16);
  });

  it("records book-derived companion costs and completes a crafting upgrade project", async () => {
    const { app, db } = await createTestApp();
    seedPlaytest2Entries(db, loadPlaytest2Entries(rulesDir).entries);
    const gm = await registerUser(app);
    const campaign = (await app.inject({ method: "POST", url: "/api/campaigns", cookies: gm.cookie, payload: { name: "Forge" } })).json();
    const character = (await app.inject({ method: "POST", url: "/api/characters", cookies: gm.cookie, payload: { name: "Smith", campaignId: campaign.id, characteristics, maxStamina: 10 } })).json();
    const hire = await app.inject({ method: "POST", url: `/api/campaigns/${campaign.id}/companions`, cookies: gm.cookie, payload: { ownerCharacterId: character.id, kind: "hireling", name: "Guard", power: 4, maxStamina: 12, slots: 4 } });
    expect(hire.json()).toMatchObject({ dailyCostGc: 40, currentStamina: 12 });
    await app.inject({ method: "PUT", url: `/api/characters/${character.id}/inventory/hand:0`, cookies: gm.cookie, payload: { itemId: "item.knife", label: "Knife", quantity: 1, bulk: 0.1, acBonus: 0 } });
    const inventory = (await app.inject({ method: "GET", url: `/api/characters/${character.id}/inventory`, cookies: gm.cookie })).json();
    const knife = inventory.find((item: any) => item.slot === "hand:0");
    expect(knife).toBeTruthy();
    const project = await app.inject({ method: "POST", url: `/api/characters/${character.id}/crafting/projects`, cookies: gm.cookie, payload: { recipeId: "item.weapon-enchantment-absorbing", targetInventoryItemId: knife.id, source: "institution", rush: true } });
    expect(project.statusCode).toBe(201);
    expect(project.json().goal).toBe(25);
    let result: any = project.json();
    for (let i = 0; i < 3 && result.status === "active"; i++) result = (await app.inject({ method: "POST", url: `/api/characters/${character.id}/crafting/projects/${project.json().id}/roll`, cookies: gm.cookie, payload: {} })).json();
    expect(result.status).toBe("complete");
  });
});

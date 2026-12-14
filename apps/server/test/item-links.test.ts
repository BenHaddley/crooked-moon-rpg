import { describe, expect, it } from "vitest";
import { GENERIC_ITEM_ICON, InventoryItemSchema, inventoryItemIconUrl, resolveItemIcon } from "@crooked-moon/schema";
import { createTestApp, registerUser } from "./helpers.js";
import { compendiumEntries } from "../src/db/schema.js";
import type { Db } from "../src/db/client.js";

const characteristics = { strength: 2, agility: 2, mind: 2 };

// A synthetic fixture, not real transcribed rulebook content (rules/legacy
// is intentionally empty - see docs/playtest2-migration.md) - just enough
// of a real Compendium row for the item-linking mechanism under test to
// resolve against.
function seedTestItem(db: Db) {
  db.insert(compendiumEntries)
    .values({ id: "item.dagger", type: "item", slug: "dagger", name: "Dagger", sourcePage: null, wikiPageRef: null, grants: [], choices: [], data: { category: "weapon" } })
    .run();
}

describe("linked item instances", () => {
  it("preserves Compendium identity through slots, ground loot, and another character", async () => {
    const { app, db } = await createTestApp();
    seedTestItem(db);
    const { cookie: gm } = await registerUser(app, { email: "item-gm@example.com" });
    const { cookie: a, user: userA } = await registerUser(app, { email: "item-a@example.com" });
    const { cookie: b, user: userB } = await registerUser(app, { email: "item-b@example.com" });
    const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gm, payload: { name: "Item Table" } });
    const campaignId = campaign.json().id;
    for (const email of ["item-a@example.com", "item-b@example.com"]) await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/members`, cookies: gm, payload: { email, role: "player" } });
    const makeCharacter = async (cookie: typeof a, name: string) => (await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: { name, campaignId, characteristics, maxStamina: 10 } })).json();
    const characterA = await makeCharacter(a, "A");
    const characterB = await makeCharacter(b, "B");
    const scene = await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/scenes`, cookies: gm, payload: { name: "Village" } });
    const sceneId = scene.json().id;
    for (const [character, owner, x] of [[characterA, userA, 2], [characterB, userB, 3]] as const) await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/tokens`, cookies: gm, payload: { name: character.name, characterId: character.id, ownerUserId: owner.id, x, y: 2, gmOnly: false } });

    const add = await app.inject({ method: "PUT", url: `/api/characters/${characterA.id}/inventory/hand:0`, cookies: a, payload: { itemId: "item.dagger", label: "Dagger", bulk: .1, acBonus: 0 } });
    expect(add.json()).toMatchObject({ itemId: "item.dagger", item: { id: "item.dagger", name: "Dagger" } });

    const move = await app.inject({ method: "PUT", url: `/api/characters/${characterA.id}/inventory/backpack:0`, cookies: a, payload: { itemId: add.json().itemId, label: add.json().label, bulk: add.json().bulk, acBonus: 0 } });
    await app.inject({ method: "DELETE", url: `/api/characters/${characterA.id}/inventory/hand:0`, cookies: a });
    expect(move.json().itemId).toBe("item.dagger");

    const drop = await app.inject({ method: "POST", url: `/api/characters/${characterA.id}/inventory/backpack:0/drop`, cookies: a, payload: { sceneId } });
    expect(drop.json().itemId).toBe("item.dagger");
    const pickup = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/dropped-items/${drop.json().id}/pickup`, cookies: b, payload: { characterId: characterB.id, slot: "belt:0" } });
    expect(pickup.json()).toMatchObject({ itemId: "item.dagger", item: { id: "item.dagger" } });

    const custom = await app.inject({ method: "PUT", url: `/api/characters/${characterB.id}/inventory/backpack:1`, cookies: b, payload: { itemId: null, label: "Strange Red Key", bulk: .1, acBonus: 0 } });
    expect(custom.json()).toMatchObject({ itemId: null, item: null, label: "Strange Red Key" });
    const customDrop = await app.inject({ method: "POST", url: `/api/characters/${characterB.id}/inventory/backpack:1/drop`, cookies: b, payload: { sceneId } });
    expect(customDrop.json().itemId).toBeNull();
    const customPickup = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/dropped-items/${customDrop.json().id}/pickup`, cookies: b, payload: { characterId: characterB.id, slot: "backpack:2" } });
    expect(customPickup.json()).toMatchObject({ itemId: null, item: null, label: "Strange Red Key" });
  });

  it("keeps custom items nullable and uses centralized icon fallbacks", async () => {
    expect(InventoryItemSchema.parse({ id: "00000000-0000-4000-8000-000000000001", characterId: "00000000-0000-4000-8000-000000000002", slot: "hand:0", label: "Legacy Item", charges: null, maxCharges: null, quantity: 1, bulk: .1, acBonus: 0 }).itemId).toBeNull();
    expect(resolveItemIcon(null)).toBe(GENERIC_ITEM_ICON);
    expect(resolveItemIcon({ id: "item.test", type: "item", slug: "test", name: "Test", sourcePage: null, wikiPageRef: null, grants: [], choices: [], data: { category: "weapon" } })).toBe("/assets/items/fallback/weapon.png");
    expect(resolveItemIcon({ id: "item.longbow", type: "item", slug: "longbow", name: "Longbow", sourcePage: null, wikiPageRef: null, grants: [], choices: [], data: { category: "weapon" } })).toBe("/assets/items/generated-pixel/playtest2/longbow.png");
    expect(resolveItemIcon({ id: "item.crossbow", type: "item", slug: "crossbow", name: "Crossbow", sourcePage: null, wikiPageRef: null, grants: [], choices: [], data: { category: "weapon" } })).toBe("/assets/items/generated-pixel/playtest2/crossbow.png");
    expect(resolveItemIcon({ id: "item.handaxe", type: "item", slug: "handaxe", name: "Handaxe", sourcePage: null, wikiPageRef: null, grants: [], choices: [], data: { category: "weapon" } })).toBe("/assets/items/generated-pixel/playtest2/axe.png");
    expect(resolveItemIcon({ id: "item.dagger", type: "item", slug: "dagger", name: "Dagger", sourcePage: null, wikiPageRef: null, grants: [], choices: [], data: { category: "weapon", icon: "lorc-plain-dagger.svg" } })).toBe("lorc-plain-dagger.svg");
    expect(inventoryItemIconUrl({ label: "Summon Object Book", item: null })).toBe("/assets/items/books/magical-book.png");
    expect(inventoryItemIconUrl({ label: "Knife", item: null })).toBe("/assets/items/weapons/knife.png");
    expect(inventoryItemIconUrl({ label: "Uncatalogued Curio", item: null })).toBe(GENERIC_ITEM_ICON);
  });
});

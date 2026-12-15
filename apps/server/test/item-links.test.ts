import { describe, expect, it } from "vitest";
import { GENERIC_ITEM_ICON, InventoryItemSchema, inventoryItemIconUrl, resolveItemIcon } from "@crooked-moon/schema";
import { createTestApp, registerUser, rulesEntries, validCharacterPayload } from "./helpers.js";

describe("linked item instances", () => {
  it("keeps compendium identity through ground loot and another character", async () => {
    const { app } = await createTestApp();
    const { cookie: gm } = await registerUser(app, { email: "item-gm@example.com" });
    const { cookie: a, user: userA } = await registerUser(app, { email: "item-a@example.com" });
    const { cookie: b, user: userB } = await registerUser(app, { email: "item-b@example.com" });
    const campaignId = (await app.inject({ method: "POST", url: "/api/campaigns", cookies: gm, payload: { name: "Item Table" } })).json().id;
    for (const email of ["item-a@example.com", "item-b@example.com"]) await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/members`, cookies: gm, payload: { email, role: "player" } });
    const make = async (cookie: typeof a, name: string) => (await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: validCharacterPayload({ name, campaignId }) })).json();
    const characterA = await make(a, "A");
    const characterB = await make(b, "B");
    const sceneId = (await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/scenes`, cookies: gm, payload: { name: "Crossroads" } })).json().id;
    for (const [character, owner, x] of [[characterA, userA, 2], [characterB, userB, 3]] as const) {
      await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/tokens`, cookies: gm, payload: { name: character.name, characterId: character.id, ownerUserId: owner.id, x, y: 2 } });
    }

    const dagger = await app.inject({ method: "POST", url: `/api/characters/${characterA.id}/inventory`, cookies: a, payload: { itemId: "item.dagger", quantity: 3 } });
    expect(dagger.json()).toMatchObject({ itemId: "item.dagger", label: "Dagger", weight: 1, item: { id: "item.dagger", name: "Dagger" } });

    const drop = await app.inject({ method: "POST", url: `/api/characters/${characterA.id}/inventory/${dagger.json().id}/drop`, cookies: a, payload: { sceneId, quantity: 1 } });
    expect(drop.json()).toMatchObject({ itemId: "item.dagger", quantity: 1, x: 2, y: 2 });
    const remaining = await app.inject({ method: "GET", url: `/api/characters/${characterA.id}/inventory`, cookies: a });
    expect(remaining.json().find((i: { itemId: string }) => i.itemId === "item.dagger").quantity).toBe(2);

    const pickup = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/dropped-items/${drop.json().id}/pickup`, cookies: b, payload: { characterId: characterB.id } });
    expect(pickup.json()).toMatchObject({ itemId: "item.dagger", characterId: characterB.id, item: { id: "item.dagger" } });
    const stolen = await app.inject({ method: "POST", url: `/api/scenes/${sceneId}/dropped-items/${drop.json().id}/pickup`, cookies: a, payload: { characterId: characterB.id } });
    expect(stolen.statusCode).toBe(404);

    const custom = await app.inject({ method: "POST", url: `/api/characters/${characterB.id}/inventory`, cookies: b, payload: { label: "Strange Red Key" } });
    expect(custom.json()).toMatchObject({ itemId: null, item: null, label: "Strange Red Key" });
    const customDrop = await app.inject({ method: "POST", url: `/api/characters/${characterB.id}/inventory/${custom.json().id}/drop`, cookies: b, payload: { sceneId } });
    expect(customDrop.json().itemId).toBeNull();
  });

  it("keeps custom items nullable and resolves icons from the manifest, names and categories", () => {
    expect(InventoryItemSchema.parse({ id: "00000000-0000-4000-8000-000000000001", characterId: "00000000-0000-4000-8000-000000000002", label: "Key", quantity: 1, equipped: false, attuned: false, charges: null, maxCharges: null, weight: 0, acBonus: 0, notes: "", sortOrder: 0 }).itemId).toBeNull();
    const byId = new Map(rulesEntries().map((e) => [e.id, e]));
    expect(resolveItemIcon(null)).toBe(GENERIC_ITEM_ICON);
    expect(resolveItemIcon(byId.get("item.longbow"))).toBe("/assets/items/generated-pixel/equipment/longbow.png");
    expect(resolveItemIcon(byId.get("item.handaxe"))).toBe("/assets/items/generated-pixel/equipment/axe.png");
    expect(resolveItemIcon(byId.get("item.shield"))).toBe("/assets/items/game-icons/willdabeast-round-shield.svg");
    expect(resolveItemIcon(byId.get("item.plate-armor"))).toBe("/assets/items/fallback/armor.png");
    expect(resolveItemIcon(byId.get("item.cutlass-of-briggsy-kratch"))).toBe("/assets/items/fallback/weapon.png");
    expect(resolveItemIcon(byId.get("item.haint-hooch"))).toBe("/assets/items/fallback/potion.png");
    expect(inventoryItemIconUrl({ label: "Torch", item: null })).toBe("/assets/items/generated-pixel/equipment/torch.png");
    expect(inventoryItemIconUrl({ label: "Uncatalogued Curio", item: null })).toBe(GENERIC_ITEM_ICON);
  });
});

import { describe, it, expect } from "vitest";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { createTestApp, registerUser } from "./helpers.js";
import { characters } from "../src/db/schema.js";
import { loadPlaytest2Entries, seedPlaytest2Entries } from "../src/scripts/lib/seed-playtest2-core.js";

// Alpha's three characteristics (-5..5) - see rules/alpha/characteristics.ts.
const characteristics = { strength: 1, agility: 2, mind: 0 };
const playtest2RulesDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../rules/playtest2");

describe("characters", () => {
  it("creates a character from characteristics, with no derived stats yet", async () => {
    const { app } = await createTestApp();
    const { cookie } = await registerUser(app);

    const create = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: cookie,
      payload: {
        name: "Brand",
        characteristics,
        maxStamina: 10,
      },
    });
    expect(create.statusCode).toBe(201);
    const character = create.json();
    expect(character.strength).toBe(1);
    expect(character.agility).toBe(2);
    expect(character.mind).toBe(0);
    expect(character.classLevels).toEqual([]);
    expect(character.currentStamina).toBe(10);
    expect(character.maxStamina).toBe(10);
    expect(character.computed).toEqual({ speedPenalty: 0, isDead: false });

    const get = await app.inject({ method: "GET", url: `/api/characters/${character.id}`, cookies: cookie });
    expect(get.statusCode).toBe(200);
    expect(get.json().name).toBe("Brand");
  });

  it("rejects a species that isn't in the compendium, when one is supplied", async () => {
    const { app } = await createTestApp();
    const { cookie } = await registerUser(app);

    const create = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: cookie,
      payload: {
        name: "Nobody",
        speciesId: "not-a-real-species",
        characteristics,
      },
    });
    expect(create.statusCode).toBe(400);
  });

  it("rejects a background that isn't in the compendium, when one is supplied", async () => {
    const { app } = await createTestApp();
    const { cookie } = await registerUser(app);

    const create = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: cookie,
      payload: { name: "Nobody", backgroundId: "not-a-real-background", characteristics },
    });
    expect(create.statusCode).toBe(400);
  });

  it("applies a real Background's starting equipment (real item refs where they resolve) and the universal Knife/Rope/Rations onto a new character", async () => {
    const { app, db } = await createTestApp();
    seedPlaytest2Entries(db, loadPlaytest2Entries(playtest2RulesDir).entries);
    const { cookie } = await registerUser(app);

    const create = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: cookie,
      // Bodyguard: Strength 2, Stamina 9, equipment Ball bearings/Light Armor/Shield/Sword/Torch, no gold bonus, no pet.
      payload: { name: "Brand", backgroundId: "bodyguard", characteristics: { strength: 2, agility: 1, mind: 0 }, maxStamina: 9 },
    });
    expect(create.statusCode).toBe(201);
    const character = create.json();
    expect(character.backgroundId).toBe("bodyguard");
    // Only the universal 3d6 roll applies here - Bodyguard has no gold-coin equipment line.
    expect(character.currentGc).toBeGreaterThanOrEqual(3);
    expect(character.currentGc).toBeLessThanOrEqual(18);

    const inventory = await app.inject({ method: "GET", url: `/api/characters/${character.id}/inventory`, cookies: cookie });
    const items = inventory.json() as { label: string; itemId: string | null; quantity: number; item: { data: { category: string } } | null }[];
    expect(items.map((i) => i.label).sort()).toEqual(
      ["Ball bearings", "Knife", "Light Armor", "Ration", "Rope", "Shield", "Sword", "Torch"].sort(),
    );
    const knife = items.find((i) => i.label === "Knife")!;
    expect(knife.itemId).toBe("item.knife");
    expect(knife.item?.data.category).toBe("weapon");
    const sword = items.find((i) => i.label === "Sword")!;
    expect(sword.item?.data.category).toBe("weapon");
    const shield = items.find((i) => i.label === "Shield")!;
    expect(shield.item?.data.category).toBe("armor");
    const ration = items.find((i) => i.label === "Ration")!;
    expect(ration.quantity).toBe(6);
    // Not yet in the item compendium (only weapons/armor/ammo are) - still a real inventory row, just label-only.
    const torch = items.find((i) => i.label === "Torch")!;
    expect(torch.itemId).toBeNull();
    const traits = await app.inject({ method: "GET", url: `/api/characters/${character.id}/traits`, cookies: cookie });
    expect(traits.json().map((entry: { trait: { name: string } }) => entry.trait.name)).toContain("Interposing Arm");
  });

  it("adds a Background's gold-coin bonus to the universal 3d6 roll, and skips its pet grant entirely (no pet-ownership model yet)", async () => {
    const { app, db } = await createTestApp();
    seedPlaytest2Entries(db, loadPlaytest2Entries(playtest2RulesDir).entries);
    const { cookie } = await registerUser(app);

    // Merchant: 50 extra gold coins, no pet.
    const merchant = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: cookie,
      payload: { name: "Coin", backgroundId: "merchant", characteristics: { strength: 0, agility: 0, mind: 2 }, maxStamina: 7 },
    });
    expect(merchant.statusCode).toBe(201);
    expect(merchant.json().currentGc).toBeGreaterThanOrEqual(53);
    expect(merchant.json().currentGc).toBeLessThanOrEqual(68);

    // Knight: grants a "Riding horse (pet)" alongside real equipment - the pet must not turn into a bogus inventory row.
    const knight = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: cookie,
      payload: { name: "Sir Brand", backgroundId: "knight", characteristics: { strength: 2, agility: 1, mind: 0 }, maxStamina: 9 },
    });
    expect(knight.statusCode).toBe(201);
    const knightInventory = await app.inject({ method: "GET", url: `/api/characters/${knight.json().id}/inventory`, cookies: cookie });
    const knightLabels = (knightInventory.json() as { label: string }[]).map((i) => i.label);
    expect(knightLabels.some((l) => /horse/i.test(l))).toBe(false);
    expect(knightLabels).toContain("Greatsword");
  });

  it("rejects a class that isn't in the compendium, when one is supplied", async () => {
    const { app } = await createTestApp();
    const { cookie } = await registerUser(app);

    const create = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: cookie,
      payload: {
        name: "Nobody",
        characteristics,
        classLevels: [{ classId: "not-a-real-class", levels: 1 }],
      },
    });
    expect(create.statusCode).toBe(400);
  });

  it("lets the owner update current Stamina", async () => {
    const { app } = await createTestApp();
    const { cookie } = await registerUser(app);

    const create = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: cookie,
      payload: { name: "Brand", characteristics, maxStamina: 10 },
    });
    const characterId = create.json().id;

    const patch = await app.inject({
      method: "PATCH",
      url: `/api/characters/${characterId}`,
      cookies: cookie,
      payload: { currentStamina: 7 },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().currentStamina).toBe(7);
  });

  it("hides a character from users who are not the owner or campaign GM", async () => {
    const { app } = await createTestApp();
    const { cookie: ownerCookie } = await registerUser(app, { email: "owner@example.com" });
    const { cookie: strangerCookie } = await registerUser(app, { email: "stranger3@example.com" });

    const create = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: ownerCookie,
      payload: { name: "Brand", characteristics, maxStamina: 10 },
    });
    expect(create.statusCode).toBe(201);
    const characterId = create.json().id;

    const asStranger = await app.inject({
      method: "GET",
      url: `/api/characters/${characterId}`,
      cookies: strangerCookie,
    });
    expect(asStranger.statusCode).toBe(404);

    const patchAttempt = await app.inject({
      method: "PATCH",
      url: `/api/characters/${characterId}`,
      cookies: strangerCookie,
      payload: { currentStamina: 999 },
    });
    expect(patchAttempt.statusCode).toBe(404);
  });

  it("lets a campaign's GM view and edit a player's character (e.g. applying combat damage)", async () => {
    const { app } = await createTestApp();
    const { cookie: gmCookie } = await registerUser(app, { email: "gm3@example.com" });
    const { cookie: playerCookie } = await registerUser(app, { email: "player3@example.com" });

    const campaign = await app.inject({
      method: "POST",
      url: "/api/campaigns",
      cookies: gmCookie,
      payload: { name: "Shared Table" },
    });
    const campaignId = campaign.json().id;

    await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaignId}/members`,
      cookies: gmCookie,
      payload: { email: "player3@example.com", role: "player" },
    });

    const create = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: playerCookie,
      payload: { name: "Brand", campaignId, characteristics, maxStamina: 10 },
    });
    expect(create.statusCode).toBe(201);
    const characterId = create.json().id;

    const asGm = await app.inject({ method: "GET", url: `/api/characters/${characterId}`, cookies: gmCookie });
    expect(asGm.statusCode).toBe(200);

    const gmPatch = await app.inject({
      method: "PATCH",
      url: `/api/characters/${characterId}`,
      cookies: gmCookie,
      payload: { currentStamina: 1 },
    });
    expect(gmPatch.statusCode).toBe(200);
    expect(gmPatch.json().currentStamina).toBe(1);
  });

  it("refuses to attach a character to a campaign the owner isn't a member of", async () => {
    const { app } = await createTestApp();
    const { cookie: gmCookie } = await registerUser(app, { email: "gm4@example.com" });
    const { cookie: outsiderCookie } = await registerUser(app, { email: "outsider@example.com" });

    const campaign = await app.inject({
      method: "POST",
      url: "/api/campaigns",
      cookies: gmCookie,
      payload: { name: "Closed Table" },
    });
    const campaignId = campaign.json().id;

    const attempt = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: outsiderCookie,
      payload: { name: "Intruder", campaignId, characteristics },
    });
    expect(attempt.statusCode).toBe(403);
  });

  it("holds recovered XP until rest and grants each advancement threshold only once", async () => {
    const { app } = await createTestApp();
    const { cookie: gmCookie } = await registerUser(app, { email: "advance-gm@example.com" });
    const { cookie: playerCookie } = await registerUser(app, { email: "advance-player@example.com" });
    const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Growth" } });
    const campaignId = campaign.json().id;
    await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/members`, cookies: gmCookie, payload: { email: "advance-player@example.com", role: "player" } });
    const created = await app.inject({ method: "POST", url: "/api/characters", cookies: playerCookie, payload: { name: "Rook", campaignId, characteristics, maxStamina: 9 } });
    const id = created.json().id;

    const playerCheat = await app.inject({ method: "PATCH", url: `/api/characters/${id}`, cookies: playerCookie, payload: { totalXp: 5000 } });
    expect(playerCheat.statusCode).toBe(400);
    const playerAward = await app.inject({ method: "POST", url: `/api/characters/${id}/xp`, cookies: playerCookie, payload: { amount: 5000, reason: "Cheating" } });
    expect(playerAward.statusCode).toBe(403);

    const award = await app.inject({ method: "POST", url: `/api/characters/${id}/xp`, cookies: gmCookie, payload: { amount: 5000, reason: "Recovered the crypt hoard" } });
    expect(award.statusCode).toBe(201);
    expect(award.json()).toMatchObject({ pendingXp: 5000, unspentXp: 0, totalXp: 0 });

    const rest = await app.inject({ method: "POST", url: `/api/characters/${id}/rest`, cookies: playerCookie, payload: {} });
    expect(rest.statusCode).toBe(200);
    expect(rest.json()).toMatchObject({ pendingXp: 0, unspentXp: 5000, totalXp: 5000 });

    const state = await app.inject({ method: "GET", url: `/api/characters/${id}/advancement`, cookies: playerCookie });
    expect(state.json().availableExpertiseStaminaThresholds).toEqual([100, 500, 1250, 2250, 3500, 5000]);
    expect(state.json().availableCharacteristicThresholds).toEqual([5000]);

    const claim = await app.inject({ method: "POST", url: `/api/characters/${id}/advancement/claim`, cookies: playerCookie, payload: { track: "characteristic", threshold: 5000, choice: "strength" } });
    expect(claim.statusCode).toBe(201);
    expect(claim.json().character.strength).toBe(2);
    const duplicate = await app.inject({ method: "POST", url: `/api/characters/${id}/advancement/claim`, cookies: playerCookie, payload: { track: "characteristic", threshold: 5000, choice: "strength" } });
    expect(duplicate.statusCode).toBe(409);
  });

  it("tracks Background and advancement expertises, protects spending, and refreshes uses on rest", async () => {
    const { app, db } = await createTestApp();
    seedPlaytest2Entries(db, loadPlaytest2Entries(playtest2RulesDir).entries);
    const { cookie: gmCookie } = await registerUser(app, { email: "expertise-gm@example.com" });
    const { cookie: playerCookie } = await registerUser(app, { email: "expertise-player@example.com" });
    const { cookie: outsiderCookie } = await registerUser(app, { email: "expertise-outsider@example.com" });
    const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Expertise" } });
    const campaignId = campaign.json().id;
    await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/members`, cookies: gmCookie, payload: { email: "expertise-player@example.com", role: "player" } });
    const created = await app.inject({ method: "POST", url: "/api/characters", cookies: playerCookie, payload: { name: "Guard", backgroundId: "bodyguard", campaignId, characteristics: { strength: 2, agility: 1, mind: 0 }, maxStamina: 9 } });
    const id = created.json().id;

    let state = await app.inject({ method: "GET", url: `/api/characters/${id}/advancement`, cookies: playerCookie });
    expect(state.json().expertises.map((entry: { name: string; currentUses: number }) => [entry.name, entry.currentUses])).toEqual(expect.arrayContaining([["Endurance", 1], ["Search", 1], ["Slashing", 1]]));

    await app.inject({ method: "POST", url: `/api/characters/${id}/xp`, cookies: gmCookie, payload: { amount: 100, reason: "Recovered cache" } });
    await app.inject({ method: "POST", url: `/api/characters/${id}/rest`, cookies: playerCookie, payload: {} });
    await app.inject({ method: "POST", url: `/api/characters/${id}/advancement/claim`, cookies: playerCookie, payload: { track: "expertise_stamina", threshold: 100, choice: "expertise_3" } });

    const allocation = await app.inject({ method: "POST", url: `/api/characters/${id}/expertises`, cookies: playerCookie, payload: { name: "Endurance", uses: 2 } });
    expect(allocation.statusCode).toBe(201);
    expect(allocation.json().unallocatedExpertiseUses).toBe(1);
    expect(allocation.json().expertises.find((entry: { name: string }) => entry.name === "Endurance")).toMatchObject({ currentUses: 3, maxUses: 3, advancementUses: 2 });

    const enduranceId = allocation.json().expertises.find((entry: { name: string }) => entry.name === "Endurance").id;
    const forbidden = await app.inject({ method: "POST", url: `/api/characters/${id}/expertises/${enduranceId}/spend`, cookies: outsiderCookie, payload: { uses: 1 } });
    expect(forbidden.statusCode).toBe(404);
    const spend = await app.inject({ method: "POST", url: `/api/characters/${id}/expertises/${enduranceId}/spend`, cookies: playerCookie, payload: { uses: 1 } });
    expect(spend.json().currentUses).toBe(2);
    await app.inject({ method: "POST", url: `/api/characters/${id}/rest`, cookies: playerCookie, payload: {} });
    state = await app.inject({ method: "GET", url: `/api/characters/${id}/advancement`, cookies: playerCookie });
    expect(state.json().expertises.find((entry: { name: string }) => entry.name === "Endurance").currentUses).toBe(3);
  });

  it("buys only connected traits and spends unspent XP once", async () => {
    const { app, db } = await createTestApp();
    seedPlaytest2Entries(db, loadPlaytest2Entries(playtest2RulesDir).entries);
    const { cookie } = await registerUser(app, { email: "traits@example.com" });
    const created = await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: { name: "Guard", backgroundId: "bodyguard", characteristics: { strength: 2, agility: 1, mind: 0 }, maxStamina: 9 } });
    const id = created.json().id;
    await db.update(characters).set({ unspentXp: 2_000 }).where(eq(characters.id, id));
    const catalog = await app.inject({ method: "GET", url: "/api/compendium?type=trait", cookies: cookie });
    const armorTier2 = catalog.json().find((entry: { data: { tree: string; tier: number } }) => entry.data.tree === "Armor" && entry.data.tier === 2);
    const unrelated = catalog.json().find((entry: { data: { tree: string; tier: number } }) => entry.data.tree === "Alchemy" && entry.data.tier === 2);
    const blocked = await app.inject({ method: "POST", url: `/api/characters/${id}/traits`, cookies: cookie, payload: { traitId: unrelated.id } });
    expect(blocked.statusCode).toBe(409);
    const bought = await app.inject({ method: "POST", url: `/api/characters/${id}/traits`, cookies: cookie, payload: { traitId: armorTier2.id } });
    expect(bought.statusCode).toBe(201);
    expect(bought.json().remainingXp).toBe(1_000);
    const duplicate = await app.inject({ method: "POST", url: `/api/characters/${id}/traits`, cookies: cookie, payload: { traitId: armorTier2.id } });
    expect(duplicate.statusCode).toBe(409);
  });

  it("makes the tenth wound permanently fatal and gates retirement at 60,000 TXP", async () => {
    const { app, db } = await createTestApp();
    seedPlaytest2Entries(db, loadPlaytest2Entries(playtest2RulesDir).entries);
    const { cookie } = await registerUser(app, { email: "lifecycle@example.com" });
    const created = await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: { name: "Old Crow", characteristics, maxStamina: 10 } });
    const id = created.json().id;
    await db.update(characters).set({ woundedBackpackSlots: [0,1,2,3,4,5,6,7,8] }).where(eq(characters.id, id));
    const fatal = await app.inject({ method: "POST", url: `/api/characters/${id}/wounds`, cookies: cookie, payload: { slot: "backpack:9" } });
    expect(fatal.json()).toMatchObject({ lifecycleStatus: "dead", computed: { isDead: true } });
    const deadRest = await app.inject({ method: "POST", url: `/api/characters/${id}/rest`, cookies: cookie, payload: {} });
    expect(deadRest.statusCode).toBe(409);
    await app.inject({ method: "DELETE", url: `/api/characters/${id}/wounds/backpack:9`, cookies: cookie });
    const stillDead = await app.inject({ method: "GET", url: `/api/characters/${id}`, cookies: cookie });
    expect(stillDead.json().lifecycleStatus).toBe("dead");
    const offer = await app.inject({ method: "POST", url: `/api/characters/${id}/replacement-offer`, cookies: cookie, payload: {} });
    expect(offer.statusCode).toBe(201);
    expect(offer.json()).toMatchObject({ predecessorCharacterId: id, rollCount: 1 });
    expect(offer.json().backgroundIds).toHaveLength(1);
    const replacement = await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: { name: "Next Crow", backgroundId: offer.json().backgroundIds[0], replacementOfferId: offer.json().id, characteristics, maxStamina: 8 } });
    expect(replacement.statusCode).toBe(201);
    const reused = await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: { name: "Cheat", backgroundId: offer.json().backgroundIds[0], replacementOfferId: offer.json().id, characteristics, maxStamina: 8 } });
    expect(reused.statusCode).toBe(409);

    const retiree = await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: { name: "Veteran", characteristics, maxStamina: 10 } });
    const retireeId = retiree.json().id;
    const tooSoon = await app.inject({ method: "POST", url: `/api/characters/${retireeId}/retire`, cookies: cookie, payload: { benefit: "master_mentor" } });
    expect(tooSoon.statusCode).toBe(409);
    await db.update(characters).set({ totalXp: 60_000 }).where(eq(characters.id, retireeId));
    const retired = await app.inject({ method: "POST", url: `/api/characters/${retireeId}/retire`, cookies: cookie, payload: { benefit: "master_mentor" } });
    expect(retired.json()).toMatchObject({ lifecycleStatus: "retired", retirementBenefit: "master_mentor" });
  });

  it("deletes a character with spent expertises, a bought trait, and a replacement offer, instead of 500ing on the FK rows those leave behind", async () => {
    const { app, db } = await createTestApp();
    seedPlaytest2Entries(db, loadPlaytest2Entries(playtest2RulesDir).entries);
    const { cookie } = await registerUser(app, { email: "delete-fk@example.com" });
    const created = await app.inject({
      method: "POST",
      url: "/api/characters",
      cookies: cookie,
      payload: { name: "QA Test Crow", backgroundId: "bodyguard", characteristics: { strength: 2, agility: 1, mind: 0 }, maxStamina: 9 },
    });
    const id = created.json().id;

    // A characterExpertises row - spending one (the exact repro reported:
    // "spent one expertise use on it, then delete 500'd").
    const advancement = await app.inject({ method: "GET", url: `/api/characters/${id}/advancement`, cookies: cookie });
    const enduranceId = advancement.json().expertises.find((e: { name: string }) => e.name === "Endurance").id;
    const spend = await app.inject({ method: "POST", url: `/api/characters/${id}/expertises/${enduranceId}/spend`, cookies: cookie, payload: { uses: 1 } });
    expect(spend.statusCode).toBe(200);

    // A characterTraits row.
    await db.update(characters).set({ unspentXp: 2_000 }).where(eq(characters.id, id));
    const catalog = await app.inject({ method: "GET", url: "/api/compendium?type=trait", cookies: cookie });
    const armorTier2 = catalog.json().find((entry: { data: { tree: string; tier: number } }) => entry.data.tree === "Armor" && entry.data.tier === 2);
    const bought = await app.inject({ method: "POST", url: `/api/characters/${id}/traits`, cookies: cookie, payload: { traitId: armorTier2.id } });
    expect(bought.statusCode).toBe(201);

    // A replacementBackgroundOffers row referencing this character as
    // predecessorCharacterId - requires "dead" first.
    await db.update(characters).set({ woundedBackpackSlots: [0, 1, 2, 3, 4, 5, 6, 7, 8] }).where(eq(characters.id, id));
    await app.inject({ method: "POST", url: `/api/characters/${id}/wounds`, cookies: cookie, payload: { slot: "backpack:9" } });
    const offer = await app.inject({ method: "POST", url: `/api/characters/${id}/replacement-offer`, cookies: cookie, payload: {} });
    expect(offer.statusCode).toBe(201);

    const deleted = await app.inject({ method: "DELETE", url: `/api/characters/${id}`, cookies: cookie });
    expect(deleted.statusCode).toBe(204);
    const gone = await app.inject({ method: "GET", url: `/api/characters/${id}`, cookies: cookie });
    expect(gone.statusCode).toBe(404);
  });
});

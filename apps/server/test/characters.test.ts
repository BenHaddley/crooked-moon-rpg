import { describe, it, expect } from "vitest";
import { createTestApp, registerUser, validCharacterPayload } from "./helpers.js";

type App = Awaited<ReturnType<typeof createTestApp>>["app"];

async function campaignWith(app: App, prefix: string) {
  const { cookie: gmCookie } = await registerUser(app, { email: `gm-${prefix}@example.com` });
  const { cookie: playerCookie, user: player } = await registerUser(app, { email: `player-${prefix}@example.com` });
  const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "The Crooked Moon" } });
  const campaignId = campaign.json().id as string;
  await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/members`, cookies: gmCookie, payload: { email: `player-${prefix}@example.com`, role: "player" } });
  return { gmCookie, playerCookie, player, campaignId };
}

// An Ashborn wizard with the Cultist background: the Crooked Moon puts the
// origin increase on the species, and Ashborn picks a spellcasting ability.
const ashbornWizard = {
  name: "Vesk",
  speciesId: "ashborn",
  backgroundId: "cultist",
  classId: "wizard",
  abilityMethod: "point-buy",
  abilities: { strength: 8, dexterity: 14, constitution: 14, intelligence: 15, wisdom: 12, charisma: 8 },
  abilityIncreases: { intelligence: 2, dexterity: 1 },
  skillProficiencies: ["history", "investigation", "perception"],
  languages: ["Infernal", "Elvish", "Sylvan", "Abyssal"],
  choices: { speciesSpellcastingAbility: "intelligence" },
  cantrips: ["fire-bolt", "mage-hand", "light"],
  spells: ["magic-missile", "mage-armor", "detect-magic", "identify", "alarm", "burning-hands"],
  classEquipment: "B",
  backgroundEquipment: "B",
};

describe("characters", () => {
  it("creates a level 1 SRD character with the right derived numbers and starting kit", async () => {
    const { app } = await createTestApp();
    const { cookie } = await registerUser(app);
    const res = await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: validCharacterPayload({ classEquipment: "A" }) });
    expect(res.statusCode).toBe(201);
    const c = res.json();
    expect(c).toMatchObject({ strength: 17, constitution: 15, maxHp: 12, currentHp: 12, currencyGp: 54, speciesId: "species.dwarf", backgroundId: "background.soldier" });
    expect(c.classLevels).toEqual([{ classId: "class.fighter", levels: 1, subclassId: null }]);
    expect(c.savingThrowProficiencies).toEqual(["strength", "constitution"]);
    expect(c.skillProficiencies.sort()).toEqual(["athletics", "intimidation", "perception", "survival"]);
    expect(c.feats).toEqual([{ slug: "savage-attacker", source: "background", level: null, choices: {} }]);
    expect(c.computed).toMatchObject({ level: 1, proficiencyBonus: 2, armorClass: 16, speed: 30, initiativeBonus: 1, passivePerception: 13, darkvision: 120 });
    expect(c.computed.savingThrowBonuses).toMatchObject({ strength: 5, constitution: 4, dexterity: 1 });
    expect(c.computed.hitDice).toEqual({ d10: 1 });

    const inventory = await app.inject({ method: "GET", url: `/api/characters/${c.id}/inventory`, cookies: cookie });
    const byLabel = Object.fromEntries(inventory.json().map((i: { label: string }) => [i.label, i]));
    expect(byLabel["Chain Mail"]).toMatchObject({ itemId: "item.chain-mail", equipped: true });
    expect(byLabel["Javelins"]).toMatchObject({ itemId: "item.javelin", quantity: 8 });
    expect(byLabel["Dungeoneer's Pack"]).toMatchObject({ itemId: "item.dungeoneers-pack", equipped: false });
  });

  it("creates a Crooked Moon species and background character with spells", async () => {
    const { app } = await createTestApp();
    const { cookie } = await registerUser(app);
    const res = await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: ashbornWizard });
    expect(res.statusCode, res.body).toBe(201);
    const c = res.json();
    expect(c).toMatchObject({ intelligence: 17, dexterity: 15, maxHp: 8 });
    expect(c.skillProficiencies.sort()).toEqual(["arcana", "history", "investigation", "perception"]);
    expect(c.languageProficiencies).toContain("Common");
    expect(c.toolProficiencies).toContain("Calligrapher's Supplies");
    expect(c.feats[0].slug).toBe("cult-initiate");
    expect(c.preparedSpells).toEqual(["magic-missile", "mage-armor", "detect-magic", "identify"]);
    expect(c.knownSpells).toHaveLength(9);
    expect(c.computed.size).toBe("Small");
    expect(c.computed.alwaysPreparedSpells).toEqual(["minor-illusion"]);
    expect(c.computed.spellSlotMaxima).toEqual({ "1": 2 });
    expect(c.spellSlotsRemaining).toEqual({ "1": 2 });
    expect(c.computed.spellcasting[0]).toMatchObject({ classId: "class.wizard", ability: "intelligence", saveDc: 13, attackBonus: 5, cantripsKnown: 3, preparedSpells: 4 });
  });

  it("asks an SRD Human for a size, an extra skill and the Versatile origin feat", async () => {
    const { app } = await createTestApp();
    const { cookie } = await registerUser(app);
    const human = (choices: Record<string, unknown>, skills = ["perception", "survival", "stealth"]) =>
      app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: validCharacterPayload({ speciesId: "human", skillProficiencies: skills, choices }) });
    expect((await human({ speciesFeat: "alert" })).json().error).toMatch(/Choose a size/);
    expect((await human({ size: "Medium" })).json().error).toMatch(/origin feat for Human/);
    expect((await human({ size: "Medium", speciesFeat: "alert" }, ["perception", "survival"])).json().error).toMatch(/Choose 3 skills/);
    const ok = await human({ size: "Small", speciesFeat: "alert" });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json().feats.map((f: { slug: string }) => f.slug)).toEqual(["savage-attacker", "alert"]);
    expect(ok.json().computed).toMatchObject({ size: "Small", initiativeBonus: 3 }); // Dex +1, Alert adds PB
  });

  it("rejects invalid creation choices", async () => {
    const { app } = await createTestApp();
    const { cookie } = await registerUser(app);
    const attempt = (overrides: Record<string, unknown>) => app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: validCharacterPayload(overrides) });
    for (const [overrides, message] of [
      [{ speciesId: "nope" }, /Unknown species/],
      [{ backgroundId: "nope" }, /Unknown background/],
      [{ classId: "nope" }, /Unknown class/],
      [{ abilityMethod: "point-buy", abilities: { strength: 15, dexterity: 15, constitution: 15, intelligence: 15, wisdom: 8, charisma: 8 } }, /Point buy costs/],
      [{ abilities: { strength: 15, dexterity: 15, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 } }, /Standard array/],
      [{ abilityIncreases: { wisdom: 2, strength: 1 } }, /can't increase wisdom/],
      [{ abilityIncreases: { strength: 2, constitution: 2 } }, /\+2 and \+1/],
      [{ skillProficiencies: ["perception", "arcana"] }, /skill choices/],
      [{ skillProficiencies: ["perception"] }, /Choose 2 skills/],
      [{ cantrips: ["fire-bolt"] }, /don't cast spells/],
      [{ classId: "wizard", skillProficiencies: ["arcana", "history"], classEquipment: "C" }, /Wizard equipment has no option C/],
    ] as const) {
      const res = await attempt(overrides as Record<string, unknown>);
      expect(res.statusCode, JSON.stringify(overrides)).toBe(400);
      expect(res.json().error).toMatch(message);
    }
    const offList = await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: { ...ashbornWizard, cantrips: ["sacred-flame"] } });
    expect(offList.json().error).toMatch(/isn't on the Wizard spell list/);
    const noAbility = await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: { ...ashbornWizard, choices: {} } });
    expect(noAbility.json().error).toMatch(/spellcasting ability/);
  });

  it("hides characters from strangers, lets the GM manage them, and checks campaign membership", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, campaignId } = await campaignWith(app, "privacy");
    const { cookie: strangerCookie } = await registerUser(app, { email: "stranger@example.com" });
    const created = await app.inject({ method: "POST", url: "/api/characters", cookies: playerCookie, payload: validCharacterPayload({ campaignId }) });
    const id = created.json().id;
    expect((await app.inject({ method: "GET", url: `/api/characters/${id}`, cookies: strangerCookie })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: `/api/characters/${id}`, cookies: gmCookie })).statusCode).toBe(200);
    const gmEdit = await app.inject({ method: "PATCH", url: `/api/characters/${id}`, cookies: gmCookie, payload: { currentHp: 4, heroicInspiration: true } });
    expect(gmEdit.json()).toMatchObject({ currentHp: 4, heroicInspiration: true });
    const strangerCampaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: strangerCookie, payload: { name: "Elsewhere" } });
    const moved = await app.inject({ method: "PATCH", url: `/api/characters/${id}`, cookies: playerCookie, payload: { campaignId: strangerCampaign.json().id } });
    expect(moved.statusCode).toBe(403);
    const notMember = await app.inject({ method: "POST", url: "/api/characters", cookies: strangerCookie, payload: validCharacterPayload({ campaignId }) });
    expect(notMember.statusCode).toBe(403);
  });

  it("levels up with XP, a subclass at 3 and a feat at 4, and enforces multiclass prerequisites", async () => {
    const { app } = await createTestApp();
    const { gmCookie, playerCookie, campaignId } = await campaignWith(app, "level");
    const id = (await app.inject({ method: "POST", url: "/api/characters", cookies: playerCookie, payload: validCharacterPayload({ campaignId }) })).json().id;
    const levelUp = (payload: Record<string, unknown>, cookie = playerCookie) => app.inject({ method: "POST", url: `/api/characters/${id}/level-up`, cookies: cookie, payload: { classId: "fighter", ...payload } });

    expect((await levelUp({})).statusCode).toBe(403); // no XP yet
    expect((await app.inject({ method: "POST", url: `/api/characters/${id}/xp`, cookies: playerCookie, payload: { amount: 9000 } })).statusCode).toBe(403);
    const xp = await app.inject({ method: "POST", url: `/api/characters/${id}/xp`, cookies: gmCookie, payload: { amount: 2700 } });
    expect(xp.json().computed).toMatchObject({ canLevelUp: true, nextLevelXp: 300 });

    const l2 = await levelUp({});
    expect(l2.json()).toMatchObject({ hpGained: 8, character: { maxHp: 20 } });
    const options = await app.inject({ method: "GET", url: `/api/characters/${id}/level-up-options?classId=fighter`, cookies: playerCookie });
    expect(options.json()).toMatchObject({ newClassLevel: 3, featKind: null });
    expect(options.json().subclassOptions.map((s: { id: string }) => s.id).sort()).toEqual(["subclass.barrow-guard", "subclass.champion"]);
    expect((await levelUp({})).json().error).toMatch(/Choose a Fighter subclass/);
    expect((await levelUp({ subclassId: "college-of-whistles" })).json().error).toMatch(/isn't a Fighter subclass/);
    const l3 = await levelUp({ subclassId: "barrow-guard" });
    expect(l3.json().character.classLevels).toEqual([{ classId: "class.fighter", levels: 3, subclassId: "subclass.barrow-guard" }]);

    expect((await levelUp({})).json().error).toMatch(/Choose a feat/);
    expect((await levelUp({ feat: { slug: "ability-score-improvement", abilityIncreases: { strength: 3 } } })).statusCode).toBe(400);
    const l4 = await levelUp({ feat: { slug: "ability-score-improvement", abilityIncreases: { strength: 1, constitution: 1 } } });
    // Con 15 -> 16: +3 this level, and +1 for each of the three earlier levels.
    expect(l4.json()).toMatchObject({ hpGained: 12, character: { strength: 18, constitution: 16, maxHp: 40, computed: { level: 4 } } });

    await app.inject({ method: "POST", url: `/api/characters/${id}/xp`, cookies: gmCookie, payload: { amount: 4000 } });
    const multiclass = await levelUp({ classId: "wizard" });
    expect(multiclass.json().error).toMatch(/needs 13\+ in intelligence/);
  });

  it("tracks damage, death saves, healing and rests", async () => {
    const { app } = await createTestApp();
    const { cookie } = await registerUser(app);
    const id = (await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: validCharacterPayload() })).json().id;
    const post = (path: string, payload: Record<string, unknown> = {}) => app.inject({ method: "POST", url: `/api/characters/${id}/${path}`, cookies: cookie, payload });

    expect((await post("temporary-hp", { amount: 3 })).json().temporaryHp).toBe(3);
    const hurt = await post("damage", { amount: 8 });
    expect(hurt.json()).toMatchObject({ temporaryHp: 0, currentHp: 7 });
    const rest = await post("short-rest", { hitDice: { d10: 1 } });
    expect(rest.json().character.computed.hitDiceRemaining).toEqual({ d10: 0 });
    expect(rest.json().character.currentHp).toBe(Math.min(12, 7 + rest.json().healed));
    expect((await post("short-rest", { hitDice: { d10: 1 } })).statusCode).toBe(400);

    const down = await post("damage", { amount: rest.json().character.currentHp + 5 });
    expect(down.json()).toMatchObject({ currentHp: 0, lifecycleStatus: "active", computed: { isDying: true } });
    const save = await post("death-save");
    expect(["success", "failure", "regain", "dead", "stable"]).toContain(save.json().result);
    const healed = await post("heal", { amount: 5 });
    // A natural 20 on the save already brought the character back to 1 HP.
    expect(healed.json()).toMatchObject({ currentHp: save.json().character.currentHp + 5, deathSaveFailures: 0, deathSaveSuccesses: 0 });

    const longRest = await post("long-rest");
    expect(longRest.json()).toMatchObject({ currentHp: 12, hitDiceUsed: {}, computed: { hitDiceRemaining: { d10: 1 } } });

    const massive = await post("damage", { amount: 24 });
    expect(massive.json()).toMatchObject({ currentHp: 0, lifecycleStatus: "dead", computed: { isDead: true } });
    expect((await post("heal", { amount: 5 })).statusCode).toBe(409);
  });

  it("spends and recovers spell slots", async () => {
    const { app } = await createTestApp();
    const { cookie } = await registerUser(app);
    const id = (await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: ashbornWizard })).json().id;
    const spend = () => app.inject({ method: "POST", url: `/api/characters/${id}/spell-slots`, cookies: cookie, payload: { level: 1 } });
    expect((await spend()).json().spellSlotsRemaining).toEqual({ "1": 1 });
    await spend();
    expect((await spend()).statusCode).toBe(409);
    const rested = await app.inject({ method: "POST", url: `/api/characters/${id}/long-rest`, cookies: cookie });
    expect(rested.json().spellSlotsRemaining).toEqual({ "1": 2 });
  });

  it("manages inventory: add, equip, attune (max 3), use and delete", async () => {
    const { app } = await createTestApp();
    const { cookie } = await registerUser(app);
    const id = (await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: validCharacterPayload() })).json().id;
    const add = (payload: Record<string, unknown>) => app.inject({ method: "POST", url: `/api/characters/${id}/inventory`, cookies: cookie, payload });

    const shield = await add({ itemId: "item.shield" });
    expect(shield.json()).toMatchObject({ label: "Shield", weight: 6, equipped: false });
    await app.inject({ method: "PATCH", url: `/api/characters/${id}/inventory/${shield.json().id}`, cookies: cookie, payload: { equipped: true } });
    const sheet = await app.inject({ method: "GET", url: `/api/characters/${id}`, cookies: cookie });
    expect(sheet.json().computed.armorClass).toBe(18); // chain mail 16 + shield 2

    const potion = await add({ itemId: "item.potion-of-healing", quantity: 2 });
    await app.inject({ method: "POST", url: `/api/characters/${id}/inventory/${potion.json().id}/use`, cookies: cookie });
    const afterUse = await app.inject({ method: "GET", url: `/api/characters/${id}/inventory`, cookies: cookie });
    expect(afterUse.json().find((i: { id: string }) => i.id === potion.json().id).quantity).toBe(1);

    const rings = [];
    for (let i = 0; i < 4; i += 1) rings.push((await add({ label: `Ring ${i}` })).json().id);
    for (let i = 0; i < 3; i += 1) {
      expect((await app.inject({ method: "PATCH", url: `/api/characters/${id}/inventory/${rings[i]}`, cookies: cookie, payload: { attuned: true } })).statusCode).toBe(200);
    }
    expect((await app.inject({ method: "PATCH", url: `/api/characters/${id}/inventory/${rings[3]}`, cookies: cookie, payload: { attuned: true } })).statusCode).toBe(409);
    expect((await app.inject({ method: "DELETE", url: `/api/characters/${id}/inventory/${rings[3]}`, cookies: cookie })).statusCode).toBe(204);
    expect((await add({ itemId: "item.not-a-thing" })).statusCode).toBe(400);
  });

  it("duplicates and deletes a character", async () => {
    const { app } = await createTestApp();
    const { cookie } = await registerUser(app);
    const id = (await app.inject({ method: "POST", url: "/api/characters", cookies: cookie, payload: validCharacterPayload() })).json().id;
    const copy = await app.inject({ method: "POST", url: `/api/characters/${id}/duplicate`, cookies: cookie });
    expect(copy.json()).toMatchObject({ name: "Brannoc Copy", maxHp: 12, classLevels: [{ classId: "class.fighter", levels: 1 }] });
    expect((await app.inject({ method: "DELETE", url: `/api/characters/${id}`, cookies: cookie })).statusCode).toBe(204);
    const list = await app.inject({ method: "GET", url: "/api/characters", cookies: cookie });
    expect(list.json().map((c: { name: string }) => c.name)).toEqual(["Brannoc Copy"]);
  });
});

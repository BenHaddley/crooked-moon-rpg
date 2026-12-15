import type { FastifyInstance, FastifyReply } from "fastify";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  AddInventoryItemInputSchema,
  ApplyConditionInputSchema,
  AwardXpInputSchema,
  CreateCharacterInputSchema,
  DamageInputSchema,
  DropItemInputSchema,
  HealInputSchema,
  LevelUpInputSchema,
  MAX_ATTUNED_ITEMS,
  ShortRestInputSchema,
  TemporaryHpInputSchema,
  UpdateCharacterInputSchema,
  UpdateInventoryItemInputSchema,
  type CharacterSheet,
  type CharacterWithClasses,
} from "@crooked-moon/schema";
import { campaignMembers, characterClassLevels, characterConditions, characterInventoryItems, characters, tokens } from "../db/schema.js";
import { requireAuth } from "../auth/plugin.js";
import { resolveItemDefinition } from "../services/items.js";
import { dropInventoryItemToScene, loadCharacterSheet, loadCharacterWithClasses, loadInventory } from "../services/characters.js";
import { broadcastCharacterUpdate, broadcastToScene } from "./game-socket.js";
import { ContentRepo, classData, itemData, subclassData } from "../rules/dnd/content.js";
import { RulesError, buildNewCharacter } from "../rules/dnd/creation.js";
import { grantsFeatAt, levelUp } from "../rules/dnd/level-up.js";
import { applyDamage, applyHealing, applyTemporaryHp, rollDeathSave, spendHitDice } from "../rules/dnd/hit-points.js";
import { cantripsKnown, maxSpellLevelForClass, preparedSpellCount } from "../rules/dnd/spellcasting.js";
import { computeSheet, loadSheetContext } from "../rules/dnd/sheet.js";
import { abilityModifier, nextLevelXp } from "../rules/dnd/core.js";

// Owner or the campaign's GM.
export async function canManage(fastify: FastifyInstance, userId: string, character: Pick<CharacterWithClasses, "ownerUserId" | "campaignId">): Promise<boolean> {
  if (character.ownerUserId === userId) return true;
  if (!character.campaignId) return false;
  const [membership] = await fastify.db
    .select()
    .from(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, character.campaignId), eq(campaignMembers.userId, userId)))
    .limit(1);
  return membership?.role === "gm";
}

async function isCampaignGm(fastify: FastifyInstance, userId: string, campaignId: string | null): Promise<boolean> {
  if (!campaignId) return false;
  const [membership] = await fastify.db
    .select()
    .from(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.userId, userId)))
    .limit(1);
  return membership?.role === "gm";
}

function rulesErrorReply(reply: FastifyReply, err: unknown) {
  if (err instanceof RulesError) return reply.code(err.statusCode).send({ error: err.message });
  throw err;
}

export default async function characterRoutes(fastify: FastifyInstance) {
  // Loads a character the requester may manage, or sends 404.
  async function managed(request: { user?: { id: string } | null; params: unknown }, reply: FastifyReply) {
    const { id } = request.params as { id: string };
    const character = await loadCharacterWithClasses(fastify, id);
    if (!character || !(await canManage(fastify, request.user!.id, character))) {
      void reply.code(404).send({ error: "Character not found" });
      return null;
    }
    return character;
  }

  async function changed(reply: FastifyReply, id: string, code = 200) {
    const sheet = await loadCharacterSheet(fastify, id);
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.code(code).send(sheet);
  }

  const touch = () => new Date().toISOString();

  fastify.post("/api/characters", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = CreateCharacterInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const input = parsed.data;
    if (input.campaignId) {
      const [membership] = await fastify.db
        .select()
        .from(campaignMembers)
        .where(and(eq(campaignMembers.campaignId, input.campaignId), eq(campaignMembers.userId, request.user!.id)))
        .limit(1);
      if (!membership) return reply.code(403).send({ error: "You are not a member of that campaign" });
    }

    let built;
    try {
      built = await buildNewCharacter(input, new ContentRepo(fastify.db));
    } catch (err) {
      return rulesErrorReply(reply, err);
    }
    const { values } = built;
    const id = randomUUID();
    const now = touch();
    fastify.db.transaction((tx) => {
      tx.insert(characters).values({
        id,
        ownerUserId: request.user!.id,
        campaignId: input.campaignId ?? null,
        name: input.name,
        image: input.image ?? null,
        speciesId: values.speciesId,
        backgroundId: values.backgroundId,
        ...values.abilities,
        currentHp: values.maxHp,
        maxHp: values.maxHp,
        currencyGp: values.currencyGp,
        savingThrowProficiencies: values.savingThrowProficiencies,
        skillProficiencies: values.skillProficiencies,
        languageProficiencies: values.languageProficiencies,
        toolProficiencies: values.toolProficiencies,
        weaponProficiencies: values.weaponProficiencies,
        armorTraining: values.armorTraining,
        feats: values.feats,
        knownSpells: values.knownSpells,
        preparedSpells: values.preparedSpells,
        spellSlotsRemaining: values.spellSlotsRemaining,
        creationChoices: values.creationChoices,
        alignment: input.alignment ?? null,
        createdAt: now,
        updatedAt: now,
      }).run();
      tx.insert(characterClassLevels).values({ id: randomUUID(), characterId: id, classId: built.classId, levels: 1, position: 0 }).run();
      built.items.forEach((item, i) => {
        tx.insert(characterInventoryItems).values({ id: randomUUID(), characterId: id, itemId: item.itemId, label: item.label.slice(0, 80), quantity: item.quantity, weight: item.weight, equipped: item.equip ?? false, sortOrder: i }).run();
      });
    });
    return reply.code(201).send(await loadCharacterSheet(fastify, id));
  });

  fastify.get("/api/characters", { preHandler: requireAuth }, async (request, reply) => {
    const rows = await fastify.db.select({ id: characters.id }).from(characters).where(eq(characters.ownerUserId, request.user!.id));
    const content = new ContentRepo(fastify.db);
    const sheets = await Promise.all(rows.map((row) => loadCharacterSheet(fastify, row.id, content)));
    return reply.send(sheets.filter((c): c is CharacterSheet => c !== null));
  });

  fastify.get("/api/characters/:id", { preHandler: requireAuth }, async (request, reply) => {
    const character = await managed(request, reply);
    if (!character) return;
    return reply.send(await loadCharacterSheet(fastify, character.id));
  });

  fastify.post("/api/characters/:id/duplicate", { preHandler: requireAuth }, async (request, reply) => {
    const character = await managed(request, reply);
    if (!character) return;
    const [row] = await fastify.db.select().from(characters).where(eq(characters.id, character.id)).limit(1);
    const copyId = randomUUID();
    const now = touch();
    const inventory = await fastify.db.select().from(characterInventoryItems).where(eq(characterInventoryItems.characterId, character.id));
    fastify.db.transaction((tx) => {
      tx.insert(characters).values({ ...row!, id: copyId, ownerUserId: request.user!.id, campaignId: null, name: `${row!.name} Copy`.slice(0, 80), lifecycleStatus: "active", createdAt: now, updatedAt: now }).run();
      character.classLevels.forEach((cl, position) => {
        tx.insert(characterClassLevels).values({ id: randomUUID(), characterId: copyId, classId: cl.classId, levels: cl.levels, subclassId: cl.subclassId, position }).run();
      });
      for (const item of inventory) tx.insert(characterInventoryItems).values({ ...item, id: randomUUID(), characterId: copyId }).run();
    });
    return reply.code(201).send(await loadCharacterSheet(fastify, copyId));
  });

  fastify.delete("/api/characters/:id", { preHandler: requireAuth }, async (request, reply) => {
    const character = await managed(request, reply);
    if (!character) return;
    const id = character.id;
    fastify.db.transaction((tx) => {
      tx.update(tokens).set({ characterId: null }).where(eq(tokens.characterId, id)).run();
      tx.delete(characterInventoryItems).where(eq(characterInventoryItems.characterId, id)).run();
      tx.delete(characterConditions).where(eq(characterConditions.characterId, id)).run();
      tx.delete(characterClassLevels).where(eq(characterClassLevels.characterId, id)).run();
      tx.delete(characters).where(eq(characters.id, id)).run();
    });
    return reply.code(204).send();
  });

  fastify.patch("/api/characters/:id", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = UpdateCharacterInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await managed(request, reply);
    if (!character) return;

    // Moving a character between campaigns is the owner's decision, and
    // only into a campaign they belong to.
    if (parsed.data.campaignId !== undefined) {
      if (character.ownerUserId !== request.user!.id) return reply.code(403).send({ error: "Only this character's owner can change its campaign" });
      if (parsed.data.campaignId) {
        const [membership] = await fastify.db
          .select()
          .from(campaignMembers)
          .where(and(eq(campaignMembers.campaignId, parsed.data.campaignId), eq(campaignMembers.userId, request.user!.id)))
          .limit(1);
        if (!membership) return reply.code(403).send({ error: "You are not a member of that campaign" });
      }
    }
    const update = { ...parsed.data };
    if (update.currentHp !== undefined) update.currentHp = Math.min(update.currentHp, update.maxHp ?? character.maxHp);
    await fastify.db.update(characters).set({ ...update, updatedAt: touch() }).where(eq(characters.id, character.id));
    return changed(reply, character.id);
  });

  // What the next level in a class involves, for the level-up dialog.
  fastify.get("/api/characters/:id/level-up-options", { preHandler: requireAuth }, async (request, reply) => {
    const character = await managed(request, reply);
    if (!character) return;
    const { classId } = request.query as { classId?: string };
    const content = new ContentRepo(fastify.db);
    const klass = await content.get("class", classId ?? character.classLevels[0]?.classId);
    if (!klass) return reply.code(400).send({ error: "Unknown class" });
    const data = classData(klass);
    const current = character.classLevels.find((cl) => cl.classId === klass.id)?.levels ?? 0;
    const next = current + 1;
    const subclasses = next === data.subclassLevel ? (await content.list("subclass")).filter((s) => subclassData(s).class === klass.slug).map((s) => ({ id: s.id, name: s.name, source: s.data.source })) : [];
    const leveledGain = klass.slug === "wizard" ? 2 : Math.max(0, preparedSpellCount(data, next) - preparedSpellCount(data, current));
    return reply.send({
      classId: klass.id,
      className: klass.name,
      newClassLevel: next,
      multiclass: current === 0,
      hitDie: data.hitDie,
      averageHp: Math.max(1, Math.floor(data.hitDie / 2) + 1 + abilityModifier(character.constitution)),
      subclassOptions: subclasses,
      featKind: grantsFeatAt(data, next),
      newFeatures: data.features.filter((f) => (f.levels ?? (f.level ? [f.level] : [])).includes(next)).map((f) => f.name),
      newCantrips: Math.max(0, cantripsKnown(data, next) - cantripsKnown(data, current)),
      newSpells: data.casterType === "none" ? 0 : leveledGain,
      maxSpellLevel: maxSpellLevelForClass(data, next),
    });
  });

  fastify.post("/api/characters/:id/level-up", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = LevelUpInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await managed(request, reply);
    if (!character) return;
    // Players level up once they have the XP; the GM can always level a
    // character (milestone levelling).
    const level = character.classLevels.reduce((sum, cl) => sum + cl.levels, 0);
    const needed = nextLevelXp(level);
    if (needed !== null && character.experiencePoints < needed && !(await isCampaignGm(fastify, request.user!.id, character.campaignId)) && character.campaignId) {
      return reply.code(403).send({ error: `${needed} XP is needed for level ${level + 1}; your GM can level you up for a milestone` });
    }
    let result;
    try {
      result = await levelUp(character, parsed.data, new ContentRepo(fastify.db));
    } catch (err) {
      return rulesErrorReply(reply, err);
    }
    const id = character.id;
    fastify.db.transaction((tx) => {
      tx.update(characters).set({
        ...result.abilities,
        maxHp: result.maxHp,
        currentHp: result.currentHp,
        feats: result.feats,
        knownSpells: result.knownSpells,
        preparedSpells: result.preparedSpells,
        spellSlotsRemaining: result.spellSlotsRemaining,
        skillProficiencies: result.skillProficiencies,
        armorTraining: result.armorTraining,
        weaponProficiencies: result.weaponProficiencies,
        toolProficiencies: result.toolProficiencies,
        updatedAt: touch(),
      }).where(eq(characters.id, id)).run();
      tx.delete(characterClassLevels).where(eq(characterClassLevels.characterId, id)).run();
      result.classLevels.forEach((cl, position) => {
        tx.insert(characterClassLevels).values({ id: randomUUID(), characterId: id, classId: cl.classId, levels: cl.levels, subclassId: cl.subclassId, position }).run();
      });
    });
    const sheet = await loadCharacterSheet(fastify, id);
    void broadcastCharacterUpdate(fastify, id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.send({ character: sheet, hpGained: result.hpGained, hitDieRoll: result.hitDieRoll });
  });

  // Award XP: the campaign's GM only (or the owner of a campaign-less character).
  fastify.post("/api/characters/:id/xp", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = AwardXpInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await managed(request, reply);
    if (!character) return;
    const gm = await isCampaignGm(fastify, request.user!.id, character.campaignId);
    if (!gm && character.campaignId) return reply.code(403).send({ error: "Only the GM awards experience" });
    await fastify.db.update(characters).set({ experiencePoints: character.experiencePoints + parsed.data.amount, updatedAt: touch() }).where(eq(characters.id, character.id));
    return changed(reply, character.id);
  });

  fastify.post("/api/characters/:id/short-rest", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = ShortRestInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await managed(request, reply);
    if (!character) return;
    const content = new ContentRepo(fastify.db);
    const sheet = computeSheet(character, await loadInventory(fastify, character.id), await loadSheetContext(content, character));
    let spent;
    try {
      spent = spendHitDice(parsed.data.hitDice, sheet.hitDiceRemaining, character.constitution);
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
    const hitDiceUsed = { ...character.hitDiceUsed };
    for (const [die, n] of Object.entries(spent.used)) hitDiceUsed[die] = (hitDiceUsed[die] ?? 0) + n;
    const slots = { ...character.spellSlotsRemaining };
    if (sheet.spellSlotMaxima.pact) slots.pact = sheet.spellSlotMaxima.pact; // Pact Magic recovers on a Short Rest.
    const healed = character.currentHp > 0 || spent.healed > 0 ? applyHealing(character, spent.healed) : character;
    await fastify.db.update(characters).set({ currentHp: healed.currentHp, deathSaveSuccesses: healed.deathSaveSuccesses, deathSaveFailures: healed.deathSaveFailures, hitDiceUsed, spellSlotsRemaining: slots, updatedAt: touch() }).where(eq(characters.id, character.id));
    const updated = await loadCharacterSheet(fastify, character.id);
    void broadcastCharacterUpdate(fastify, character.id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.send({ character: updated, rolls: spent.rolls, healed: spent.healed });
  });

  // 2024 Long Rest: all HP and Hit Point Dice back, all spell slots back,
  // Temporary HP end, Exhaustion drops by 1.
  fastify.post("/api/characters/:id/long-rest", { preHandler: requireAuth }, async (request, reply) => {
    const character = await managed(request, reply);
    if (!character) return;
    if (character.lifecycleStatus === "dead") return reply.code(409).send({ error: "This character is dead" });
    const content = new ContentRepo(fastify.db);
    const sheet = computeSheet(character, await loadInventory(fastify, character.id), await loadSheetContext(content, character));
    await fastify.db.update(characters).set({
      currentHp: character.maxHp,
      temporaryHp: 0,
      deathSaveSuccesses: 0,
      deathSaveFailures: 0,
      hitDiceUsed: {},
      spellSlotsRemaining: sheet.spellSlotMaxima,
      exhaustion: Math.max(0, character.exhaustion - 1),
      updatedAt: touch(),
    }).where(eq(characters.id, character.id));
    return changed(reply, character.id);
  });

  fastify.post("/api/characters/:id/damage", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = DamageInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await managed(request, reply);
    if (!character) return;
    const out = applyDamage(character, parsed.data.amount, { critical: parsed.data.critical, isCharacter: true });
    await fastify.db.update(characters).set({
      currentHp: out.currentHp,
      temporaryHp: out.temporaryHp,
      deathSaveSuccesses: out.deathSaveSuccesses,
      deathSaveFailures: out.deathSaveFailures,
      lifecycleStatus: out.killed ? "dead" : character.lifecycleStatus,
      updatedAt: touch(),
    }).where(eq(characters.id, character.id));
    return changed(reply, character.id);
  });

  fastify.post("/api/characters/:id/heal", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = HealInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await managed(request, reply);
    if (!character) return;
    if (character.lifecycleStatus === "dead") return reply.code(409).send({ error: "This character is dead" });
    const out = applyHealing(character, parsed.data.amount);
    await fastify.db.update(characters).set({ currentHp: out.currentHp, deathSaveSuccesses: out.deathSaveSuccesses, deathSaveFailures: out.deathSaveFailures, updatedAt: touch() }).where(eq(characters.id, character.id));
    return changed(reply, character.id);
  });

  fastify.post("/api/characters/:id/temporary-hp", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = TemporaryHpInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await managed(request, reply);
    if (!character) return;
    await fastify.db.update(characters).set({ temporaryHp: applyTemporaryHp(character, parsed.data.amount).temporaryHp, updatedAt: touch() }).where(eq(characters.id, character.id));
    return changed(reply, character.id);
  });

  fastify.post("/api/characters/:id/death-save", { preHandler: requireAuth }, async (request, reply) => {
    const character = await managed(request, reply);
    if (!character) return;
    if (character.currentHp > 0 || character.lifecycleStatus === "dead") return reply.code(409).send({ error: "Death saves are only rolled at 0 Hit Points" });
    if (character.deathSaveSuccesses >= 3) return reply.code(409).send({ error: "This character is already stable" });
    const out = rollDeathSave(character);
    await fastify.db.update(characters).set({
      currentHp: out.currentHp,
      deathSaveSuccesses: out.deathSaveSuccesses,
      deathSaveFailures: out.deathSaveFailures,
      lifecycleStatus: out.result === "dead" ? "dead" : character.lifecycleStatus,
      updatedAt: touch(),
    }).where(eq(characters.id, character.id));
    const sheet = await loadCharacterSheet(fastify, character.id);
    void broadcastCharacterUpdate(fastify, character.id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.send({ character: sheet, roll: out.roll, result: out.result });
  });

  // Spend (or regain, with { level, delta }) a spell slot.
  fastify.post("/api/characters/:id/spell-slots", { preHandler: requireAuth }, async (request, reply) => {
    const body = request.body as { level?: string | number; delta?: number } | undefined;
    const key = String(body?.level ?? "");
    const delta = Number(body?.delta ?? -1);
    if (!/^([1-9]|pact)$/.test(key) || !Number.isInteger(delta)) return reply.code(400).send({ error: "Give a slot level (1-9 or pact) and a whole-number delta" });
    const character = await managed(request, reply);
    if (!character) return;
    const sheet = computeSheet(character, await loadInventory(fastify, character.id), await loadSheetContext(new ContentRepo(fastify.db), character));
    const max = sheet.spellSlotMaxima[key] ?? 0;
    const current = character.spellSlotsRemaining[key] ?? 0;
    const next = current + delta;
    if (next < 0) return reply.code(409).send({ error: "No spell slots of that level left" });
    if (next > max) return reply.code(409).send({ error: "Already at the maximum" });
    await fastify.db.update(characters).set({ spellSlotsRemaining: { ...character.spellSlotsRemaining, [key]: next }, updatedAt: touch() }).where(eq(characters.id, character.id));
    return changed(reply, character.id);
  });

  fastify.post("/api/characters/:id/conditions", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = ApplyConditionInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await managed(request, reply);
    if (!character) return;
    const condition = { id: randomUUID(), characterId: character.id, ...parsed.data, appliedAt: touch() };
    await fastify.db.insert(characterConditions).values(condition);
    void broadcastCharacterUpdate(fastify, character.id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.code(201).send(condition);
  });

  fastify.delete("/api/characters/:id/conditions/:conditionId", { preHandler: requireAuth }, async (request, reply) => {
    const character = await managed(request, reply);
    if (!character) return;
    const { conditionId } = request.params as { conditionId: string };
    await fastify.db.delete(characterConditions).where(and(eq(characterConditions.id, conditionId), eq(characterConditions.characterId, character.id)));
    void broadcastCharacterUpdate(fastify, character.id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.code(204).send();
  });

  // --- Inventory ---

  fastify.get("/api/characters/:id/inventory", { preHandler: requireAuth }, async (request, reply) => {
    const character = await managed(request, reply);
    if (!character) return;
    return reply.send(await loadInventory(fastify, character.id));
  });

  fastify.post("/api/characters/:id/inventory", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = AddInventoryItemInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await managed(request, reply);
    if (!character) return;
    const definition = await resolveItemDefinition(fastify, parsed.data.itemId);
    if (parsed.data.itemId && !definition) return reply.code(400).send({ error: "Unknown compendium item" });
    if (!definition && !parsed.data.label) return reply.code(400).send({ error: "A custom item needs a label" });
    const data = definition ? itemData(definition) : null;
    const existing = await fastify.db.select({ sortOrder: characterInventoryItems.sortOrder }).from(characterInventoryItems).where(eq(characterInventoryItems.characterId, character.id));
    const row = {
      id: randomUUID(),
      characterId: character.id,
      itemId: definition?.id ?? null,
      label: (parsed.data.label ?? definition!.name).slice(0, 80),
      quantity: parsed.data.quantity,
      equipped: parsed.data.equipped,
      attuned: false,
      charges: parsed.data.charges ?? data?.charges?.max ?? null,
      maxCharges: parsed.data.maxCharges ?? data?.charges?.max ?? null,
      weight: parsed.data.weight ?? data?.weightLb ?? 0,
      acBonus: parsed.data.acBonus,
      notes: parsed.data.notes,
      sortOrder: existing.reduce((m, r) => Math.max(m, r.sortOrder + 1), 0),
    };
    await fastify.db.insert(characterInventoryItems).values(row);
    void broadcastCharacterUpdate(fastify, character.id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.code(201).send({ ...row, item: definition });
  });

  fastify.patch("/api/characters/:id/inventory/:itemId", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = UpdateInventoryItemInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await managed(request, reply);
    if (!character) return;
    const { itemId } = request.params as { itemId: string };
    const [row] = await fastify.db.select().from(characterInventoryItems).where(and(eq(characterInventoryItems.id, itemId), eq(characterInventoryItems.characterId, character.id))).limit(1);
    if (!row) return reply.code(404).send({ error: "Item not found" });
    if (parsed.data.attuned && !row.attuned) {
      const attuned = await fastify.db.select({ id: characterInventoryItems.id }).from(characterInventoryItems).where(and(eq(characterInventoryItems.characterId, character.id), eq(characterInventoryItems.attuned, true)));
      if (attuned.length >= MAX_ATTUNED_ITEMS) return reply.code(409).send({ error: `You can be attuned to at most ${MAX_ATTUNED_ITEMS} items` });
    }
    await fastify.db.update(characterInventoryItems).set(parsed.data).where(eq(characterInventoryItems.id, row.id));
    void broadcastCharacterUpdate(fastify, character.id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.send({ ...row, ...parsed.data, item: await resolveItemDefinition(fastify, row.itemId) });
  });

  fastify.delete("/api/characters/:id/inventory/:itemId", { preHandler: requireAuth }, async (request, reply) => {
    const character = await managed(request, reply);
    if (!character) return;
    const { itemId } = request.params as { itemId: string };
    await fastify.db.delete(characterInventoryItems).where(and(eq(characterInventoryItems.id, itemId), eq(characterInventoryItems.characterId, character.id)));
    void broadcastCharacterUpdate(fastify, character.id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.code(204).send();
  });

  // Spends one charge, or one of a consumable stack (removed at zero).
  fastify.post("/api/characters/:id/inventory/:itemId/use", { preHandler: requireAuth }, async (request, reply) => {
    const character = await managed(request, reply);
    if (!character) return;
    const { itemId } = request.params as { itemId: string };
    const [row] = await fastify.db.select().from(characterInventoryItems).where(and(eq(characterInventoryItems.id, itemId), eq(characterInventoryItems.characterId, character.id))).limit(1);
    if (!row) return reply.code(404).send({ error: "Item not found" });
    if (row.charges !== null) {
      if (row.charges <= 0) return reply.code(409).send({ error: "No charges remaining" });
      await fastify.db.update(characterInventoryItems).set({ charges: row.charges - 1 }).where(eq(characterInventoryItems.id, row.id));
    } else if (row.quantity > 1) {
      await fastify.db.update(characterInventoryItems).set({ quantity: row.quantity - 1 }).where(eq(characterInventoryItems.id, row.id));
    } else {
      await fastify.db.delete(characterInventoryItems).where(eq(characterInventoryItems.id, row.id));
    }
    return changed(reply, character.id);
  });

  fastify.post("/api/characters/:id/inventory/:itemId/drop", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = DropItemInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const character = await managed(request, reply);
    if (!character) return;
    const { itemId } = request.params as { itemId: string };
    const result = await dropInventoryItemToScene(fastify, character.id, character.name, itemId, parsed.data.sceneId, parsed.data.quantity);
    if (result === "missing") return reply.code(404).send({ error: "Item not found" });
    if (result === "no-token") return reply.code(400).send({ error: "This character has no token in that scene" });
    const withItem = { ...result, item: await resolveItemDefinition(fastify, result.itemId) };
    broadcastToScene(parsed.data.sceneId, { type: "dropped-item:created", item: withItem });
    void broadcastCharacterUpdate(fastify, character.id).catch((err) => fastify.log.error(err, "character update broadcast failed"));
    return reply.code(201).send(withItem);
  });
}

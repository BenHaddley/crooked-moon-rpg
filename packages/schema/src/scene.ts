import { z } from "zod";
import { CombatEncounterWithParticipantsSchema } from "./combat.js";
import { DroppedItemSchema, UNARMED_STRIKE_WEAPON_ID } from "./inventory.js";
import { SceneMapAssetSchema } from "./asset-library.js";
import { AbilityNameSchema, CharacterSheetSchema } from "./character.js";

// Solid: blocks movement + vision always. Door: blocks both only while
// closed (doorOpen: false). Window: blocks movement but not vision.
// Terrain: blocks neither - a GM reference boundary only (e.g. difficult
// terrain). Invisible: blocks movement + vision like Solid, but isn't
// drawn to players (a GM-only "the map ends here" boundary).
export const WallTypeSchema = z.enum(["solid", "door", "window", "terrain", "invisible"]);
export type WallType = z.infer<typeof WallTypeSchema>;

export const WallSchema = z.object({
  x1: z.number(),
  y1: z.number(),
  x2: z.number(),
  y2: z.number(),
  type: WallTypeSchema.default("solid"),
  // Only meaningful for type "door" - whether it's currently passable/see-
  // through. Ignored for every other type.
  doorOpen: z.boolean().default(false),
});
export type Wall = z.infer<typeof WallSchema>;

export const SceneSchema = z.object({
  id: z.string().uuid(),
  campaignId: z.string().uuid(),
  name: z.string().min(1).max(120),
  mapImage: z.string().nullable(),
  gridSize: z.number().int().min(10).max(500),
  // Pixel offset shifting the logical grid relative to the map image, so a
  // GM can line Crooked Moon's grid up with a grid already baked into the art
  // instead of the image being force-stretched to the grid (which is both
  // visually distorting and the likely cause of a map looking duller than
  // the source file - scaling a raster image non-uniformly softens it).
  gridOffsetX: z.number(),
  gridOffsetY: z.number(),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  // Grid rendering/behaviour, editable from Scene Settings > Grid.
  gridOpacity: z.number().min(0).max(100),
  gridVisible: z.boolean(),
  snapToGrid: z.boolean(),
  feetPerCell: z.number().min(0.1).max(1000),
  walls: z.array(WallSchema),
  // Cell keys ("x,y") a party token has ever had line-of-sight to - see
  // apps/server/src/rules/vision.ts. Accumulates permanently; GMs always
  // see the full scene regardless of this list.
  revealedCells: z.array(z.string()),
  createdAt: z.string().datetime(),
});
export type Scene = z.infer<typeof SceneSchema>;

export const CreateSceneInputSchema = z.object({
  name: z.string().min(1).max(120),
  mapImage: z.string().nullable().default(null),
  gridSize: z.number().int().min(10).max(500).default(50),
  width: z.number().int().min(1).max(200).default(30),
  height: z.number().int().min(1).max(200).default(20),
});
export type CreateSceneInput = z.infer<typeof CreateSceneInputSchema>;

export const UpdateWallsInputSchema = z.object({
  walls: z.array(WallSchema),
});
export type UpdateWallsInput = z.infer<typeof UpdateWallsInputSchema>;

// Full replace, not a patch - the client computes the desired cell set
// locally (reveal/hide a dragged rectangle, reveal-all, reset) the same
// way it already does for a token's automatic vision reveal, then sends
// the result. Keeps the server from needing rectangle/geometry logic of
// its own for what's fundamentally a GM authoring action, not a rule.
export const UpdateFogInputSchema = z.object({
  revealedCells: z.array(z.string()),
});
export type UpdateFogInput = z.infer<typeof UpdateFogInputSchema>;

export const UpdateGridInputSchema = z.object({
  gridSize: z.number().int().min(10).max(500).optional(),
  gridOffsetX: z.number().optional(),
  gridOffsetY: z.number().optional(),
  width: z.number().int().min(1).max(200).optional(),
  height: z.number().int().min(1).max(200).optional(),
  gridOpacity: z.number().min(0).max(100).optional(),
  gridVisible: z.boolean().optional(),
  snapToGrid: z.boolean().optional(),
  feetPerCell: z.number().min(0.1).max(1000).optional(),
});
export type UpdateGridInput = z.infer<typeof UpdateGridInputSchema>;

export const UpdateSceneInputSchema = z.object({
  name: z.string().min(1).max(120).optional(),
});
export type UpdateSceneInput = z.infer<typeof UpdateSceneInputSchema>;

// Fields a "scene:updated" event might carry - always a subset, since it
// covers a map upload, a grid-config save, and a general-info save (name,
// etc). Clients merge whatever's present into their local scene state.
export const SceneUpdateFieldsSchema = z.object({
  name: z.string().optional(),
  mapImage: z.string().nullable().optional(),
  gridSize: z.number().optional(),
  gridOffsetX: z.number().optional(),
  gridOffsetY: z.number().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  gridOpacity: z.number().optional(),
  gridVisible: z.boolean().optional(),
  snapToGrid: z.boolean().optional(),
  feetPerCell: z.number().optional(),
});
export type SceneUpdateFields = z.infer<typeof SceneUpdateFieldsSchema>;

export const TokenSchema = z.object({
  id: z.string().uuid(),
  sceneId: z.string().uuid(),
  characterId: z.string().uuid().nullable(),
  name: z.string().min(1).max(80),
  x: z.number(),
  y: z.number(),
  size: z.number().min(0.5).max(10),
  image: z.string().nullable(),
  ownerUserId: z.string().uuid().nullable(),
  gmOnly: z.boolean(),
  // Grid cells; null means "doesn't contribute to fog reveal" (e.g. most
  // monster/prop tokens - only player-facing tokens usually need this set).
  visionRadius: z.number().min(0).max(100).nullable(),
});
export type Token = z.infer<typeof TokenSchema>;

export const CreateTokenInputSchema = z.object({
  characterId: z.string().uuid().nullable().default(null),
  name: z.string().min(1).max(80),
  x: z.number().default(0),
  y: z.number().default(0),
  size: z.number().min(0.5).max(10).default(1),
  image: z.string().nullable().default(null),
  ownerUserId: z.string().uuid().nullable().default(null),
  gmOnly: z.boolean().default(false),
  visionRadius: z.number().min(0).max(100).nullable().default(null),
});
export type CreateTokenInput = z.infer<typeof CreateTokenInputSchema>;

export const MoveTokenInputSchema = z.object({
  x: z.number(),
  y: z.number(),
});
export type MoveTokenInput = z.infer<typeof MoveTokenInputSchema>;

export const UpdateTokenInputSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  size: z.number().min(0.5).max(10).optional(),
  image: z.string().nullable().optional(),
  gmOnly: z.boolean().optional(),
  visionRadius: z.number().min(0).max(100).nullable().optional(),
});
export type UpdateTokenInput = z.infer<typeof UpdateTokenInputSchema>;

// --- WebSocket protocol (apps/server/src/routes/game-socket.ts) ---

// Advantage/disadvantage only has conventional meaning for a single d20
// check - the server silently ignores it for any other expression (see
// apps/server/src/rules/dice.ts).
export const RollModeSchema = z.enum(["normal", "advantage", "disadvantage"]);
export type RollMode = z.infer<typeof RollModeSchema>;

export const ClientGameMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("token:move"), tokenId: z.string().uuid(), x: z.number(), y: z.number() }),
  z.object({ type: z.literal("chat:message"), text: z.string().min(1).max(2000) }),
  z.object({ type: z.literal("dice:roll"), expression: z.string().min(1).max(100), mode: RollModeSchema.default("normal") }),
  z.object({
    type: z.literal("test:roll"),
    tokenId: z.string().uuid(),
    label: z.string().trim().min(1).max(80),
    characteristic: z.enum(["strength", "agility", "mind"]),
    expertiseId: z.string().uuid().optional(),
    edges: z.number().int().min(0).default(0),
    banes: z.number().int().min(0).default(0),
  }),
  z.object({ type: z.literal("ping"), x: z.number(), y: z.number() }),
  // An attack test (2d10 + characteristic, see rules/alpha/tests.ts) made
  // with a specific wielded weapon - weaponItemId is normally the
  // attacker's character_inventory_items row id, resolved server-side to
  // its real compendium weapon data (rules/playtest2/items-weapons-armor.json),
  // OR the UNARMED_STRIKE_WEAPON_ID sentinel, which every character can
  // always attack with regardless of inventory (see game-socket.ts's
  // combat:attack handler). characteristic is only needed for a weapon
  // offering a choice (e.g. the Hammer's "A or S") - the server derives it
  // itself for single-option weapons and ignores/validates a redundant
  // client value.
  z.object({
    type: z.literal("combat:attack"),
    attackerTokenId: z.string().uuid(),
    targetTokenId: z.string().uuid(),
    weaponItemId: z.union([z.string().uuid(), z.literal(UNARMED_STRIKE_WEAPON_ID)]),
    characteristic: z.enum(["agility", "strength"]).optional(),
    edges: z.number().int().min(0).default(0),
    banes: z.number().int().min(0).default(0),
    expertiseId: z.string().uuid().optional(),
  }),
  // GM-only fiat damage (a trap, an area effect, a spell not yet modeled)
  // that isn't the automatic result of a combat:attack hit - a weapon hit's
  // damage is applied automatically by the attack handler itself, through
  // the same Armor Defense -> Stamina chain (see rules/alpha/damage.ts).
  z.object({
    type: z.literal("combat:damage"),
    targetTokenId: z.string().uuid(),
    expression: z.string().min(1).max(100),
    piercing: z.boolean().default(false),
  }),
  // Crooked Moon (5e) ability check / skill check / saving throw. The
  // server resolves the bonus authoritatively from the linked
  // character's sheet (proficiencies included); the client only names
  // what is being rolled. `mode` rides the generic d20
  // advantage/disadvantage handling in rules/dice.ts.
  z.object({
    type: z.literal("check:roll"),
    tokenId: z.string().uuid(),
    label: z.string().trim().min(1).max(80),
    ability: AbilityNameSchema,
    skill: z.string().trim().min(1).max(60).optional(),
    savingThrow: z.boolean().default(false),
    mode: RollModeSchema.default("normal"),
  }),
]);
export type ClientGameMessage = z.infer<typeof ClientGameMessageSchema>;

export const ServerGameEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("token:moved"), tokenId: z.string().uuid(), x: z.number(), y: z.number(), movedBy: z.string() }),
  z.object({ type: z.literal("token:created"), token: TokenSchema }),
  z.object({ type: z.literal("token:updated"), token: TokenSchema }),
  z.object({ type: z.literal("token:deleted"), tokenId: z.string().uuid() }),
  z.object({ type: z.literal("chat:message"), authorName: z.string(), text: z.string(), at: z.string().datetime() }),
  z.object({
    type: z.literal("dice:rolled"),
    authorName: z.string(),
    expression: z.string(),
    mode: RollModeSchema,
    rolls: z.array(z.number()),
    total: z.number(),
    at: z.string().datetime(),
  }),
  z.object({ type: z.literal("presence"), users: z.array(z.string()) }),
  // null when combat ends, so clients can clear their tracker without a
  // separate "combat:ended" variant to handle.
  z.object({ type: z.literal("combat:updated"), encounter: CombatEncounterWithParticipantsSchema.nullable() }),
  z.object({ type: z.literal("walls:updated"), walls: z.array(WallSchema) }),
  z.object({ type: z.literal("fog:updated"), revealedCells: z.array(z.string()) }),
  z.object({ type: z.literal("scene:updated") }).merge(SceneUpdateFieldsSchema),
  z.object({ type: z.literal("ping"), x: z.number(), y: z.number(), authorName: z.string() }),
  z.object({ type: z.literal("error"), message: z.string() }),
  z.object({
    type: z.literal("test:result"),
    tokenId: z.string().uuid(),
    characterName: z.string(),
    label: z.string(),
    characteristic: z.enum(["strength", "agility", "mind"]),
    expertiseName: z.string().nullable(),
    rolls: z.tuple([z.number(), z.number()]),
    total: z.number(),
    tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    isCrit: z.boolean(),
    isDoom: z.boolean(),
    at: z.string().datetime(),
  }),
  z.object({
    type: z.literal("combat:attack-result"),
    attackerTokenId: z.string().uuid(),
    attackerName: z.string(),
    targetTokenId: z.string().uuid(),
    targetName: z.string(),
    weaponName: z.string(),
    characteristic: z.enum(["agility", "strength"]),
    expertiseName: z.string().nullable(),
    rolls: z.tuple([z.number(), z.number()]),
    total: z.number(),
    tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    isCrit: z.boolean(),
    isDoom: z.boolean(),
    at: z.string().datetime(),
    // Crooked Moon (5e) resolution fields - present when the attacker is
    // a crooked-moon character (d20 vs AC). Legacy tier/rolls/total above
    // are still populated (mapped: miss=1, hit=2, crit=3) so older
    // clients keep rendering something sensible.
    d20Roll: z.number().int().optional(),
    attackTotal: z.number().int().optional(),
    targetAc: z.number().int().optional(),
    hit: z.boolean().optional(),
    ability: AbilityNameSchema.optional(),
    damageRolls: z.array(z.number()).optional(),
    damageTotal: z.number().int().optional(),
    damageType: z.string().optional(),
    proficient: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("check:result"),
    tokenId: z.string().uuid(),
    characterName: z.string(),
    label: z.string(),
    ability: AbilityNameSchema,
    skill: z.string().nullable(),
    savingThrow: z.boolean(),
    bonus: z.number().int(),
    rolls: z.array(z.number()),
    total: z.number(),
    isNatural20: z.boolean(),
    isNatural1: z.boolean(),
    at: z.string().datetime(),
  }),
  // Fired both automatically (a tier-2/3 combat:attack hit, source "weapon")
  // and for GM-fiat combat:damage (source "expression") - either way this is
  // the real Armor Defense -> Stamina chain (rules/alpha/damage.ts), not a
  // flat Stamina subtraction.
  z.object({
    type: z.literal("combat:damage-result"),
    targetTokenId: z.string().uuid(),
    targetName: z.string(),
    source: z.union([
      z.object({ kind: z.literal("weapon"), weaponName: z.string() }),
      z.object({ kind: z.literal("expression"), expression: z.string(), rolls: z.array(z.number()) }),
    ]),
    rawDamage: z.number(),
    armorAbsorbed: z.number(),
    staminaLost: z.number(),
    previousStamina: z.number(),
    newStamina: z.number(),
    maxStamina: z.number(),
    at: z.string().datetime(),
    // Crooked Moon (5e): Hit Points instead of Stamina/Armor Defense.
    // staminaLost mirrors hpLost for legacy-shaped consumers.
    hpLost: z.number().optional(),
    previousHp: z.number().optional(),
    newHp: z.number().optional(),
    maxHp: z.number().optional(),
    damageType: z.string().optional(),
  }),
  // A dropped item appeared on this scene's map - either a deliberate drop
  // or an item forced out of a wounded Backpack slot (see the wound/drop
  // routes in apps/server/src/routes/characters.ts).
  z.object({ type: z.literal("dropped-item:created"), item: DroppedItemSchema }),
  // Picked up (moved back into someone's inventory) or removed by a GM.
  z.object({ type: z.literal("dropped-item:removed"), itemId: z.string().uuid() }),
  // A decorative asset-library prop placed on this scene's map (see
  // apps/server/src/routes/scene-map-assets.ts) - not a dropped item, not a
  // token, no pickup/combat semantics.
  z.object({ type: z.literal("map-asset:created"), mapAsset: SceneMapAssetSchema }),
  z.object({ type: z.literal("map-asset:updated"), mapAsset: SceneMapAssetSchema }),
  z.object({ type: z.literal("map-asset:deleted"), mapAssetId: z.string().uuid() }),
  // Fired whenever a character's live-play state changes - HP, conditions,
  // inventory, Favor, Stamina, wounds, or anything else on the sheet.
  // Carries the full recomputed sheet rather than a per-field diff (same
  // "don't trust partial client state, refetch the authoritative version"
  // philosophy as scene reconnect rehydration) so one event type and one
  // client-side merge path covers every kind of character change.
  z.object({ type: z.literal("character:updated"), character: CharacterSheetSchema }),
]);
export type ServerGameEvent = z.infer<typeof ServerGameEventSchema>;

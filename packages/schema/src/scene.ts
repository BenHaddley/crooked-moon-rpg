import { z } from "zod";
import { CombatEncounterWithParticipantsSchema } from "./combat.js";
import { DroppedItemSchema, UNARMED_STRIKE_WEAPON_ID } from "./inventory.js";
import { SceneMapAssetSchema } from "./asset-library.js";
import { AbilityNameSchema, CharacterSheetSchema } from "./character.js";
import { SceneCheckViewSchema } from "./scene-check.js";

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

// GET /campaigns/:id/scenes for a GM also says who is in each scene, so the
// scene list can float occupied scenes to the top.
export type SceneListItem = Scene & {
  // Names of player-character tokens placed on the scene.
  playerTokens?: string[];
  // Players (not GMs) with the scene open right now.
  playersOnline?: number;
};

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
  // Monster tokens: the compendium stat block (e.g. "monster.goblin-warrior")
  // and this token's own HP and AC. Character tokens leave these null and
  // use the linked character sheet instead.
  monsterId: z.string().nullable(),
  currentHp: z.number().int().min(0).nullable(),
  maxHp: z.number().int().min(0).nullable(),
  armorClass: z.number().int().min(0).nullable(),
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
  // When set, HP and AC default from the stat block (average HP).
  monsterId: z.string().nullable().default(null),
  currentHp: z.number().int().min(0).nullable().optional(),
  maxHp: z.number().int().min(0).nullable().optional(),
  armorClass: z.number().int().min(0).nullable().optional(),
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
  currentHp: z.number().int().min(0).nullable().optional(),
  maxHp: z.number().int().min(0).nullable().optional(),
  armorClass: z.number().int().min(0).nullable().optional(),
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
  z.object({ type: z.literal("ping"), x: z.number(), y: z.number() }),
  // A weapon attack (d20 + attack bonus vs the target's AC). For a
  // character, weaponItemId is one of its inventory rows (or the Unarmed
  // Strike sentinel) and the bonus and damage come from its sheet. For a
  // monster token, actionName names one of its stat block's attack actions.
  z.object({
    type: z.literal("combat:attack"),
    attackerTokenId: z.string().uuid(),
    targetTokenId: z.string().uuid(),
    weaponItemId: z.union([z.string().uuid(), z.literal(UNARMED_STRIKE_WEAPON_ID)]).optional(),
    actionName: z.string().min(1).max(80).optional(),
    mode: RollModeSchema.default("normal"),
  }),
  // GM damage or healing from outside an attack (a trap, a spell, a potion).
  z.object({
    type: z.literal("combat:damage"),
    targetTokenId: z.string().uuid(),
    expression: z.string().min(1).max(100),
    damageType: z.string().max(40).optional(),
    healing: z.boolean().default(false),
  }),
  // Ability check, skill check, saving throw or initiative roll. The server
  // works out the bonus from the character sheet or monster stat block; the
  // client only names what is rolled.
  z.object({
    type: z.literal("check:roll"),
    tokenId: z.string().uuid(),
    label: z.string().trim().min(1).max(80),
    ability: AbilityNameSchema,
    skill: z.string().trim().min(1).max(60).optional(),
    savingThrow: z.boolean().default(false),
    mode: RollModeSchema.default("normal"),
    // Optional target number (e.g. a "Perception DC 14" button in a journal
    // entry) - when set, the result reports success/failure against it.
    dc: z.number().int().min(1).max(40).optional(),
  }),
  // Roll against a clickable check placed on the map (scene_checks). The
  // server knows the ability/skill/DC; the client only names the check and
  // which of its tokens makes the attempt.
  z.object({
    type: z.literal("scene-check:roll"),
    checkId: z.string().uuid(),
    tokenId: z.string().uuid(),
    mode: RollModeSchema.default("normal"),
  }),
  // Roll an inline [[...]] check in a journal entry's body, named by its
  // position among the entry's checks (see journal-checks.ts).
  z.object({
    type: z.literal("journal-check:roll"),
    entryId: z.string().uuid(),
    checkIndex: z.number().int().min(0).max(500),
    tokenId: z.string().uuid(),
    mode: RollModeSchema.default("normal"),
  }),
  // The Help action on a map check: the next character (other than the
  // helper) to roll it gets Advantage. Not for group checks.
  z.object({ type: z.literal("scene-check:help"), checkId: z.string().uuid(), tokenId: z.string().uuid() }),
  // GM: settle a group check now with whoever has rolled so far.
  z.object({ type: z.literal("scene-check:resolve-group"), checkId: z.string().uuid() }),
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
    type: z.literal("combat:attack-result"),
    attackerTokenId: z.string().uuid(),
    attackerName: z.string(),
    targetTokenId: z.string().uuid(),
    targetName: z.string(),
    weaponName: z.string(),
    mode: RollModeSchema,
    d20Rolls: z.array(z.number().int()),
    attackBonus: z.number().int(),
    attackTotal: z.number().int(),
    targetAc: z.number().int(),
    hit: z.boolean(),
    critical: z.boolean(),
    damageExpression: z.string().nullable(),
    damageRolls: z.array(z.number()),
    damageTotal: z.number().int(),
    damageType: z.string().nullable(),
    at: z.string().datetime(),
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
    dc: z.number().int().nullable().default(null),
    success: z.boolean().nullable().default(null),
    at: z.string().datetime(),
  }),
  z.object({ type: z.literal("scene-check:upserted"), check: SceneCheckViewSchema }),
  z.object({ type: z.literal("scene-check:deleted"), checkId: z.string().uuid() }),
  // Outcome of a scene-check:roll or journal-check:roll. Everyone sees who
  // rolled and whether it worked; the DC and the outcome text only go to
  // the roller and the GM (null for everyone else). checkId is the scene
  // check's id, or "journal:<entryId>:<index>" for a journal check.
  z.object({
    type: z.literal("scene-check:result"),
    checkId: z.string(),
    label: z.string(),
    tokenId: z.string().uuid(),
    characterName: z.string(),
    ability: AbilityNameSchema,
    skill: z.string().nullable(),
    savingThrow: z.boolean(),
    mode: RollModeSchema,
    bonus: z.number().int(),
    rolls: z.array(z.number()),
    total: z.number(),
    isNatural20: z.boolean(),
    isNatural1: z.boolean(),
    // null for a journal check written without a DC (just "roll Perception").
    success: z.boolean().nullable(),
    dc: z.number().int().nullable(),
    outcomeText: z.string().nullable(),
    conditionApplied: z.string().nullable(),
    rolledByUserId: z.string(),
    // Name of whoever used the Help action to give this roll Advantage.
    helpedBy: z.string().nullable().default(null),
    at: z.string().datetime(),
  }),
  // Someone is helping with a map check: the next roll has Advantage.
  z.object({ type: z.literal("scene-check:help"), checkId: z.string().uuid(), helperTokenId: z.string().uuid(), helperName: z.string() }),
  // A group check is settled: at least half the party succeeded (or not).
  // The outcome text goes to everyone in the scene.
  z.object({
    type: z.literal("scene-check:group-result"),
    checkId: z.string().uuid(),
    label: z.string(),
    successes: z.number().int(),
    attempts: z.number().int(),
    success: z.boolean(),
    outcomeText: z.string().nullable(),
    at: z.string().datetime(),
  }),
  // A hidden check was spotted by a character's passive score and is now
  // on the map for everyone.
  z.object({ type: z.literal("scene-check:noticed"), checkId: z.string().uuid(), label: z.string(), tokenId: z.string().uuid(), tokenName: z.string(), at: z.string().datetime() }),
  // The campaign's quests changed (refetch them for the map's goal line).
  z.object({ type: z.literal("quests:changed") }),
  // HP change on a token from an attack hit or GM damage/healing.
  z.object({
    type: z.literal("combat:damage-result"),
    targetTokenId: z.string().uuid(),
    targetName: z.string(),
    source: z.union([
      z.object({ kind: z.literal("attack"), weaponName: z.string() }),
      z.object({ kind: z.literal("expression"), expression: z.string(), rolls: z.array(z.number()) }),
    ]),
    healing: z.boolean(),
    amount: z.number().int(),
    damageType: z.string().nullable(),
    // Damage after resistance/vulnerability/immunity, and how much of it
    // temporary HP soaked up.
    adjustedAmount: z.number().int(),
    temporaryHpLost: z.number().int(),
    previousHp: z.number().int(),
    newHp: z.number().int(),
    maxHp: z.number().int(),
    at: z.string().datetime(),
  }),
  // A dropped item appeared on this scene's map.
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
  // inventory, spell slots, or anything else on the sheet.
  // Carries the full recomputed sheet rather than a per-field diff (same
  // "don't trust partial client state, refetch the authoritative version"
  // philosophy as scene reconnect rehydration) so one event type and one
  // client-side merge path covers every kind of character change.
  z.object({ type: z.literal("character:updated"), character: CharacterSheetSchema }),
]);
export type ServerGameEvent = z.infer<typeof ServerGameEventSchema>;

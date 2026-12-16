import { sqliteTable, text, integer, real, primaryKey, unique, index } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  createdAt: text("created_at").notNull(),
});

export const campaigns = sqliteTable("campaigns", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => users.id),
  sessionStatus: text("session_status", { enum: ["offline", "live", "paused"] }).notNull().default("offline"),
  sessionStartedAt: text("session_started_at"),
  currentSceneId: text("current_scene_id"),
  // "private" by default - a campaign only becomes discoverable in the
  // public browse list (GET /campaigns/public) once its GM opts into
  // "public" or "public_password" from Campaign Settings. Existing
  // campaigns don't suddenly become discoverable just because this column
  // was added. Superseded the short-lived isPublic boolean below (kept as
  // a harmless leftover rather than fighting drizzle-kit's interactive
  // rename-vs-drop prompt for a same-day column) - nothing reads it
  // anymore, visibility is the only source of truth.
  visibility: text("visibility", { enum: ["public", "public_password", "private"] }).notNull().default("private"),
  // bcrypt hash, only set (and only checked) when visibility is
  // "public_password" - never the plaintext password itself.
  joinPasswordHash: text("join_password_hash"),
  isPublic: integer("is_public", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
});

// Only a SHA-256 hash of the invite code is ever stored, never the code
// itself - the raw code is returned once, at creation, the same way a
// password-reset link's token is: possessing the hash doesn't let anyone
// (including a DB dump) redeem the invite, only the raw code does.
export const campaignInvites = sqliteTable("campaign_invites", {
  id: text("id").primaryKey(),
  campaignId: text("campaign_id")
    .notNull()
    .references(() => campaigns.id),
  codeHash: text("code_hash").notNull().unique(),
  createdBy: text("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at"),
  maxUses: integer("max_uses").notNull().default(1),
  uses: integer("uses").notNull().default(0),
  revokedAt: text("revoked_at"),
});

export const campaignMembers = sqliteTable(
  "campaign_members",
  {
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    role: text("role", { enum: ["gm", "player", "observer"] }).notNull(),
    joinedAt: text("joined_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.campaignId, table.userId] })],
);

// A D&D 5e (2024) character. Derived numbers (modifiers, AC, attacks, spell
// slot maxima) are computed by apps/server/src/rules/dnd/sheet.ts from these
// columns, the class levels below, the inventory and the compendium.
export const characters = sqliteTable("characters", {
  id: text("id").primaryKey(),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => users.id),
  campaignId: text("campaign_id").references(() => campaigns.id),
  name: text("name").notNull(),
  image: text("image"),
  // Compendium ids, e.g. "species.human", "background.cm-wanderer".
  speciesId: text("species_id"),
  backgroundId: text("background_id"),
  // Ability scores including every increase taken so far.
  strength: integer("str").notNull().default(10),
  dexterity: integer("dex").notNull().default(10),
  constitution: integer("con").notNull().default(10),
  intelligence: integer("int").notNull().default(10),
  wisdom: integer("wis").notNull().default(10),
  charisma: integer("cha").notNull().default(10),
  currentHp: integer("current_hp").notNull().default(0),
  maxHp: integer("max_hp").notNull().default(0),
  temporaryHp: integer("temporary_hp").notNull().default(0),
  armorClassOverride: integer("armor_class_override"),
  heroicInspiration: integer("heroic_inspiration", { mode: "boolean" }).notNull().default(false),
  deathSaveSuccesses: integer("death_save_successes").notNull().default(0),
  deathSaveFailures: integer("death_save_failures").notNull().default(0),
  exhaustion: integer("exhaustion").notNull().default(0),
  // Hit Point Dice spent, by die size: { "d10": 2 }.
  hitDiceUsed: text("hit_dice_used", { mode: "json" }).notNull().default(sql`'{}'`).$type<Record<string, number>>(),
  experiencePoints: integer("experience_points").notNull().default(0),
  currencyCp: integer("currency_cp").notNull().default(0),
  currencySp: integer("currency_sp").notNull().default(0),
  currencyEp: integer("currency_ep").notNull().default(0),
  currencyGp: integer("currency_gp").notNull().default(0),
  currencyPp: integer("currency_pp").notNull().default(0),
  skillProficiencies: text("skill_proficiencies", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  skillExpertises: text("skill_expertises", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  savingThrowProficiencies: text("saving_throw_proficiencies", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  languageProficiencies: text("language_proficiencies", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  toolProficiencies: text("tool_proficiencies", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  weaponProficiencies: text("weapon_proficiencies", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  armorTraining: text("armor_training", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  // [{ slug, source, level, choices }] - see CharacterFeatSchema.
  feats: text("feats", { mode: "json" }).notNull().default(sql`'[]'`).$type<Array<{ slug: string; source: string; level: number | null; choices: Record<string, unknown> }>>(),
  knownSpells: text("known_spells", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  preparedSpells: text("prepared_spells", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  spellSlotsRemaining: text("spell_slots_remaining", { mode: "json" }).notNull().default(sql`'{}'`).$type<Record<string, number>>(),
  creationChoices: text("creation_choices", { mode: "json" }).notNull().default(sql`'{}'`).$type<Record<string, unknown>>(),
  alignment: text("alignment"),
  notes: text("notes").notNull().default(""),
  lifecycleStatus: text("lifecycle_status", { enum: ["active", "dead"] }).notNull().default("active"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const characterClassLevels = sqliteTable("character_class_levels", {
  id: text("id").primaryKey(),
  characterId: text("character_id")
    .notNull()
    .references(() => characters.id),
  classId: text("class_id").notNull(),
  levels: integer("levels").notNull(),
  // Compendium subclass id, once chosen (class level 3).
  subclassId: text("subclass_id"),
  // Order the classes were taken in; position 0 is the starting class
  // (which decides saving throw proficiencies and starting HP).
  position: integer("position").notNull().default(0),
});

export const journalEntries = sqliteTable("journal_entries", {
  id: text("id").primaryKey(),
  campaignId: text("campaign_id")
    .notNull()
    .references(() => campaigns.id),
  title: text("title").notNull(),
  body: text("body").notNull(),
  visibility: text("visibility", { enum: ["gm_only", "all"] }).notNull(),
  authorId: text("author_id")
    .notNull()
    .references(() => users.id),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const quests = sqliteTable("quests", {
  id: text("id").primaryKey(),
  campaignId: text("campaign_id")
    .notNull()
    .references(() => campaigns.id),
  title: text("title").notNull(),
  status: text("status", { enum: ["active", "completed", "failed"] }).notNull(),
  description: text("description").notNull(),
  objectives: text("objectives", { mode: "json" }).notNull().$type<{ text: string; done: boolean }[]>(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const npcs = sqliteTable("npcs", {
  id: text("id").primaryKey(),
  campaignId: text("campaign_id")
    .notNull()
    .references(() => campaigns.id),
  name: text("name").notNull(),
  description: text("description").notNull(),
  statBlock: text("stat_block", { mode: "json" }).notNull().$type<Record<string, unknown>>(),
  gmNotes: text("gm_notes").notNull(),
  isSecret: integer("is_secret", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const scenes = sqliteTable("scenes", {
  id: text("id").primaryKey(),
  campaignId: text("campaign_id")
    .notNull()
    .references(() => campaigns.id),
  name: text("name").notNull(),
  mapImage: text("map_image"),
  gridSize: integer("grid_size").notNull().default(50),
  gridOffsetX: real("grid_offset_x").notNull().default(0),
  gridOffsetY: real("grid_offset_y").notNull().default(0),
  width: integer("width").notNull().default(30),
  height: integer("height").notNull().default(20),
  gridOpacity: integer("grid_opacity").notNull().default(100),
  gridVisible: integer("grid_visible", { mode: "boolean" }).notNull().default(true),
  snapToGrid: integer("snap_to_grid", { mode: "boolean" }).notNull().default(true),
  feetPerCell: real("feet_per_cell").notNull().default(5),
  walls: text("walls", { mode: "json" })
    .notNull()
    .default(sql`'[]'`)
    .$type<{ x1: number; y1: number; x2: number; y2: number }[]>(),
  revealedCells: text("revealed_cells", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  createdAt: text("created_at").notNull(),
});

export const campaignAuditEvents = sqliteTable("campaign_audit_events", {
  id: text("id").primaryKey(),
  campaignId: text("campaign_id").notNull().references(() => campaigns.id),
  sceneId: text("scene_id").references(() => scenes.id),
  actorUserId: text("actor_user_id").notNull().references(() => users.id),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  summary: text("summary").notNull(),
  before: text("before", { mode: "json" }).$type<Record<string, unknown> | null>(),
  after: text("after", { mode: "json" }).$type<Record<string, unknown> | null>(),
  undoable: integer("undoable", { mode: "boolean" }).notNull().default(false),
  undoneAt: text("undone_at"),
  undoneBy: text("undone_by").references(() => users.id),
  createdAt: text("created_at").notNull(),
});

export const tokens = sqliteTable("tokens", {
  id: text("id").primaryKey(),
  sceneId: text("scene_id")
    .notNull()
    .references(() => scenes.id),
  characterId: text("character_id").references(() => characters.id),
  name: text("name").notNull(),
  x: real("x").notNull().default(0),
  y: real("y").notNull().default(0),
  size: real("size").notNull().default(1),
  image: text("image"),
  ownerUserId: text("owner_user_id").references(() => users.id),
  gmOnly: integer("gm_only", { mode: "boolean" }).notNull().default(false),
  visionRadius: real("vision_radius"),
  // Monster tokens: compendium stat block id plus this token's own HP/AC.
  monsterId: text("monster_id"),
  currentHp: integer("current_hp"),
  maxHp: integer("max_hp"),
  armorClass: integer("armor_class"),
});

export const characterConditions = sqliteTable("character_conditions", {
  id: text("id").primaryKey(),
  characterId: text("character_id")
    .notNull()
    .references(() => characters.id),
  // Usually an SRD condition name; free text allowed (see condition.ts).
  name: text("name").notNull(),
  source: text("source"),
  // "indefinite" conditions are cleared manually; "rounds" ones count down
  // via GM edits.
  durationType: text("duration_type", { enum: ["rounds", "indefinite"] }).notNull().default("indefinite"),
  remainingRounds: integer("remaining_rounds"),
  appliedAt: text("applied_at").notNull(),
});

// A carried item. `equipped` marks worn armor, a held shield and weapons in
// hand; `attuned` marks attuned magic items. itemId is a compendium item id,
// or null for a custom item.
export const characterInventoryItems = sqliteTable("character_inventory_items", {
  id: text("id").primaryKey(),
  itemId: text("item_id"),
  characterId: text("character_id")
    .notNull()
    .references(() => characters.id),
  label: text("label").notNull(),
  quantity: integer("quantity").notNull().default(1),
  equipped: integer("equipped", { mode: "boolean" }).notNull().default(false),
  attuned: integer("attuned", { mode: "boolean" }).notNull().default(false),
  charges: integer("charges"),
  maxCharges: integer("max_charges"),
  // Pounds per unit.
  weight: real("weight").notNull().default(0),
  acBonus: integer("ac_bonus").notNull().default(0),
  notes: text("notes").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
});

// Loot on a scene's map, dropped by a character or placed by the GM; removed
// on pickup or GM cleanup. droppedByCharacterId is deliberately not a
// foreign key: loot outlives the character that dropped it.
export const sceneDroppedItems = sqliteTable("scene_dropped_items", {
  id: text("id").primaryKey(),
  itemId: text("item_id"),
  sceneId: text("scene_id")
    .notNull()
    .references(() => scenes.id),
  x: real("x").notNull(),
  y: real("y").notNull(),
  droppedByCharacterId: text("dropped_by_character_id"),
  droppedByName: text("dropped_by_name"),
  label: text("label").notNull(),
  charges: integer("charges"),
  maxCharges: integer("max_charges"),
  weight: real("weight").notNull().default(0),
  acBonus: integer("ac_bonus").notNull().default(0),
  quantity: integer("quantity").notNull().default(1),
  createdAt: text("created_at").notNull(),
});

export const combatEncounters = sqliteTable("combat_encounters", {
  id: text("id").primaryKey(),
  sceneId: text("scene_id")
    .notNull()
    .references(() => scenes.id),
  round: integer("round").notNull().default(1),
  turnIndex: integer("turn_index").notNull().default(0),
  status: text("status", { enum: ["active", "ended"] }).notNull(),
  createdAt: text("created_at").notNull(),
});

export const combatParticipants = sqliteTable("combat_participants", {
  id: text("id").primaryKey(),
  encounterId: text("encounter_id")
    .notNull()
    .references(() => combatEncounters.id),
  tokenId: text("token_id")
    .notNull()
    .references(() => tokens.id),
  initiative: integer("initiative").notNull(),
});

export const compendiumEntries = sqliteTable(
  "compendium_entries",
  {
    id: text("id").primaryKey(),
    type: text("type", {
      enum: [
        "species",
        "class",
        "subclass",
        "feat",
        "background",
        "spell",
        "item",
        "monster",
        "condition",
        "rule",
      ],
    }).notNull(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    sourcePage: integer("source_page"),
    wikiPageRef: text("wiki_page_ref"),
    grants: text("grants", { mode: "json" }).notNull().default(sql`'[]'`),
    choices: text("choices", { mode: "json" }).notNull().default(sql`'[]'`),
    data: text("data", { mode: "json" }).notNull().default(sql`'{}'`).$type<Record<string, unknown>>(),
  },
  (table) => [unique().on(table.type, table.slug)],
);

// One logical, GM-facing library that possibly many source archives merge
// into (e.g. "Forgotten Adventures Core" == Part1+Part2+Part3+Webp all
// extracting into the same directory/index). The Settings page and Assets
// drawer always group by this row, never by individual archive.
export const assetLibraries = sqliteTable("asset_libraries", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(), // stable machine slug, e.g. "forgotten-adventures-core"
  name: text("name").notNull(),
  // Absolute path under ASSET_LIBRARY_DIR this library's files extract into.
  directory: text("directory").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

// One row per detected/imported zip - provenance, status, and the dedup
// key (checksum) for a given library. Never a source of truth for what
// assets exist - asset_files is, populated once during import.
export const assetArchives = sqliteTable(
  "asset_archives",
  {
    id: text("id").primaryKey(),
    libraryId: text("library_id")
      .notNull()
      .references(() => assetLibraries.id),
    filename: text("filename").notNull(),
    // Absolute path in the Downloads folder at detection time - read-only
    // source, this app never writes to it.
    sourcePath: text("source_path").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    // Sha256 of the whole zip - null until the archive is confirmed stable
    // and its integrity check passes (see asset-detection.ts). This is the
    // dedup key: re-importing an archive with a checksum that already
    // matches an "imported" row is a no-op, not a re-extraction.
    checksumSha256: text("checksum_sha256"),
    status: text("status", {
      enum: ["detected", "downloading", "ready", "importing", "imported", "error", "cancelled"],
    }).notNull().default("detected"),
    errorMessage: text("error_message"),
    filesExtracted: integer("files_extracted").notNull().default(0),
    filesTotal: integer("files_total"),
    detectedAt: text("detected_at").notNull(),
    importedAt: text("imported_at"),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [unique().on(table.libraryId, table.filename)],
);

// One row per indexed image file - what the Assets drawer actually
// searches/paginates over. Never rescanned live from disk; only rebuilt by
// an import or an explicit "Reindex Library" action.
export const assetFiles = sqliteTable(
  "asset_files",
  {
    id: text("id").primaryKey(),
    libraryId: text("library_id")
      .notNull()
      .references(() => assetLibraries.id),
    // Which archive last (re-)supplied this file - provenance/debugging
    // only, not used for any access-control or dedup logic.
    archiveId: text("archive_id")
      .notNull()
      .references(() => assetArchives.id),
    // Relative to the library's own directory, e.g.
    // "Buildings/Interior/tavern_floor_01.jpg" - used to build both the
    // served image URL and the thumbnail cache path.
    relativePath: text("relative_path").notNull(),
    name: text("name").notNull(),
    // Derived from relativePath's folder segments, e.g. "Buildings/Interior".
    category: text("category").notNull(),
    width: integer("width"),
    height: integer("height"),
    sizeBytes: integer("size_bytes").notNull(),
    thumbnailPath: text("thumbnail_path"),
    createdAt: text("created_at").notNull(),
  },
  // The unique constraint that makes re-import/reindex safe: a later
  // archive re-supplying the same relative path upserts this row instead
  // of creating a duplicate asset.
  (table) => [unique().on(table.libraryId, table.relativePath)],
);

// A decorative, non-combat prop placed on a scene's map from an asset
// library - deliberately NOT sceneDroppedItems (that's inventory loot with
// charges/pickup semantics, which don't apply to a painted floor tile).
export const sceneMapAssets = sqliteTable("scene_map_assets", {
  id: text("id").primaryKey(),
  sceneId: text("scene_id")
    .notNull()
    .references(() => scenes.id),
  assetFileId: text("asset_file_id")
    .notNull()
    .references(() => assetFiles.id),
  x: real("x").notNull(),
  y: real("y").notNull(),
  scale: real("scale").notNull().default(1),
  scaleX: real("scale_x").notNull().default(1),
  scaleY: real("scale_y").notNull().default(1),
  rotation: real("rotation").notNull().default(0),
  flipH: integer("flip_h", { mode: "boolean" }).notNull().default(false),
  flipV: integer("flip_v", { mode: "boolean" }).notNull().default(false),
  locked: integer("locked", { mode: "boolean" }).notNull().default(false),
  layer: text("layer", { enum: ["floor", "objects", "overhead"] }).notNull().default("objects"),
  zIndex: integer("z_index").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

// A clickable check on a scene's map: players roll the named ability/skill
// check or saving throw against `dc`; the outcome text (and, on a failure,
// an optional condition) is revealed only to the roller and the GM. See
// packages/schema/src/scene-check.ts.
export const sceneChecks = sqliteTable("scene_checks", {
  id: text("id").primaryKey(),
  sceneId: text("scene_id")
    .notNull()
    .references(() => scenes.id),
  x: real("x").notNull(),
  y: real("y").notNull(),
  label: text("label").notNull(),
  prompt: text("prompt").notNull().default(""),
  ability: text("ability", { enum: ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"] }).notNull(),
  skill: text("skill"),
  savingThrow: integer("saving_throw", { mode: "boolean" }).notNull().default(false),
  dc: integer("dc").notNull(),
  successText: text("success_text").notNull().default(""),
  failureText: text("failure_text").notNull().default(""),
  failureCondition: text("failure_condition"),
  failureConditionRounds: integer("failure_condition_rounds"),
  hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
  rangeFeet: integer("range_feet"),
  passiveReveal: integer("passive_reveal", { mode: "boolean" }).notNull().default(false),
  groupCheck: integer("group_check", { mode: "boolean" }).notNull().default(false),
  resolvedAt: text("resolved_at"),
  resolvedSuccess: integer("resolved_success", { mode: "boolean" }),
  createdAt: text("created_at").notNull(),
});

// Every roll against a map check or a journal [[...]] check: drives the
// map markers' searched/found state, the one-try-per-character rule, group
// checks, and the Journal tab's discovery log. checkId is a scene check id
// or "journal:<entryId>:<index>", so it is not a foreign key.
export const sceneCheckAttempts = sqliteTable("scene_check_attempts", {
  id: text("id").primaryKey(),
  campaignId: text("campaign_id").notNull().references(() => campaigns.id),
  sceneId: text("scene_id").notNull().references(() => scenes.id),
  checkId: text("check_id").notNull(),
  label: text("label").notNull(),
  // Null for a group check's party result row.
  tokenId: text("token_id"),
  tokenName: text("token_name").notNull(),
  userId: text("user_id").references(() => users.id),
  total: integer("total"),
  dc: integer("dc"),
  success: integer("success", { mode: "boolean" }),
  outcomeText: text("outcome_text"),
  conditionApplied: text("condition_applied"),
  helpedBy: text("helped_by"),
  partyResult: integer("party_result", { mode: "boolean" }).notNull().default(false),
  at: text("at").notNull(),
}, (t) => ({ byCheck: index("scene_check_attempts_check_idx").on(t.checkId), byCampaign: index("scene_check_attempts_campaign_idx").on(t.campaignId) }));

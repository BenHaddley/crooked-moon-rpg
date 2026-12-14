import { sqliteTable, text, integer, real, primaryKey, unique } from "drizzle-orm/sqlite-core";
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

export const villages = sqliteTable("villages", {
  campaignId: text("campaign_id").primaryKey().references(() => campaigns.id),
  prosperity: integer("prosperity").notNull().default(0),
  day: integer("day").notNull().default(1),
});

export const villageInstitutions = sqliteTable("village_institutions", {
  campaignId: text("campaign_id").notNull().references(() => campaigns.id),
  name: text("name").notNull(),
  level: integer("level").notNull().default(0),
}, (table) => [primaryKey({ columns: [table.campaignId, table.name] })]);

export const villageEvents = sqliteTable("village_events", {
  id: text("id").primaryKey(), campaignId: text("campaign_id").notNull().references(() => campaigns.id),
  roll: integer("roll").notNull(), title: text("title").notNull(), description: text("description").notNull(), createdAt: text("created_at").notNull(),
});

export const villageNpcConnections = sqliteTable("village_npc_connections", {
  id: text("id").primaryKey(), campaignId: text("campaign_id").notNull().references(() => campaigns.id),
  characterId: text("character_id").notNull().references(() => characters.id), npcId: text("npc_id").references(() => npcs.id),
  connectionType: text("connection_type").notNull(), notes: text("notes"),
});

export const companions = sqliteTable("companions", { id:text("id").primaryKey(),campaignId:text("campaign_id").notNull().references(()=>campaigns.id),ownerCharacterId:text("owner_character_id").references(()=>characters.id),kind:text("kind",{enum:["pet","hireling","vehicle"]}).notNull(),name:text("name").notNull(),definitionId:text("definition_id"),power:integer("power").notNull().default(0),currentStamina:integer("current_stamina").notNull().default(0),maxStamina:integer("max_stamina").notNull().default(0),slots:integer("slots").notNull().default(0),dailyCostGc:integer("daily_cost_gc").notNull().default(0),status:text("status",{enum:["active","dismissed","dead"]}).notNull().default("active"),data:text("data",{mode:"json"}).notNull().default(sql`'{}'`).$type<Record<string,unknown>>() });
export const characterCraftingMaterials=sqliteTable("character_crafting_materials",{characterId:text("character_id").notNull().references(()=>characters.id),materialId:text("material_id").notNull(),quantity:integer("quantity").notNull().default(0)},table=>[primaryKey({columns:[table.characterId,table.materialId]})]);
export const craftingProjects=sqliteTable("crafting_projects",{id:text("id").primaryKey(),campaignId:text("campaign_id").references(()=>campaigns.id),characterId:text("character_id").notNull().references(()=>characters.id),recipeId:text("recipe_id").notNull(),targetInventoryItemId:text("target_inventory_item_id").references(()=>characterInventoryItems.id),progress:integer("progress").notNull().default(0),goal:integer("goal").notNull(),status:text("status",{enum:["active","complete","cancelled"]}).notNull().default("active"),source:text("source",{enum:["personal","institution"]}).notNull(),rush:integer("rush",{mode:"boolean"}).notNull().default(false),createdAt:text("created_at").notNull(),completedAt:text("completed_at")});
export const inventoryItemUpgrades=sqliteTable("inventory_item_upgrades",{id:text("id").primaryKey(),inventoryItemId:text("inventory_item_id").notNull().references(()=>characterInventoryItems.id),upgradeId:text("upgrade_id").notNull(),appliedAt:text("applied_at").notNull()},table=>[unique().on(table.inventoryItemId,table.upgradeId)]);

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

export const characters = sqliteTable("characters", {
  id: text("id").primaryKey(),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => users.id),
  campaignId: text("campaign_id").references(() => campaigns.id),
  name: text("name").notNull(),
  image: text("image"),
  // Nullable, not dropped - whether species/ancestry exists as an Alpha
  // character-creation concept at all is still unresolved (see
  // docs/alpha-rules-migration.md). Old wrong-book species ids are gone;
  // nothing currently writes this column.
  speciesId: text("species_id"),
  backgroundId: text("background_id"),
  // Alpha's three characteristics - see rules/alpha/characteristics.ts.
  // Replaces the old six-score (str/dex/con/int/wis/cha) JSON blob.
  strength: integer("strength").notNull().default(0),
  agility: integer("agility").notNull().default(0),
  mind: integer("mind").notNull().default(0),
  // XP-based advancement replaces the old class-level+hit-die-per-level
  // model - see docs/alpha-rebuild-roadmap.md Phase 8. No formula for what
  // unspentXp spends on or what totalXp thresholds grant yet; that's
  // blocked on the Characters playtest booklet.
  unspentXp: integer("unspent_xp").notNull().default(0),
  totalXp: integer("total_xp").notNull().default(0),
  // Treasure XP waits here until a rest completes. This prevents clients
  // from turning map pickups directly into spendable advancement currency.
  pendingXp: integer("pending_xp").notNull().default(0),
  favor: integer("favor").notNull().default(0),
  // Stamina is now the character's ONLY health resource (no separate HP,
  // no Mana/MP - see wiki/alpha/Character-and-Inventory.md). Column names
  // unchanged from the old house-rule Stamina resource; only the meaning
  // and the formula that fills them changed.
  currentStamina: integer("current_stamina").notNull().default(0),
  maxStamina: integer("max_stamina").notNull().default(0),
  // Flat currency ("gc" - gold coins), no denomination tiers - replaces
  // the old copper-denominated pp/gp/sp/cp system.
  currentGc: integer("current_gc").notNull().default(0),
  // JSON array of Backpack slot indices (0-9) currently wounded - see
  // characterInventoryItems below and the wound routes in
  // apps/server/src/routes/characters.ts.
  woundedBackpackSlots: text("wounded_backpack_slots", { mode: "json" })
    .notNull()
    .default(sql`'[]'`)
    .$type<number[]>(),
  // "legacy" marks a character created before the Playtest 2 schema
  // migration - its characteristics/Stamina are just column defaults, not
  // real values, since nothing carried them over (see migration 0021).
  // "crooked-moon" (migration 0031) marks a D&D 5e character for The
  // Crooked Moon campaign; its dnd columns below are authoritative and
  // the Alpha columns above are inert defaults.
  rulesetVersion: text("ruleset_version").notNull().default("playtest2").$type<"legacy" | "playtest2" | "crooked-moon">(),
  // Crooked Moon (5e) - six ability scores (full names live in the
  // schema's AbilityScores; columns stay short).
  str: integer("str"),
  dex: integer("dex"),
  con: integer("con"),
  int: integer("int"),
  wis: integer("wis"),
  cha: integer("cha"),
  currentHp: integer("current_hp"),
  maxHp: integer("max_hp"),
  temporaryHp: integer("temporary_hp").notNull().default(0),
  armorClassOverride: integer("armor_class_override"),
  inspiration: integer("inspiration", { mode: "boolean" }).notNull().default(false),
  deathSaveSuccesses: integer("death_save_successes").notNull().default(0),
  deathSaveFailures: integer("death_save_failures").notNull().default(0),
  hitDiceUsed: integer("hit_dice_used").notNull().default(0),
  currencyCp: integer("currency_cp").notNull().default(0),
  currencySp: integer("currency_sp").notNull().default(0),
  currencyEp: integer("currency_ep").notNull().default(0),
  currencyGp: integer("currency_gp").notNull().default(0),
  currencyPp: integer("currency_pp").notNull().default(0),
  skillProficiencies: text("skill_proficiencies", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  skillExpertises: text("skill_expertises", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  languageProficiencies: text("language_proficiencies", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  toolProficiencies: text("tool_proficiencies", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  weaponProficiencies: text("weapon_proficiencies", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  armorProficiencies: text("armor_proficiencies", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  knownSpells: text("known_spells", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  preparedSpells: text("prepared_spells", { mode: "json" }).notNull().default(sql`'[]'`).$type<string[]>(),
  spellSlotsRemaining: text("spell_slots_remaining", { mode: "json" }).notNull().default(sql`'{}'`).$type<Record<string, number>>(),
  alignment: text("alignment"),
  deity: text("deity"),
  lifecycleStatus: text("lifecycle_status", { enum: ["active", "dead", "retired"] }).notNull().default("active"),
  retirementBenefit: text("retirement_benefit", { enum: ["best_steward_ever", "crow_daddy", "generous_benefactor", "master_mentor", "work_with_my_hands"] }),
  retiredAt: text("retired_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const characterXpLedger = sqliteTable("character_xp_ledger", {
  id: text("id").primaryKey(),
  characterId: text("character_id").notNull().references(() => characters.id),
  amount: integer("amount").notNull(),
  state: text("state", { enum: ["pending", "settled", "spent", "adjustment"] }).notNull(),
  reason: text("reason").notNull(),
  createdBy: text("created_by").notNull().references(() => users.id),
  createdAt: text("created_at").notNull(),
});

export const characterAdvancements = sqliteTable(
  "character_advancements",
  {
    id: text("id").primaryKey(),
    characterId: text("character_id").notNull().references(() => characters.id),
    track: text("track", { enum: ["expertise_stamina", "characteristic"] }).notNull(),
    threshold: integer("threshold").notNull(),
    choice: text("choice").notNull(),
    characteristic: text("characteristic", { enum: ["strength", "agility", "mind"] }),
    staminaGained: integer("stamina_gained").notNull().default(0),
    expertiseUsesGained: integer("expertise_uses_gained").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (table) => [unique().on(table.characterId, table.track, table.threshold)],
);

export const characterExpertises = sqliteTable(
  "character_expertises",
  {
    id: text("id").primaryKey(),
    characterId: text("character_id").notNull().references(() => characters.id),
    name: text("name").notNull(),
    category: text("category", { enum: ["general", "spellcasting", "weapon"] }).notNull(),
    currentUses: integer("current_uses").notNull(),
    maxUses: integer("max_uses").notNull(),
    advancementUses: integer("advancement_uses").notNull().default(0),
    source: text("source", { enum: ["background", "advancement"] }).notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [unique().on(table.characterId, table.name)],
);

export const replacementBackgroundOffers = sqliteTable("replacement_background_offers", {
  id: text("id").primaryKey(),
  predecessorCharacterId: text("predecessor_character_id").notNull().references(() => characters.id),
  ownerUserId: text("owner_user_id").notNull().references(() => users.id),
  campaignId: text("campaign_id").references(() => campaigns.id),
  backgroundIds: text("background_ids", { mode: "json" }).notNull().$type<string[]>(),
  rollCount: integer("roll_count").notNull(),
  usedAt: text("used_at"),
  createdAt: text("created_at").notNull(),
});

export const characterTraits = sqliteTable("character_traits", {
  id: text("id").primaryKey(),
  characterId: text("character_id").notNull().references(() => characters.id),
  traitId: text("trait_id").notNull(),
  source: text("source", { enum: ["background", "purchased"] }).notNull(),
  xpSpent: integer("xp_spent").notNull().default(0),
  createdAt: text("created_at").notNull(),
}, (table) => [unique().on(table.characterId, table.traitId)]);

export const characterClassLevels = sqliteTable("character_class_levels", {
  id: text("id").primaryKey(),
  characterId: text("character_id")
    .notNull()
    .references(() => characters.id),
  classId: text("class_id").notNull(),
  levels: integer("levels").notNull(),
  // Crooked Moon Folk Horror subclass slug (compendium "subclass"), or
  // null when the character follows a core-rules subclass.
  subclassId: text("subclass_id"),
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
});

export const characterConditions = sqliteTable("character_conditions", {
  id: text("id").primaryKey(),
  characterId: text("character_id")
    .notNull()
    .references(() => characters.id),
  // Free-text, not a compendium reference - see CharacterConditionSchema in
  // packages/schema/src/condition.ts for why (5.5 Conditions is still an
  // untranscribed stub in the source book).
  name: text("name").notNull(),
  source: text("source"),
  // Both null = indefinite, cleared manually (a GM removing it is always
  // valid regardless of duration type). "rounds" countable durations are
  // decremented by whatever advances combat rounds; nothing currently does,
  // so remainingRounds only ever changes via explicit GM edits until a
  // round-tracking system exists to decrement it automatically.
  durationType: text("duration_type", { enum: ["rounds", "indefinite"] }).notNull().default("indefinite"),
  remainingRounds: integer("remaining_rounds"),
  appliedAt: text("applied_at").notNull(),
});

// One row per occupied slot - an empty slot simply has no row, rather than
// a row with null fields. `slot` is a fixed id from the UI's own slot
// layout ("hand:0".."hand:1", "belt:0".."belt:3", "backpack:0".."backpack:9")
// rather than a free-floating position, so "move to an empty slot" and
// "swap two slots" are both just upserts/deletes keyed by (characterId,
// slot) - no separate ordering/position column to keep in sync. There's no
// item compendium yet (only species/class/background/monster types exist),
// so items are freeform label+bulk+charges rather than referencing a
// shared item definition - the same simplification the rest of this build
// has made elsewhere (e.g. combat's attack expression isn't tied to a
// weapon record either).
export const characterInventoryItems = sqliteTable(
  "character_inventory_items",
  {
    id: text("id").primaryKey(),
    itemId: text("item_id"),
    characterId: text("character_id")
      .notNull()
      .references(() => characters.id),
    slot: text("slot").notNull(),
    label: text("label").notNull(),
    charges: integer("charges"),
    maxCharges: integer("max_charges"),
    quantity: integer("quantity").notNull().default(1),
    bulk: real("bulk").notNull().default(0),
    acBonus: integer("ac_bonus").notNull().default(0),
  },
  (table) => [unique().on(table.characterId, table.slot)],
);

// World loot sitting on a scene's map - created when an item is voluntarily
// dropped or forced off a character by a wounded Backpack slot, removed
// only on pickup or GM cleanup. `droppedByCharacterId` is nullable (not a
// hard FK-on-delete concern here) since a dropped item deliberately
// outlives whatever character last held it - deleting that character
// shouldn't delete loot already sitting on the ground.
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
  bulk: real("bulk").notNull().default(0),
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
        "trait",
        "background",
        "spell",
        "item",
        "monster",
        "condition",
        "rule",
        "expertise",
        "maneuver",
        "reaction",
        "encounter",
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
// bulk/charges/pickup semantics, which don't apply to a painted floor tile).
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

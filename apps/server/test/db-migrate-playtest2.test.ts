import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { classifySchemaState, tableExists, inspectDatabase } from "../src/scripts/lib/db-inspect.js";
import { apply0019, apply0020, apply0021, runMigration } from "../src/scripts/lib/playtest2-migration.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const drizzleDir = resolve(__dirname, "../drizzle");
const fixturePath = resolve(__dirname, "fixtures/pre-0020-populated.sqlite");
// Railway production turned out to be one full migration further behind
// than this file's other fixture (which matches what local dev's history
// actually was) - it never got 0019 either. See docs/playtest2-production-
// migration.md. Derived from the same real backup by reverse-applying
// 0019's DDL, not hand-authored from scratch.
const pre0019FixturePath = resolve(__dirname, "fixtures/pre-0019-populated.sqlite");

const DEPENDENT_TABLES = ["character_class_levels", "tokens", "character_conditions", "character_inventory_items"] as const;

let tmpDir: string;
let dbPath: string;
let db: Database.Database;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "crooked-moon-migration-test-"));
  dbPath = join(tmpDir, "crooked-moon.sqlite");
  copyFileSync(fixturePath, dbPath);
  db = new Database(dbPath);
});

afterEach(() => {
  db.close();
  rmSync(tmpDir, { recursive: true, force: true });
});

// Snapshots exactly what "data survived" means for this migration: not
// just row counts, but that every dependent row's character_id still
// resolves to a character that still exists, under the same id.
function snapshotRelationalState(database: Database.Database) {
  const characterIds = new Set((database.prepare(`SELECT id FROM characters`).all() as { id: string }[]).map((r) => r.id));
  // tokens.character_id is nullable (an unlinked/monster token has none) -
  // only non-null values are real FK references worth checking.
  const dependentCharacterIds: Record<string, string[]> = {};
  for (const table of DEPENDENT_TABLES) {
    dependentCharacterIds[table] = (database.prepare(`SELECT character_id FROM ${table} WHERE character_id IS NOT NULL`).all() as { character_id: string }[]).map(
      (r) => r.character_id,
    );
  }
  const rowCounts: Record<string, number> = {};
  for (const table of [...DEPENDENT_TABLES, "characters"]) {
    rowCounts[table] = (database.prepare(`SELECT COUNT(*) as n FROM ${table}`).get() as { n: number }).n;
  }
  return { characterIds, dependentCharacterIds, rowCounts };
}

describe("real pre-0020 fixture", () => {
  it("is genuinely pre-0020 and FK-clean before any migration runs", () => {
    expect(classifySchemaState(db)).toBe("pre-0020");
    db.pragma("foreign_keys = ON");
    expect(db.pragma("foreign_key_check")).toEqual([]);
    expect((db.prepare(`SELECT COUNT(*) as n FROM characters`).get() as { n: number }).n).toBeGreaterThanOrEqual(29);
  });
});

describe("runMigration against a realistic populated database", () => {
  it("migrates cleanly and preserves every character id and every dependent row's link", () => {
    const before = snapshotRelationalState(db);
    expect(before.rowCounts.characters).toBeGreaterThan(0);
    expect(before.dependentCharacterIds.character_class_levels.length).toBeGreaterThan(0);
    expect(before.dependentCharacterIds.tokens.length).toBeGreaterThan(0);
    expect(before.dependentCharacterIds.character_conditions.length).toBeGreaterThan(0);
    expect(before.dependentCharacterIds.character_inventory_items.length).toBeGreaterThan(0);

    const result = runMigration(db, drizzleDir);

    expect(result.startState).toBe("pre-0020");
    expect(result.step0019.ddlApplied).toBe(false); // already applied on this fixture
    expect(result.step0020.ddlApplied).toBe(true);
    expect(result.fkCheckAfter0020).toEqual([]);
    expect(result.step0021.ddlApplied).toBe(true);
    expect(result.endState).toBe("post-0021");

    db.pragma("foreign_keys = ON");
    expect(db.pragma("foreign_key_check")).toEqual([]);
    expect(tableExists(db, "character_levels")).toBe(false);

    const after = snapshotRelationalState(db);
    // Same character ids, same count - migration renames a table, it
    // doesn't touch primary keys.
    expect(after.characterIds).toEqual(before.characterIds);
    expect(after.rowCounts).toEqual(before.rowCounts);
    for (const table of DEPENDENT_TABLES) {
      expect([...after.dependentCharacterIds[table]].sort()).toEqual([...before.dependentCharacterIds[table]].sort());
      for (const characterId of after.dependentCharacterIds[table]) {
        expect(after.characterIds.has(characterId)).toBe(true);
      }
    }

    // Every pre-existing character is legacy - the migration never invents
    // real Playtest 2 characteristics for data it didn't create.
    const rulesetCounts = db.prepare(`SELECT ruleset_version, COUNT(*) as n FROM characters GROUP BY ruleset_version`).all();
    expect(rulesetCounts).toEqual([{ ruleset_version: "legacy", n: before.rowCounts.characters }]);
  });

  it("is idempotent - re-running after a full success changes nothing", () => {
    runMigration(db, drizzleDir);
    const after1 = snapshotRelationalState(db);

    const second = runMigration(db, drizzleDir);
    expect(second.step0019.ddlApplied).toBe(false);
    expect(second.step0020.ddlApplied).toBe(false);
    expect(second.step0021.ddlApplied).toBe(false);
    expect(second.endState).toBe("post-0021");

    const after2 = snapshotRelationalState(db);
    expect(after2).toEqual(after1);
  });

  it("does not destructively reset ruleset_version on characters created after 0021", () => {
    runMigration(db, drizzleDir);
    // A real Playtest 2 character, created through the normal app flow
    // after this database was migrated.
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO characters (id, owner_user_id, campaign_id, name, image, species_id, background_id, strength, agility, mind, unspent_xp, total_xp, favor, current_stamina, max_stamina, current_gc, wounded_backpack_slots, ruleset_version, created_at, updated_at)
       VALUES ('new-char-1', (SELECT owner_user_id FROM characters LIMIT 1), NULL, 'Fresh Crow', NULL, NULL, NULL, 2, 1, 0, 0, 0, 0, 10, 10, 0, '[]', 'playtest2', ?, ?)`,
    ).run(now, now);

    // 0021's own SQL unconditionally sets ruleset_version='legacy' on every
    // row - re-invoking apply0021 must be a guarded no-op, or this new
    // character would be silently corrupted back to "legacy".
    const result = apply0021(db, drizzleDir);
    expect(result.ddlApplied).toBe(false);

    const row = db.prepare(`SELECT ruleset_version FROM characters WHERE id = 'new-char-1'`).get() as { ruleset_version: string };
    expect(row.ruleset_version).toBe("playtest2");
  });

  it("refuses apply0021 if 0020 hasn't run yet", () => {
    expect(() => apply0021(db, drizzleDir)).toThrow(/apply0020 first/);
  });
});

describe("interrupted migration recovery", () => {
  it("rolls back cleanly if the 0020 transaction fails partway through, and a retry then succeeds", () => {
    // Simulates a crash at any point inside 0020's transaction (whether
    // that's "after the temp table exists", "after data copy", or "before
    // FK re-enable" doesn't matter here - they're all sub-steps of the
    // SAME database transaction in this design, so a crash at any of them
    // has the identical observable effect: SQLite rolls the whole thing
    // back on an uncommitted/aborted transaction).
    expect(() => {
      db.transaction(() => {
        db.exec("DROP TABLE `character_levels`");
        db.exec("CREATE TABLE `__new_characters` (`id` text PRIMARY KEY NOT NULL)");
        db.exec("INSERT INTO __new_characters SELECT id FROM characters");
        db.exec("THIS IS NOT VALID SQL - simulated crash mid-transaction");
      })();
    }).toThrow();

    // Rolled back: character_levels is back, no leftover __new_characters.
    expect(tableExists(db, "character_levels")).toBe(true);
    expect(tableExists(db, "__new_characters")).toBe(false);
    expect(classifySchemaState(db)).toBe("pre-0020");

    // A real retry from this reverted state succeeds cleanly.
    const result = runMigration(db, drizzleDir);
    expect(result.endState).toBe("post-0021");
    db.pragma("foreign_keys = ON");
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });

  it("backfills the journal row if 0020's DDL committed but the journal write didn't happen yet", () => {
    // Manually apply just 0020's DDL (bypassing apply0020's own journal
    // write) to reproduce "the transaction committed, then the process
    // died before the next line ran."
    db.pragma("foreign_keys = OFF");
    db.transaction(() => {
      db.exec("DROP TABLE `character_levels`");
      db.exec(`CREATE TABLE __new_characters (
        id text PRIMARY KEY NOT NULL, owner_user_id text NOT NULL, campaign_id text, name text NOT NULL, image text,
        species_id text, background_id text, strength integer DEFAULT 0 NOT NULL, agility integer DEFAULT 0 NOT NULL,
        mind integer DEFAULT 0 NOT NULL, unspent_xp integer DEFAULT 0 NOT NULL, total_xp integer DEFAULT 0 NOT NULL,
        favor integer DEFAULT 0 NOT NULL, current_stamina integer DEFAULT 0 NOT NULL, max_stamina integer DEFAULT 0 NOT NULL,
        current_gc integer DEFAULT 0 NOT NULL, wounded_backpack_slots text DEFAULT '[]' NOT NULL, created_at text NOT NULL, updated_at text NOT NULL)`);
      db.exec(
        `INSERT INTO __new_characters (id, owner_user_id, campaign_id, name, image, species_id, background_id, favor, current_stamina, max_stamina, wounded_backpack_slots, created_at, updated_at)
         SELECT id, owner_user_id, campaign_id, name, image, species_id, background_id, favor, current_stamina, max_stamina, wounded_backpack_slots, created_at, updated_at FROM characters`,
      );
      db.exec("DROP TABLE characters");
      db.exec("ALTER TABLE __new_characters RENAME TO characters");
    })();
    db.pragma("foreign_keys = ON");
    expect(classifySchemaState(db)).toBe("post-0020-pre-0021");
    const inspectionBefore = inspectDatabase(dbPath, drizzleDir);
    expect(inspectionBefore.journal?.hasRowFor0020).toBe(false);

    // apply0020, called again, must recognize the schema is already there
    // and just backfill the journal row - never re-run the DDL (which
    // would immediately fail: character_levels/characters are already
    // gone/renamed).
    const result = apply0020(db, drizzleDir);
    expect(result.ddlApplied).toBe(false);
    expect(result.journalBackfilled).toBe(true);

    const inspectionAfter = inspectDatabase(dbPath, drizzleDir);
    expect(inspectionAfter.journal?.hasRowFor0020).toBe(true);

    // And the rest of the migration proceeds normally from here.
    const finalResult = runMigration(db, drizzleDir);
    expect(finalResult.endState).toBe("post-0021");
  });

  it("backfills the journal row if 0021's DDL committed but the journal write didn't happen yet", () => {
    apply0020(db, drizzleDir); // gets to post-0020-pre-0021 normally, with its journal row written
    // Now reproduce 0021 committing without its journal row.
    db.transaction(() => {
      db.exec("ALTER TABLE `characters` ADD `ruleset_version` text DEFAULT 'playtest2' NOT NULL");
      db.exec("UPDATE `characters` SET `ruleset_version` = 'legacy'");
    })();
    expect(classifySchemaState(db)).toBe("post-0021");
    const inspectionBefore = inspectDatabase(dbPath, drizzleDir);
    expect(inspectionBefore.journal?.hasRowFor0021).toBe(false);

    const result = apply0021(db, drizzleDir);
    expect(result.ddlApplied).toBe(false);
    expect(result.journalBackfilled).toBe(true);

    const inspectionAfter = inspectDatabase(dbPath, drizzleDir);
    expect(inspectionAfter.journal?.hasRowFor0021).toBe(true);
  });
});

describe("empty pre-0020 database", () => {
  it("migrates cleanly with zero characters and zero dependent rows", () => {
    db.pragma("foreign_keys = OFF");
    // combat_participants references tokens (not characters directly, so
    // it's not in DEPENDENT_TABLES) - clear it too so wiping tokens
    // doesn't leave it with a dangling reference unrelated to what this
    // test is actually checking.
    for (const table of [...DEPENDENT_TABLES, "character_levels", "characters", "combat_participants"]) db.exec(`DELETE FROM ${table}`);
    expect(classifySchemaState(db)).toBe("pre-0020");

    const result = runMigration(db, drizzleDir);
    expect(result.endState).toBe("post-0021");
    expect(result.fkCheckAfter0020).toEqual([]);
    expect((db.prepare(`SELECT COUNT(*) as n FROM characters`).get() as { n: number }).n).toBe(0);
    db.pragma("foreign_keys = ON");
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("real pre-0019 fixture (matches Railway production's actual starting point)", () => {
  let tmp2: string;
  let dbPath2: string;
  let db2: Database.Database;

  beforeEach(() => {
    tmp2 = mkdtempSync(join(tmpdir(), "crooked-moon-migration-test-0019-"));
    dbPath2 = join(tmp2, "crooked-moon.sqlite");
    copyFileSync(pre0019FixturePath, dbPath2);
    db2 = new Database(dbPath2);
  });
  afterEach(() => {
    db2.close();
    rmSync(tmp2, { recursive: true, force: true });
  });

  it("is genuinely pre-0019 and FK-clean", () => {
    expect(classifySchemaState(db2)).toBe("pre-0019");
    db2.pragma("foreign_keys = ON");
    expect(db2.pragma("foreign_key_check")).toEqual([]);
  });

  it("migrates all the way from pre-0019 through 0019, 0020, and 0021 in one run, preserving data", () => {
    const characterIdsBefore = new Set((db2.prepare(`SELECT id FROM characters`).all() as { id: string }[]).map((r) => r.id));
    const conditionCountBefore = (db2.prepare(`SELECT COUNT(*) as n FROM character_conditions`).get() as { n: number }).n;

    const result = runMigration(db2, drizzleDir);
    expect(result.startState).toBe("pre-0019");
    expect(result.step0019.ddlApplied).toBe(true);
    expect(result.fkCheckAfter0019).toEqual([]);
    expect(result.step0020.ddlApplied).toBe(true);
    expect(result.fkCheckAfter0020).toEqual([]);
    expect(result.step0021.ddlApplied).toBe(true);
    expect(result.endState).toBe("post-0021");

    db2.pragma("foreign_keys = ON");
    expect(db2.pragma("foreign_key_check")).toEqual([]);
    expect(tableExists(db2, "character_levels")).toBe(false); // created by 0019, dropped again by 0020
    expect(tableExists(db2, "campaign_invites")).toBe(true); // created by 0019, untouched by 0020/0021

    const characterIdsAfter = new Set((db2.prepare(`SELECT id FROM characters`).all() as { id: string }[]).map((r) => r.id));
    expect(characterIdsAfter).toEqual(characterIdsBefore);

    const conditionCols = new Set((db2.prepare(`PRAGMA table_info(character_conditions)`).all() as { name: string }[]).map((r) => r.name));
    expect(conditionCols.has("duration_type")).toBe(true);
    expect(conditionCols.has("remaining_rounds")).toBe(true);
    expect((db2.prepare(`SELECT COUNT(*) as n FROM character_conditions`).get() as { n: number }).n).toBe(conditionCountBefore);
  });

  it("is idempotent across the full pre-0019 -> post-0021 run", () => {
    runMigration(db2, drizzleDir);
    const second = runMigration(db2, drizzleDir);
    expect(second.step0019.ddlApplied).toBe(false);
    expect(second.step0020.ddlApplied).toBe(false);
    expect(second.step0021.ddlApplied).toBe(false);
    expect(second.endState).toBe("post-0021");
  });

  it("apply0020 refuses to run before apply0019 on a genuinely pre-0019 database", () => {
    expect(() => apply0020(db2, drizzleDir)).toThrow(/apply0019 first/);
  });

  it("backfills the 0019 journal row if its DDL committed but bookkeeping didn't", () => {
    db2.transaction(() => {
      db2.exec(`CREATE TABLE campaign_invites (
        id text PRIMARY KEY NOT NULL, campaign_id text NOT NULL, code_hash text NOT NULL, created_by text NOT NULL,
        created_at text NOT NULL, expires_at text, max_uses integer DEFAULT 1 NOT NULL, uses integer DEFAULT 0 NOT NULL, revoked_at text,
        FOREIGN KEY (campaign_id) REFERENCES campaigns(id), FOREIGN KEY (created_by) REFERENCES users(id))`);
      db2.exec(`CREATE UNIQUE INDEX campaign_invites_code_hash_unique ON campaign_invites (code_hash)`);
      db2.exec(`CREATE TABLE character_levels (
        id text PRIMARY KEY NOT NULL, character_id text NOT NULL, level integer NOT NULL, class_id text NOT NULL,
        hit_die_roll integer, hp_gained integer NOT NULL, created_at text NOT NULL,
        FOREIGN KEY (character_id) REFERENCES characters(id))`);
      db2.exec(`CREATE UNIQUE INDEX character_levels_character_id_level_unique ON character_levels (character_id, level)`);
      db2.exec(`ALTER TABLE character_conditions ADD duration_type text DEFAULT 'indefinite' NOT NULL`);
      db2.exec(`ALTER TABLE character_conditions ADD remaining_rounds integer`);
    })();
    expect(classifySchemaState(db2)).toBe("pre-0020");
    const before = inspectDatabase(dbPath2, drizzleDir);
    expect(before.journal?.hasRowFor0019).toBe(false);

    const result = apply0019(db2, drizzleDir);
    expect(result.ddlApplied).toBe(false);
    expect(result.journalBackfilled).toBe(true);

    const after = inspectDatabase(dbPath2, drizzleDir);
    expect(after.journal?.hasRowFor0019).toBe(true);
  });
});

describe("genuinely fresh database (no characters table at all)", () => {
  it("classifySchemaState reports no-schema-yet, and runMigration refuses rather than treating it as unexpected", () => {
    const tmp3 = mkdtempSync(join(tmpdir(), "crooked-moon-migration-test-fresh-"));
    const dbPath3 = join(tmp3, "crooked-moon.sqlite");
    const db3 = new Database(dbPath3);
    try {
      expect(classifySchemaState(db3)).toBe("no-schema-yet");
      expect(() => runMigration(db3, drizzleDir)).toThrow(/normal db:migrate first/);
    } finally {
      db3.close();
      rmSync(tmp3, { recursive: true, force: true });
    }
  });
});

describe("unexpected intermediate state", () => {
  it("runMigration refuses to guess when the schema is neither pre-0020 nor a clean post-0020 shape", () => {
    // Half-applied by hand: strength added, but the old columns and
    // character_levels are still there too - not a state either migration
    // step produces on its own.
    db.exec("ALTER TABLE characters ADD COLUMN strength integer DEFAULT 0 NOT NULL");
    expect(classifySchemaState(db)).toBe("unexpected-intermediate");
    expect(() => runMigration(db, drizzleDir)).toThrow(/unexpected intermediate state/);
  });
});

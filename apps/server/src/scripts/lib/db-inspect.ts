// Read-only schema/data inspection shared by db-preflight.ts and
// db-migrate-playtest2.ts. Never mutates the database. Schema state is
// always derived from the ACTUAL columns/tables present (via sqlite_master
// / PRAGMA table_info), never from the __drizzle_migrations journal alone -
// a manual/partial migration run can commit real schema changes without
// the journal knowing about it, and the journal is checked separately as
// its own cross-reference, not treated as ground truth.
import crypto from "node:crypto";
import { readFileSync, statfsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import Database from "better-sqlite3";

// "pre-0019" was added after discovering Railway production is further
// behind than local dev ever was - it never got 0019 (which creates
// character_levels/campaign_invites and adds two character_conditions
// columns) at all, not just 0020/0021. 0019 itself is plain additive DDL
// (no table recreation), so it's safe through a normal transaction - only
// 0020's characters-table recreation needs the special FK-off-outside-a-
// transaction handling.
// "no-schema-yet" is a genuinely fresh/empty database - before even
// migration 0000 has run, `characters` doesn't exist at all. That's not
// "unexpected" - it's the normal starting point for a brand-new
// deployment, and the normal `db:migrate` handles 0000-0021 on an empty
// database just fine (nothing to violate a FK constraint against). This
// tool only exists for the populated-database case; a fresh database
// should just defer to db:migrate entirely.
export type SchemaState = "no-schema-yet" | "pre-0019" | "pre-0020" | "post-0020-pre-0021" | "post-0021" | "unexpected-intermediate";

const OLD_ONLY_COLUMNS = ["ability_scores", "level", "current_hp", "max_hp", "current_mp", "max_mp", "current_copper"];
const NEW_0020_COLUMNS = ["strength", "agility", "mind", "unspent_xp", "total_xp", "current_gc"];
const NEW_0021_COLUMNS = ["ruleset_version"];
const NEW_0019_CONDITION_COLUMNS = ["duration_type", "remaining_rounds"];

// The four tables that currently hold a FK to characters.id (see
// db/schema.ts) - these are what the 0020 table recreation must not
// orphan/violate. character_levels held one too, pre-0020, before that
// migration drops the table outright.
export const DEPENDENT_TABLES = ["character_class_levels", "tokens", "character_conditions", "character_inventory_items"] as const;

export function getTableColumns(db: Database.Database, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${JSON.stringify(table)})`).all() as { name: string }[];
  return new Set(rows.map((r) => r.name));
}

export function tableExists(db: Database.Database, table: string): boolean {
  return !!db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`).get(table);
}

export function classifySchemaState(db: Database.Database): SchemaState {
  if (!tableExists(db, "characters")) return "no-schema-yet";
  const cols = getTableColumns(db, "characters");
  const hasAnyOld = OLD_ONLY_COLUMNS.some((c) => cols.has(c));
  const hasAllOld = OLD_ONLY_COLUMNS.every((c) => cols.has(c));
  const hasAnyNew0020 = NEW_0020_COLUMNS.some((c) => cols.has(c));
  const hasAllNew0020 = NEW_0020_COLUMNS.every((c) => cols.has(c));
  const hasNew0021 = NEW_0021_COLUMNS.every((c) => cols.has(c));
  const charLevelsExists = tableExists(db, "character_levels");
  const campaignInvitesExists = tableExists(db, "campaign_invites");
  const conditionCols = getTableColumns(db, "character_conditions");
  const hasNew0019ConditionCols = NEW_0019_CONDITION_COLUMNS.every((c) => conditionCols.has(c));

  if (hasAllOld && !hasAnyNew0020 && !charLevelsExists && !campaignInvitesExists && !hasNew0019ConditionCols) return "pre-0019";
  if (hasAllOld && !hasAnyNew0020 && charLevelsExists && campaignInvitesExists && hasNew0019ConditionCols && !hasNew0021) return "pre-0020";
  if (!hasAnyOld && hasAllNew0020 && !charLevelsExists && !hasNew0021) return "post-0020-pre-0021";
  if (!hasAnyOld && hasAllNew0020 && !charLevelsExists && hasNew0021) return "post-0021";
  return "unexpected-intermediate";
}

// sha256 of the raw migration file, exactly how drizzle-orm's own
// migrator hashes it (see drizzle-orm/migrator.js readMigrationFiles) -
// used to write/verify __drizzle_migrations rows that a normal
// `db:migrate` run will recognize later.
export function migrationHash(sqlFilePath: string): string {
  return crypto.createHash("sha256").update(readFileSync(sqlFilePath, "utf-8")).digest("hex");
}

export interface JournalCheck {
  tableExists: boolean;
  hasRowFor0019: boolean;
  hasRowFor0020: boolean;
  hasRowFor0021: boolean;
}

// Cross-checks the migration bookkeeping table against the three
// migrations' real file hashes - independent of, and never a substitute
// for, classifySchemaState()'s direct column inspection (see module
// comment).
export function checkJournal(db: Database.Database, drizzleDir: string): JournalCheck {
  if (!tableExists(db, "__drizzle_migrations")) {
    return { tableExists: false, hasRowFor0019: false, hasRowFor0020: false, hasRowFor0021: false };
  }
  const hash0019 = migrationHash(resolve(drizzleDir, "0019_demonic_solo.sql"));
  const hash0020 = migrationHash(resolve(drizzleDir, "0020_faithful_puppet_master.sql"));
  const hash0021 = migrationHash(resolve(drizzleDir, "0021_ruleset_version.sql"));
  const rows = db.prepare(`SELECT hash FROM __drizzle_migrations`).all() as { hash: string }[];
  const hashes = new Set(rows.map((r) => r.hash));
  return { tableExists: true, hasRowFor0019: hashes.has(hash0019), hasRowFor0020: hashes.has(hash0020), hasRowFor0021: hashes.has(hash0021) };
}

export interface DependentRowCounts {
  [table: string]: number;
}

export function countDependentRows(db: Database.Database): DependentRowCounts {
  const counts: DependentRowCounts = {};
  for (const table of DEPENDENT_TABLES) {
    if (!tableExists(db, table)) continue;
    counts[table] = (db.prepare(`SELECT COUNT(*) as n FROM ${table}`).get() as { n: number }).n;
  }
  if (tableExists(db, "character_levels")) {
    counts.character_levels = (db.prepare(`SELECT COUNT(*) as n FROM character_levels`).get() as { n: number }).n;
  }
  return counts;
}

export interface DbInspection {
  reachable: boolean;
  error?: string;
  foreignKeysOn: boolean;
  schemaState: SchemaState;
  journal: JournalCheck | null;
  totalCharacters: number;
  legacyCharacters: number | null; // null if ruleset_version doesn't exist yet
  dependentRowCounts: DependentRowCounts;
  fkCheckClean: boolean;
  fkViolations: unknown[];
  diskFreeBytes: number | null;
}

export function inspectDatabase(databasePath: string, drizzleDir: string): DbInspection {
  let db: Database.Database;
  try {
    db = new Database(databasePath, { readonly: true, fileMustExist: true });
  } catch (err) {
    return {
      reachable: false,
      error: err instanceof Error ? err.message : String(err),
      foreignKeysOn: false,
      schemaState: "unexpected-intermediate",
      journal: null,
      totalCharacters: 0,
      legacyCharacters: null,
      dependentRowCounts: {},
      fkCheckClean: false,
      fkViolations: [],
      diskFreeBytes: null,
    };
  }
  try {
    // A read-only connection still needs foreign_keys explicitly requested
    // to report its actual would-be value - this reads the pragma, it
    // doesn't change anything on a readonly handle.
    db.pragma("foreign_keys = ON");
    const foreignKeysOn = db.pragma("foreign_keys", { simple: true }) === 1;
    const schemaState = classifySchemaState(db);
    const journal = checkJournal(db, drizzleDir);
    const totalCharacters = tableExists(db, "characters") ? (db.prepare(`SELECT COUNT(*) as n FROM characters`).get() as { n: number }).n : 0;
    const legacyCharacters =
      schemaState === "post-0021" ? (db.prepare(`SELECT COUNT(*) as n FROM characters WHERE ruleset_version = 'legacy'`).get() as { n: number }).n : null;
    const dependentRowCounts = countDependentRows(db);
    const fkViolations = db.pragma("foreign_key_check") as unknown[];
    let diskFreeBytes: number | null = null;
    try {
      const stats = statfsSync(dirname(databasePath));
      diskFreeBytes = stats.bavail * stats.bsize;
    } catch {
      diskFreeBytes = null;
    }
    return {
      reachable: true,
      foreignKeysOn,
      schemaState,
      journal,
      totalCharacters,
      legacyCharacters,
      dependentRowCounts,
      fkCheckClean: fkViolations.length === 0,
      fkViolations,
      diskFreeBytes,
    };
  } finally {
    db.close();
  }
}

export function assertPre0020Schema(db: Database.Database): void {
  const state = classifySchemaState(db);
  if (state !== "pre-0020") {
    throw new Error(`Expected pre-0020 schema, but classifySchemaState() returned "${state}" - refusing to guess. Run db:preflight for a full report.`);
  }
}

export function assertPost0021Schema(db: Database.Database): void {
  const cols = getTableColumns(db, "characters");
  const missing = [...NEW_0020_COLUMNS, ...NEW_0021_COLUMNS].filter((c) => !cols.has(c));
  if (missing.length > 0) {
    throw new Error(`Post-migration assertion failed - characters is missing column(s): ${missing.join(", ")}`);
  }
  const stale = OLD_ONLY_COLUMNS.filter((c) => cols.has(c));
  if (stale.length > 0) {
    throw new Error(`Post-migration assertion failed - characters still has old column(s) that should have been dropped: ${stale.join(", ")}`);
  }
  if (tableExists(db, "character_levels")) {
    throw new Error(`Post-migration assertion failed - character_levels table should have been dropped by 0020`);
  }
}

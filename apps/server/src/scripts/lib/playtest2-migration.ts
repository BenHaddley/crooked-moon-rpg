// The testable core of the production migration - pure functions over an
// already-open better-sqlite3 connection, with no knowledge of file paths,
// locking, or backups (those are CLI concerns, see db-migrate-playtest2.ts).
// Every function here is idempotent by construction: it inspects real
// schema state first and treats "already applied" as success, never as an
// error, and never re-runs a migration's SQL once its schema shape is
// already present.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type Database from "better-sqlite3";
import { classifySchemaState, migrationHash, tableExists } from "./db-inspect.js";

export interface StepResult {
  ddlApplied: boolean;
  journalBackfilled: boolean;
}

function splitStatements(sql: string): string[] {
  return sql
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);
}

function journalRowExists(db: Database.Database, hash: string): boolean {
  if (!tableExists(db, "__drizzle_migrations")) return false;
  return !!db.prepare(`SELECT 1 FROM __drizzle_migrations WHERE hash = ?`).get(hash);
}

// __drizzle_migrations is created by drizzle's own migrator (CREATE TABLE
// IF NOT EXISTS ... id SERIAL PRIMARY KEY, hash text, created_at numeric) -
// recreated identically here since this path may run before drizzle's
// migrator has ever touched this database (e.g. a genuinely fresh prod DB
// going straight through db-migrate-playtest2 first).
function ensureJournalTable(db: Database.Database): void {
  db.exec(`CREATE TABLE IF NOT EXISTS __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)`);
}

function recordJournalRow(db: Database.Database, hash: string, when: number): void {
  ensureJournalTable(db);
  if (!journalRowExists(db, hash)) {
    db.prepare(`INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)`).run(hash, when);
  }
}

function journalWhen(drizzleDir: string, tag: string): number {
  const journal = JSON.parse(readFileSync(resolve(drizzleDir, "meta/_journal.json"), "utf-8")) as {
    entries: { tag: string; when: number }[];
  };
  const entry = journal.entries.find((e) => e.tag === tag);
  if (!entry) throw new Error(`No journal entry found for tag "${tag}" in ${drizzleDir}/meta/_journal.json`);
  return entry.when;
}

// Applies 0019 (creates character_levels/campaign_invites, adds two
// character_conditions columns) if the schema doesn't already show its
// shape. Purely additive DDL - no table recreation, so unlike 0020 it's
// safe to run in a normal transaction with foreign_keys left on
// throughout. This exists because Railway production turned out to be one
// migration further behind than local dev ever was (see docs/playtest2-
// production-migration.md) - 0020/0021 alone weren't enough there.
export function apply0019(db: Database.Database, drizzleDir: string): StepResult {
  const sqlPath = resolve(drizzleDir, "0019_demonic_solo.sql");
  const hash = migrationHash(sqlPath);
  const when = journalWhen(drizzleDir, "0019_demonic_solo");

  const state = classifySchemaState(db);
  if (state !== "pre-0019") {
    const backfilled = !journalRowExists(db, hash);
    if (backfilled) recordJournalRow(db, hash, when);
    return { ddlApplied: false, journalBackfilled: backfilled };
  }

  const statements = splitStatements(readFileSync(sqlPath, "utf-8"));
  db.transaction(() => {
    for (const statement of statements) db.exec(statement);
  })();
  recordJournalRow(db, hash, when);
  return { ddlApplied: true, journalBackfilled: true };
}

// Applies 0020 (the characters-table recreation) if, and only if, the
// schema doesn't already show its shape. foreign_keys is disabled BEFORE
// opening the transaction - SQLite's PRAGMA foreign_keys is a documented
// no-op once a transaction is already open, which is exactly why the
// normal drizzle migrate() (single BEGIN wrapping every pending migration)
// fails against a populated database (see docs/playtest2-production-
// migration.md). Restores foreign_keys=ON before returning either way,
// including on failure.
export function apply0020(db: Database.Database, drizzleDir: string): StepResult {
  const sqlPath = resolve(drizzleDir, "0020_faithful_puppet_master.sql");
  const hash = migrationHash(sqlPath);
  const when = journalWhen(drizzleDir, "0020_faithful_puppet_master");

  const state = classifySchemaState(db);
  if (state === "post-0020-pre-0021" || state === "post-0021") {
    // Already applied - a post-0021 database is also "0020 already
    // applied" by construction, since 0021 requires 0020's columns.
    const backfilled = !journalRowExists(db, hash);
    if (backfilled) recordJournalRow(db, hash, when);
    return { ddlApplied: false, journalBackfilled: backfilled };
  }
  if (state !== "pre-0020") {
    throw new Error(`apply0020 called with schema state "${state}" - expected "pre-0020". Run apply0019 first.`);
  }

  const statements = splitStatements(readFileSync(sqlPath, "utf-8"));
  db.pragma("foreign_keys = OFF");
  try {
    db.transaction(() => {
      for (const statement of statements) db.exec(statement);
    })();
  } finally {
    db.pragma("foreign_keys = ON");
  }
  recordJournalRow(db, hash, when);
  return { ddlApplied: true, journalBackfilled: true };
}

// Applies 0021 (the ruleset_version column) if, and only if, the column
// doesn't already exist. This guard is not just an optimization - 0021's
// SQL unconditionally sets ruleset_version = 'legacy' on every existing
// row, which would be actively destructive if it ever replayed after real
// Playtest 2 characters (ruleset_version = 'playtest2') had been created.
export function apply0021(db: Database.Database, drizzleDir: string): StepResult {
  const sqlPath = resolve(drizzleDir, "0021_ruleset_version.sql");
  const hash = migrationHash(sqlPath);
  const when = journalWhen(drizzleDir, "0021_ruleset_version");

  const state = classifySchemaState(db);
  if (state === "post-0021") {
    const backfilled = !journalRowExists(db, hash);
    if (backfilled) recordJournalRow(db, hash, when);
    return { ddlApplied: false, journalBackfilled: backfilled };
  }
  if (state !== "post-0020-pre-0021") {
    throw new Error(`apply0021 called with schema state "${state}" - expected "post-0020-pre-0021". Run apply0020 first.`);
  }

  const statements = splitStatements(readFileSync(sqlPath, "utf-8"));
  db.transaction(() => {
    for (const statement of statements) db.exec(statement);
  })();
  recordJournalRow(db, hash, when);
  return { ddlApplied: true, journalBackfilled: true };
}

export interface MigrationRunResult {
  startState: ReturnType<typeof classifySchemaState>;
  step0019: StepResult;
  fkCheckAfter0019: unknown[];
  step0020: StepResult;
  fkCheckAfter0020: unknown[];
  step0021: StepResult;
  endState: ReturnType<typeof classifySchemaState>;
}

// Orchestrates all three steps, from whatever state the database is
// actually in (pre-0019 or pre-0020 - see apply0019's comment for why a
// database can need either starting point) through to post-0021, with an
// FK check after each mutating step. Abort (throw, no further mutation
// attempted) on any violation rather than silently continuing.
export function runMigration(db: Database.Database, drizzleDir: string): MigrationRunResult {
  const startState = classifySchemaState(db);
  if (startState === "unexpected-intermediate") {
    throw new Error(
      "Schema is in an unexpected intermediate state (some but not all expected columns/tables present) - refusing to guess. " +
        "Run db:preflight for the full column-level report and resolve manually before retrying.",
    );
  }
  if (startState === "no-schema-yet") {
    throw new Error(
      "Database has no `characters` table at all yet (nothing has been migrated) - this tool is only for the populated-database case. " +
        "Run the normal db:migrate first (safe on an empty database), then this becomes a no-op.",
    );
  }

  const step0019 = apply0019(db, drizzleDir);
  const fkCheckAfter0019 = db.pragma("foreign_key_check") as unknown[];
  if (fkCheckAfter0019.length > 0) {
    throw new Error(`foreign_key_check found ${fkCheckAfter0019.length} violation(s) after applying 0019 - aborting before 0020. ${JSON.stringify(fkCheckAfter0019)}`);
  }

  const step0020 = apply0020(db, drizzleDir);
  const fkCheckAfter0020 = db.pragma("foreign_key_check") as unknown[];
  if (fkCheckAfter0020.length > 0) {
    throw new Error(
      `foreign_key_check found ${fkCheckAfter0020.length} violation(s) after applying 0020 - aborting before 0021. ` +
        `Restore from backup and investigate: ${JSON.stringify(fkCheckAfter0020)}`,
    );
  }

  const step0021 = apply0021(db, drizzleDir);
  const endState = classifySchemaState(db);

  return { startState, step0019, fkCheckAfter0019, step0020, fkCheckAfter0020, step0021, endState };
}

// The one authoritative command for moving a database (dev or production)
// through migrations 0020+0021 safely, including against a database that
// already has real character/token/condition/inventory rows - which is
// exactly the case the normal `db:migrate` can't handle (see docs/
// playtest2-production-migration.md for the full writeup).
//
//   acquire lock -> preflight -> backup (mandatory) -> WAL checkpoint ->
//   apply 0020 (FK off outside a transaction, then back on) ->
//   FK check (abort if dirty) -> apply 0021 -> journal backfill ->
//   final schema assertions -> release lock
//
// Idempotent: safe to re-run at any point, including after an interrupted
// run - every step inspects real schema state first and treats "already
// applied" as success (see lib/playtest2-migration.ts).
import "dotenv/config";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { inspectDatabase, assertPost0021Schema } from "./lib/db-inspect.js";
import { createBackup } from "./lib/backup.js";
import { acquireLock, releaseLock } from "./lib/migration-lock.js";
import { runMigration } from "./lib/playtest2-migration.js";
import { adoptLegacyDatabaseFile } from "../db/legacy-path.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const drizzleDir = resolve(__dirname, "../../drizzle");
const dataDir = resolve(process.env.DATA_DIR ?? (process.env.NODE_ENV === "production" ? "/data" : "./data"));
const databasePath = resolve(process.env.DATABASE_PATH ?? join(dataDir, "crooked-moon.sqlite"));
adoptLegacyDatabaseFile(databasePath);
const lockPath = join(dataDir, ".migration.lock");
const skipBackup = process.argv.includes("--force") || process.env.MIGRATION_ALLOW_NO_BACKUP === "1";

function line(label: string, value: string) {
  console.log(`${label}: ${value}`);
}

// Everything that can fail sets process.exitCode and returns, rather than
// calling process.exit() directly - process.exit() terminates immediately
// and skips any pending `finally` block, which would leak the lock file
// acquired below on every single early-exit path (this was caught by
// re-inspecting the script after first writing it - a stale lock file was
// left behind by the very first "already migrated, nothing to do" run).
async function main(): Promise<void> {
  console.log("CROOKED MOON PLAYTEST 2 PRODUCTION MIGRATION");
  console.log("");

  try {
    acquireLock(lockPath);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
    return;
  }

  try {
    // A genuinely brand-new deployment (fresh volume, no database file at
    // all yet) is not a failure - it's the normal starting point for a
    // fresh environment, and the normal db:migrate (run right after this
    // in the Docker boot sequence) creates everything from scratch safely.
    // Caught directly, rather than treated as "unreachable": better-
    // sqlite3's fileMustExist mode makes inspectDatabase() report this as
    // an error otherwise, which would abort the whole container boot.
    if (!existsSync(databasePath)) {
      console.log(`No database file yet at ${databasePath} - brand-new deployment. Nothing for this tool to do; the normal db:migrate creates it.`);
      return;
    }

    const before = inspectDatabase(databasePath, drizzleDir);
    if (!before.reachable) {
      console.error(`Database unreachable: ${before.error}`);
      process.exitCode = 1;
      return;
    }
    line("Database", databasePath);
    line("Schema state before", before.schemaState);
    line("Existing characters", String(before.totalCharacters));
    line("FK check before", before.fkCheckClean ? "CLEAN" : `DIRTY (${before.fkViolations.length})`);
    console.log("");

    if (before.schemaState === "no-schema-yet") {
      console.log("No `characters` table yet - this is a brand-new database. Nothing for this tool to do; the normal db:migrate handles it.");
      return;
    }
    if (before.schemaState === "unexpected-intermediate") {
      console.error("Schema is in an unexpected intermediate state - refusing to proceed. Run db:preflight for details and resolve manually.");
      process.exitCode = 1;
      return;
    }
    if (!before.fkCheckClean) {
      console.error("FK check is already dirty BEFORE this migration touches anything - refusing to proceed. Investigate the existing violations first.");
      process.exitCode = 1;
      return;
    }
    if (before.schemaState === "post-0021") {
      console.log("Already fully migrated (schema state: post-0021). Nothing to do.");
      return;
    }

    // Mandatory backup, unless explicitly overridden. A backup is required
    // even when the schema is already post-0020-pre-0021 (only 0021 left
    // to apply) - a partial run still writes real DDL to a populated
    // database.
    let backupPath: string | null = null;
    if (!skipBackup) {
      console.log("Creating backup...");
      try {
        backupPath = await createBackup(databasePath, { prefix: "crooked-moon-pre-playtest2-migration" });
        line("Backup created", backupPath);
      } catch (err) {
        console.error(`Backup failed: ${err instanceof Error ? err.message : String(err)}`);
        console.error("Refusing to proceed without a backup. Re-run with --force (or MIGRATION_ALLOW_NO_BACKUP=1) only if you have your own backup and understand the risk.");
        process.exitCode = 1;
        return;
      }
    } else {
      console.warn("⚠ Backup skipped (--force / MIGRATION_ALLOW_NO_BACKUP=1). Proceeding without a fresh backup.");
    }
    console.log("");

    const db = new Database(databasePath);
    try {
      console.log("Checkpointing WAL...");
      db.pragma("wal_checkpoint(TRUNCATE)");

      console.log("Running migration...");
      const result = runMigration(db, drizzleDir);
      line("0019", result.step0019.ddlApplied ? "APPLIED" : "already applied");
      line("FK check after 0019", result.fkCheckAfter0019.length === 0 ? "CLEAN" : `DIRTY (${result.fkCheckAfter0019.length})`);
      line("0020", result.step0020.ddlApplied ? "APPLIED" : "already applied");
      line("FK check after 0020", result.fkCheckAfter0020.length === 0 ? "CLEAN" : `DIRTY (${result.fkCheckAfter0020.length})`);
      line("0021", result.step0021.ddlApplied ? "APPLIED" : "already applied");

      assertPost0021Schema(db);
    } catch (err) {
      console.error("");
      console.error(`MIGRATION FAILED: ${err instanceof Error ? err.message : String(err)}`);
      if (backupPath) {
        console.error("");
        console.error("To restore from the pre-migration backup taken above:");
        console.error(`  1. Stop the application server (it must not be serving writes during restore).`);
        console.error(`  2. cp ${backupPath} ${databasePath}`);
        console.error(`  3. rm -f ${databasePath}-wal ${databasePath}-shm`);
        console.error(`  4. Restart the application server and re-run: pnpm run db:preflight`);
      } else {
        console.error("No backup was taken this run (--force was used) - restore from your own prior backup.");
      }
      process.exitCode = 1;
      return;
    } finally {
      db.close();
    }

    console.log("");
    const after = inspectDatabase(databasePath, drizzleDir);
    line("Schema state after", after.schemaState);
    line("FK check after", after.fkCheckClean ? "CLEAN" : `DIRTY (${after.fkViolations.length})`);
    line("Legacy characters", String(after.legacyCharacters));
    line("Existing characters", String(after.totalCharacters));

    if (after.schemaState !== "post-0021" || !after.fkCheckClean) {
      console.error("Post-migration verification failed despite no thrown error - treating this as a failure.");
      process.exitCode = 1;
      return;
    }
    console.log("");
    console.log("MIGRATION SUCCESSFUL.");
  } finally {
    releaseLock(lockPath);
  }
}

await main();

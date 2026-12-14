// Read-only migration preflight report - never mutates the database. Run
// this before db:migrate:playtest2 (and again after) to see exactly what
// state a database is in. See docs/playtest2-production-migration.md.
import "dotenv/config";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectDatabase } from "./lib/db-inspect.js";
import { resolveBackupDir } from "./lib/backup.js";
import { existsSync, readdirSync, statSync } from "node:fs";
import { legacyDatabaseFile } from "../db/legacy-path.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const drizzleDir = resolve(__dirname, "../../drizzle");
const dataDir = resolve(process.env.DATA_DIR ?? (process.env.NODE_ENV === "production" ? "/data" : "./data"));
const configuredPath = resolve(process.env.DATABASE_PATH ?? join(dataDir, "crooked-moon.sqlite"));
// Read-only: report on a pre-rename crows.sqlite in place rather than
// adopting it - the server/migrator renames it on their next run.
const legacyPath = legacyDatabaseFile(configuredPath);
if (legacyPath) console.log(`Note: ${configuredPath} doesn't exist yet; inspecting legacy ${legacyPath}, which will be renamed on next boot.`);
const databasePath = legacyPath ?? configuredPath;

function formatBytes(bytes: number | null): string {
  if (bytes === null) return "unknown";
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(2)} GB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

function latestBackup(databasePathArg: string): string | null {
  const backupDir = resolveBackupDir(databasePathArg);
  if (!existsSync(backupDir)) return null;
  const files = readdirSync(backupDir)
    .filter((f) => f.endsWith(".sqlite"))
    .map((f) => ({ f, mtime: statSync(join(backupDir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  return files[0] ? join(backupDir, files[0].f) : null;
}

console.log("CROOKED MOON DATABASE MIGRATION PREFLIGHT");
console.log("");
console.log(`Database path: ${databasePath}`);

if (!existsSync(databasePath)) {
  console.log("Database: NOT CREATED YET (brand-new deployment)");
  console.log("");
  console.log("Nothing to migrate - run the normal `pnpm run db:migrate` to create the schema from scratch.");
  process.exit(0);
}

const inspection = inspectDatabase(databasePath, drizzleDir);
if (!inspection.reachable) {
  console.log(`Database: FAILED (${inspection.error})`);
  process.exit(1);
}
console.log(`Database: OK`);
console.log(`Foreign keys: ${inspection.foreignKeysOn ? "ON" : "OFF"}`);
console.log(
  `Schema state: ${
    {
      "no-schema-yet": "NO SCHEMA YET (brand-new database - run the normal db:migrate)",
      "pre-0019": "PRE-0019 (old schema, further behind than usual)",
      "pre-0020": "PRE-0020 (0019 applied, old characters schema)",
      "post-0020-pre-0021": "POST-0020, PRE-0021",
      "post-0021": "FULLY MIGRATED",
      "unexpected-intermediate": "UNEXPECTED INTERMEDIATE STATE",
    }[inspection.schemaState]
  }`,
);
if (inspection.schemaState === "no-schema-yet") {
  console.log("");
  console.log("Brand-new database - nothing for db:migrate:playtest2 to do. Run the normal `pnpm run db:migrate` first.");
  process.exit(0);
}
console.log(`0019: ${inspection.schemaState === "pre-0019" ? "NOT APPLIED" : "APPLIED"}`);
console.log(`0020: ${inspection.schemaState === "pre-0019" || inspection.schemaState === "pre-0020" ? "NOT APPLIED" : "APPLIED"}`);
console.log(`0021: ${inspection.schemaState === "post-0021" ? "APPLIED" : "NOT APPLIED"}`);
if (inspection.journal) {
  console.log(
    `Migration journal: 0019 row ${inspection.journal.hasRowFor0019 ? "present" : "MISSING"}, 0020 row ${inspection.journal.hasRowFor0020 ? "present" : "MISSING"}, 0021 row ${inspection.journal.hasRowFor0021 ? "present" : "MISSING"}`,
  );
  const schemaSays0019 = inspection.schemaState !== "pre-0019";
  const schemaSays0020 = inspection.schemaState !== "pre-0019" && inspection.schemaState !== "pre-0020";
  const schemaSays0021 = inspection.schemaState === "post-0021";
  if (schemaSays0019 !== inspection.journal.hasRowFor0019 || schemaSays0020 !== inspection.journal.hasRowFor0020 || schemaSays0021 !== inspection.journal.hasRowFor0021) {
    console.log(`  ⚠ Schema state and migration journal disagree - db:migrate:playtest2 backfills the journal to match actual schema, it never trusts the journal alone.`);
  }
} else {
  console.log(`Migration journal: __drizzle_migrations table does not exist yet`);
}
console.log(`Existing characters: ${inspection.totalCharacters}`);
console.log(`Legacy characters: ${inspection.legacyCharacters ?? "n/a (0021 not applied yet)"}`);
console.log(`Dependent FK rows: ${Object.entries(inspection.dependentRowCounts).map(([t, n]) => `${t}=${n}`).join(", ") || "none"}`);
console.log(`FK check before migration: ${inspection.fkCheckClean ? "CLEAN" : `DIRTY (${inspection.fkViolations.length} violation(s))`}`);
console.log(`Available disk space: ${formatBytes(inspection.diskFreeBytes)}`);
console.log(`Latest backup: ${latestBackup(databasePath) ?? "none found"}`);
console.log("");

if (inspection.schemaState === "unexpected-intermediate") {
  console.log("⚠ UNEXPECTED SCHEMA STATE - do not run db:migrate:playtest2 without investigating manually first.");
  process.exit(1);
}
if (!inspection.fkCheckClean) {
  console.log("⚠ FK CHECK IS ALREADY DIRTY, BEFORE any migration - investigate before proceeding.");
  process.exit(1);
}
if (inspection.schemaState === "post-0021") {
  console.log("Already fully migrated. Nothing to do.");
} else {
  console.log("Special populated-database migration required. Run: pnpm run db:migrate:playtest2");
}

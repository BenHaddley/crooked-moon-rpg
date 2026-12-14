// Loads every JSON file under rules/playtest2/ into the compendium_entries
// table. Run after db:migrate. See lib/seed-playtest2-core.ts for the
// idempotency guarantees (upsert-by-stable-id only - never touches a row
// it didn't itself define).
import "dotenv/config";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createDb } from "../db/client.js";
import { loadPlaytest2Entries, seedPlaytest2Entries, deleteRetiredCompendiumEntries } from "./lib/seed-playtest2-core.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../../..");
const rulesDir = resolve(repoRoot, "rules/playtest2");
const databasePath = process.env.DATABASE_PATH ?? "./data/crooked-moon.sqlite";

const { entries, files } = loadPlaytest2Entries(rulesDir);
if (entries.length === 0) {
  console.log(`No JSON files found under ${rulesDir} - nothing to seed.`);
  process.exit(0);
}

const db = createDb(databasePath);
seedPlaytest2Entries(db, entries);
deleteRetiredCompendiumEntries(db);

console.log(`Seeded ${entries.length} Playtest 2 compendium entries from ${files.length} file(s) into ${databasePath}`);

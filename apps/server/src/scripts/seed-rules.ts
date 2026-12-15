// Loads every JSON file under rules/ (rules/srd-5.2 and rules/crooked-moon)
// into compendium_entries, replacing the previous compendium: entries that
// are no longer in the files are removed. Item icons come from
// apps/web/src/data/item-assets.json. Run after db:migrate.

import "dotenv/config";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { notInArray } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { compendiumEntries } from "../db/schema.js";
import { applyItemIcons, loadRulesDirectory } from "./lib/rules-files.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../../..");
const rulesDir = resolve(repoRoot, "rules");
const iconManifestPath = resolve(repoRoot, "apps/web/src/data/item-assets.json");
const databasePath = process.env.DATABASE_PATH ?? "./data/crooked-moon.sqlite";

const { entries, files } = loadRulesDirectory(rulesDir);
applyItemIcons(entries, iconManifestPath);

const db = createDb(databasePath);
db.transaction((tx) => {
  tx.delete(compendiumEntries).where(notInArray(compendiumEntries.id, entries.map((e) => e.id))).run();
  for (const entry of entries) {
    tx.insert(compendiumEntries).values(entry).onConflictDoUpdate({ target: compendiumEntries.id, set: entry }).run();
  }
});

const counts = new Map<string, number>();
for (const e of entries) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
console.log(`Seeded ${entries.length} compendium entries from ${files.length} file(s) into ${databasePath}`);
console.log([...counts].map(([t, n]) => `${t}: ${n}`).join(", "));

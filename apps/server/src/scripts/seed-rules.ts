// Loads every JSON file under rules/legacy/ into the compendium_entries
// table. Each file may contain a single compendium entry object or an array
// of them. Run after db:migrate and after any wiki-to-rules-* conversion.

import "dotenv/config";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join } from "node:path";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { CompendiumEntrySchema, type CompendiumEntry } from "@crooked-moon/schema";
import { createDb } from "../db/client.js";
import { compendiumEntries } from "../db/schema.js";
import { eq } from "drizzle-orm";
import { backfillItemReferences } from "../services/item-reference-migration.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../../..");
const rulesDir = resolve(repoRoot, "rules/legacy");
const databasePath = process.env.DATABASE_PATH ?? "./data/crooked-moon.sqlite";

function findJsonFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      files.push(...findJsonFiles(fullPath));
    } else if (entry.endsWith(".json")) {
      files.push(fullPath);
    }
  }
  return files;
}

const files = findJsonFiles(rulesDir);
if (files.length === 0) {
  console.log(`No JSON files found under ${rulesDir} - nothing to seed.`);
  process.exit(0);
}

const allEntries: CompendiumEntry[] = [];
for (const file of files) {
  const raw = JSON.parse(readFileSync(file, "utf-8"));
  const items = Array.isArray(raw) ? raw : [raw];
  for (const item of items) {
    const result = CompendiumEntrySchema.safeParse(item);
    if (!result.success) {
      throw new Error(`Invalid compendium entry in ${file}: ${JSON.stringify(result.error.flatten())}`);
    }
    allEntries.push(result.data);
  }
}

const db = createDb(databasePath);
// Item IDs are generator-owned. Remove stale IDs from an earlier generator
// shape before inserting the authoritative file; inventory links are
// backfilled after the replacement catalog is present.
if (allEntries.some((entry) => entry.type === "item")) {
  db.delete(compendiumEntries).where(eq(compendiumEntries.type, "item")).run();
}
for (const entry of allEntries) {
  db.insert(compendiumEntries)
    .values(entry)
    .onConflictDoUpdate({
      target: compendiumEntries.id,
      set: entry,
    })
    .run();
}

const itemMigration = await backfillItemReferences(db);

console.log(`Seeded ${allEntries.length} compendium entries from ${files.length} file(s) into ${databasePath}`);
console.log(`Item reference migration: exact=${itemMigration.exactMatched} aliases=${itemMigration.aliasMatched} unresolved=${itemMigration.unresolved} ambiguous=${itemMigration.ambiguous}`);

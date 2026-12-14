// The testable core of seed-playtest2.ts. Upserts by id only (see
// CompendiumEntrySchema's stable "type.slug" ids in rules/playtest2/*.json)
// - never touches a row it didn't itself define, so it can't duplicate
// entries, can't overwrite unrelated user-created/homebrew content, and
// can't resurrect anything from rules/legacy/ (the old ruleset), which it
// never reads.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { CompendiumEntrySchema, type CompendiumEntry } from "@crooked-moon/schema";
import type { Db } from "../../db/client.js";
import { compendiumEntries } from "../../db/schema.js";

function findJsonFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) files.push(...findJsonFiles(fullPath));
    else if (entry.endsWith(".json")) files.push(fullPath);
  }
  return files;
}

export function loadPlaytest2Entries(rulesDir: string): { entries: CompendiumEntry[]; files: string[] } {
  const files = findJsonFiles(rulesDir);
  const entries: CompendiumEntry[] = [];
  for (const file of files) {
    const raw = JSON.parse(readFileSync(file, "utf-8"));
    const items = Array.isArray(raw) ? raw : [raw];
    for (const item of items) {
      const result = CompendiumEntrySchema.safeParse(item);
      if (!result.success) {
        throw new Error(`Invalid compendium entry in ${file}: ${JSON.stringify(result.error.flatten())}`);
      }
      entries.push(result.data);
    }
  }
  return { entries, files };
}

export function seedPlaytest2Entries(db: Db, entries: CompendiumEntry[]): void {
  for (const entry of entries) {
    db.insert(compendiumEntries)
      .values(entry)
      .onConflictDoUpdate({ target: compendiumEntries.id, set: entry })
      .run();
  }
}

// Ids for entries that turned out to be wrong and were replaced by a
// differently-id'd entry above (e.g. "Flail" -> "item.mace-polearm" once
// the community-repo cross-validation showed the official 19-weapon card
// set has no Flail) - the upsert-by-id loop above can never remove these
// on its own (deliberately, to protect real homebrew rows), so this list
// is the one place a genuinely-retired id gets deleted. Safe against a
// production install too: itemId columns (character_inventory_items,
// scene_dropped_items) aren't hard FKs to compendium_entries, so a stray
// still-equipped reference just stops resolving a display name/icon rather
// than breaking - checked and confirmed empty for "item.flail" before this
// was added.
const RETIRED_COMPENDIUM_IDS = ["item.flail"];

export function deleteRetiredCompendiumEntries(db: Db): void {
  for (const id of RETIRED_COMPENDIUM_IDS) {
    db.delete(compendiumEntries).where(eq(compendiumEntries.id, id)).run();
  }
}

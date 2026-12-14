import { eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { characterInventoryItems, compendiumEntries, sceneDroppedItems } from "../db/schema.js";

function normalizedItemName(value: string): string {
  return value.normalize("NFKD").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Reviewed legacy labels only. null explicitly means "keep this custom". */
export const LEGACY_ITEM_ALIASES: Readonly<Record<string, string | null>> = {
  knife: "item.dagger",
  rope: "item.rope-hemp-50ft",
  "blacksmithing tools": "item.blacksmith-s-tools",
  "coin purse": "item.belt-pouch",
  "summon object book": null,
};

/** Safe, repeatable legacy backfill: only null references and unique name matches are touched. */
export async function backfillItemReferences(db: Db) {
  const definitions = await db.select({ id: compendiumEntries.id, name: compendiumEntries.name }).from(compendiumEntries).where(eq(compendiumEntries.type, "item"));
  const candidates = new Map<string, string[]>();
  for (const definition of definitions) {
    const key = normalizedItemName(definition.name);
    candidates.set(key, [...(candidates.get(key) ?? []), definition.id]);
  }

  let exactMatched = 0;
  let aliasMatched = 0;
  let unresolved = 0;
  let ambiguous = 0;
  for (const table of [characterInventoryItems, sceneDroppedItems] as const) {
    const rows = await db.select({ id: table.id, label: table.label }).from(table).where(isNull(table.itemId));
    for (const row of rows) {
      const normalized = normalizedItemName(row.label);
      const matches = candidates.get(normalized) ?? [];
      if (matches.length === 1) {
        await db.update(table).set({ itemId: matches[0] }).where(eq(table.id, row.id));
        exactMatched += 1;
      } else if (matches.length > 1) {
        ambiguous += 1;
      } else {
        const alias = LEGACY_ITEM_ALIASES[normalized];
        if (alias) {
          const exists = definitions.some((definition) => definition.id === alias);
          if (!exists) throw new Error(`Legacy item alias ${JSON.stringify(row.label)} references missing catalog id ${alias}`);
          await db.update(table).set({ itemId: alias }).where(eq(table.id, row.id));
          aliasMatched += 1;
        } else {
          unresolved += 1;
        }
      }
    }
  }
  return { exactMatched, aliasMatched, unresolved, ambiguous };
}

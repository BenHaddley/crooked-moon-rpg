import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { compendiumEntries } from "../db/schema.js";
import { CompendiumEntrySchema, type CompendiumEntry, type CompendiumType } from "@crooked-moon/schema";

export async function findCompendiumEntry(
  db: Db,
  type: CompendiumType,
  slug: string,
): Promise<CompendiumEntry | null> {
  const rows = await db
    .select()
    .from(compendiumEntries)
    .where(and(eq(compendiumEntries.type, type), eq(compendiumEntries.slug, slug)))
    .limit(1);
  if (!rows[0]) return null;
  return CompendiumEntrySchema.parse(rows[0]);
}

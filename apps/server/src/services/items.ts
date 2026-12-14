import { eq, inArray } from "drizzle-orm";
import { CompendiumEntrySchema, type CompendiumEntry } from "@crooked-moon/schema";
import type { FastifyInstance } from "fastify";
import { compendiumEntries } from "../db/schema.js";

type LinkedItem = { itemId: string | null };

/** Hydrate instance rows without making every client download the item catalog. */
export async function resolveItemDefinitions<T extends LinkedItem>(fastify: FastifyInstance, rows: T[]): Promise<(T & { item: CompendiumEntry | null })[]> {
  const ids = [...new Set(rows.flatMap((row) => row.itemId ? [row.itemId] : []))];
  if (!ids.length) return rows.map((row) => ({ ...row, item: null }));
  const definitions = await fastify.db.select().from(compendiumEntries).where(inArray(compendiumEntries.id, ids));
  const byId = new Map(definitions.map((entry) => [entry.id, CompendiumEntrySchema.parse(entry)]));
  return rows.map((row) => ({ ...row, item: row.itemId ? byId.get(row.itemId) ?? null : null }));
}

export async function resolveItemDefinition(fastify: FastifyInstance, itemId: string | null): Promise<CompendiumEntry | null> {
  if (!itemId) return null;
  const [entry] = await fastify.db.select().from(compendiumEntries).where(eq(compendiumEntries.id, itemId)).limit(1);
  if (!entry || entry.type !== "item") return null;
  return CompendiumEntrySchema.parse(entry);
}

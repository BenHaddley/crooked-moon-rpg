import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { CompendiumTypeSchema } from "@crooked-moon/schema";
import { compendiumEntries } from "../db/schema.js";

export default async function compendiumRoutes(fastify: FastifyInstance) {
  fastify.get("/api/compendium", async (request, reply) => {
    const query = request.query as { type?: string };
    if (query.type) {
      const parsedType = CompendiumTypeSchema.safeParse(query.type);
      if (!parsedType.success) {
        return reply.code(400).send({ error: "Invalid type" });
      }
      const rows = await fastify.db
        .select()
        .from(compendiumEntries)
        .where(eq(compendiumEntries.type, parsedType.data));
      return reply.send(rows);
    }

    const rows = await fastify.db.select().from(compendiumEntries);
    return reply.send(rows);
  });

  fastify.get("/api/compendium/:type/:slug", async (request, reply) => {
    const { type, slug } = request.params as { type: string; slug: string };
    const parsedType = CompendiumTypeSchema.safeParse(type);
    if (!parsedType.success) {
      return reply.code(400).send({ error: "Invalid type" });
    }

    const rows = await fastify.db
      .select()
      .from(compendiumEntries)
      .where(and(eq(compendiumEntries.type, parsedType.data), eq(compendiumEntries.slug, slug)))
      .limit(1);
    const entry = rows[0];
    if (!entry) {
      return reply.code(404).send({ error: "Compendium entry not found" });
    }
    return reply.send(entry);
  });
}

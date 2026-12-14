import fp from "fastify-plugin";
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { SESSION_COOKIE, verifySessionToken } from "./session.js";
import { users } from "../db/schema.js";
import { eq } from "drizzle-orm";

export default fp(async function authPlugin(fastify: FastifyInstance) {
  fastify.decorateRequest("user", null);

  fastify.addHook("preHandler", async (request: FastifyRequest) => {
    const token = request.cookies[SESSION_COOKIE];
    if (!token) return;

    const userId = await verifySessionToken(token, fastify.config.sessionSecret);
    if (!userId) return;

    const rows = await fastify.db.select().from(users).where(eq(users.id, userId)).limit(1);
    const row = rows[0];
    if (!row) return;

    request.user = { id: row.id, email: row.email, displayName: row.displayName };
  });
});

export async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) {
    return reply.code(401).send({ error: "Authentication required" });
  }
}

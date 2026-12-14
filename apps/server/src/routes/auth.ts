import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { RegisterInputSchema, LoginInputSchema, type User } from "@crooked-moon/schema";
import { users } from "../db/schema.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { SESSION_COOKIE, createSessionToken } from "../auth/session.js";
import { requireAuth } from "../auth/plugin.js";

const SESSION_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

function sessionCookieOptions(fastify: FastifyInstance) {
  const crossOriginFrontend = fastify.config.production === true && !!fastify.config.frontendOrigins?.length;
  return {
    httpOnly: true,
    path: "/",
    sameSite: crossOriginFrontend ? "none" as const : "lax" as const,
    secure: fastify.config.production === true,
    maxAge: SESSION_COOKIE_MAX_AGE_SECONDS,
  };
}

function toPublicUser(row: { id: string; email: string; displayName: string; createdAt: string }): User {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    createdAt: row.createdAt,
  };
}

export default async function authRoutes(fastify: FastifyInstance) {
  fastify.post("/api/auth/register", async (request, reply) => {
    const parsed = RegisterInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    }
    const { email, password, displayName } = parsed.data;

    const existing = await fastify.db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) {
      return reply.code(409).send({ error: "Email already registered" });
    }

    const passwordHash = await hashPassword(password);
    const row = {
      id: randomUUID(),
      email,
      passwordHash,
      displayName,
      createdAt: new Date().toISOString(),
    };
    await fastify.db.insert(users).values(row);

    const token = await createSessionToken(row.id, fastify.config.sessionSecret);
    reply.setCookie(SESSION_COOKIE, token, sessionCookieOptions(fastify));
    return reply.code(201).send(toPublicUser(row));
  });

  fastify.post("/api/auth/login", async (request, reply) => {
    const parsed = LoginInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    }
    const { email, password } = parsed.data;

    const rows = await fastify.db.select().from(users).where(eq(users.email, email)).limit(1);
    const row = rows[0];
    if (!row || !(await verifyPassword(password, row.passwordHash))) {
      return reply.code(401).send({ error: "Invalid email or password" });
    }

    const token = await createSessionToken(row.id, fastify.config.sessionSecret);
    reply.setCookie(SESSION_COOKIE, token, sessionCookieOptions(fastify));
    return reply.send(toPublicUser(row));
  });

  fastify.post("/api/auth/logout", async (_request, reply) => {
    const options = sessionCookieOptions(fastify);
    reply.clearCookie(SESSION_COOKIE, { path: options.path, sameSite: options.sameSite, secure: options.secure });
    return reply.code(204).send();
  });

  fastify.get("/api/auth/me", { preHandler: requireAuth }, async (request, reply) => {
    const rows = await fastify.db.select().from(users).where(eq(users.id, request.user!.id)).limit(1);
    const row = rows[0];
    if (!row) return reply.code(401).send({ error: "Authentication required" });
    return reply.send(toPublicUser(row));
  });
}

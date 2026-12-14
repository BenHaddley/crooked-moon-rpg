import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { campaignAuditEvents } from "../db/schema.js";

export async function recordAuditEvent(fastify: FastifyInstance, input: {
  campaignId: string; sceneId?: string | null; actorUserId: string; action: string;
  entityType: string; entityId: string; summary: string;
  before?: Record<string, unknown> | null; after?: Record<string, unknown> | null; undoable?: boolean;
}) {
  const event = { id: randomUUID(), sceneId: null, before: null, after: null, undoable: false, undoneAt: null, undoneBy: null, createdAt: new Date().toISOString(), ...input };
  await fastify.db.insert(campaignAuditEvents).values(event);
  return event;
}

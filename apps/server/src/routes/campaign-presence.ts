import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import { eq } from "drizzle-orm";
import { ClientCampaignPresenceMessageSchema, type CampaignRole, type ServerCampaignPresenceEvent } from "@crooked-moon/schema";
import { users } from "../db/schema.js";
import { getMembershipRole } from "../services/campaigns.js";
import { SESSION_COOKIE, verifySessionToken } from "../auth/session.js";

interface LobbyConnection {
  socket: WebSocket;
  userId: string;
  displayName: string;
  role: CampaignRole;
  ready: boolean;
  isAlive: boolean;
}

const rooms = new Map<string, Set<LobbyConnection>>();

// A clean tab close/navigation fires the WebSocket close frame and the
// `close` handler below cleans up immediately - but a laptop going to
// sleep, a network cable pulled, or a crashed tab never sends one. Without
// this, that connection stays in `rooms` forever (TCP alone won't notice a
// silently-vanished peer on any useful timescale), so the presence list
// would show that player online/ready indefinitely. Every connection gets
// pinged on this interval; anything that didn't pong back since the last
// check is presumed dead and forcibly closed, which fires the normal
// `close` cleanup path and re-broadcasts.
const HEARTBEAT_INTERVAL_MS = 20_000;
setInterval(() => {
  for (const room of rooms.values()) {
    for (const connection of room) {
      if (!connection.isAlive) {
        connection.socket.terminate();
        continue;
      }
      connection.isAlive = false;
      connection.socket.ping();
    }
  }
}, HEARTBEAT_INTERVAL_MS).unref();

function send(room: Set<LobbyConnection>, event: ServerCampaignPresenceEvent) {
  const payload = JSON.stringify(event);
  for (const connection of room) {
    if (connection.socket.readyState === connection.socket.OPEN) connection.socket.send(payload);
  }
}

function broadcastPresence(campaignId: string) {
  const room = rooms.get(campaignId);
  if (!room) return;
  // A user can hold more than one connection (a second tab, or the brief
  // overlap while a dropped socket's reconnect is spinning up) - dedupe by
  // userId, keeping whichever connection was added to the room LAST (Set
  // iteration order = insertion order, so this is their most recently
  // (re)connected socket) rather than OR-ing every connection they've ever
  // had together. The old OR-merge meant a stray extra connection that
  // once said ready=true could never be cleared back to false again.
  const unique = new Map<string, LobbyConnection>();
  for (const connection of room) unique.set(connection.userId, connection);
  send(room, {
    type: "presence:update",
    members: [...unique.values()].map(({ userId, displayName, role, ready }) => ({ userId, displayName, role, ready })),
  });
}

// Lets the session-control REST route (PATCH /campaigns/:id/session) push
// a live update to anyone already sitting on that campaign's lobby page -
// otherwise a GM starting/pausing/ending the session leaves already-
// connected players looking at a stale status until they reload.
export function broadcastSessionUpdate(
  campaignId: string,
  update: { sessionStatus: "offline" | "live" | "paused"; sessionStartedAt: string | null; currentSceneId: string | null },
) {
  const room = rooms.get(campaignId);
  if (!room) return;
  send(room, { type: "session:updated", ...update });
}

export default async function campaignPresenceRoutes(fastify: FastifyInstance) {
  fastify.get("/api/ws/campaigns/:campaignId/presence", { websocket: true }, async (socket, request) => {
    const { campaignId } = request.params as { campaignId: string };
    const token = request.cookies[SESSION_COOKIE];
    const userId = token ? await verifySessionToken(token, fastify.config.sessionSecret) : null;
    if (!userId) return socket.close(4001, "Unauthorized");
    const role = await getMembershipRole(fastify, campaignId, userId);
    if (!role) return socket.close(4003, "Forbidden");
    const [user] = await fastify.db.select({ displayName: users.displayName }).from(users).where(eq(users.id, userId)).limit(1);
    const connection: LobbyConnection = { socket, userId, displayName: user?.displayName ?? "Unknown", role, ready: false, isAlive: true };
    if (!rooms.has(campaignId)) rooms.set(campaignId, new Set());
    rooms.get(campaignId)!.add(connection);
    broadcastPresence(campaignId);

    socket.on("pong", () => { connection.isAlive = true; });

    socket.on("message", (raw: Buffer) => {
      try {
        const parsed = ClientCampaignPresenceMessageSchema.safeParse(JSON.parse(raw.toString()));
        if (!parsed.success) return;
        connection.ready = parsed.data.ready;
        broadcastPresence(campaignId);
      } catch { /* Ignore malformed lobby messages. */ }
    });
    socket.on("close", () => {
      rooms.get(campaignId)?.delete(connection);
      if (rooms.get(campaignId)?.size === 0) rooms.delete(campaignId);
      else broadcastPresence(campaignId);
    });
  });
}

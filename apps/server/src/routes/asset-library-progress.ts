import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE, verifySessionToken } from "../auth/session.js";
import { joinAssetLibraryRoom, leaveAssetLibraryRoom, buildAssetLibrarySummaries } from "../services/asset-library-broadcast.js";

// Same heartbeat reasoning as game-socket.ts/campaign-presence.ts - a
// laptop sleeping or a crashed tab never sends a close frame, so dead
// sockets need to be reaped on a timer rather than relying on TCP alone.
const HEARTBEAT_INTERVAL_MS = 20_000;

export default async function assetLibraryProgressRoutes(fastify: FastifyInstance) {
  fastify.get("/api/ws/asset-libraries", { websocket: true }, async (socket, request) => {
    const token = request.cookies[SESSION_COOKIE];
    const userId = token ? await verifySessionToken(token, fastify.config.sessionSecret) : null;
    if (!userId) return socket.close(4001, "Unauthorized");

    let isAlive = true;
    socket.on("pong", () => { isAlive = true; });
    const heartbeat = setInterval(() => {
      if (!isAlive) return socket.terminate();
      isAlive = false;
      socket.ping();
    }, HEARTBEAT_INTERVAL_MS);

    joinAssetLibraryRoom(socket);
    // Send the current state immediately on connect, not just future
    // changes - otherwise a page opened mid-job sees nothing until the
    // next broadcast happens to fire.
    socket.send(JSON.stringify({ type: "libraries:updated", libraries: await buildAssetLibrarySummaries(fastify) }));

    socket.on("close", () => {
      clearInterval(heartbeat);
      leaveAssetLibraryRoom(socket);
    });
  });
}

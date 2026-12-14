import type { ClientGameMessage, ServerGameEvent } from "@crooked-moon/schema";
import { apiWebSocketUrl } from "./urls.js";

export type GameSocketStatus = "connecting" | "open" | "reconnecting" | "closed";

// A dropped connection (wifi blip, laptop sleep, a server restart) used to
// be permanent and silent: the raw WebSocket just died, `send()`'s
// readyState guard turned into a quiet no-op forever after, and nothing
// told the player their token moves/chat/dice were no longer reaching
// anyone. This wrapper auto-reconnects with backoff and exposes a status
// so the UI can show something better than a game that's mysteriously gone
// quiet.
const RECONNECT_DELAYS_MS = [500, 1000, 2000, 4000, 8000, 15000];

export class GameSocket {
  private ws: WebSocket;
  private readonly sceneId: string;
  private listeners = new Set<(event: ServerGameEvent) => void>();
  private statusListeners = new Set<(status: GameSocketStatus) => void>();
  private closedManually = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private _status: GameSocketStatus = "connecting";

  constructor(sceneId: string) {
    this.sceneId = sceneId;
    this.ws = this.connect();
  }

  private connect(): WebSocket {
    const ws = new WebSocket(apiWebSocketUrl(`/ws/scenes/${this.sceneId}`));
    ws.addEventListener("open", () => {
      this.reconnectAttempt = 0;
      this.setStatus("open");
    });
    ws.addEventListener("message", (raw) => {
      const event = JSON.parse(raw.data) as ServerGameEvent;
      for (const listener of this.listeners) listener(event);
    });
    ws.addEventListener("close", () => {
      if (this.closedManually) return;
      this.setStatus("reconnecting");
      const delay = RECONNECT_DELAYS_MS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
      this.reconnectAttempt += 1;
      this.reconnectTimer = setTimeout(() => {
        this.ws = this.connect();
      }, delay);
    });
    return ws;
  }

  private setStatus(status: GameSocketStatus) {
    this._status = status;
    for (const listener of this.statusListeners) listener(status);
  }

  get status(): GameSocketStatus {
    return this._status;
  }

  onEvent(listener: (event: ServerGameEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onStatus(listener: (status: GameSocketStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  // Silently dropped while disconnected/reconnecting, same as before - a
  // reconnect gives the player a fresh room join (with its own presence
  // broadcast and a full scene refetch handled by the caller), it doesn't
  // replay whatever they tried to send while offline.
  send(message: ClientGameMessage) {
    if (this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  close() {
    this.closedManually = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws.close();
  }
}

import type { CampaignPresenceMember, ClientCampaignPresenceMessage, ServerCampaignPresenceEvent, CampaignSessionStatus } from "@crooked-moon/schema";
import { apiWebSocketUrl } from "./urls.js";

type SessionUpdate = { sessionStatus: CampaignSessionStatus; sessionStartedAt: string | null; currentSceneId: string | null };

// See GameSocket for why this reconnects instead of dying silently on a
// dropped connection - the campaign lobby's "who's ready" list is exactly
// the kind of state that goes invisibly stale otherwise.
const RECONNECT_DELAYS_MS = [500, 1000, 2000, 4000, 8000, 15000];

export class CampaignPresenceSocket {
  private ws: WebSocket;
  private readonly campaignId: string;
  private listeners = new Set<(members: CampaignPresenceMember[]) => void>();
  private sessionListeners = new Set<(update: SessionUpdate) => void>();
  private closedManually = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  // The last ready state the user asked for, reapplied after a reconnect -
  // otherwise rejoining the room resets them to "not ready" (a fresh
  // server-side connection always starts that way) with no visible cue.
  private lastReady = false;

  constructor(campaignId: string) {
    this.campaignId = campaignId;
    this.ws = this.connect();
  }

  private connect(): WebSocket {
    const ws = new WebSocket(apiWebSocketUrl(`/ws/campaigns/${this.campaignId}/presence`));
    ws.addEventListener("open", () => {
      this.reconnectAttempt = 0;
      if (this.lastReady) this.setReady(true);
    });
    ws.addEventListener("message", (raw) => {
      const event = JSON.parse(raw.data) as ServerCampaignPresenceEvent;
      if (event.type === "presence:update") for (const listener of this.listeners) listener(event.members);
      else if (event.type === "session:updated") for (const listener of this.sessionListeners) listener(event);
    });
    ws.addEventListener("close", () => {
      if (this.closedManually) return;
      const delay = RECONNECT_DELAYS_MS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
      this.reconnectAttempt += 1;
      this.reconnectTimer = setTimeout(() => {
        this.ws = this.connect();
      }, delay);
    });
    return ws;
  }

  onPresence(listener: (members: CampaignPresenceMember[]) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onSessionUpdate(listener: (update: SessionUpdate) => void) {
    this.sessionListeners.add(listener);
    return () => this.sessionListeners.delete(listener);
  }

  setReady(ready: boolean) {
    this.lastReady = ready;
    const message: ClientCampaignPresenceMessage = { type: "presence:ready", ready };
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  close() {
    this.closedManually = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws.close();
  }
}

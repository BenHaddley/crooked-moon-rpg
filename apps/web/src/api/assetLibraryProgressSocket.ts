import type { AssetLibrarySummary, AssetLibraryProgressEvent } from "@crooked-moon/schema";
import { apiWebSocketUrl } from "./urls.js";

// Same reconnect reasoning as CampaignPresenceSocket/GameSocket - a
// dropped connection shouldn't mean the Settings > Asset Libraries page
// silently stops updating until a manual reload.
const RECONNECT_DELAYS_MS = [500, 1000, 2000, 4000, 8000, 15000];

export class AssetLibraryProgressSocket {
  private ws: WebSocket;
  private listeners = new Set<(libraries: AssetLibrarySummary[]) => void>();
  private closedManually = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.ws = this.connect();
  }

  private connect(): WebSocket {
    const ws = new WebSocket(apiWebSocketUrl("/ws/asset-libraries"));
    ws.addEventListener("open", () => { this.reconnectAttempt = 0; });
    ws.addEventListener("message", (raw) => {
      const event = JSON.parse(raw.data) as AssetLibraryProgressEvent;
      if (event.type === "libraries:updated") for (const listener of this.listeners) listener(event.libraries);
    });
    ws.addEventListener("close", () => {
      if (this.closedManually) return;
      const delay = RECONNECT_DELAYS_MS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
      this.reconnectAttempt += 1;
      this.reconnectTimer = setTimeout(() => { this.ws = this.connect(); }, delay);
    });
    return ws;
  }

  onUpdate(listener: (libraries: AssetLibrarySummary[]) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close() {
    this.closedManually = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws.close();
  }
}

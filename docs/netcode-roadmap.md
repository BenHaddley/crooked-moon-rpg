# Netcode & Live-Sync Roadmap

Prompted by a real bug: the GM's Tokens > Players list only loaded once on mount, so it went stale mid-session whenever a new player joined or a replacement character was created - fixed 2026-08-25 with a 15s poll (`partyCharactersPoll` in `GameView.vue`). That fix was narrow on purpose. This doc is the result of auditing the rest of the app for the same shape of problem: **something changes on the server, and an already-open client has no way to find out except a manual refresh.**

Planning only - nothing here has been implemented yet, except where marked `DONE` (the one fix that prompted this doc).

## The core architectural fact this all follows from

There are exactly two WebSocket channels in this app:

- **`/api/ws/scenes/:sceneId`** (`apps/server/src/routes/game-socket.ts`) - one room per scene. Everything broadcast here (`token:*`, `wall:*`, `fog:*`, `dropped-item:*`, `map-asset:*`, `combat:*`, `character:updated`) only reaches clients who currently have that specific scene open.
- **`/api/ws/campaigns/:campaignId/presence`** (`apps/server/src/routes/campaign-presence.ts`) - one room per campaign, but it only ever carries two event types: `presence:update` (who's online) and `session:updated` (session status / current scene).

Everything else - campaign membership, the character roster, the scene list, quests, journal entries, asset libraries - has **no live channel at all**. A view either fetches it once on mount, or (in a few places) polls. Most places do neither.

`character:updated` is the one broadcast type that looks like it should be campaign-wide but isn't: it's scoped to whichever scenes the character currently has a *placed token* in (`broadcastCharacterUpdate`, `game-socket.ts:102-108`), not to the campaign. A character with no token anywhere - brand new, or being viewed on its own standalone sheet - never receives it, full stop.

## Tier 1 - Same bug, other screens

*Exact same shape as the fix already shipped: a list that goes stale the moment something changes elsewhere in the same campaign.*

1. **`CampaignDetailView.vue`'s member list, party list, and scene list** - the single biggest gap found. A GM inviting a player, changing a role, or removing a member is invisible to anyone else who already has this page open; `readyCount`/`players` computeds silently go wrong. Same for the character roster (no poll here at all, unlike `GameView.vue`) and the scene list (a newly created or renamed scene never appears).
   - **The fix should be different from `GameView.vue`'s**: this page already has a live per-campaign channel open (`CampaignPresenceSocket`), it just doesn't carry roster/scene events yet. Extend `campaign-presence.ts`'s broadcasts (or add sibling event types on the same socket) to cover member/party/scene changes, instead of adding a third parallel polling mechanism. The scene-room case genuinely had no natural broadcast channel to use (that's why it got a poll); this one already does.
2. **`CharacterSheetView.vue`** - has *no* WebSocket connection of any kind and no poll. A GM editing this character's HP/conditions/inventory/Favor while the owning player is looking at the standalone sheet (not inside a scene) never updates. This is the one place in the app where `broadcastCharacterUpdate`'s token-scoping bites even when the character *does* have a token - the standalone sheet view just isn't subscribed to the scene room that would receive it. Simplest fix: a poll, matching the `partyCharactersPoll` pattern, since this view has no natural socket to attach to.
3. **`GameLobbyView.vue`'s scene list for the GM role** - only the player-role branch polls (`scenePoll`, 2s, for auto-following the GM into a scene); the GM's own view of "what scenes exist" has no refresh mechanism.

## Tier 2 - Reconnect completeness

*The reconnect path already does the right thing for most state; these are the gaps in it.*

4. **`campaignScenes` isn't part of `refetchAfterReconnect`** (`GameView.vue:46-51`) - scene, combat, dropped items, map assets, and party characters all get refetched on reconnect; the scene list doesn't, so a dropped-and-reconnected client can keep a stale scene list even though everything else recovered.
5. **`connectionStatus: "closed"` is defined but never set** (`apps/web/src/api/gameSocket.ts`) - a manual `close()` tears the socket down without ever calling `setStatus("closed")`, so any UI reading `connectionStatus` keeps showing whatever it last was (typically `"open"`). Low-severity today since a manual close is currently always followed by navigating away, but it's a real gap in the state machine that'll bite the first time something reads this status expecting it to be accurate after a deliberate close.
6. **No reconnect-storm mitigation.** The reconnect backoff (`RECONNECT_DELAYS_MS = [500, 1000, 2000, 4000, 8000, 15000]`, both socket types) has no jitter - every client currently connected reconnects on the exact same schedule. This is not a hypothetical: it's what happens on every `railway up` deploy this session has done. Worth adding ±20-30% jitter to the delay before it's actually load-bearing at a bigger table count.

## Tier 3 - Optimistic-update correctness

7. **Token-drag reconciliation is a fixed 400ms heuristic, not event-driven** (`GameView.vue:2583-2608`). Dragging a token moves it visually immediately, sends `token:move`, and after 400ms checks whether the real state actually changed - snapping back if not. Two failure modes this can't currently distinguish: a wall-blocked move and a dropped-connection move look identical to the player (silent snap-back, no error shown), and on a slow connection a legitimate move that takes >400ms to confirm could show a spurious snap-back-then-correct-jump. Replacing the timeout with a direct listen for the resulting `token:moved`/`error` event (which the client already receives) would fix both.

## Tier 4 - Lower-frequency data, live refresh is a nice-to-have

*These change rarely enough during a session that staleness is annoying, not confusing - genuinely lower priority than Tiers 1-3.*

8. **`QuestList.vue` / `JournalList.vue` / `NpcList.vue`** - each fetches its own copy of campaign-scoped data once on mount, no WS, no poll. Worth noting these are *already* duplicated against `CampaignDetailView.vue`'s own separate quest/journal fetch (per that view's own comment) - so there's a second, smaller problem here (two independent copies of the same data that can drift from each other) sitting on top of the staleness issue.
9. **`AssetsDrawer.vue`** - asset library listing has no live refresh; another user importing/uploading while the drawer is open won't appear until it's reopened.
10. **`CharacterInventoryPanel.vue`** - fine when embedded in `GameView.vue` (parent re-renders it on `character:updated`), but has no live-update path of its own when used standalone (i.e., inside `CharacterSheetView.vue`, which per Tier 1 item 2 has none either).

## Explicitly not a gap - noted so it doesn't get "fixed" by accident

Every scene-scoped broadcast (`token:*`, `wall:*`, `fog:*`, `dropped-item:*`, `map-asset:*`, `combat:*`) is correctly scoped to "clients currently in that scene's room" - the data itself is single-scene-owned, so that's the full correct audience, not a narrower one. Don't "fix" these by broadcasting scene events campaign-wide.

The server-authoritative model (client sends a request, never asserts a fact; token position/dice/chat authorship always come from server state) is sound and already fully in place per `game-socket.ts`'s own header comment - future networking work should preserve this, not work around it with client-trusted state.

## Suggested order

Tier 1 first, and specifically item 1 (`CampaignDetailView.vue`) before item 2 - it's the highest-traffic page with the most visibly-wrong computed values (`readyCount`, `players`) when stale, and it already has a socket to extend rather than needing a new mechanism. Item 6 (reconnect jitter) is cheap and worth doing opportunistically whenever `game-socket.ts`/`gameSocket.ts` are next touched, even out of order, since it's a one-line change with real (if not yet painful) blast radius. Tier 4 can slot in whenever - none of it blocks anything else, and it's the least likely to actually confuse a player mid-session.

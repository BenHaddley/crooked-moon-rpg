# Crooked Moon Platform — Architecture Proposal & Roadmap

> Companion to [building-crooked-moon-rpg.md](building-crooked-moon-rpg.md). That doc is the narrative build log; this one is the technical reference — research findings, architecture decisions, data model, and the phased roadmap. Update it when a decision changes; don't let it drift from what's actually built.

## 0. Scope framing

Two slightly different destinations have been described for this project:

- The build log: *"a small, focused version of D&D Beyond built around Crooked Moon and the needs of one real campaign"* — architecture deliberately not chosen yet.
- The platform brief: an *"open-source, self-hostable Crooked Moon platform"* with Admin/GM/Player/Observer roles and a generic, extensible ruleset architecture.

These aren't actually in conflict once you separate two axes:

1. **Self-hostable, multi-campaign-capable schema** — cheap to build in from day one (a `campaigns` table with membership roles), and this doc does that throughout.
2. **Generic multi-ruleset plugin engine** (the Gravewright/MapTool-5e-Framework pattern, where the platform could run a *different* game system entirely) — this is real, non-trivial complexity that a single-campaign homebrew companion doesn't need yet.

**Recommendation:** build (1) from day one, defer (2). The rules engine (§4) is data-driven and cleanly separated from the UI — so nothing hardcodes Crooked Moon-specific mechanics into components — but it is not a sandboxed, manifest-loaded, hot-swappable ruleset package system. If a second game system ever becomes a real goal, Gravewright's package-manifest pattern is a documented, license-clear upgrade path (§2). Flag if this reading is wrong — it changes how much scaffolding is worth building in Phase 2.

## 1. Research findings

Ten reference projects were requested; all ten were located and verified (no guessed URLs — see sourcing note below). Two names in the brief turned out to be young, small, possibly solo/AI-assisted projects rather than established prior art — worth knowing before treating them as proven patterns.

| Project | Repo | License | Stack | Maturity | Verdict |
|---|---|---|---|---|---|
| **Campfire** | [AwsomeFox/campfire](https://github.com/AwsomeFox/campfire) | MIT | React/Vite + NestJS + SQLite/Drizzle | Very young (2★, days old) | Reuse the *patterns*, not as proof of a real-time layer — **it has no WebSocket/real-time transport at all** |
| **Gravewright** | [Gravewright/gravewright](https://github.com/Gravewright/gravewright) | Apache-2.0 / MIT | Python + Jinja + PixiJS + WebSocket | Very young (4★, solo author) | **Best architectural idea of the ten** — see §2 |
| **Quest Bound** | [curtmorgan3/quest-bound](https://github.com/curtmorgan3/quest-bound) | GPL-2.0 | TS monorepo, custom DSL ("QBScript") | Small, active | Idea only — GPL blocks direct code reuse; DSL is heavier than we need |
| **Aurora Builder** | [aurorabuilder.com](https://aurorabuilder.com/) + [aurorabuilder/elements](https://github.com/aurorabuilder/elements) | App: closed/proprietary. Content: open (XML) | Closed desktop app | **Abandoned since ~2020** | Schema reference only — the XML `grant`/`select`/`stat` primitives are worth copying in JSON form |
| **CSheet** | [igor47/csheet](https://github.com/igor47/csheet) | FSL-1.1-MIT | Hono/htmx + Bun + Postgres | Small, active | UX idea: ruleset bound per-character, not per-app |
| **Brainstorm-Club Builder** | [Brainstorm-Club/dnd-character-builder](https://github.com/Brainstorm-Club/dnd-character-builder) | MIT | Vue 3 + TS + Vite, no backend | Small, active | UX idea: variant-first wizard, JSON import/export |
| **MapTool** | [RPTools/maptool](https://github.com/RPTools/maptool) | AGPL-3.0 | Java desktop, Protobuf networking | Mature (20+ yrs) | Algorithm only (§5) — Java/AGPL, nothing ports directly |
| **MapTool 5e Framework** | several forks, no single canonical repo (e.g. [rtakehara/5e-Framework](https://github.com/rtakehara/5e-Framework)) | AGPL-3.0 | MapTool macro scripts (MTScript), not standalone software | Fragmented | Pattern only: generic VTT core + swappable ruleset layer |
| **Open-VTT** | [Khazlor/Open-VTT](https://github.com/Khazlor/Open-VTT) | MIT | **Godot 4 desktop app, P2P** — not browser-based, contrary to the brief | Small-moderate | Feature checklist only; wrong stack and trust model (P2P, client-trusted) to port architecturally |
| **PlanarAlly** | [Kruptein/PlanarAlly](https://github.com/Kruptein/PlanarAlly) | MIT | Vue 3 + TS + Python + socket.io + Babylon.js | Mature, active (541★) | **Best VTT architecture of the four** — see §5 |

**Sourcing note:** every URL above was independently verified via web search/fetch by a research agent, not guessed. Full per-project reports (license implications, exact commit/star counts, code-level findings) are in this session's transcript if deeper detail is needed later.

**License takeaway for Crooked Moon itself:** recommend **MIT**. It matches the majority of the genuinely useful references (Gravewright, Campfire, PlanarAlly, Brainstorm-Club, Open-VTT) and avoids two traps: AGPL's viral self-hosting disclosure requirement (MapTool/5e-Framework — irrelevant risk for a friend-group tool, but avoid it anyway since it forecloses options later) and GPL-2.0 (Quest Bound — would force copyleft onto anything that borrows its code, not just ideas).

## 2. The core architectural idea: Gravewright's manifest + generic sheet host

This is the one pattern worth adopting close to verbatim (Apache-2.0/MIT, so direct schema/pattern reuse is clean):

- Game content — species, classes, feats, items, monsters — is declared as **data** (a manifest + JSON records), not code.
- A character/NPC **sheet is rendered by a generic host** that reads a *sheet descriptor* (template + controller script + style) rather than the app hardcoding "the D&D sheet" or "the Crooked Moon sheet" as a bespoke component tree.
- State changes flow through one **command pipeline**: client sends an intent → server validates permission + payload → server mutates canonical state → server persists → server emits an event → server broadcasts to subscribed clients. Nothing on the client is trusted as authoritative.

For Crooked Moon specifically (§0: one ruleset, not a plugin marketplace), the practical version is:
- `rules/legacy/` holds the data (§4) and one well-built sheet, not a sandboxed manifest-loader.
- The **command pipeline** pattern is adopted in full starting at Phase 7 (VTT) regardless — it's just good multiplayer architecture, independent of the plugin question.

## 3. Proposed technology stack

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript everywhere | One shared type/schema layer between client, server, and rules data — mirrors Campfire's Zod-contract pattern, the single cleanest idea from that project |
| Frontend | Vue 3 + TypeScript + Vite | Two of the strongest references (PlanarAlly, Brainstorm-Club) independently converged here; good fit for reactive derived-stat sheets |
| Backend | Node.js, lightweight framework (Fastify) | Same language as frontend; no need for NestJS's weight at this scale |
| Validation | Zod schemas shared client/server | Direct borrow from Campfire |
| Database | SQLite via Drizzle ORM | Matches Campfire's and CSheet's "self-host with zero external DB service" model; Drizzle keeps a Postgres upgrade path open without a rewrite if this ever needs to run for more than one friend group |
| Deployment | Single Docker image, one volume for DB + assets | Direct borrow from Campfire's deployment model — proven simple for this exact use case |
| Real-time (from Phase 7) | WebSockets (`ws`), server-authoritative command/event pipeline | Pattern from Gravewright (§2) and PlanarAlly (per-event server-side authorization before broadcast) |
| VTT rendering | PixiJS (2D WebGL) | Purpose-built for 2D token/map rendering; lighter than PlanarAlly's Babylon.js (a full 3D engine) unless we deliberately want 3D later; validated by Gravewright's use |
| Fog of war / vision | Start with MapTool's additive radial-sweep visibility-polygon algorithm; PlanarAlly's CDT-based incremental approach as a later upgrade if needed | The sweep algorithm is simpler to implement correctly first; PlanarAlly's own team calls their CDT approach "inherently complex" — don't start there. Both are algorithms, not license-encumbered code, so free to reimplement from either |
| Auth | Email/password to start; OIDC later if useful | Campfire and Gravewright both support this progression; no need to build OIDC for a friend-group deployment on day one |

## 4. Rules engine design (`rules/legacy/`)

Borrowing Aurora Builder's three orthogonal rule primitives (documented in its public XML schema even though its engine is closed), translated to JSON:

```json
{
  "id": "species.akkedis",
  "type": "species",
  "name": "Akkedis",
  "source": { "page": 12 },
  "grants": [
    { "kind": "score_raise", "score": "strength", "amount": 1 },
    { "kind": "skill_proficiency", "skill": "intimidation" }
  ],
  "choices": [
    { "kind": "language", "count": 1, "options": "any" }
  ],
  "features": [
    { "id": "akkedis.scaled_hide", "name": "Scaled Hide", "description": "..." }
  ]
}
```

- `grants` — unconditional bonuses (mirrors Aurora's `<grant>`).
- `choices` — player decision points (mirrors Aurora's `<select>`).
- Derived values (AC, HP, Mana, proficiency bonus) use a **small constrained formula string**, e.g. `"hp_per_level": "1dHD + con_mod"`, evaluated by a tiny, sandboxed expression evaluator — not a general scripting language. Quest Bound's QBScript proves a full DSL is possible, but it's GPL-licensed and heavier than a single-ruleset app needs; a constrained formula grammar is safer (no arbitrary code execution) and enough to express every formula seen in the rulebook so far (e.g. `HP = HD + CON mod` per level, `Mana = HD + (CON × 2)`, `AC = 10 + DEX mod + armor + bonus`).

**Direct synergy with the wiki work already underway:** the wiki pages being transcribed (species, classes, feats, spells, equipment, bestiary) are the natural source for these JSON records. Rather than treating wiki content and compendium data as two separate efforts, each wiki page's content-fill pass should also produce/update a `rules/legacy/<type>/<slug>.json` record. See Phase 0 below.

## 5. VTT sync & vision architecture

Adopt PlanarAlly's core pattern (MIT, safe to study line-by-line):

- One WebSocket connection per client, server validates authorization **on every event**, not just at connection time.
- Some events are marked non-persisted (e.g. a cursor ping) so the server can skip the DB write while still checking permission and broadcasting — a useful distinction to keep chat/dice/pings cheap without weakening the authority model.
- Token ownership and vision radius are server-side fields, never trusted from the client; a player's browser only ever receives the fog-cleared view the server computed for them.

Fog of war starts simple (Phase 9): MapTool's radial-sweep visibility polygon per token, rebuilt on wall/light change — not the incremental CDT structure PlanarAlly uses, which is real complexity to defer until there's a concrete performance reason to need it.

## 6. Data model

```
users(id, email, password_hash, display_name, created_at)

campaigns(id, name, description, owner_user_id, created_at)
campaign_members(campaign_id, user_id, role[gm|player|observer], joined_at)
invitations(id, campaign_id, code_hash, role, expires_at, created_by)

characters(id, owner_user_id, campaign_id NULL, name, species_id, background_id,
           ability_scores JSON, level, current_hp, max_hp, current_mp, max_mp,
           favor, created_at, updated_at)
character_class_levels(character_id, class_id, levels)
character_features(character_id, feature_type[trait|feat|background|class_feature],
                    source_id, choices JSON)
character_inventory(character_id, item_id, quantity, equipped)
character_conditions(character_id, condition_id, applied_at, source, duration)

compendium_entries(id, type[species|class|feat|spell|item|monster|background|condition],
                    slug, name, data JSON, source_page, wiki_page_ref)

scenes(id, campaign_id, name, map_image, grid_size, grid_type, width, height)
tokens(id, scene_id, character_id NULL, name, x, y, size, image,
       owner_user_id, vision_radius, gm_only BOOLEAN)

journal_entries(id, campaign_id, title, body, visibility[gm_only|all], author_id)
quests(id, campaign_id, title, status, description, objectives JSON)
npcs(id, campaign_id, name, stat_block JSON, gm_notes, is_secret BOOLEAN)

chat_messages(id, campaign_id, scene_id NULL, author_id, type[chat|roll], payload JSON, created_at)
```

`character_conditions` referencing shared `condition_id` records (not free text) means "GM applies a condition → it appears on the character sheet" (the platform's core design principle) is just one row insert the sheet, VTT token, and combat tracker all read from the same place — there's no separate "VTT condition" and "sheet condition" to keep in sync.

## 7. Phased roadmap

**Phase 0 — Wiki → compendium bridge** *(new phase, not in the original brief, but implied by the repo's current state)*
As each wiki page (already in progress, see [building-crooked-moon-rpg.md](building-crooked-moon-rpg.md)) gets its real content transcribed, also emit a `rules/legacy/<type>/<slug>.json` record per §4. This means the wiki work already happening isn't separate from the platform — it's literally producing the platform's seed data. No new infrastructure needed yet, just a convention change on work already underway.

**Phase 1 — Research** ✅ done (this document).

**Phase 2 — Core data model** ✅ done
Users, characters, campaigns, membership, auth. REST API + tests. Docker/SQLite/Drizzle scaffolding.

**Phase 3 — Character builder** ✅ done
Guided creation flow (species → class → scores → background → review), driven entirely by `rules/legacy/` data via `apps/web/src/views/CharacterCreateView.vue` — not hardcoded per-species logic. Equipment selection deferred (no equipment compendium data yet).

**Phase 4 — Character sheet** ✅ done
`CharacterSheetView.vue` — HP/Mana/AC/PB/passive perception/initiative all computed live server-side, editable current HP/Mana/Favor, conditions apply/remove.

**Phase 5 — Compendium** ✅ done
`CompendiumView.vue`/`CompendiumEntryView.vue` — searchable, filterable by type, sourced directly from `rules/legacy/`. Linked from the character sheet.

**Phase 6 — Campaign system** ✅ mostly done
Campaigns, journals (GM-only vs. everyone visibility, server-side filtered), quests with objectives, NPCs (GM-only secret notes/hidden NPCs, server-side field stripping — Campfire's pattern). **Not done:** real time-limited invitations — still the Phase 2 stand-in ("GM adds an existing user by email").

**Phase 7 — Basic VTT** ✅ done
Scenes with a grid, draggable tokens with ownership enforcement, a server-authoritative WebSocket channel (`/api/ws/scenes/:id`) built on the CommandDispatcher-style pattern from §2/§5 (Gravewright/PlanarAlly) — client sends intent, server validates + persists + broadcasts. Chat and dice rolling included. A token references a `character_id`, realizing the "single authoritative record" principle.

**Phase 8 — Combat integration** ✅ done
Character conditions (free-text for now — 5.5 Conditions isn't transcribed yet, see `packages/schema/src/condition.ts`'s note), a combat tracker (initiative order, turn/round advancement, all live over WebSocket), and GM-editable HP on a player's character (`characters.ts`'s `canManage` permission, broadened from Phase 2's owner-only). **Known gap:** HP/condition changes made via REST don't push a live WebSocket update to other viewers of that character's sheet — only VTT-native state (tokens, combat, fog, chat) is real-time; a sheet has to be reloaded to see a change someone else made.

**Phase 9 — Advanced VTT** ✅ done, deliberately scoped down from "advanced"
Walls, fog of war (radius + wall-blocking line-of-sight, not a true visibility-polygon — see `apps/server/src/rules/vision.ts`'s own reasoning and the README's fog-of-war note), pings, and a client-side measurement tool. **Not built:** dynamic lighting, multiple scenes/layers per campaign beyond what already works, and hidden-GM-object handling beyond `gmOnly` tokens.

## 8. Smallest useful first milestone

Scoped to be shippable in days, not weeks, and to prove the whole spine — auth → real rules data → computed sheet — end to end before building breadth:

**Milestone 1: "Create and view one real character."**
- Log in (single-user auth is fine — multi-user isn't needed to prove this).
- Create a character choosing from exactly **one species and one class** (Akkedis + Fighter, say — whichever has the cleanest transcribed data already) sourced from a real `rules/legacy/` JSON record, not hardcoded form fields.
- Assign ability scores per the book's method.
- View a read-only sheet showing computed HP, Mana, AC, and proficiency bonus — all derived via the formula evaluator, not manually entered.

Done when: that flow works for a real friend to try, end to end, with zero placeholder data. Everything after this (more species/classes, campaigns, VTT) is expansion of a spine that already works, matching the build log's stated principle — *"the first release should solve the most common player task well, then grow from actual use."*

**Status (2026-08-22): done, and the whole roadmap (Phases 2-9) went with it in the same push.** Akkedis + Fighter are transcribed and validated end to end — `POST /api/characters` rejects any unknown species/background/class and returns a real computed sheet, and there's now a full click-through UI (`apps/web`) rather than just an API: log in → build a character with the guided wizard → see the computed sheet → join a campaign → open its map → drag tokens, roll initiative, reveal fog. Every layer verified for real, not just typechecked: 37 backend tests (including live WebSocket integration tests using an actual `ws` client, not mocks) plus a full Docker build-and-run smoke test that exercises migrations, seeding, the API, and the served frontend together. HP beyond character level 1 is still deliberately unsupported (400) rather than approximated — that boundary held throughout; see §7's Phase 8 note for the other honestly-scoped gap (no live WebSocket push for sheet-level HP/condition edits made outside the VTT).

## 9. Open questions for the next decision point

- Confirm the §0 scope reading (multi-campaign-capable schema, single-ruleset engine) — still open, though nothing built since has contradicted it.
- Self-host target: does this run on hardware Ben controls already, or does deployment need to consider a specific host? The Docker image is verified working; where it actually runs is still unanswered.
- Breadth vs. depth: the pipeline is proven on one species/class pair and every planned system layer is built. The natural next move is breadth — transcribing more of the 40 species/13 classes via the same `wiki-to-rules-*` converter pattern — rather than new architecture, since there's no remaining layer that needs one.
- Real invitations (Phase 6) and live WebSocket sync for sheet-level character edits (Phase 8) are the two known gaps called out above, if either becomes an actual friction point at the table.

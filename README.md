# Crooked Moon

A D&D Beyond-style companion for the homebrew tabletop RPG *Crooked Moon* — character builder, compendium, campaign tools, and an integrated multiplayer VTT.

- **`docs/building-crooked-moon-rpg.md`** — the living build log: what changed, why, and what happened.
- **`docs/platform-architecture-and-roadmap.md`** — the technical reference: research findings, architecture decisions, data model, phased roadmap.
- **`wiki/`** — the rulebook transcribed to Markdown, page by page.
- **`rules/legacy/`** — the same content as structured JSON compendium records (generated from the wiki — see `apps/server/src/scripts/wiki-to-rules-*.ts`).
- **`source/`** — the original rulebook PDFs and extracted text, kept as the visual source of truth.
- **`apps/server`** — Fastify API + WebSocket game server (auth, campaigns, characters, compendium, scenes/tokens, combat, fog of war).
- **`apps/web`** — the Vue 3 frontend (character builder, sheet, compendium browser, campaign pages, the VTT canvas).
- **`packages/schema`** — Zod schemas shared by both apps: the single source of truth for every API/WebSocket payload shape.

## Development

Requires Node 20+ and [pnpm](https://pnpm.io/).

```sh
pnpm install
cp apps/server/.env.example apps/server/.env   # then edit SESSION_SECRET
pnpm --filter @crooked-moon/schema build
pnpm db:migrate
pnpm seed:rules
pnpm dev:server        # API + WebSocket on :3000
pnpm --filter @crooked-moon/web dev   # frontend on :5173, proxies /api (incl. WebSocket) to :3000
```

Run the backend test suite with `pnpm test` (also runnable via `pnpm --filter @crooked-moon/server test`). Coverage includes real WebSocket integration tests (actual `ws` client connections, not mocked) for token movement/ownership, chat, dice rolls, combat turn order, and fog-of-war/wall-blocking — not just the REST endpoints.

### Regenerating compendium data from the wiki

After editing a wiki page's content, regenerate its JSON record and reseed. Converters are safe to re-run any time - they skip pages still marked as stubs:

```sh
pnpm --filter @crooked-moon/server wiki:backgrounds   # wiki/04-Traits-Feats-and-Backgrounds/4.1-Backgrounds.md -> rules/legacy/backgrounds.json
pnpm --filter @crooked-moon/server wiki:species       # wiki/02-Species/*.md -> rules/legacy/species.json
pnpm --filter @crooked-moon/server wiki:classes       # wiki/03-Classes/*.md -> rules/legacy/classes.json
pnpm seed:rules
```

So far Akkedis (species) and Fighter (class) are transcribed - enough to exercise the full pipeline end to end but not enough for general character creation yet. Broadening the compendium is just repeating this pattern for more wiki pages, not new architecture.

## What's implemented

- **Accounts & campaigns** — register/login, campaigns with GM/player/observer roles, a lightweight "GM adds a member by email" flow (real time-limited invitations are still a later refinement).
- **Character builder & sheet** — a guided species → class → ability scores → background → review wizard, backed by real compendium data; a sheet showing HP/Mana/AC/proficiency bonus/passive perception/initiative, all computed from the book's actual formulas (see `apps/server/src/rules/sheet.ts`), plus editable current HP/Mana/Favor and conditions.
- **Compendium** — browse/search everything seeded from `rules/legacy/`, linked from the character sheet.
- **Campaign tools** — journal (with GM-only vs. everyone visibility), quests with objectives, NPCs (with GM-only secret notes and hidden NPCs).
- **VTT** — shared scenes with a grid, draggable tokens (ownership-enforced), a server-authoritative WebSocket channel (`/api/ws/scenes/:id`) for live token movement/chat/dice, a combat tracker (initiative order, turn/round advancement), and fog of war (radius + wall-blocking line-of-sight reveal — see the note below on what this is and isn't).

**On fog of war specifically:** this is deliberately simpler than a true visibility-polygon system (MapTool's radial sweep or PlanarAlly's CDT approach, both considered in the architecture doc). For every grid cell within a token's vision radius, the server checks for an unobstructed straight line to that cell against the scene's walls - real wall-blocking, permanently-accumulating "explored" memory, but not a precise sweep algorithm. Good enough for a first pass; the upgrade path is documented in `docs/platform-architecture-and-roadmap.md` §5 if it's ever not good enough.

**Known gaps**, called out rather than silently missing: no real invitation-code system yet (Phase 6's stand-in stays until that's built); character HP set via a GM's REST/PATCH doesn't currently push a live WebSocket update to other viewers watching that character (only VTT-native state - tokens, combat, fog, chat - is live); HP is only computable for level-1 characters, since the book has you roll a hit die per level beyond that and no leveling-up flow stores those rolls yet; dynamic lighting, multiple map layers, and hidden-GM-object niceties beyond `gmOnly` tokens aren't built.

## Deployment

```sh
cp apps/server/.env.example .env   # then edit SESSION_SECRET
docker compose up --build
```

One image (frontend + backend served from the same Fastify process/port) runs migrations, seeds the compendium, and starts the server against a single named volume (`crooked-moon-data`) holding the SQLite database.

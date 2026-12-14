# Alpha Rebuild Roadmap

Builds on `docs/alpha-rules-migration.md` (the audit/diff) and the new `wiki/` (the extracted Alpha rules reference, especially [Core Rules](../wiki/alpha/Core-Rules.md)). That doc answered "what's wrong and what replaces it"; this one answers "in what order do we actually build it, and specifically what changes where."

**Guiding constraints, carried over from the audit:**
- Foundation before UI — the test-resolution engine and character data model come before anything visual.
- Items first, then everything that references items (matches the priority already set for this migration).
- No rewriting 50 files in one pass — each phase below is independently shippable, testable, and has its own acceptance criteria.
- Existing characters will not survive this migration intact (accepted already) — no phase here tries to preserve old character data across the schema change.
- A phase blocked on missing source content (trait trees beyond the 36 starting ones, full monster stats, exact XP thresholds) is marked as such rather than guessed.
- Every phase that touches `packages/schema` needs a schema-package rebuild (`pnpm --filter @crooked-moon/schema build`) before the server/web typecheck against the new types — same as every schema change made earlier this session.

## What doesn't move

Unchanged by any phase below: Fastify/SQLite/WebSocket infrastructure, campaigns, sessions, membership, scenes/maps, fog, walls, tokens, the asset browser, chat, GM Inspector shell, storage hardening, deployment, dice-transport (`apps/server/src/rules/dice.ts`'s `rollDice` `XdY+Z` parser is dice-agnostic and gets a `2d10` convenience wrapper on top rather than a rewrite), and the just-built realtime character-sync (`character:updated` broadcasts via `broadcastCharacterUpdate` in `apps/server/src/routes/game-socket.ts`) — that stays and keeps working the moment the character schema underneath it changes, since it broadcasts whatever `loadCharacterSheet` currently returns.

---

## Phase 1 — Core mechanics engine

**Goal:** a pure, well-tested module that resolves any 2d10 test into a tier + crit/doom flag, with no character/DB dependency at all — everything downstream calls into this instead of reimplementing tier math.

**New files:**
- `apps/server/src/rules/alpha/tests.ts` — `resolveTest({ characteristic, edges, banes }): { roll: number[], total: number, tier: 1|2|3, isCrit: boolean, isDoom: boolean }`. Internally rolls 2d10 (reuse `rollDice("2d10")` from `rules/dice.ts`), applies the characteristic modifier, then edge/bane logic (numeric ±2 per single edge/bane; a *double* edge/bane instead shifts the tier by one step, capped at tier 3 / floored at tier 1, per [Core Rules](../wiki/alpha/Core-Rules.md)) — this cancellation and double-vs-single distinction is the trickiest part to get right and is exactly what the unit tests in this phase need to nail down first.
- `apps/server/src/rules/alpha/characteristics.ts` — `type Characteristic = "agility" | "mind" | "strength"`, plus a `CHARACTERISTIC_RANGE = { min: -5, max: 5 }` constant and a `MAX_UNAUGMENTED = 4` constant for character-creation validation.
- `apps/server/src/rules/alpha/expertise.ts` — `applyExpertise(tier: 1|2|3): 1|2|3` (bumps one tier, capped at 3) plus the three-category enum (`"general" | "spellcasting" | "weapon"`) so later phases can gate which expertise applies to which test type.
- `apps/server/test/alpha-tests.test.ts` — table-driven tests covering: tier boundaries at exactly 11/12/16/17, crit at unmodified sums of 19 and 20 specifically (not just "high roll" — a modified 21 total from a low roll + high characteristic is *not* a crit), doom at unmodified sums of 2 and 3, single edge/bane numeric ±2, double edge/bane tier-shift behavior, edge+bane cancellation (including double-edge + single-bane → single edge, per the source rule), and expertise bumping a tier-2 to tier-3 but never past 3.

**Explicitly not in this phase:** anything character-specific (characteristics stored on a character, expertise *counts* remaining, RR-vs-attack-vs-casting distinctions) — this phase is the math only.

**Depends on:** nothing. **Blocks:** every other phase.

**Acceptance:** `pnpm --filter @crooked-moon/server test -- alpha-tests` green, and a throwaway script confirms `resolveTest` matches every worked example in the Core Rules PDF's text (crit/doom examples, the assist tier-outcome table) by hand-checking a dozen rolls.

---

## Phase 2 — Character data model

**Goal:** the `characters` table and its Zod schema describe an Alpha character, not a D&D-style one. No routes or UI updated yet in this phase — just the shape.

**Schema changes (`apps/server/src/db/schema.ts`):**
- `characters.ability_scores` (JSON: str/dex/con/int/wis/cha) → replaced with three plain integer columns `strength`, `agility`, `mind` (range -5..5, enforced at the Zod boundary like today, not a DB CHECK constraint — matches the existing convention).
- Drop `current_hp`, `max_hp`, `current_mp`, `max_mp`. Repurpose the *existing* `current_stamina`/`max_stamina` columns as the character's only health resource (the column names already match what Alpha needs — only their meaning and the formula that fills them changes).
- Drop `level` as an integer-with-a-PB-table concept; replace with `unspent_xp integer default 0`, `total_xp integer default 0` (both plain counters, no formula yet — Phase 8 defines what spends them).
- `species_id` becomes nullable (not dropped outright) until Phase 8 resolves whether species exist in Alpha at all — a nullable column is reversible in either direction without a second migration.
- `character_levels` (the hit-die-roll table built this session) is left in place, unused, until Phase 8 has a real advancement model to replace it — don't drop it in this phase or `loadCharacterSheet` has nothing to fall back on for any character created before Phase 8 ships.
- `character_conditions` needs no structural change (already has `duration_type`/`remaining_rounds` from this session's earlier work) — only its `name` values get constrained once Phase 4 defines the real list.

**Schema package changes (`packages/schema/src/character.ts`):**
- `AbilityScoresSchema` → `AlphaCharacteristicsSchema` (`{ strength, agility, mind }`, each `z.number().int().min(-5).max(5)`).
- `CharacterSchema`: drop `currentHp`/`maxHp`/`currentMp`/`maxMp`, add `unspentXp`/`totalXp`, keep `currentStamina`/`maxStamina` (type unchanged, meaning changed — worth a comment update, not a rename, so `git blame`/diffs stay legible).
- `ComputedSheetValuesSchema` loses `armorClass`/`proficiencyBonus`/`passivePerception`/`initiativeBonus` entirely (none of these exist in Alpha — see Core Rules' "there is no AC" note) — replaced with whatever Phase 5's combat math actually needs computed ahead of time (likely nothing; Alpha's 2d10+characteristic tests don't need a precomputed derived stat the way AC did).

**Migration:** a single `drizzle-kit generate` + hand-reviewed SQL (expect column drops to need the "recreate table" pattern SQLite's `ALTER TABLE` can't do directly for drops — drizzle-kit handles this, but review the generated migration before applying, same as every migration this session).

**Depends on:** Phase 1 (field names should match what the engine expects). **Blocks:** Phases 3–7 (all read/write this table).

**Acceptance:** migration applies cleanly to a copy of the local dev DB; `pnpm --filter @crooked-moon/server test` still boots (existing tests will fail past this point until Phase 3+ updates the routes that touch these fields — that's expected and should be tracked, not silently left red).

---

## Phase 3 — Items (compendium + inventory)

**Goal:** a real Alpha item compendium, and the existing inventory-instance architecture retargeted at it.

**Compendium data:**
- New compendium `type: "item"` entries (reusing the existing `compendium_entries` table/`findCompendiumEntry` lookup — no new table needed here, same pattern species/classes/backgrounds used before removal) sourced from the Inventory Cards sheet's six tabs (Starting Items, Armor/Weapons, Crafting, Magic, Misc. Gear, Treasure) plus, once available, the *Inventory Cards* and *Loot Cards* playtest PDFs for full stat blocks (the sheet currently only gave sample rows per category).
- Item `data` JSON fields: `costGc: number`, `bulk`/`stackCapacity`, `rarity: "common"|"fine"|"masterwork"`, and for weapons/armor specifically: `damageFormula` (e.g. characteristic used — Agility or Strength — plus any flat bonus) and `armorDefense: number` for AD-granting items.

**Schema/route changes:**
- `packages/schema/src/inventory.ts`: `InventoryItem`'s `acBonus` field is replaced with `armorDefense` (same shape, renamed and reinterpreted — it no longer sums into a target AC, it's now consumed directly by Phase 5's damage chain).
- `apps/server/src/services/characters.ts`'s `loadArmorBonus` helper is renamed/reworked into `loadArmorDefense`, still summing worn items' `armorDefense`, but the consumer (Phase 5's damage resolution) uses it as an absorb-pool, not an addend to a target number.
- **Reused as-is, no changes needed:** `character_inventory_items` table, the slot-id scheme (`HAND_SLOT_IDS`/`BELT_SLOT_IDS`/`BACKPACK_SLOT_IDS` in `packages/schema/src/inventory.ts`), the PUT-upsert-by-slot route pattern in `apps/server/src/routes/characters.ts`, and `CharacterInventoryPanel.vue`'s slot-grid structure — the 2 hand / 4 belt / 10 backpack counts already match [Core Rules](../wiki/alpha/Core-Rules.md) exactly. Confirm this against the *Characters* booklet when it's available rather than assuming it forever, but nothing here needs rebuilding to start.
- `formatCopper`/`currentCopper` (the pp/gp/sp/cp denomination system) is replaced by a single `currentGc: number` column and a trivial formatter (no denomination math needed for a flat currency).

**Depends on:** Phase 1, Phase 2. **Blocks:** Phase 5 (needs real weapon damage formulas), Phase 6 (spellbooks are items).

**Acceptance:** a seed script (`apps/server/src/scripts/seed-rules.ts`'s successor, or an extension of it) loads the transcribed item set into `compendium_entries` with `type: "item"`; a test creates a character, equips a weapon and armor item, and confirms `armorDefense` sums correctly across worn items.

---

## Phase 4 — Conditions

**Goal:** conditions have real, enforced mechanical effects instead of being purely descriptive strings.

- Constrain `character_conditions.name` — either a DB-level check or (preferred, matches the compendium pattern) a new compendium `type: "condition"` with the 6 confirmed names (Blessed, Grabbed, Prone, Vulnerable, Unconscious, Weakened) plus whatever the *Monsters* booklet adds for creature-only conditions later.
- New `apps/server/src/rules/alpha/conditions.ts`: a lookup table mapping each condition name to its mechanical hooks — e.g. `{ grantsEdgeOnAttacksAgainst: true, speedOverride: 0 }` for Grabbed, `{ speedMultiplier: 0.5, meleeAttackBane: true, meleeDefenseEdge: true, rangedDefenseBane: true }` for Prone — structured so Phase 5's combat resolver can query "does this creature have a condition that affects this roll" without hardcoding condition names into combat logic.
- Token map badges (small icon overlay near a token showing active conditions) — a frontend-only addition to `GameView.vue`'s `renderToken`, reading `character.conditions` (already broadcast live via `character:updated` from this session's earlier work) — this is the lowest-risk, most self-contained piece of this phase and could ship independently of the mechanical-effects lookup table if sequencing pressure demands it.

**Depends on:** Phase 1, Phase 2. **Blocks:** Phase 5.

**Acceptance:** applying Prone to a character and then rolling a melee attack *against* them via the Phase 5 engine visibly grants the edge without the caller having to know Prone exists — the condition lookup does it transparently.

---

## Phase 5 — Combat rebuild

The highest-risk phase — replaces `AP_MAX`/the fixed action menu (`apps/web/src/views/GameView.vue`) and the WS `combat:attack`/`combat:damage` handlers (`apps/server/src/routes/game-socket.ts`).

- **Turn structure:** replace `const AP_MAX = 3` and `QUICK_ACTIONS` with a per-turn budget of one maneuver + one action, or two maneuvers. Needs new client state (`maneuversRemaining`, `actionUsed` instead of a flat `apRemaining` pip counter) and a new `ClientGameMessageSchema`/`ServerGameEvent` pair in `packages/schema/src/scene.ts` for declaring "maneuver" vs. "action" spend (the current schema doesn't distinguish them).
- **Attack resolution:** `combat:attack` handler in `game-socket.ts` currently does `d20 + PB` vs. target AC — replace with Phase 1's `resolveTest` using `2d10 + (Agility or Strength, per weapon)`, tier 1 = miss, tier 2/3 = hit with damage scaling per tier (see [Core Rules](../wiki/alpha/Core-Rules.md)'s attack formula notes). `combat:damage` (currently a GM-only flat HP subtraction) becomes the tier-2/3 damage application, running through Phase 3's AD-then-Stamina-then-wounds chain instead of a flat subtract.
- **Wounds:** when a hit lands with Stamina already at 0, generate a wound occupying a backpack slot — this reuses the *existing* `woundedBackpackSlots` mechanic on `characters` (built for the old system's "wound a backpack slot" rule) almost unchanged; the trigger condition changes (Stamina-at-0 instead of a GM-chosen wound action) but the data shape doesn't.
- **Reactions:** Counter and Opportunity Attack are the first genuinely new *system*, not a formula swap — the current WS protocol has no interrupt/trigger concept (a client message is handled and resolved synchronously; nothing pauses mid-turn waiting for a reaction decision). This needs either (a) a short "does anyone want to react" prompt-and-wait step inserted into the relevant maneuver/attack handlers, broadcast to whichever connections control a creature with a valid reaction available, with a timeout that defaults to "no reaction," or (b) declaring reactions out of scope for the first ship of this phase and layering them in once the rest of combat is stable. Recommend (b) — ship attacks/maneuvers/damage first, add reactions as Phase 5b once the core loop is proven.
- **Maneuvers:** move, shift, grab/escape-grab, knockback, draw/stow, stand-from-prone as selectable buttons replacing the current fixed action bar — each maps to a small, mostly-client-side effect (position/state change) with the grab/knockback/escape variants needing the Phase 1 engine (they're tests too, per Core Rules).
- **Positioning modifiers:** flanking, high ground, cover, concealment, line of effect as edge/bane inputs to `resolveTest` calls — these are already partially present conceptually (fog/LOS/walls exist for vision; this phase reuses that geometry for combat modifiers rather than building new spatial-query code).

**Depends on:** Phases 1–4. **Blocks:** nothing further, but is itself blocked on all of them — schedule last among the "core loop" phases even though it's the most visible/exciting to build.

**Acceptance:** two-browser live test (GM + player, same pattern as this session's realtime-sync test in `apps/server/test/game-socket.test.ts`) — GM attacks a player's token, roll resolves via 2d10, a tier-2/3 hit reduces AD then Stamina then generates a wound at 0 Stamina, and the player's client shows the update live without a refresh.

---

## Phase 6 — Spellcasting

- Spellbooks as a new item subtype from Phase 3 (rank 0–5, one of the 6 disciplines — Alteration/Benefaction/Conjuration/Elemental/Illusion/Necromancy — casting time enum, target/range/AoE shape, duration type).
- Casting = a Mind test through the Phase 1 engine; spellbook usage dice tracked with the same UD mechanic Phase 3's chargeable items already need (`characterInventoryItems.charges`-style field, reused rather than a parallel system).
- Backlash table and chaos roll (1d6 after a non-doom tier-1 cast; a 1 triggers backlash) — implement as a lookup table the server rolls on server-side (never client-trusted, matching this app's existing "server is authoritative" pattern for dice). The actual backlash *effects* (the d100 table) need to be transcribed as structured mechanical data when this phase starts — deliberately not done yet, since bulk-transcribing a hundred-entry table wasn't appropriate for the wiki summary pass.

**Depends on:** Phase 1, Phase 3 (spellbooks are items), Phase 4 (some backlash effects apply conditions), Phase 5 (castings can be attacks, share the same resolution path).

**Acceptance:** casting a known spell from an equipped spellbook consumes UD, resolves via the Mind test, and a forced tier-1 result (test harness, not real dice) correctly rolls the chaos die and applies a backlash when it comes up 1.

---

## Phase 7 — Dungeon turns & resting

- A DT timer (30 min real-time default, GM-adjustable per Core Rules' note on 20/60-minute alternates) as scene-level state — a new `scenes.dungeon_turn_started_at`-style column, or a lightweight in-memory timer per active scene room (simpler, matches how presence/heartbeat state already lives in `game-socket.ts`'s `rooms` map rather than the DB) with a GM-visible countdown in `GameView.vue`.
- Rest activities (craft, harvest, identify, prepare, repair, tend wounds, seclude camp) as a GM/player-facing menu — each is its own small server route or WS message, several of which depend on Phase 3 (crafting needs items/materials) and Phase 6 (spellbook UD recovers on rest).
- Light levels (bright/dim/darkness) — tie into the *existing* fog/vision system (`apps/server/src/rules/vision.ts`, `drawFog` in `GameView.vue`) rather than building a parallel one; this is the one Alpha mechanic that plausibly extends something Crooked Moon already has instead of replacing it outright.

**Depends on:** Phases 1–5 (rest recovers Stamina/wounds/UD, all of which need to exist first).

**Acceptance:** a GM can start/end a DT, a full rest correctly restores Stamina to max, reduces wounds by 1, and refreshes usage dice on equipped items/spellbooks.

---

## Phase 8 — Character creation & advancement

Blocked, not just sequenced — needs the *Characters* playtest booklet (not yet provided) before real UI work starts with confidence:

- Whether species/ancestry exists as a creation step at all (Phase 2 left `species_id` nullable specifically so this doesn't force a second migration either way).
- Exact XP thresholds and what each advancement step grants.
- The actual creation sequence — don't assume `CharacterCreateView.vue`'s current Species → Class → Scores → Background steps carry over just because that wizard already exists; confirm from the source before reordering it.
- Once unblocked: rebuild the creation wizard's steps, and build the trait-tree advancement UI — itself blocked separately on the ~276-trait/23-tree data (today only the 36 starting traits, i.e. the tree *entry points*, are known — see [Starting Traits](../wiki/alpha/Starting-Traits.md)).
- A `POST /api/characters/:id/level-up`-equivalent route eventually replaces this session's paused `services/character-leveling.ts` (which rolled hit dice — the wrong model) with whatever the real XP/trait-tree mechanism turns out to be.

**Depends on:** Phases 1–4 at minimum (a character needs characteristics/Stamina/items/conditions before "leveling" means anything). **Blocked on:** the Characters booklet / trait-tree data — don't start the UI build until at least the creation-sequence and XP-threshold questions are answered from source.

---

## Phase 9 — Village system

A new campaign-level system, not a Scene variant (per the audit's framing: `Campaign → Party / Village / Scenes`, not Village-as-battlemap).

- New tables: `village_state` (per-campaign: `gc`, `prosperity`, `current_cycle`, `day_in_cycle`), `village_institutions` (`campaignId`, `type` enum — Blacksmith/General Store/Temple/Inn/Crypt/custom — `level`, `nextUpgradeCostGc`), and a `crypt_boons` table once that mechanic is confirmed in more detail than the wiki's current summary.
- New `apps/web/src/views/VillageView.vue` and a route under the campaign nav — first real UI for this, doesn't exist in any form today.
- Institution services (Blacksmith repair/crafting-bonus rental, Temple blessing/wound-removal/item-recovery, Inn room-and-board/gambling minigames) are each small, mostly-independent routes — a good phase to parallelize across multiple sessions/contributors since they don't depend on each other.
- Lower priority than Phases 1–8: it's a downtime/economy layer, not part of the core dungeon-crawl loop the rest of the app is built around.

**Depends on:** Phase 2 (gc currency), otherwise largely independent of the others — could be pulled forward if there's a reason to context-switch off combat-engine work.

---

## Phase 10 — Overland travel & the Miasma

The most speculative phase — a full subsystem (hexes, pace, four travel roles each with several 2d10+stat tasks, encounter checks, a corruption mechanic with its own d10-plus-cruelty effects table) that doesn't obviously map onto anything Crooked Moon has today (scenes are battlemaps, not hex-crawl maps — there's no existing "map" concept at the scale of "5-mile hexes").

- If built: a new `overland_map`/`hex` concept entirely separate from `scenes`, a `travel_day` state machine (pace → roles → encounter check → arrival), and the Miasma's `cruelty` level as a new per-character counter (Phase 2's table would need one more column, or a small side table if it's meant to be temporary/resettable state rather than a permanent character field).
- Recommend deferring until Phases 1–9 are live and there's a real sense of whether this app's actual play pattern (VTT combat/exploration sessions, per how the rest of the platform is built) needs a travel layer at all, versus handling travel narratively at the table the way many GMs already do regardless of system.

**Depends on:** Phase 2 (Miasma cruelty is character state).

---

## Suggested build order

```
1 (engine) → 2 (character model) → 3 (items) → 4 (conditions) → 5 (combat, reactions deferred to 5b)
                                                                    ↓
                                                    6 (spells) → 7 (rest/DT)
                                                                    ↓
                                                    8 (creation/advancement) — blocked on more source content
                                                    9 (village) — can run in parallel with 6-8
                                                    10 (travel) — defer
```

Phases 1–5 are the real "make the game playable again" milestone — a character can be created, carry items, take damage, and fight, correctly, per the Alpha rules. Phases 6–7 complete the moment-to-moment loop. Phase 8 needs more source material before it can be built with the same confidence as 1–7. Phases 9–10 are additive systems, not corrections to something broken, and can slot in whenever.

## What would unblock the rest fastest

The three still-missing playtest PDFs that matter most: **Characters** (resolves species/XP-thresholds/creation sequence — unblocks Phase 8), **Monsters** (needed before any real encounter content, and for creature-specific conditions in Phase 4), and **Inventory/Loot Cards** in full (Phase 3 currently has only the sheet's sample rows, not a complete item list). The *Ref* and *Blood Library* booklets matter less for the app itself (they're GM-facing procedure/adventure content, not player-facing mechanics).

## Testing strategy across phases

Each phase above that touches server logic should follow the pattern already established this session (`apps/server/test/*.test.ts`, `vitest`, `app.inject()` for REST, a real `ws` client for the socket tests) rather than introducing a new test framework or convention. Phase 1's pure-function tests are the cheapest and most valuable to get exhaustive early, since every later phase's correctness is bounded by the engine's correctness — a bug in tier-boundary math found in Phase 5 is much more expensive to trace than the same bug caught by Phase 1's table-driven tests.

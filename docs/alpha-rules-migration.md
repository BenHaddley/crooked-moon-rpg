# Alpha Rules Migration — Audit, Extraction, Diff

**Status: rules-derived development is FROZEN as of 2026-08-24.** CROOKED MOON was built against a rulebook PDF ("Crows RPG 1.8.1") that has turned out to be the wrong source. The four Google Sheets below are now the authoritative rules — the old book's mechanics are not to be trusted, not to be used to "correct" the new sheets, and gaps in the new sheets are recorded as unresolved rather than filled from the old book.

This started as a milestone-1 audit-only document. Since then, on explicit instruction, the old dataset itself has been removed:
- `wiki/` (101 files, the full transcribed wrong-book text) — deleted from the working tree. Still recoverable from local git history (`main` branch) if ever needed for terminology cross-check.
- `rules/legacy/*.json` (species/classes/backgrounds/items/monsters, 5 files) — deleted from the working tree, same recoverability.
- `compendium_entries` table — cleared in both the local dev database (106 rows) and the live Railway production database (365 rows). `seed-rules.ts` already handles an empty `rules/legacy/` directory gracefully (logs "nothing to seed", exits 0), so server startup is unaffected.

**Consequence, accepted as part of this migration:** any existing character (local or production, including real campaign characters) that references a now-gone species/class/background id will fail to load its sheet (`findCompendiumEntry` returns null → the route/service throws "unknown species/class/background"). This matches the project owner's own stated priority in the roadmap: "preserving test characters is desirable but correctness is more important than maintaining invalid rule-derived values." No attempt was made to preserve old characters through this — they'll need to be recreated once Alpha data exists, unless a targeted migration is written later.

The application code that *depends* on this data (character creation, `rules/sheet.ts`'s formulas, the paused leveling work) has not been touched beyond the earlier pause — it will now fail loudly (empty pickers, "unknown species" errors) rather than silently, until Alpha-sourced compendium data replaces what was removed.

**A new `wiki/` now exists**, rebuilt from these sources instead of the deleted book: [wiki/Home.md](../wiki/Home.md). It's a structured link index and mechanical-summary reference (field names, categories, numbers), not a transcription — full wording lives only in the source sheets/PDFs, linked from each page.

## What this game actually is (context, found 2026-08-24)

"Crooked Moon" is **Crows: Fortune or Death**, an in-development commercial TTRPG from MCDM Productions (lead designer James Introcaso) — a post-apocalyptic survival-horror dungeon crawler, currently in a public Alpha playtest with an active BackerKit crowdfunder. This is not homebrew content; treat its rules text as MCDM's copyrighted material (summarize/reference mechanics, don't bulk-transcribe prose — same practice already used throughout this doc and the new wiki).

The official playtest packet is seven PDFs (welcome guide, rules booklet, characters booklet, monsters booklet, inventory cards, loot cards, and the "Blood Library" adventure), distributed via MCDM's Patreon (`mcdm.gg/crowsplaytest`) — **updated 2026-08-20**, four days before this migration started, to fix ammunition and trait-tree inconsistencies. The four Google Sheets/PDFs given as sources may already be slightly behind that update; worth a version check against the Patreon post if precision matters for a specific mechanic. Patreon/BackerKit/press-coverage pages weren't fetchable through this tooling (403s), so the packet itself wasn't retrieved directly.

**A community-built, MIT-licensed Foundry VTT system** already exists for this exact playtest: [DimitroffVodka/crows_playtest on GitHub](https://github.com/DimitroffVodka/crows_playtest). Its *system code* (mechanics/architecture) is MIT-licensed and safe to study for schema inspiration; its *bundled compendium content* (actual trait/item/spell text) is explicitly MCDM's copyrighted material redistributed under playtest goodwill, not MIT — treat that the same as the official PDFs, not as a free data source to copy from. What its existence and description resolve, at the mechanics-description level (not verbatim content):

- Combat/checks resolve on a **2d10 tier-roll** (matches the "success tier ≤11/12-16/17+" pattern seen in the Inventory Cards sheet)
- Damage applies through a chain: **armor → Stamina → wounds** (a wound layer exists beyond Stamina, distinct from Stamina reaching zero)
- Spellcasting uses **usage dice** (a depleting-die resource, not a flat mana pool — consistent with "no Mana/MP" already confirmed) plus a **chaos** mechanic (miscast/wild-effect risk)
- There's a separate **dungeon turn** structure alongside combat turns, plus **rest cycles**
- Advancement is **trait-tree based**: ~276 traits across 23 trees (the 36 "Starting Traits" already captured are the entry points, not the whole tree) — resolves "how a character selects/gains traits" from the Character-and-Inventory page's unresolved list
- **36 backgrounds** exist as a real character-creation axis
- Village downtime includes **miasma resistance tests**, a **Crypt Boons** institution, **prosperity tracked on 10-day cycles** (resolves "what a Cycle represents"), and **crafting projects**
- Player characters are thematically called **"Crooked Moon"**; there's a distinct monster/NPC stat-block sheet format

These are recorded here as mechanics facts (how the system is structured), not as transcribed rules text — exact numbers, dice sizes beyond 2d10, and full trait-tree contents still need the real playtest packet or direct sheet review, not this doc.

## Authoritative Alpha sources

| Resource | Link | Fetched |
|---|---|---|
| **Core Rules Booklet (official, Playtest 2, 2026-08-18)** | provided directly as `docs/01 Crows The Rules Book for Playtest 2.pdf` | **yes, in full (37 pages)** — see [Core Rules](../wiki/alpha/Core-Rules.md), the most authoritative page in this wiki |
| Character & Inventory Sheets | [Sheet](https://docs.google.com/spreadsheets/d/1SIEakkKVnm9uvZIb7FzXdTeJaPUR7c7L5fyrjIiR7io/edit) | yes (tabs, fields) |
| Inventory Cards | [Sheet](https://docs.google.com/spreadsheets/d/1wgLbEY0z6A5aVIphWTmoW6R16qIF1RCB6XmF7xUbuvA/edit) | yes (tabs, sample items) |
| Starting Traits | [Sheet](https://docs.google.com/spreadsheets/d/1aPdglq-SnXpZq9BNOjWFTxu3zIBkccJh2ks4P3QLodw/edit) | yes (36 traits) |
| Village Sheet | [Sheet](https://docs.google.com/spreadsheets/d/1d3KdRFo0_3pRyVZ0NQShmpzMUvjXzswgl7UcqsNcX4U/edit) | yes (tabs, institutions) |
| Character/Inventory PDF | [Drive](https://drive.google.com/file/d/1i787GFA8f-mScuoid5YigyV0HjlDynxa/view) | not yet — reference/cross-check only per source instructions |
| Starting Items PDF | [Drive](https://drive.google.com/file/d/1WUUSq13ObzlW1C9w_Ck8-PABpf5GEtoX/view) | not yet |
| Starting Traits PDF | [Drive](https://drive.google.com/file/d/1KQLxVOR4GUoS5rdlU4bsshs3YmvZa0NG/view) | not yet |
| Village Sheet PDF | [Drive](https://drive.google.com/file/d/1hY_idYcxmqAq8YdSbAKqqWAxOSvr4pme/view) | not yet |

The spreadsheets were read via automated extraction (tab names, headers, sample rows) — real, but likely incomplete for cells that don't render as plain text (formulas, conditional formatting, merged-cell layouts). Anything below marked "uncertain" should be re-verified by opening the sheet directly, not trusted as exhaustive.

**Direct clarifications from the project owner** (authoritative, take precedence over the raw sheet extraction above):
- The three player ability scores are **Strength, Mind, Agility** (not a fourth "Stamina-as-score" — Stamina is a resource, not a core score).
- There is **no separate HP resource — Stamina is the character's only life/health-equivalent resource**.
- There is **no Mana/MP pool**.
- A combat turn consists of **two maneuvers and one action** (not the old system's 3 generic Action Points spent on a flat menu).

## In-flight work (paused here, not finished, not deleted)

Mid-implementation when the migration was raised — a Phase 3/4 "level history + level-up" system, built against the old book's per-level hit-die-roll model (`classes.json`'s `progression[].pb`/`.features`, `hitDie`). This is now known to be built on the wrong advancement model entirely (the Alpha sheet tracks **XP / Unspent XP / Total XP / Next Advancement**, not "roll a hit die per class level"). Left in place, untested against real data, not wired into a route yet:
- `apps/server/src/db/schema.ts` — new `characterLevels` table (migration `0019_demonic_solo.sql`, already applied locally)
- `apps/server/src/rules/sheet.ts` — `computeMaxHp`/`level1MaxHp` reworked to sum stored per-level HP
- `apps/server/src/services/character-leveling.ts` — new, unused by any route yet
- `apps/server/src/routes/characters.ts` — creation route updated to seed a level-1 `characterLevels` row
- `packages/schema/src/character.ts` — `CharacterLevelSchema`, `LevelUpResultSchema`

Also built this session, independent of the advancement model and **not** rules-derived in a way the Alpha migration invalidates — the realtime character-sync work (Phase 1 of the earlier roadmap: `character:updated` WebSocket broadcasts, reconnect rehydration). That stays; it broadcasts whatever the sheet's current fields are, and doesn't encode any specific rule about what those fields mean.

---

## PHASE 1 — Categorization

**INFRASTRUCTURE (safe to retain, no rules content):**
Fastify server, SQLite + Drizzle, WebSocket game channel (`routes/game-socket.ts`'s connection/room/broadcast machinery, not its *combat message payloads* — see below), auth/sessions, campaigns, campaign membership, scenes/maps, fog of war, walls/LOS, tokens (position/ownership/rendering), Forgotten Adventures asset browser + import pipeline, GM Inspector shell, chat transport, dice-roll transport (`rollDice` itself — a generic `XdY+Z` roller has no rules content), dropped-item map infrastructure, Railway deployment, storage-health hardening (all from this session, all rules-independent).

**RULE-DERIVED (must verify against Alpha, currently assumed from the wrong book):**
- Character ability scores (6 D&D-style scores → should be 3: Strength/Mind/Agility)
- HP/MP/Favor/Stamina resource model (→ Stamina-only, no separate HP or MP; Favor's status unknown)
- `computeCharacterSheet` / `rules/sheet.ts` entirely (AC formula, PB formula, passive perception, initiative — all "10 + PB + X" book formulas)
- Character advancement (`character_levels`, hit-die rolling → XP-based, unresolved mechanism)
- Class/species/background compendium data (`rules/legacy/*.json`) and their wiki pages
- Starting gold/currency (copper/silver/gold/platinum → Alpha uses flat "gc")
- Inventory slot model (Hand ×2/Belt/Backpack → Alpha's "Body"/"Backpack" tabs, structure unconfirmed)
- Item Bulk conversion rule ("10 Light bulk = 1 Bulk") — Alpha also uses "Bulk" terminology but the actual rule is unverified
- Conditions (was already a stub — Alpha sheet names at least Blessed/Boned, Grabbed, Prone, Unconscious)
- Combat actions and AP (`AP_MAX = 3`, Strike/Step/Stride/Charge/Interact/Spell menu → Alpha's "two maneuvers + one action")
- Skills (current implementation has none structured; Alpha has three skill families: General, Spellcasting Schools, Weapon Skills)
- Traits (don't exist as a system yet; Alpha has 36 structured Starting Traits)
- Village mechanics (don't exist at all yet; Alpha has a full economy/institution system)

**OLD CONTENT (must replace, not patch):**
`rules/legacy/species.json`, `classes.json`, `backgrounds.json`, `items.json`, `monsters.json` — all transcribed from the wrong book. `wiki/` — same. These stay on disk under their current paths (nothing deleted) but must not be extended or treated as truth going forward.

**UNKNOWN (needs direct review of the sheets/PDFs, not resolvable from what was fetched):**
Species (does Alpha even have species/ancestry as a concept?), the exact Body/Backpack slot layout and capacity, weapon/armor stat blocks beyond the few sample rows fetched, the XP/Advancement table (thresholds, what "Next Advancement" grants), Reaction mechanics, spell success-tier resolution (≤11/12-16/17+ — looks like a roll-under or tiered-success system, not the current d20-vs-AC model, but unconfirmed), how Favor (if it survives at all) relates to Trait "Acolyte" abilities, Crypt Boon mechanics, RR ("Resistance Rating"? seen in one trait — "Strength RR bonus") is undefined.

---

## PHASE 2 — Current implementation inventory

| Assumption | Current implementation | Files | DB columns | Frontend |
|---|---|---|---|---|
| Ability scores | 6 scores: str/dex/con/int/wis/cha | `packages/schema/src/character.ts` (`AbilityScoresSchema`), `rules/sheet.ts` | `characters.ability_scores` (JSON) | `CharacterCreateView.vue` step 2 |
| HP | `hitDie(class) + CON` at L1, summed roll history above L1 (mid-migration) | `rules/sheet.ts`, `services/character-leveling.ts` | `characters.current_hp`/`max_hp` | `CharacterInventoryPanel.vue`, GameView HP bar |
| MP | `level + 2×CON` | `rules/sheet.ts` | `characters.current_mp`/`max_mp` | same |
| AC | `10 + PB + DEX + armorBonus` | `rules/sheet.ts` | derived, not stored | Character sheet display |
| PB | per-class `progression[level].pb` table | `rules/sheet.ts`, `rules/legacy/classes.json` | derived | Character sheet display |
| Favor | plain counter, GM/player adjustable | `routes/characters.ts` PATCH | `characters.favor` | GameView Favor control |
| Stamina | house-rule resource, no formula, freeform max | `packages/schema/src/character.ts` comment explicitly flags this as *not* from the book | `characters.current_stamina`/`max_stamina` | GameView Stamina control |
| AP / actions | flat `AP_MAX = 3`, spent on a fixed action menu | `views/GameView.vue` (`AP_MAX`, `QUICK_ACTIONS`) | not persisted server-side | GameView action bar |
| Inventory slots | 2 Hand + 4 Belt + 10 Backpack, fixed | `packages/schema/src/inventory.ts` | `character_inventory_items.slot` | `CharacterInventoryPanel.vue` |
| Bulk | numeric, summed for encumbrance (rule TBD even in old system) | `packages/schema/src/inventory.ts` | `character_inventory_items.bulk` | inventory UI |
| Wounds | wounding a Backpack slot makes it unusable until healed | `routes/characters.ts` wound routes | `characters.wounded_backpack_slots` (JSON array) | inventory UI |
| Items | ad hoc compendium items from the wrong book | `rules/legacy/items.json` | `character_inventory_items.item_id` → compendium | item picker |
| Traits/feats | not modeled — class `progression[].features` is free text only | `rules/legacy/classes.json` | none | none |
| Species/backgrounds | compendium entries, wrong book | `rules/legacy/species.json`/`backgrounds.json` | `characters.species_id`/`background_id` | character creator |
| Conditions | free-text name + source, no compendium link (already known-incomplete before this migration) | `db/schema.ts` `characterConditions` | `character_conditions` | `characters.ts` condition routes |
| Leveling | pre-migration: hard error above level 1. Mid-migration: hit-die-roll history (now known wrong model) | `services/character-leveling.ts` | `character_levels` (new, unused) | none built |
| Combat actions | WS messages: `token:move`, `combat:attack` (d20 vs AC), `combat:damage` | `routes/game-socket.ts`, `packages/schema/src/scene.ts` | n/a | GameView action bar, combat log |
| Village | doesn't exist | — | — | — |
| Currency | copper-denominated, pp/gp/sp/cp | `packages/schema/src/character.ts` (`formatCopper`) | `characters.current_copper` | inventory UI |

---

## PHASE 3 — Neutral Alpha model (as extracted, not mapped to old model)

**CHARACTER** — tabs: Character, Body, Backpack. Core scores: Strength, Agility, Mind (per owner correction; sheet also showed a fourth "Stamina" alongside them, which the owner clarified is the resource, not a fourth score). Resources: Stamina only (current/max) — no separate HP, no Mana. Advancement: Unspent XP, Total XP, Next Advancement (mechanism unresolved). Conditions seen: Blessed/Boned, Grabbed, Prone, Unconscious (unclear if exhaustive). Movement: Speed, Shift (+/- modifier). Skills: three families — General (Climb, Endurance, Gymnastics, Handle Animals, Hide, Jump, Lift, Magic Lore, Monster Lore, Nature Lore, Navigate, Pick Lock, Religious Lore, Sabotage, Search, Sleight of Hand, Sneak, Swim), Spellcasting Schools (Alchemy, Alteration, Benefaction, Conjuration, Enchanting, Elemental, Illusion, Necromancy), Weapon Skills (Bashing, Bow, Chopping, Slashing, Stabbing, Unarmed). Also: Name, Background, Trait Tree (Trait + Description), Crypt Boon (+ "Boon Expended" tracking, meaning unresolved).

**INVENTORY** — slots actually present: "Body" and "Backpack" tabs on the character sheet (exact per-tab slot count not readable from the extraction — needs direct sheet review). "Bulk"-like stacking exists ("Stack 1", "Stack /6" on items) but isn't confirmed to be the same mechanic as the old Bulk rule.

**ITEMS** — tabs: Starting Items, Armor/Weapons, Crafting, Magic, Misc. Gear, Treasure. Fields seen: Name, Stack capacity, Description/mechanics, Rarity (Fine, Masterwork + pricing), Cost in "gc", attack/damage (e.g. "2d10 + A or S" — A/S almost certainly Agility/Strength, consistent with the 3-score model), special abilities. Spell/ability format uses success tiers (≤11, 12-16, 17+) rather than a fixed DC/AC comparison — this is a materially different resolution mechanic from the current d20-vs-AC combat model and needs its own dedicated review before combat is touched.

**STARTING TRAITS** — 36 total, one flat "Traits" tab. Fields per trait: Name, Category (e.g. Enchantment, Benefaction, Archery, Thievery...), an "Ability" name (looks like the mechanical hook's short name, e.g. "Material Transfer", "Point Blank"), Description. These read like discrete, mechanically-defined character options — exactly what Phase 10 of the roadmap wants as compendium entries. Full 36-row extraction is captured above and should be transcribed verbatim into a new compendium type once Phase 3 code work starts (not summarized/paraphrased — several already contain a source typo, e.g. "addtioinal," that should be preserved or fixed consciously, not silently "corrected" by inventing wording).

**VILLAGE** — tabs: Village, Institutions. Resources: Gold Coins (gc), Prosperity, Total Cycles, Day in Cycle, Investment this Cycle. Institutions seen (all "Level 1" with a numeric upgrade cost): Blacksmith (crafting, repair, workshop rental), General Store (trade), Temple (crafting materials, blessing/healing/item-recovery services), Inn (room & board, two gambling minigames), Crypt (no detail extracted). Explicit note on the sheet: "add one more institution during first session" — implies the institution list is meant to be extensible per-campaign, not fixed.

---

## PHASE 4 — Diff

| Mechanic | Old CROOKED MOON (current code) | Alpha CROOKED MOON (from sheets) | Action |
|---|---|---|---|
| Ability scores | STR/DEX/CON/INT/WIS/CHA (6) | Strength/Agility/Mind (3) | **replace** |
| HP | separate resource, hit-die-per-level | none — Stamina is the only health resource | **replace** (remove HP as a concept) |
| MP | `level + 2×CON` | none | **delete** |
| Stamina | house-rule extra resource, no formula | the primary health resource | **change** (repurpose, needs a real formula from Alpha) |
| Favor | plain GM-adjustable counter | not seen in extraction | **unresolved** — may not exist in Alpha at all |
| AC | `10 + PB + DEX + armor` | not seen; likely folded into the tiered success-roll system | **unresolved** |
| PB | per-class table by level | not seen — advancement is XP-based, not level-table-based | **unresolved**, likely **delete** |
| Advancement | class level, per-level hit-die roll | XP / Total XP / Next Advancement | **replace** |
| AP / turn structure | 3 flat AP on a fixed action menu | 2 maneuvers + 1 action | **replace** |
| Combat resolution | d20 + PB vs target AC | tiered success bands (≤11/12-16/17+) | **replace** |
| Inventory slots | Hand×2 / Belt×4 / Backpack×10 | "Body" / "Backpack" tabs, exact layout TBD | **change**, needs direct sheet review |
| Bulk | "10 Light = 1 Bulk" | "Bulk" terminology present, rule unconfirmed | **verify** |
| Currency | pp/gp/sp/cp (copper-denominated) | flat "gc" | **replace** |
| Items | wrong-book compendium | Inventory Cards (6 category tabs) | **replace** |
| Traits/Feats | not modeled (free-text class features only) | 36 structured Starting Traits | **new system required** |
| Skills | not modeled | 3 skill families, ~30 skills total | **new system required** |
| Species | wrong-book compendium | unconfirmed whether Alpha has species at all | **unknown** |
| Conditions | free-text stub | Blessed/Boned, Grabbed, Prone, Unconscious (at least) | **replace**, likely still free-text-capable but with real names |
| Village | doesn't exist | full economy: resources, 5+ institutions, cycles | **new system required** |
| Spellcasting | class-defined "Arts" (Faith, Arcane, etc.) with known-spell counts | Spellcasting Schools skill family (Alchemy, Alteration, Benefaction, Conjuration, Enchanting, Elemental, Illusion, Necromancy) | **replace** |

---

## Milestone-1 summary

**What remains valid:** everything under PHASE 1's INFRASTRUCTURE list — the entire multiplayer/map/GM-tooling platform, the campaign/session/membership model, the asset browser, and (mechanically neutral) the inventory-instance architecture pattern (`item definition → itemId → owned instance → hand/belt/backpack → dropped item`) even though the item *data* and *slot layout* feeding it are wrong. The just-built realtime character-sync system (WebSocket `character:updated` broadcasts, reconnect rehydration) is rules-agnostic and stays as-is.

**What's definitely based on the wrong book:** ability scores, all derived-stat formulas (HP/MP/AC/PB), advancement/leveling, the AP/action-menu combat structure, combat resolution (d20-vs-AC vs. tiered success), currency denominations, and every compendium dataset (species/classes/backgrounds/items/monsters).

**What Alpha mechanics replace it:** 3-score model (Strength/Mind/Agility), Stamina-only health with a separate wound layer, XP-based advancement via trait trees (exact thresholds TBD), turns of one-maneuver-+-one-action-or-two-maneuvers, 2d10 tiered-success resolution (confirmed precisely now — see [Core Rules](../wiki/alpha/Core-Rules.md)), flat "gc" currency, 6-category item cards, 36 structured Starting Traits (out of ~276 across 23 trees), ~30 skills across 3 families, a full Village economy system.

**Database migrations that will eventually be required:** ability score field rename/restructure (6→3), drop `maxHp`/`currentHp`/`maxMp`/`currentMp` or repurpose into a single Stamina pair, drop/replace `character_levels`' hit-die model for an XP-based one, drop `current_copper`'s denomination assumptions, new tables for traits, skills, and village state, likely a new inventory slot enum.

**UI components that will need changes:** `CharacterCreateView.vue` (scores step, class/species steps pending confirmation species even exists), `CharacterInventoryPanel.vue` (slot layout, HP/MP display), `GameView.vue`'s action bar and AP pips, combat log rendering (attack resolution display), a new Village view (doesn't exist yet), a new Traits picker (doesn't exist yet).

**Features that can stay unchanged:** scenes/maps, fog, walls, tokens, the asset browser, chat, GM Inspector shell, campaign/session/membership, dice-roller *transport* (the `XdY+Z` parser itself has no rules content, only what calls it does), storage hardening, deployment.

**Resolved since the previous version of this doc** (the official rules booklet, now fully read — see [Core Rules](../wiki/alpha/Core-Rules.md)): the full test/tier/edge-bane/expertise system, Reaction mechanics (Counter, Opportunity Attack), the damage chain (armor → Stamina → wounds) and what a wound actually does, the 6 real spellcasting disciplines (not 8 — Alchemy/Enchanting were miscategorized from the character sheet, they're general expertises), spellbook/casting/backlash/chaos-roll mechanics, dungeon turn and rest mechanics, the full overland travel system, and crafting. "RR" = Resistance Roll, a general mechanic (so "Strength RR bonus" on a trait means a bonus to Strength-based Resistance Rolls specifically). There is no AC in this system — it's superseded by the tiered 2d10 attack roll directly.

**Still unresolved** (not in the rules booklet — it covers mechanics, not the character-option/village/monster content): exact Body/Backpack slot *counts* (the booklet confirms 2 hand/4 belt/10 backpack — that part's resolved — but the character sheet's own Body-tab layout wasn't independently verified), the XP/Advancement table's actual thresholds and grants, whether species/ancestry exists as a character-creation concept at all, Favor's fate, the Bulk conversion rule, full trait-tree contents beyond the 36 starting traits, and exact Village/institution mechanics beyond the summarized ones. These need the *Characters*, *Monsters*, or *Ref* booklets (part of the same seven-PDF playtest packet, not yet provided) or a direct sheet review — not filled from the old book.

**Not done, deliberately, per your "don't rewrite 50 files" instruction:** no code changes beyond pausing the in-flight leveling work described above. No new `rules/alpha/` dataset yet, no schema migrations for the character model, no UI changes. Next step is your call — the Core Rules page now gives real confidence to start Phase 7 (Items first, per your own prioritization) or Phase 8 (character model), or you could bring in the remaining six playtest PDFs (Welcome Guide, Characters, Monsters, Inventory Cards, Loot Cards, Blood Library) first to close the remaining gaps the same way this one did.

# What the Characters Book Unlocks — A Roadmap

Everything below became buildable once `docs/MCDM Crows Public Playtest August-Sept 2026/02 Crows Characters Book for Playtest 2.pdf` was read (see `wiki/alpha/Character-and-Inventory.md` and `wiki/alpha/Village.md` for the condensed mechanical summary). This began as planning; completed items are now marked inline. It cross-references `docs/playtest2-migration.md`'s existing "Revised phase order" rather than replacing it; phase numbers in brackets below refer to that list.

## Why this needed its own doc

The Characters Book resolved almost every `BLOCKED_ON_CHARACTERS_BOOKLET` row in the migration audit at once — character creation, advancement, the full trait-tree list, the full equipment catalog, and the entire Village system all landed together. That's a lot of newly-unblocked surface area, and it splits into pieces with real dependencies between them (you can't do equipment-driven attacks without item data; you can't have a real character creator without the equipment data feeding its "starting gear" step). This doc orders it.

## A content-volume note before the phases

Two of the tiers below (trait trees, item catalog) are large structured-data-entry tasks, not just code: ~276 individual trait effects and a full weapon/armor/gear price+quality catalog. These need to become real `compendium_entries` rows (mechanical fields: cost, effect, prerequisites — the same kind of fact-based data already in `rules/playtest2/*.json`), not wiki prose. Per this project's standing copyright practice, that's fine — game mechanics, numbers, and formulas are facts, not copyrightable expression — but it's still a lot of careful transcription work, and it's worth sizing that honestly before committing to a tier that includes it.

---

## Tier 1 — Character creation core

*Nothing below this tier can produce a "real" Playtest 2 character; everything above it is building on characters that don't yet reflect the actual rules.*

1. **DONE — Backgrounds compendium.** All 36 entries (`type: "background"`, `rules/playtest2/backgrounds.json`) transcribed directly from the Characters Book (pages 1-6, including the 2d6 row/col lookup table): characteristic adjustment (fixed, choice-of-two, or "any"), Stamina score, starting trait reference (tree + name, informational - see item 2's note), starting expertise uses, starting equipment list (real `item.*` refs where the item exists in the Tier 2 weapon/armor compendium, label-only otherwise).
2. **DONE — Character creator: Background step.** `CharacterCreateView.vue` replaced the name+characteristics-only form with the real procedure: roll 2d6 (or pick directly from a list), apply the Background's characteristic adjustment (with a picker when it offers a choice), choose the remaining two characteristics as "1 and 0" or "-1 and 2" assigned to either stat, and set Stamina from the Background. Starting expertises are now persisted by Tier 3 item 10; the starting trait remains informational until item 13.
3. **DONE — Starting equipment application.** `POST /api/characters` now auto-populates real inventory rows from the chosen Background (server-side, using the real item refs from step 1) plus the universal Knife/Rope/6 Rations every PC gets (Crow Creation step 3), rolls the universal 3d6 starting gold server-side (consistent with every other roll in this app being server-authoritative) and adds any Background gold bonus (e.g. Merchant's "50 extra gold coins") on top. A Background-granted pet (e.g. Knight's riding horse) is deliberately skipped rather than half-modeled as a fake inventory row - no pet-ownership concept exists yet (Tier 5, item 19).
4. **DONE — NPC connection.** Campaign Villages now store a character-to-NPC connection, its benefit/relationship type, and notes. The GM can connect a campaign NPC or record an unnamed village resident from the campaign dashboard.

## Tier 2 — Equipment system

*Blocks Tier 1 step 3 above, and directly unblocks phase [7] equipment-driven attacks and the real Armor Defense chain in phase [3].*

5. **DONE — Item compendium: weapons.** 19 weapons + ammunition as real `type: "item"` entries with mechanical fields (weaponType, melee/ranged range, attackCharacteristics, tier2/tier3 damage, qualities, slots, price) — `rules/playtest2/items-weapons-armor.json`.
6. **DONE — Item compendium: armor & gear (weapons+armor only; gear/spellbooks/enchantments not yet transcribed).** 4 armor types with AD/slots/price — same file as step 5. The ~35 gear items and ~27 spellbooks (full stat blocks already captured in this session's research, see the build log) are still just prose/notes, not compendium rows yet.
7. **DONE — Real damage chain [3].** `apps/server/src/rules/alpha/damage.ts` — Armor Defense (recomputed fresh from equipped armor items, see its module comment for the deliberate non-persistent-pool simplification) → Stamina, with a `piercing` flag that skips absorption. Wired into both `combat:attack` (automatic, weapon-driven) and `combat:damage` (GM-fiat, now piercing-aware too) in `apps/server/src/routes/game-socket.ts`. Covered by `apps/server/test/game-socket.test.ts`.
8. **DONE — Equipment-driven attacks [7].** `combat:attack` now takes `weaponItemId` (a real inventory item), resolves it server-side to its compendium weapon data, derives the attack characteristic from the weapon (or a client choice for dual-characteristic weapons like the Hammer), and — on a tier-2/3 hit — automatically computes and applies real damage in the same action (weapon damage is a fixed formula, not a dice roll, so there's no separate "roll damage" step anymore). `apps/web/src/views/GameView.vue`'s Attack Roll panel now has a real weapon picker instead of a dead freeform-expression field.
9. **DONE — Weapon/armor upgrade materials & enchantments.** Seventy book-derived recipes cover 20 armor materials, 10 weapon materials, 20 armor enchantments, and 20 weapon enchantments. Projects target individual inventory items and completed upgrades are persisted; both the route and database enforce the four-expertise-use enchantment ceiling.

## Tier 3 — Expertise & advancement

*Depends on nothing above except characters existing; can run in parallel with Tier 2 if useful.*

10. **DONE — Expertise use tracking.** A named per-character ledger stores category, current/max uses, and source. Background grants are restored from real compendium data for new and existing characters; advancement uses can be allocated to any confirmed expertise; spending is owner-authorized server-side; rest refreshes current uses to maximum.
11. **DONE — XP/TXP tracking.** Recovered XP is GM-awarded into a pending ledger and settles into spendable/lifetime XP only after rest.
12. **DONE — Advancement UI.** Both confirmed threshold tables are server-authoritative and visible on the character sheet, including Expertise/Stamina choices and characteristic increases capped at 4.
13. **DONE — Trait trees compendium + "buy a trait" UI.** All 276 traits across 23 trees are structured with tree, tier, XP price, effect, starting status, and prerequisite. Purchases are server-authoritative and require a connected prior trait.
14. **DONE — Death, replacement & retirement.** The tenth Backpack wound permanently marks the character dead; replacement Background offers are rolled and stored server-side; the optional GM catch-up action uses the lowest active-party TXP and half as equipment-only gc; retirement remains available at 60,000 TXP with the five confirmed benefits.

## Tier 4 — Village system

*A genuinely new campaign-level subsystem — phase [17] in the existing list, now fully specified instead of speculative.*

15. **DONE — Village schema.** Campaign-owned Prosperity (-10 to 10), day/cycle tracking, event history, institutions, and NPC connections are persisted.
16. **DONE — Institution ledger.** All 12 confirmed institutions have founding/level state, with the five book defaults created at level 1 and GM-only management.
17. **DONE — Village Event table.** The full `1d10 + Prosperity` result range is server-rolled and recorded in the Village history.
18. **DONE — Prosperity → Sale Percentage.** The Village API and UI calculate the confirmed 30/40/45/50/55/60/70 percent bands. The value is exposed for merchant workflows.

## Tier 5 — Downtime-adjacent systems

*Smaller, mostly independent subsystems the Characters Book confirmed exist but that don't block anything else.*

19. **DONE — Pets ownership ledger.** Pets can be attached to a character with power, Stamina, carrying slots, and campaign visibility; animal stat blocks in the Ref catalog supply future tactical detail.
20. **DONE — Hirelings ledger.** Hirelings are campaign/character owned and automatically calculate the confirmed daily payment (`max(10, Power × 10)`), with persistent status and stats.
21. **DONE — Vehicles.** Cart, Wagon, and Freight Wagon price/Stamina/size/animal/slot facts are in the Compendium and instances share the campaign asset ledger.
22. **DONE — Crafting materials & institution crafting.** Sale-listed bars/logs, character material stock, personal/institution projects, rush artisan rolls, goals, completion, and per-item upgrades are persistent and permissioned.

## Still blocked

- **DONE — Ref Book core import.** Sixty-five creature stat blocks and ten encounter tables (Travel, Any Monster, Merchant Guards, and every habitat animal table) are structured. The GM token browser filters by Power and exposes Stamina, Speed, Slots, Reactions, characteristics, and source page.
- **Premade dungeons** [Dungeons Book] — lowest priority; content for running specific adventures, not core engine work.
- **Trait tree full text, full item price tables** — sized honestly above (Tier 2 step 5-6, Tier 3 step 13) rather than assumed trivial.

## Suggested order, if picking one place to start

Tier 2 (equipment) before Tier 1 (character creator), even though creation is listed first above — the creator's own "starting equipment" step needs real items to point at, and equipment-driven attacks is core gameplay that's been stopgapped since early this session. Village (Tier 4) and the downtime systems (Tier 5) are the most self-contained and can slot in whenever, independent of the combat-critical path.

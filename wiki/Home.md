# Crooked Moon — Wiki (Alpha / Playtest 2)

This wiki indexes the **current, authoritative** Crooked Moon (official title: **Crows: Fortune or Death**, MCDM Productions) rules, sourced from the official public playtest 2 packet (`docs/MCDM Crows Public Playtest August-Sept 2026/`) - four official rulebooks (Core, Characters, Ref, Dungeons), inventory cards, and a full playtest-1→2 changelog. Earlier versions of these pages were built from a fan-run spreadsheet before the official books were available; every page now cites the official PDF that superseded it. See `docs/playtest2-migration.md` for the full migration record.

This is a **structured reference and link index**, not a copy of the source PDFs. Field names, categories, and condensed mechanical summaries are captured here for building the app's data model; full rules text, exact item/trait wording, and flavor writing live only in the source PDFs — follow the links for anything beyond what's summarized here. This project treats Crooked Moon as MCDM Productions' commercial copyrighted content: these pages paraphrase and cite facts (numbers, formulas, names), they never bulk-transcribe book prose.

## Pages

- [Core Rules](alpha/Core-Rules.md) — dice/tests, combat, damage/conditions, dungeon turns, travel, spellcasting, crafting (from the Rules booklet)
- [Character and Inventory](alpha/Character-and-Inventory.md) — characteristics, expertises, Crow Creation procedure, backgrounds, advancement, trait trees, equipment categories (from the Characters booklet)
- [Weapons](alpha/Weapons.md) — full stat table for all 19 base weapons plus the always-available baseline Unarmed Strike
- [Armor and Ammunition](alpha/Armor-and-Ammunition.md) — the 4 armor types and 2 ammunition types
- [Backgrounds](alpha/Backgrounds.md) — full per-background table: characteristic bonus, Stamina, starting trait, expertises, equipment
- [Trait Trees](alpha/Trait-Trees.md) — all 276 individual traits across the 23 trees, paraphrased gists (not verbatim book text)
- [Spellbooks](alpha/Spellbooks.md) — all 25 confirmed spells with full tier-effect bands
- [Gear, Consumables, and Loot](alpha/Gear-Consumables-and-Loot.md) — 63 non-weapon/armor items
- [Monsters](alpha/Monsters.md) — partial bestiary (11 creatures) — first, incomplete fill of the Ref Book gap
- [Known Issues and Errata](alpha/Known-Issues-and-Errata.md) — confirmed rulebook self-contradictions, ambiguities, and source typos
- [Inventory Cards](alpha/Inventory-Cards.md) — superseded by [Weapons](alpha/Weapons.md), [Armor and Ammunition](alpha/Armor-and-Ammunition.md), and [Gear, Consumables, and Loot](alpha/Gear-Consumables-and-Loot.md) above; kept for provenance
- [Starting Traits](alpha/Starting-Traits.md) — narrower predecessor to [Trait Trees](alpha/Trait-Trees.md), covering just the 36 Background-granted starting traits
- [Village](alpha/Village.md) — settlement economy, all 12 confirmed institutions, Prosperity, retirement (from the Characters booklet)

## Source documents

The full official playtest 2 packet lives at `docs/MCDM Crows Public Playtest August-Sept 2026/` (from https://mcdm.gg/crowsplaytest):

| Document | Status |
|---|---|
| `00 Read Me First...pdf` | Read — playtest scope/feedback-window note only, no rules content |
| `01 Crows The Rules Book for Playtest 2.pdf` | Read in full — see [Core Rules](alpha/Core-Rules.md) |
| `02 Crows Characters Book for Playtest 2.pdf` | Read in full — see [Character and Inventory](alpha/Character-and-Inventory.md) and [Village](alpha/Village.md) |
| `03 Crows The Ref Book for Playtest 2.pdf` | Not yet read/summarized (GM rules, monster stat blocks) |
| `04 Crows Dungeons Book for Playtest 2.pdf` | Not yet read/summarized (premade dungeons) |
| `Crows Playtest Changelog.xlsx` | Skimmed only (998-row full playtest-1→2 diff) — not reconciled line-by-line against these pages |
| `Inventory Cards/*.pdf` (5 files) | Not yet read — likely the same equipment data as the Characters booklet, laid out as physical cards |
| `Maps/`, `Monster Illustrations/` | Commissioned art/cartography, not rules text — kept locally for reference, not summarized into wiki pages |

Earlier community-sourced material (superseded, kept for provenance in each page's source note): four Google Sheets and their cross-check PDFs, and the earlier standalone `docs/01 Crows The Rules Book for Playtest 2.pdf` (now duplicated inside the official bundle above, with a different file hash - the two may differ slightly; the bundled copy is the newer one and the one these pages are built from going forward).

## Status

The Characters booklet resolves nearly everything the previous version of this wiki had marked "Unresolved" (exact advancement thresholds, backgrounds, trait tree count, inventory slot mechanics, Village institution detail).

**2026-08-25 update — a second source added.** In addition to the official PDFs above, most of the item/background/trait/monster pages now also draw on a **community-run, MIT-licensed Foundry VTT system** for this game, [`DimitroffVodka/crows_playtest`](https://github.com/DimitroffVodka/crows_playtest) (its own code is MIT; its bundled game *content* is still MCDM's copyrighted material, same as our own pages). Two important caveats about that source:
- Its `playtest-2` branch (actively developed, last touched 2026-08-23) has a `docs/RULES-BREAKDOWN.md` file that the developer built by OCR-transcribing the **actual Playtest 2 rulebook** directly, with line-number citations — this is high-confidence and is what [Core Rules](alpha/Core-Rules.md) was expanded from this pass (probability tables, full combat maneuver/attack/reaction rules, hazards, precise crafting/travel numbers).
- Its **item/background/trait/monster compendium data**, however, is still dated **2026-05-26 — Playtest 1** — and hasn't been touched since, despite living on the `playtest-2` branch. [Weapons](alpha/Weapons.md), [Backgrounds](alpha/Backgrounds.md), [Trait Trees](alpha/Trait-Trees.md), [Spellbooks](alpha/Spellbooks.md), [Gear/Consumables/Loot](alpha/Gear-Consumables-and-Loot.md), and [Monsters](alpha/Monsters.md) are all built from this and flagged accordingly on each page — treat them as good starting data, not yet PT2-reconfirmed. The one specific known gap: the Pugilist's "Pack a Punch" trait is reported (via a Patreon devlog post, not independently confirmed) to have been buffed for PT2; the exact new wording isn't known.

What's still fully open: the Ref Book (GM-side rules, most of the bestiary) and Dungeons Book (premade dungeons) — [Monsters](alpha/Monsters.md)'s 11-creature sample is a first, partial dent in the Ref Book gap, nothing more. See [Known Issues and Errata](alpha/Known-Issues-and-Errata.md) for confirmed rulebook ambiguities and self-contradictions found along the way.

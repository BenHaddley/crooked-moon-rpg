# Building Crooked Moon

> A living build log. This post is being written alongside the project, while the decisions, mistakes, and small breakthroughs are still fresh.

## The idea

Crooked Moon began with an existing tabletop role-playing game book and a practical goal: build a D&D Beyond-style companion for the campaign my friends are playing.

This is not intended to be a generic virtual tabletop or merely a digital copy of the book. The aim is to give our group one convenient place to create characters, manage character sheets, look up rules, and follow the campaign without repeatedly searching through PDFs.

The source material is substantial. It includes the core rules, character advancement, 40 species, 13 classes, feats, combat, equipment, religion, spells, and a bestiary. That makes this less like transcribing a pamphlet and more like turning a dense, interconnected rules system into structured data and, eventually, a useful piece of software.

This article follows that process as it happens—from extracting the source documents to building a campaign companion that people can comfortably use at the table.

## The end goal

The long-term vision is a small, focused version of D&D Beyond built around Crooked Moon and the needs of one real campaign.

For players, that could eventually mean:

- guided character creation using the rules from the book;
- a digital character sheet that calculates derived values;
- searchable rules, spells, equipment, feats, classes, and species;
- level-up support and a record of character changes;
- tools for tracking hit points, mana, favor, equipment, and other resources during play.

For the game master, it could mean:

- a campaign page containing the party and shared information;
- quick access to player characters and relevant rules;
- encounter and creature references;
- private campaign notes or custom content.

That is the destination, not the first release. The first useful version should solve the most common player task well, then grow from actual use during the campaign.

## Chapter 1: Starting with the source material

**Status:** complete  
**Project state:** source extracted and mapped into a navigable wiki skeleton

The project currently starts with two PDFs:

- the complete rulebook for the original homebrew ruleset;
- a separate character sheet.

I have extracted their text into plain-text files and created a tab-separated page index. This gives me material that code can search and transform, while the PDFs remain the visual source of truth.

That distinction matters. PDF extraction preserves words better than it preserves meaning. Headings, tables, columns, page breaks, and reading order can all become ambiguous. The rulebook's index, for example, is visually arranged in columns; extracted as plain text, entries from different sections can appear beside one another. Tables have similar problems: cells may be separated by unpredictable whitespace, and wrapped descriptions may no longer clearly belong to the row above them.

So the first real engineering lesson is already visible:

> Extracted text is an input, not a trustworthy data model.

The next job is to identify the document's structure—sections, rules, tables, cross-references, and game entities—before choosing the software architecture that will sit on top of it.

## Chapter 2: Turning a PDF into a navigable rulebook

The first transformation was not directly into an application database. It was into a Markdown wiki.

That intermediate step gives the project something useful before the character builder exists: a rulebook that can be browsed as individual pages, linked together, searched with ordinary development tools, reviewed against the PDF, and gradually cleaned up without editing one enormous extracted text file.

The wiki now contains 100 Markdown files covering the book's ten main sections. The table of contents became section indexes, while individual topics—such as each species, class, equipment category, and rules chapter—received their own page. Previous and next links make the material readable in book order, and 91 content pages carry a citation back to their source page in the original rulebook.

This is a structural milestone, not a claim that the transcription is finished. Ninety pages are deliberately labelled as stubs. Making that status visible is important: a plausible-looking empty page is much less dangerous than a partially extracted rule that silently appears complete.

The Backgrounds page became the first substantial content pass. A long section that was difficult to scan in the extracted PDF text is now a Markdown table of background names and effects. It is already easier to search and compare, and it exposes the next modelling challenge: prose such as “receive proficiency,” “once per day,” or “maximum Favor is increased by 1” must eventually become structured grants, choices, limits, and formulas if the character builder is going to calculate them.

This led to a useful three-layer view of the rules:

1. **The PDFs** are the visual source of truth.
2. **The wiki** is the readable, reviewable transcription.
3. **The rules data** will be the machine-readable form used by the application.

The wiki is therefore not throwaway documentation. Each completed page is preparation for a corresponding compendium record, with its original page reference preserved through the entire path.

## Chapter 3: Discovering there is more than one Crooked Moon

While gathering reference material, I added an automatically generated transcript of a video titled “Welcome to Crooked Moon.” At first glance, it looked like useful supplementary material: a designer explaining the game's world, mechanics, and intended style of play in their own words.

It is actually about a different tabletop RPG with the same name.

The game in the video is an upcoming dungeon-crawling game from another publisher, set in a different world. Its characters roll 2d10 against result tiers, earn experience by returning treasure to town, gain many abilities from equipment, and do not have classes. It also centres real-time dungeon turns, usage dice, lethal expeditions, and rebuilding a persistent village.

The original rulebook used by this project at the time was a d20 game with 40 species, 13 classes, class levels, proficiency bonuses, mana, feats, and paths. These are not different editions or interpretations of the same rules. They are separate games that happen to share a title.

That name collision matters technically. A confident search result, video transcript, or future AI-assisted extraction could introduce rules that sound plausible but do not belong in this application. “Crooked Moon has no classes,” for example, is correct for that other game and completely wrong for the rulebook this project implements.

The project therefore needs a strict source boundary:

- **Authoritative rules source:** the original rulebook and its accompanying character sheet.
- **Derived project sources:** the reviewed wiki pages and generated `rules/legacy/` records.
- **Context only:** videos, transcripts, search results, and material about other games named Crooked Moon.

The video transcript remains useful as a research artefact, but it must not feed the compendium, formulas, character builder, or wiki transcription. Provenance is no longer just a convenient citation feature; it is protection against quietly building two incompatible games into one product.

## Decisions made so far

### Keep the originals

The PDFs stay in the repository as reference material. Extracted files are useful for searching and automation, but every transformed rule should remain traceable to its original page.

### Separate extraction from interpretation

Mechanical extraction and editorial interpretation are different steps. Keeping them separate should make errors easier to spot and corrections easier to reproduce.

### Write the story while building

This post lives with the code. Each meaningful milestone will add four things:

1. the problem I was trying to solve;
2. the choice I made and why;
3. what actually happened;
4. what I would change next time.

That should make the finished article more useful than a polished history reconstructed from memory.

## Open questions

- How much of the source can be parsed automatically without silently corrupting tables or relationships?
- Which rules need executable validation, and which should remain descriptive text?
- Which campaign features will the game master and players actually use at the table?
- Where will this actually be self-hosted, and does that constrain the Docker/DB setup?
- Should provenance records gain a stable source ID in addition to page numbers before more source material is imported?

Resolved by the architecture proposal (see [platform-architecture-and-roadmap.md](platform-architecture-and-roadmap.md)):
- Order of work: character builder → sheet → compendium → campaign tools → VTT (Phases 3–9).
- Schema for species/classes/feats/spells/equipment/monsters: JSON records under `rules/legacy/`, one per wiki page, with page-level provenance carried straight from the wiki's existing `> Source: p.N` citations.
- Source identity: this platform implements the d20-based original rulebook, not the separate 2d10 dungeon-crawling game with a similar name.
- First character pair: Akkedis + Fighter, now transcribed, converted to rules data, and exercised through the character builder.

## Build log

### 2026-12-16 — Moving to D&D 5e (2024) and *The Crooked Moon*

**Problem:** the app had been built around a homebrew ruleset that no longer matched how the table actually plays. The campaign runs *The Crooked Moon* (Legends of Avantris) on the 2024 Fifth Edition rules, so every computed number on the sheet was the wrong number.

**Choice and why:** replaced the ruleset wholesale rather than layering 5e beside it. The SRD 5.2 (CC-BY-4.0) is imported into `rules/srd-5.2/`, and *The Crooked Moon*'s player-facing and bestiary content lives in `rules/crooked-moon/` as exact mechanics with own-words summaries, so no book text is committed. A new engine in `apps/server/src/rules/dnd/` owns creation, sheet maths, level up and multiclassing, hit points and death saves, monster attacks and combat. Inventory slots, village, crafting and the old resource pools were removed rather than translated, because 5e has no equivalent for them.

**What happened:** one hand-written migration (`0032_dnd_5e`) drops the old tables and recreates characters and inventory. Scenes, maps and campaign data survive; old characters do not, by design. The compendium went from a few hundred homebrew entries to 2,028 entries. Monster tokens now carry their own HP and AC, and attacks resolve against AC over the existing WebSocket channel.

**Obstacle or surprise:** the public SRD feed had the Fighter's saving throws wrong, so the importer now reads saves from the class core-traits table instead. The book also prints some subclasses at 2014-style levels; the engine follows the 2024 rule of choosing a subclass at level 3.

**Next step:** play a session on it and automate the most-used class features that are still text-only.

### 2026-12-16 — Making exploration flow at the table

**Problem:** the clickable map checks worked, but play around them was awkward. The map showed the combat turn economy (Action/Bonus/Reaction pips and a personal "End Turn") while the party was only exploring a train car. HP and AC were shown three times. The check popover covered the middle of the map, a marker looked the same after it had been searched, outcomes disappeared once the popover closed, and only one player could take part in each check.

**What changed:**
- **Exploration vs. combat.** Outside an encounter, the top bar reads *Exploring* and shows the party's current goal: the first open objective of the most recently updated active quest. It updates live through a new campaign-wide `quests:changed` event. Actions and movement are not used up outside combat. The turn pips come back when the GM starts an encounter.
- **One place for stats.** HP and AC are shown only on the bottom character card. The card now also shows Heroic Inspiration and conditions (with rounds remaining). The inventory panel's stat row covers gear only. Players see "1 square = 5 ft" instead of the GM's grid and snap controls.
- **The check popover sits beside its marker** with a clear scrim, so the room stays in view. Enter rolls and Esc closes. The roll mode is preselected from the roller's conditions (Poisoned or Frightened give Disadvantage on checks, Restrained on Dex saves) and from pending Help, and the reason is shown.
- **Markers show what happened:** `?` not tried, `!` tried without success, `✓` found, `✗` a failed group check. A new `scene_check_attempts` table records every roll. Each character gets one try at a map check until the GM resets it, and a success settles the check.
- **Discoveries.** The Journal tab lists every check roll in the campaign, newest first, so clues carry over between sessions. A player sees the outcome text of their own rolls and of group-check party results. The GM sees everything.
- **More of the party gets involved.** *Help* gives the next roller Advantage (2024 Help action). *Group checks* settle when every visible party character has rolled, succeeding if at least half did, and the GM can settle one early. A hidden check can **reveal itself** when a character comes within 30 ft with line of sight and a passive score (10 + the check's bonus) that meets the DC. A check can require players to be **within a set range** (new checks default to 10 ft). The server enforces this for players. GMs can roll for anyone, from anywhere.

**Obstacle or surprise:** "Load 0/135" with "—" under every weapon was a data problem, not a display bug. Rows created before item weights were imported kept weight 0. Migration `0034_check_flow` backfills them from the compendium. Separately, focusing the Roll button the moment the popover opened didn't work: the browser's own mousedown focus handling ran afterwards and moved focus back to the page. The focus call now waits a tick, and Enter also rolls when focus is elsewhere.

**Verification:** a new WebSocket integration test covers range, one try per character, GM reset, Help, group checks, passive notice and the check log's privacy. The full server suite passes (101 tests), as do the schema, server and web builds. In a browser, against a copy of the local database, I tested both a player session and a GM session: the exploring bar with the quest goal, the range block, rolling with Enter, the ✓ marker, the Discoveries entry, a group check settling, a passive notice arriving in chat, a GM-rolled failure making the player Poisoned (shown on the card and suggesting Disadvantage on their next check), and a GM reset.

**Next step:** after a session at the table, see whether one try per character feels right, or whether the GM wants a per-check "retries allowed" option.

### 2026-08-24 — Replacing inventory glyphs with real loot

**Problem:** the linked item pipeline was finally correct, but most occupied pockets still showed small monochrome Game-icons glyphs. On the leather satchel those marks read as placeholders, and several unrelated demo objects collapsed to the same white crate.

**Choice and why:** kept identity and artwork curation separate. `rules/legacy/items.json` remains the authoritative definition catalog; a reviewed asset manifest records `itemId`, local path, source pack, license, and match confidence, and the item generator copies the approved path into `data.icon`. Exact art wins, then a deliberately reviewed close match, then a colored category sprite, then the generic fallback. Nothing looks up artwork from a mutable display label.

**What happened:** the first visible batch now uses locally vendored CC0 sprites: a colored knife, purple magical tome, coiled hemp rope, and leather purse. A smithing anvil is ready as the tool-category fallback, but the existing “Blacksmithing Tools” demo object remains custom because the current 214-item catalog contains no definition for it. Slot sprites are substantially larger, retain their original colors, and show only name and quantity. Definition-driven damage, group, Bulk, traits, charges, and the “click for details” hint live in hover/details instead.

**Obstacle or surprise:** “make these five demo objects recognizable” conflicts with “item ID is identity” when one of those objects has no item ID at all. Adding a label exception would have undone the architectural milestone immediately. The honest result is four linked improvements plus one documented deferred object, rather than a visually convenient second identity system.

**Next step:** work down the item artwork audit by confidence, approving exact public sprites in useful batches. The report currently audits all 214 definitions and makes every low-confidence category fallback visible instead of silently assigning misleading art.

### 2026-08-24 — One dagger, wherever it travels

**Problem:** the item picker started with the real Compendium but produced an inventory row that remembered only copied text. Once “Dagger” moved between a hand, backpack, map, and another character, its connection to the book definition was gone. Labels had quietly become identity, so punctuation or renaming could turn the same object into a different kind of item.

**Choice and why:** separated definition identity from instance identity. The owned row keeps its own UUID and mutable state, while a nullable `itemId` points back to the single definition in `rules/legacy/items.json`. Custom GM objects deliberately keep `itemId: null`. API responses hydrate the linked definition once on the server, which lets every inventory surface render rich details without downloading and rematching the whole catalog.

**What happened:** catalog selection, hand/belt/backpack moves, dropping, wounds, ground loot, pickup, and transfer to another character now preserve `itemId`, quantity, charges, bulk, and compatibility snapshots. The bag and map use one shared icon resolver: definition icon first, category fallback second, generic crate last. Clicking linked inventory or ground loot exposes its book data and a route back to the Compendium entry.

**Obstacle or surprise:** the first generated catalog IDs encoded the source table category—`item.weapon-melee-dagger`—rather than the lasting concept. Because nothing was linked yet, this was the right moment to fix the generator itself and establish `item.dagger`. The migration only links legacy labels when normalized matching produces exactly one definition; uncertain rows remain valid custom items, and it reports matched, unmatched, and ambiguous counts.

**Next step:** use the linked definitions to drive weapon attacks, armor behavior, hands requirements, and item actions. Missing equipment chapters remain intentionally untouched until those mechanics consume the authoritative item model.

### 2026-08-23 — Giving the GM a cockpit, not another character sheet

**Problem:** the player inventory had grown into a useful character workspace, but leaving that same permanent panel on the GM screen used the most valuable map space for the wrong job. A GM moves constantly between creatures, hidden information, combat order, fog, and scene setup; no single inventory deserves to own that column.

**Choice and why:** turned the right rail into a contextual GM Inspector. Selecting a token now makes that token the subject of the whole workspace: identity, visibility, position, vision, core statistics, conditions, combat, sheet, inventory, duplication, and removal are grouped in one place. With nothing selected, the inspector returns to scene-level jobs such as spawning tokens, starting an encounter, and opening scene settings. Chat and notes remain one click away instead of disappearing in the redesign.

**What happened:** the bottom bar now follows the same context. A selected creature exposes its available tactical actions; empty selection shows compact world controls rather than a row of meaningless character commands. A small encounter tracker stays visible beneath the inspector, and Player View is promoted into the header so checking hidden information is part of the normal GM loop rather than a buried setting.

**Obstacle or surprise:** a mockup can make every panel look useful at once, but a working VTT has to preserve the tools that already carry real state. The implementation therefore reuses the existing token, visibility, combat, conditions, inventory, and preview paths instead of creating decorative replacements. The inspector changes where those commands live without introducing a second source of truth.

**Next step:** make the compendium a drag source for map placement, then build encounter groups and saved presets on top of that same token-creation pipeline. After that, scene objects and hidden/reveal controls can join the inspector without growing another permanent sidebar.

### 2026-08-23 — Turning the action bar into map commands

**Problem:** Stride, Step, Charge, Strike, Interact, and Spell looked like tabletop actions but behaved mostly like ordinary buttons. Several spent local AP immediately, before the player had chosen a destination or target. The map remained scenery rather than becoming the main input surface.

**Choice and why:** introduced one pending-action model shared by the action bar and map. It records the actor, action, AP cost, interaction stage, destination, target, or scene object. Starting an action no longer spends AP. The map displays a persistent instruction banner, valid movement spaces or target rings, then asks for confirmation. Escape and right-click cancel cleanly.

**What happened:** Stride and Step now illuminate their distinct legal ranges, reject occupied/out-of-bounds/wall-blocked destinations, preview distance and a path, and move only on confirmation. Strike highlights in-range creatures and resolves the existing attack command only after target confirmation. Charge combines a validated approach with an attack for its two-action cost. Interact connects nearby dropped items to the existing inventory pickup workflow, spending its action only after the pickup succeeds. Buttons update from remaining AP and explain insufficient-AP states in their tooltips.

**Obstacle or surprise:** the action resolver quickly exposed which attractive mockup features have no rules data yet. The project has no structured character Speed, weapon reach/damage source, spell targeting shape, token disposition, threatened-area/reaction model, or generic scene-object schema. The new resolver therefore uses the configured grid and the rules already represented, while Spell deliberately stops at a clear selection state instead of inventing a spell list.

**Next step:** persist AP on the combat turn server-side and add structured action sources—equipment attacks, prepared spells, and scene objects—so range, rolls, damage, templates, and available interactions come from data rather than VTT defaults.

### 2026-08-23 — Fog as memory, not a black curtain

**Problem:** fog of war persisted explored cells and respected walls, but the renderer treated every unrevealed cell as the same hard black rectangle. The result worked mechanically while looking like a chunky cutout, and it confused remembered terrain with live information: an explored part of the map could still imply that a creature or dropped object remained there.

**Choice and why:** split player fog into three states. Current line of sight is calculated from the player's vision token against the scene's walls and renders at normal brightness. Explored terrain receives a dark blue-grey memory layer. Unknown terrain is almost completely opaque. A restrained blur softens the cell boundaries, and tiny deterministic opacity variation prevents the unknown field from looking perfectly stamped out. Preview as Player uses the same path; the GM retains the full map with a faint fog-planning overlay.

**What happened:** tokens and dropped items now have their own current-visibility test. They disappear outside line of sight even when the terrain underneath remains explored, which establishes the important rule that terrain memory is not live entity visibility. Moving a token, opening a wall/door, receiving a fog update, or creating/removing a live object immediately redraws the mask and entity visibility together.

**Obstacle or surprise:** the persisted explored mask was not enough to produce polished fog. “What have I ever seen?” and “what can I see now?” are different datasets with different security and rendering consequences. Keeping exploration persisted while deriving current sight from live token and wall state avoided a database migration and preserved the existing server-authoritative reveal history.

**Next step:** add an explicit light-source model—bright radius, dim radius, colour, and enabled state—rather than pretending a token's vision radius is also a torch. That will allow genuine bright/dim lighting without inventing information the current scene schema does not store.

### 2026-08-23 — The map follows the player

**Problem:** the VTT inherited a scene browser from the GM workspace. Hiding that browser only in CSS would have been cosmetic: a player could still list every campaign map, guess a scene URL, or join another scene's live socket. That leaks exactly the material a VTT is supposed to protect—unvisited maps, enemies, traps, and GM setup.

**Choice and why:** made scene access token-driven. The GM still receives and manages the full scene list. A player receives only the current scene containing their owned token, and the same check guards scene details, dropped items, combat state, and WebSocket entry. The player layout has no scene column at all, giving that space back to the map.

**What happened:** the campaign game lobby is now a useful waiting room rather than a player-facing map catalogue. If the character has not been placed, it says “Waiting for the GM” and polls for placement. Once a token appears, or moves to a newer scene, the client briefly displays “Entering” with the location name and loads it automatically. Removing the token sends the player back to the waiting room.

**Obstacle or surprise:** scene navigation is a permissions problem disguised as a layout problem. The sidebar was the obvious symptom, but the real fix had to cover REST responses and WebSocket rooms too. The UI now reflects the authorization model instead of pretending to enforce one.

**Next step:** replace the short polling interval with a campaign-level token-placement event so scene transfers are immediate without periodic requests.

### 2026-08-23 — Making the inventory a real object

**Problem:** the first full-screen inventory technically reused the working character inventory, but visually it rebuilt the reference satchel from generic gradients, borders, and rectangular CSS panels. The result had the right number of slots and the wrong feeling: it looked like a themed modal, not the physical battle-worn bag the player had opened.

**Choice and why:** made the satchel artwork the literal interface shell. The image now sits untouched beneath an image-relative interaction layer; the two hand hit targets, four belt targets, ten backpack targets, stamina readout, and bulk readout are positioned as percentages of the artwork instead of creating another grid on top of it. Empty slots are transparent so the leather, stitches, tears, brass, and pocket construction remain visible. Only useful states—hover, selection, a valid drag target, an equipped item, or a wound—add visual treatment.

**What happened:** this kept the hard part already completed: the overlay and right-rail panel still use the same persisted inventory component and the same server operations for adding, moving, swapping, using, dropping, and wounding items. The presentation now branches by context without creating a second inventory system. Clicking Inventory in the VTT feels like opening the character's bag, while selecting the Inventory sidebar tab remains the compact table-facing view.

**Obstacle or surprise:** a strong reference image is not just an art-direction mood board when its compartments define the information architecture. Recreating it approximately in CSS changed the proportions enough that the UI stopped reading as the supplied object. Treating the artwork's dimensions as the coordinate system solved both the visual mismatch and responsive scaling: image and hit targets now resize together.

**Next step:** test the overlay with a few real inventories at desktop and narrow viewport sizes, then tune individual item-icon scale and label density where long equipment names obscure too much of a pocket.

### 2026-08-22 — Capturing the starting line

Created the living build log and documented the repository's initial state: two source PDFs, extracted plain text, and a page-oriented TSV file. No application architecture has been chosen yet. That is intentional—the first design decisions should follow an audit of the material and a clear definition of the first useful experience.

### 2026-08-22 — Defining the destination

Set the product direction: a D&D Beyond-style companion for the Crooked Moon campaign my friends are playing. The intended experience now has two sides—a player-facing character and rules tool, and a smaller set of game-master campaign tools. The first release still needs a tighter scope, but every early data and architecture decision can now be judged against this destination.

### 2026-08-22 — Researching prior art and choosing an architecture

**Problem:** the destination was defined, but not the path—ten open-source TTRPG/VTT projects were named as potential references (Campfire, Gravewright, Quest Bound, Aurora Builder, CSheet, Brainstorm-Club's builder, MapTool, the MapTool 5e Framework, Open-VTT, PlanarAlly), and nothing was chosen yet: stack, database, rules-engine shape, or VTT sync model.

**Choice and why:** researched all ten (verifying real repos and licenses rather than assuming), then chose a stack and wrote it up in [platform-architecture-and-roadmap.md](platform-architecture-and-roadmap.md). Headline decisions: TypeScript + Vue 3 + Fastify + SQLite/Drizzle, MIT license, a data-driven `rules/legacy/` module (not a generic multi-system plugin engine—that's real complexity a single-campaign tool doesn't need yet), and a server-authoritative WebSocket command/event pipeline for the VTT phase, borrowed from Gravewright and PlanarAlly. Also added a phase the original plan didn't have: the wiki pages already being transcribed become the compendium's actual seed data, one JSON record per page, rather than a separate data-entry effort later.

**What happened:** two of the ten named projects weren't what they first appeared to be—Campfire has no real-time transport at all despite being framed as a live-multiplayer reference, and Open-VTT is a Godot desktop app with peer-to-peer sync, not the browser-based project the brief assumed. PlanarAlly and Gravewright turned out to be the two genuinely load-bearing references. Aurora Builder's engine has been closed and unmaintained since ~2020, but its public XML content schema was still worth copying into JSON form.

**What I'd change next time:** verify a referenced project's core claimed capability (here: "has real-time multiplayer," "is browser-based") before spending research budget on its deeper architecture—both false assumptions were caught, but only after a full research pass rather than a five-minute sanity check first.

### 2026-08-22 — Building the rulebook skeleton

**Problem:** the extracted rulebook was searchable, but it was still one large stream of text with unreliable PDF reading order. It was difficult to browse, review, link, or convert into application data one rule at a time.

**Choice and why:** created a Markdown wiki that mirrors the rulebook's hierarchy. The project now has 100 wiki files across all ten main sections, including dedicated pages for 40 species, 13 classes, feats, combat rules, equipment, spells, and the bestiary. Content pages point back to their original PDF page and link to their section and neighbouring pages.

**What happened:** the complete navigation skeleton is in place, and Backgrounds is the first large section to receive real content. Its many prose-based bonuses also provided a concrete test case for the proposed rules model: some effects are simple numeric grants, while others require choices, usage limits, conditions, equipment, or narrative text.

**Obstacle or surprise:** generating a page is much easier than validating its contents. Ninety pages remain explicit stubs, and PDF extraction cannot safely fill them without human review—especially where the source uses columns, tables, or wrapped feature descriptions.

**Next step:** transcribe one species and one class all the way through, then represent both as `rules/legacy/` JSON. That will test the full path from source PDF to readable wiki page to an actual buildable character.

### 2026-08-22 — Standing up the Phase 2 scaffold

**Problem:** the roadmap existed only as a document. Nothing ran yet — no repo tooling, no database, no API, and the wiki's Backgrounds content had no path into anything a program could read.

**Choice and why:** built the Phase 2 slice exactly as scoped—data model and API, no UI. A pnpm workspace with `packages/schema` (shared Zod contracts) and `apps/server` (Fastify + Drizzle + SQLite), covering users, campaigns, campaign membership, characters (with multiclass-ready class levels), and a read-only compendium endpoint. Also built the first real Phase 0 converter: a script that parses `wiki/04-Traits-Feats-and-Backgrounds/4.1-Backgrounds.md`'s actual Markdown table into `rules/legacy/backgrounds.json`, rather than hand-typing the 57 records—re-running it after a wiki edit regenerates the data. A minimal "GM adds a member by email" endpoint was added ahead of schedule (real invitations are still Phase 6) because there was no way to test any GM/player permission scenario without it.

**What happened:** the toolchain fought back before the app did. `better-sqlite3`'s pinned version (11.x) failed to compile against this machine's Node 26—its native bindings used V8 APIs (`GetPrototype`, `Context::GetIsolate`, `PropertyCallbackInfo::This`) that newer V8 removed. Bumping to `better-sqlite3@13` (and `drizzle-orm` from 0.33 to the current 0.45 stable, and `bcryptjs` from 2.x to 3.x for its now-bundled types) fixed it cleanly. Drizzle's own `node:sqlite` driver was tempting as a zero-native-deps alternative but is still beta-only upstream, so it stayed on the shelf. Once dependencies matched what's actually current, everything worked on the first real run: migrations generated cleanly, the Backgrounds converter produced all 57 entries with correct page citations, the seed script loaded them, 14 tests passed, and a live `tsx src/server.ts` boot answered `/api/health` and `/api/compendium?type=background` correctly.

**Obstacle or surprise:** pinning dependency versions from general knowledge instead of checking the registry turned out to be the actual risk in this step, not the application code. The fix was checking `npm view <pkg> versions` before assuming a remembered version number still exists or still works.

**Next step:** the open item from the last entry still stands—transcribe one species and one class into the wiki, convert them with a `wiki-to-rules-*` script like the Backgrounds one, and only then is Milestone 1 (log in, build a real character, see a computed sheet) actually buildable. Right now `speciesId`/`classId` on a character are unvalidated strings; nothing yet checks them against `rules/legacy/` or computes HP/Mana/AC from them.

### 2026-08-22 — Milestone 1: a real character, end to end

**Problem:** the roadmap's Milestone 1 was "log in, build a real character, see a computed sheet" — but nothing checked `speciesId`/`classId` against real data, and no rules formula turned ability scores into HP, Mana, AC, or proficiency bonus. Getting from "an API that stores whatever it's given" to "an API that actually enforces Crooked Moon rules" was the real gap.

**Choice and why:** transcribed Akkedis (species, p.12) and Fighter (class, p.62, including all 10 Paths and the full CL 1–20 progression table) into the wiki for real, then wrote `wiki-to-rules-species.ts` and `wiki-to-rules-classes.ts` alongside the existing Backgrounds converter — same conventions: real parsers over the actual wiki Markdown, unambiguous fields (ability score raise, racial/class skill and score-save choices, armor/weapon proficiency, hit die, the PB-by-level table) become structured `grants`/`choices`, and anything narrative (species Features, path features) stays as reviewable prose rather than a guessed-at mechanical effect. Along the way, found that the book's core HP/Mana/AC/Initiative formulas live in an *unlabeled* stretch of text between the Scores table and "Getting Started" that the original wiki skeleton had no page for at all — added `1.0 Core Mechanics` to cover it, since the character sheet math is sourced directly from there. Character creation now validates `speciesId`/`backgroundId`/every `classId` against the seeded compendium (400 on anything unknown) and computes `maxHp`, `maxMp`, `armorClass`, `proficiencyBonus`, `passivePerception`, and `initiativeBonus` via a small rules module (`apps/server/src/rules/sheet.ts`) instead of storing placeholders.

**What happened:** verified with a live server, not just the test suite - registered a user, created an Akkedis Fighter with straightforward ability scores, and got back a fully computed sheet (HP 13, Mana 7, AC 13, PB +1, passive perception 12, initiative +4), all matching a hand-worked-out expectation from the book's formulas. An unknown species correctly gets rejected with a 400 instead of silently being accepted. 17 tests pass, three of them new rejection cases (unknown species, unknown class, starting level above 1).

**Obstacle or surprise:** the book states HP beyond level 1 requires *rolling* another hit die per level - genuinely random, not a fixed formula. Rather than invent an "average roll" convention the book never states, `computeMaxHp` deliberately throws a clear error for any level other than 1. That's not a limitation to quietly work around; it's the honest boundary of what a formula-only rules engine can compute versus what real level-up state tracking (a later phase) has to own.

**Next step:** the spine works for exactly one species/class pair. Broadening it - more species, more classes, and eventually the Character Advancement rules that make level-up (and therefore HP beyond level 1) meaningful - is now just repeating this same converter pattern, not new architecture.

### 2026-08-22 — The rest of the roadmap in one push

**Problem:** every remaining phase of the architecture doc (3 through 9 - character builder UI, character sheet UI, compendium browser, campaign tools, a basic VTT, combat integration, fog of war) was still just a paragraph of intent. There was no frontend at all yet, and "build the whole roadmap" was the actual ask, not one more incremental slice.

**Choice and why:** stood up `apps/web` (Vue 3 + Vite + Pinia + vue-router) and built straight through every phase in order, keeping the same discipline as Milestone 1 at each step - typecheck, real tests (not just green CI, actual live WebSocket clients and a real Docker run), then move on:
- **Phase 3/4/5**: a guided character-creation wizard (species → class → scores → background → review, scores assigned by rolling 6d4 and allocating per the book's own method) and a sheet view, both driven by the real compendium API; a searchable compendium browser.
- **Phase 6**: journals (GM-only vs. everyone, filtered server-side), quests with checkable objectives, NPCs (secret ones and GM-only notes stripped server-side for non-GMs) - plus a `GET /campaigns/:id/characters` endpoint that didn't exist yet, because there was no way for a GM to see their own party without it.
- **Phase 7**: scenes and tokens, a PixiJS canvas, and a server-authoritative WebSocket game channel (`/api/ws/scenes/:id`) - client sends an intent, server validates ownership/permission, persists, then broadcasts to the room, following the CommandDispatcher pattern documented in the architecture doc back in Phase 1's research. Token creation over REST also broadcasts live, so a GM adding a monster doesn't require anyone else to refresh.
- **Phase 8**: character conditions (kept free-text, not compendium-linked - 5.5 Conditions isn't transcribed yet, and inventing a condition list to link against would be exactly the kind of silent corruption the project has avoided so far), and a combat tracker (initiative order, turn/round advancement, all broadcast live). This also surfaced a real permission bug: character PATCH was still owner-only from Phase 2, which meant a GM couldn't apply combat damage to a player's character at all - fixed by broadening it to owner-or-GM, matching the brief's actual permission model, and updating the one test that had encoded the old (wrong) behavior.
- **Phase 9**: deliberately scoped down from "advanced VTT" to something honestly buildable in the time available - walls, a radius-plus-line-of-sight fog of war (real wall-blocking via segment intersection, not a full visibility-polygon sweep), pings, and a client-side measurement tool. No dynamic lighting.

**What happened:** the vision/fog algorithm was the one piece of this session with real geometric risk, so it got the most direct verification - 8 pure unit tests on the segment-intersection and cell-reveal logic (including a wall correctly blocking one side of a token's vision while leaving the other side untouched) before it was ever wired into a route, then a full WebSocket integration test confirming the wired-up version actually reveals the right cells through a real socket. Two real bugs surfaced during testing, both from test races rather than production logic: a `nextGameEvent` test helper that grabbed the literal next WebSocket message could catch a `presence` or `token:created` broadcast instead of the event under test, fixed by waiting for a specific event *type* instead of just "the next message." The Docker build failed twice on the first real run - once for a forgotten `pnpm-lock.yaml` in the build context, once because the slim Node base image has no Python/make/g++ for `better-sqlite3`'s native build - both fixed, and then verified for real: `docker build` + `docker run` + curling the live container's health check, compendium endpoint, and served frontend.

**Obstacle or surprise:** the actual bottleneck was never "what feature to build" - the roadmap already said that - it was verifying each layer honestly instead of assuming it worked. The fog-of-war unit tests in particular paid for themselves immediately: a plausible-looking implementation could easily have gotten the wall-blocking direction backwards, and a passing test caught that class of bug before it ever reached a browser (which nothing in this environment can drive to check visually).

**What I'd change next time:** none of this was reviewed in an actual browser - every check was typecheck + production build + API/WebSocket-level tests, which catches wiring and logic bugs but not, say, a token rendering in the wrong place or a form that's awkward to actually use. That's a real gap between "verified" and "used at a table," worth being explicit about rather than letting "all tests pass" quietly stand in for "a friend could use this."

**Next step:** every planned layer now exists once, thinly. The natural next move is breadth (more species and classes, via the same converter pattern already proven twice) rather than new architecture - and, eventually, someone actually playing with it in a browser.

### 2026-08-22 — Actually looking at it in a browser

**Problem:** the previous entry named its own biggest gap - nothing had been reviewed in a browser, only typechecked and tested at the API/WebSocket level. That's a real category of bug (layout, rendering, awkward UX) that no amount of backend testing catches.

**Choice and why:** launched both dev servers for real and drove them with a headless Chromium (Playwright, since `chromium-cli` wasn't available in this environment - adapted the same launch pattern by hand) through the actual user path: register, build a character through the full wizard, view the sheet, create a campaign, open its game view. Screenshotted every step and, critically, looked at the screenshots rather than treating "the script didn't crash" as success.

**What happened:** the character builder, sheet, and campaign pages all rendered correctly on the first try - including the computed sheet showing exactly the right numbers for the rolled ability scores (verified by hand against the formulas: HP 14 = hit die 10 + CON 4, Mana 9 = level 1 + 2×CON 4, AC 14 = 10 + PB 1 + DEX 3, and so on). The VTT game view did not: its sidebar (combat tracker, chat, dice roller) was cut off past the viewport edge, because the app's global 960px content-width cap - fine for every other page - doesn't leave room for a battlemap canvas plus a 320px sidebar. Fixed by letting routes opt out of that cap via a `wide` route-meta flag instead of raising the global limit for every page, plus a horizontal-scroll fallback on the game view's own container for scenes too large even for that. Re-verified in a fresh browser session afterward: the previously-cut-off "Roll" button's full bounding box now sits inside the viewport, confirmed programmatically, not just eyeballed.

**Obstacle or surprise:** this is exactly the class of bug the last entry predicted and none of the numerous backend tests could have caught - the API was already returning perfectly correct data, and every layout number would have looked fine in isolation. It only became visible by actually rendering the page and looking at where things landed on screen.

**What I'd change next time:** build the "wide" route escape hatch when the game view was first built, not after a live check found the crack - a VTT canvas view needing more than a 960px reading column was predictable from the layout's own numbers (grid width × cell size alone can exceed 960px) without needing to wait for a screenshot to prove it.

**Next step:** the browser check covered the character/campaign/VTT-shell path; combat tracker interactions, fog-of-war rendering, wall drawing, and multiplayer sync (two browser sessions in the same scene) are still only verified at the API/WebSocket level, not visually.

## The current build in pictures

These screenshots capture the application as it looked on 2026-08-22. They are not design mockups: each image was taken from the running Vue application against the real API and compendium data.

### Character creation

The builder turns character creation into five steps: species, class, scores, background, and review. At this stage Akkedis is the only fully transcribed species, which makes the interface sparse but proves that its options come from the compendium rather than hardcoded UI choices.

![The character builder showing the Akkedis species step](images/current-ui/02-character-builder.png)

### A computed character sheet

Kassik is a level-one Akkedis Fighter created for this capture. HP, Mana, Armor Class, proficiency bonus, initiative, and passive perception were computed from the selected rules data and ability scores. The lower part of the sheet brings the relevant species and class text into the same view, so the player does not need to leave the sheet to remember what their character can do.

![Kassik's computed digital character sheet](images/current-ui/03-character-sheet.png)

### The searchable compendium

The compendium currently exposes 59 real records: 57 backgrounds, Akkedis, and Fighter. The empty category counts are useful honesty—they show exactly how much of the source pipeline works and exactly how much content remains to be transcribed.

![The compendium with filters, search, and current content totals](images/current-ui/04-compendium.png)

### The virtual tabletop

The Sunken Archive scene shows the widest part of the application: a scene list, grid, character token, combat tracker, chat and dice tools, plus GM controls for moving, measuring, pinging, drawing walls, and adding tokens. It is deliberately plain, but the complete interaction surface now fits inside the viewport after the earlier wide-layout fix.

![The Sunken Archive virtual tabletop with Kassik's token](images/current-ui/06-vtt.png)

The complete capture also includes the [registration screen](images/current-ui/01-register.png) and [campaign list](images/current-ui/05-campaigns.png). Keeping these images in the repository gives the project a visual baseline that future versions can be compared against.

## Build log, continued

### 2026-08-22 — Catching a same-name source collision

**Problem:** an auto-generated “Welcome to Crooked Moon” video transcript appeared to offer valuable first-party context, but its description of the game contradicted the rulebook in fundamental ways.

**Choice and why:** treated the contradictions as an identity problem instead of trying to reconcile them. The transcript describes a separate game with a similar name: 2d10 tiered rolls, no classes, equipment-based abilities, gold-for-XP, dungeon turns, usage dice, and a Korthos setting. This project implements the original rulebook: a d20 system built around species, classes, levels, proficiency, mana, feats, and paths.

**What happened:** formalized the source hierarchy in this build log. The PDF and character sheet are authoritative; reviewed wiki pages and generated JSON are derived from them; external material is context-only unless its relationship to the original rulebook is established.

**Obstacle or surprise:** the misleading source was not obviously low quality. It was coherent, detailed, and apparently first-party—exactly the kind of material that is easy to trust. The danger came from the shared title, not from bad information.

**What I'd change next time:** verify a source's game identity using a few defining mechanics before using any of its content. Dice system, character structure, named setting, and publisher are effective fingerprints.

**Next step:** encode source identifiers alongside page numbers in the rules data, so provenance remains explicit even if more editions or same-name references enter the repository later.

### 2026-08-22 — From dev screen to game session

**Problem:** got detailed product feedback (70 numbered ideas, effectively a full V2 spec) after the first browser walkthrough - the honest read of it was that the app had all the right pieces (scenes, tokens, combat, dice, chat) but read as a developer/admin screen rather than something a group would actually sit down and play through. Two changes were called out as the highest-leverage: campaigns needed a real "home" instead of dropping straight into an empty grid, and the VTT screen itself needed the map to be the star, not a pile of GM form fields.

**Choice and why:** didn't attempt the other 68 ideas - picked these two because they're primarily *reorganizing data the app already exposes*, not new backend systems, so they were achievable to do well in one pass rather than half-doing several. Rebuilt the campaign page into a real dashboard: a hero section with a "Continue Session" button that jumps straight into the most recently created scene, party cards with HP bars, the active quest's checklist inline, a recent-activity feed pulled from the journal, and anchor-linked tabs down to the fuller quest/journal/NPC/member management sections. Rebuilt the VTT screen around a CSS grid matching the layout sketched in the feedback almost exactly: a scene switcher on the left (so changing scenes no longer means leaving to a separate lobby page), the map given the full centre, combat and chat stacked on the right, and the toolbar moved to a real full-width bar along the bottom instead of floating above the canvas. The "Add Token" GM form became a modal instead of a card competing with the map for space.

**What happened:** driving it in a browser again (same discipline as last time - screenshots, actually look at them) caught two real things typechecking couldn't: switching scenes via the new sidebar reused the same Vue component instance without remounting it, which would have left the WebSocket connection and Pixi canvas silently pointed at the old scene - fixed by keying the router view on the full route path so navigating between two instances of the same route now properly remounts (this incidentally fixed the same latent staleness bug on the character sheet and compendium detail pages, which had the identical pattern). Second, and more interesting: the dashboard's own "+ Bring a character into this campaign" link went to the character wizard with no idea which campaign it came from, so the character it created was never actually attached to anything - the button lied about what it did. Fixed by passing the campaign through as a query param and having the wizard include it in the character it creates; verified by watching a party card actually populate with real HP after using that exact link, not by reading the code and assuming it was fine.

**Obstacle or surprise:** both bugs were the kind that a passing test suite would never catch, because the API layer was never wrong - `POST /characters` has always correctly accepted a `campaignId`, and the WebSocket/canvas code was always correct in isolation. The bug was entirely in whether the *frontend* was passing the right context across a navigation, which only shows up by actually clicking the path a user would.

**What I'd change next time:** treat "does this button do what its label says" as its own checklist item during a browser pass, not just "does the page render" - the layout bug from the previous entry and the campaign-linking bug this entry both would have been caught by a slower, more skeptical click-through rather than a fast happy-path one.

**Next step:** the feedback's own phase 1 still has real gaps - the character sheet has no skills/saves/attacks-that-roll/spells/inventory, there's no map image upload, and the compendium has no monsters yet. Those are the next honest candidates, in roughly that order of leverage.

### 2026-08-22 — Reading the new VTT at full width

**Problem:** reorganizing the VTT fixed the obvious hierarchy problems, but the next wide-screen capture needed to be read as evidence, not merely treated as proof that the page loaded.

**What the image shows:** the map is now unmistakably the centre of the session. Scenes stay available in a narrow rail, combat and table communication have a stable home on the right, and the tools form one predictable strip along the bottom. The previous version stacked controls around the map; this version frames the map with them. Even before adding art, that makes the screen read much more like a virtual tabletop.

The capture also shows where the work is unfinished. The grid occupies only part of its available canvas, leaving a large dark region to its right. With no tokens, map image, active combat, or chat history, the interface still communicates structure more strongly than play. The tiny scene name and user controls are technically present but visually easy to miss at this resolution. This is useful feedback: the shell is no longer fighting the session, but it does not yet bring the session to life.

**Decision:** keep this composition and improve the content states inside it instead of performing another layout rewrite. A populated demo scene—with a map, party and enemy tokens, walls, revealed fog, initiative, and a few table messages—will expose the next set of real usability problems much better than further polishing an empty board.

**What I'd change next time:** every major UI capture should use deterministic demo data. Empty-state screenshots are good for checking layout, but a tabletop should also be reviewed under pressure: a full initiative list, long token names, multiple scenes, several chat messages, and a map larger than the viewport.

**Next step:** add a repeatable demo-session seed and capture the same screen in three states: empty setup, active exploration, and combat. Those images can become both visual regression references and the next chapter's before-and-after material.

### 2026-08-23 — Map upload, zoom/pan, and three bugs that only showed up at runtime

**Problem:** the previous entry's own diagnosis was exact - the canvas only used part of its width, and with no map image the session still read as an empty board. Further feedback (a 40-item list) reprioritized around the same finding: "without a map, the VTT can't show its value." That, plus token HP/selection feedback, was the target for this pass.

**Choice and why:** built real map upload (`@fastify/multipart`, a `/uploads` static root separate from the SPA's, GM-only, JPG/PNG/WebP up to 15MB) rather than only accepting a URL - most GMs have a map file, not a hosted link. On the frontend, replaced the fixed-size Pixi canvas with one that fills its container (`resizeTo`) and put the grid, map, tokens, and fog inside a single zoomable/pannable `viewport` container, so the "large dark region" from the last entry's screenshot is now filled by an actually-resizing canvas instead of a fixed 30×20-grid pixel size. Added wheel-zoom (cursor-anchored), middle-mouse and spacebar pan, and a Fit button. Tokens gained a name label, an HP bar (for tokens linked to a party character), and a selection ring.

**Visual result:** the new forest-scene capture is the first time the VTT looks like a location rather than a grid editor. A battle map now sits beneath the aligned square grid, automatically fitted at 81%, with compact minus, plus, and Fit controls kept inside the canvas. The surrounding session layout remains intact: scene navigation on the left, combat and table activity on the right, and GM tools along the bottom. Recent dice results in the Table panel also make the screen feel occupied even before tokens and combat are added.

The contrast with the earlier empty-grid screenshot is useful. The layout did not need another reinvention; it needed content and camera controls. Uploading one real map validates the decision to keep the three-column session frame and develop the play surface inside it.

**What happened:** three real, runtime-only bugs, each caught by actually running the feature rather than trusting the typecheck:
1. Restarting the server to pick up the new upload route, `rm -f` on the dev database files got run out of habit from earlier testing sessions - except this change didn't need a fresh database at all (no migration; `mapImage` already existed as a column). That wiped the dev database, including anything created in the live Brave session from earlier. Unnecessary and avoidable - the fix going forward is to only reset the DB when a migration genuinely requires it, not reflexively on every restart.
2. `@fastify/static`'s `root` option rejects relative paths, and the default `uploadsDir` (derived from `DATABASE_PATH`) was relative in dev - the server crashed on boot immediately. One `resolve()` call fixed it, but it shipped broken and only surfaced by actually starting the process, not by the typecheck or test suite (tests always use an absolute temp dir, so this path never got exercised).
3. The uploaded image loaded fine in production framing but 404'd in dev - Vite's dev proxy only forwarded `/api`, not `/uploads`, so the browser tried to fetch the image from Vite itself. Same fix pattern as the /api proxy, just extended to cover the new prefix.

A fourth bug came from watching the console during verification, not from a broken feature: `onBeforeUnmount` was called from inside `onMounted`'s async callback (after several awaits) to clean up the new keydown/keyup pan listeners. Vue can only attach a lifecycle hook to the component instance when it's registered synchronously; nested inside an async callback past its first `await`, the hook silently failed to attach (Vue's own console warning caught it) and those listeners would have leaked on every scene navigation. Fixed by hoisting the handler references to module scope and registering one `onBeforeUnmount` synchronously at the top level.

**Obstacle or surprise:** none of these four bugs were guessable from reading the code - the first three only exist at process-start or dev-vs-prod-environment boundaries, and the fourth only exists because of *when*, not *what*, a hook is called. This is the same lesson as the last two entries, sharpened further: "the typecheck and test suite are clean" was true at every step and still let four real bugs through, all found only by actually starting the server fresh and clicking the feature.

**What I'd change next time:** the destroyed dev database is the one mistake worth calling out on its own - it's exactly the kind of action the project's own operating rules ask to be careful with (destructive, non-obviously necessary), and it happened out of habit rather than a real requirement. Worth pausing on "does this actually need a fresh DB" before running it again.

**Next step:** evaluated several external map-asset/tool repos suggested for a default demo map. `mbround18/vtt-maps` (MIT) is genuinely safe to pull a sample battlemap image from; `Azgaar/Fantasy-Map-Generator` (MIT) is a legitimate tool worth pointing GMs to for world/overview maps (a different use case - continents, not battle grids) but not something to embed. Two are worth avoiding: `MatsHellman/DungeonsAndDragon` includes maps for official published D&D modules (Lost Mine of Phandelver, etc.) - almost certainly WotC/Hasbro IP, not something to redistribute regardless of the repo's own license; `arsenico13/dnd-maps` is CC BY-SA but explicitly tied to D&D's Fan-Content Policy, which is a licensing framework built around non-commercial D&D fan content - an awkward, likely non-compliant fit for bundling into a standalone Crooked Moon product. The actual "seed a default demo map automatically" feature from the last entry's suggestion is still unbuilt; manual upload is what exists now. Before adding the pictured battle map itself to the repository or a published post, its redistribution permission and required attribution also need to be confirmed.

### 2026-08-23 — Grid alignment, and why the map "looked dark"

**Problem:** first item of the standing 12-step build order, and the most specific complaint in the last feedback round: "The map is too dark" with target opacities, plus a full mockup for grid alignment controls (grid type, size, offset X/Y, scale, opacity, an align button) and a request to move the zoom controls to the canvas's bottom-right corner.

**Choice and why:** rather than dimming/opacity values being the actual bug, the map was being force-stretched to the scene's grid dimensions (`width × gridSize` pixels) regardless of its native resolution - any map whose aspect ratio or pixel density didn't match the grid exactly came out visually softened or distorted, which reads as "dark and muddy" even though nothing was literally dimmed. Fixed by rendering the map sprite at its own natural size and adding `gridOffsetX`/`gridOffsetY` (new `Scene` columns, migration `0005`) so the CROOKED MOON grid can be moved independently to line up with a map's own baked-in grid, instead of forcing the map to conform to the grid. All token/wall/fog coordinates stayed in plain grid-cell units; a single `cellToPixel()` helper applies the offset only at render/hit-test time, so nothing else needed to know the offset exists. Added a GM-only `PATCH /api/scenes/:id/grid` endpoint and merged "Upload Map" and the new grid controls into one "Scene Settings" modal with a live preview (edits apply to the canvas immediately; Save persists, Close reverts).

**Visual result:** with a test map that has its own 64px grid baked in, the default (gridSize 50, offset 0,0) visibly mismatches it - exactly the scenario these controls exist to fix. Setting gridSize to 64 and offset to (36, 36) in the live-preview form snaps the CROOKED MOON grid lines into exact alignment with the map's own grid, confirmed both immediately and again after a full page reload (the value round-trips through the database correctly). Fit and Fill view modes were added alongside the existing zoom buttons, computed from a `sceneBounds()` that covers whichever is larger of the map image or the configured grid extent, so a small map on a big grid (or vice versa) still frames sensibly.

**What happened / obstacle:** the first verification pass hit a real regression from merging the two modals - the old "Upload Map" flow closed its dialog automatically on a successful upload, and that behavior carried over even though the dialog now also holds the grid controls a GM would likely want to use *right after* uploading. A Playwright script trying to interact with the grid inputs right after upload timed out for 30 seconds because the modal (and its inputs) had already closed itself. Fixed by dropping the auto-close; the modal now only closes on an explicit Close/Save-then-Close, which is also just the more sensible behavior for a settings dialog with multiple sections.

**What I'd change next time:** this is the same category of bug as the async-`onBeforeUnmount` one two entries back - invisible from reading either half of the diff in isolation (the upload handler's auto-close was fine on its own; the merged-modal redesign was fine on its own), only obvious once the two were driven together as a user actually would.

**Next step:** proper token rendering (portrait, HP bar, status icons per the newest mockups) and drag/drop-with-snap are next on the build order and already exist in a first-pass form from an earlier turn - they need re-verification now that token coordinates flow through the new offset-aware pixel math, then a pass on walls (currently a single "wall" type - solid line segments only, no doors/windows/terrain/invisible) and a real three-state fog model (unexplored / previously-seen / currently-visible, currently just binary revealed-or-not).

### 2026-08-23 — Stage 1 of the VTT redesign: the map stops being a canvas editor

**Problem:** a 28-section redesign brief (with a D&D Beyond Maps article as UX reference, not a visual one) called the VTT still "a large canvas/editor" rather than a purpose-built tabletop, and laid out a 4-stage build order. Per the brief's own instruction ("complete and verify one stage before moving on"), this pass covers Stage 1 only: map centring/Fit, a floating map toolbar, restructured Scene Settings, and a real visual grid-alignment tool.

**Choice and why:** the old bottom-row toolbar (Select/Measure/Ping/Draw Wall as one text-button row, plus Scene Settings and Add Token) became a compact vertical tool rail floating on the map's own top-left corner, matching the brief's mockup - Select/Pan/Measure/Ping/Walls plus a quick Tokens button, each a monochrome Unicode glyph plus a label so nothing depends on emoji/color-font rendering. Pan is now an explicit tool alongside the existing spacebar/middle-click pan, and V/H/M/P/W/T + Escape are wired as shortcuts (guarded so typing in a text field doesn't trigger them). Scene Settings became General/Grid tabs - General holds the map upload plus a new scene-rename field (a small `PATCH /api/scenes/:id` endpoint, following the same pattern as the existing grid endpoint); Grid gained distance-per-square, grid opacity, a show/hide toggle, and a snap-to-grid toggle (four new `Scene` columns, migration `0006`), on top of the existing size/offset/dimensions fields from the last entry.

The brief's most specific ask - a drag-to-align grid tool instead of guessing pixel offsets - is a DOM overlay drawn on top of the Pixi canvas rather than a Pixi layer: a box representing one grid cell, draggable to reposition (sets offset) and resizable via a corner handle (sets grid size), with a token-sized preview circle inside it, all live-previewed through the same `gridForm`/`previewGrid()` path the number inputs already used. DOM was the simpler choice here since the drag math is just screen-pixel deltas divided by the viewport's current zoom - no need to re-derive it inside Pixi's own hit-testing.

**Visual result:** the latest forest-scene capture makes the redesign legible without opening any settings. The old full-width row of text buttons is gone; Select, Pan, Measure, Ping, Walls, and Tokens now form a compact tool rail over the map. The active tool gets the gold treatment while inactive tools recede, preserving more room for the play surface. The scene list now includes a map thumbnail and can collapse to a thumbnail-only strip. Camera controls have moved to the canvas's bottom-right and now include Fit, Fill, and 100%, while administrative actions have been reduced to one Scene Settings button below the board.

The screenshot also catches a useful stress case. The uploaded map covers only part of the configured scene, while several red wall segments continue into the surrounding grid. That proves the map image and logical scene are no longer the same rectangle—a necessary distinction for grid alignment—but it also makes scene bounds and wall editing much easier to scrutinize. Fit currently respects the complete configured scene, not just the artwork, so a small map can appear pushed toward one side when the logical grid is much larger. That may be correct for editing, but a play-focused camera may eventually need separate “fit map” and “fit scene” behaviours.

**What happened / obstacle:** the first screenshot of the alignment tool showed it opening successfully but spawning invisibly - the box defaults to the grid's raw (0,0) origin, which sits directly under the new floating toolbar in the same corner, so the very thing the GM is meant to grab was hidden behind other UI the moment the tool opened. Fixed by having the tool compute the current viewport's on-screen centre and set the grid offset to centre the box there when the tool opens, instead of leaving it at whatever the offset happened to already be. This is the same shape of bug as the merged-modal auto-close two entries back: neither piece (the toolbar's fixed position, the box's default spawn point) was wrong on its own, only their overlap was, and that's only visible by actually opening the tool and looking, not by reading the diff.

**What I'd change next time:** screenshot every new floating/overlay element specifically checking what it sits on top of - this is the third bug this project has hit that only exists at the intersection of two individually-correct pieces of UI, not in either one.

**Next step:** Stage 2 per the brief - a real Token Browser (search, Players/Monsters/NPCs tabs, drag-and-drop) replacing the simple Add Token modal, non-overlapping auto-placement when several tokens land at once, and a per-token floating contextual toolbar on selection. The brief explicitly scopes the monster/NPC data for that stage against the existing `compendiumEntries` table (which already has a `monster` type) rather than inventing a parallel database - no monster entries exist yet, so that's also where a first monster compendium pass would need to start. The camera framing exposed by this capture should stay on the review list, but it does not need to derail the staged build order.

### 2026-08-23 — Stage 2: a real Token Browser, and three bugs only a click could find

**Problem:** next on the brief's own build order - replace the "+ Add Token" modal with a proper Token Browser (search, Players/Monsters/NPCs tabs, drag-and-drop), give tokens a floating contextual toolbar on selection, and stop several tokens landing stacked on the same square.

**Choice and why:** built the browser as a slide-out drawer reading from three already-real sources rather than inventing placeholder data - `partyCharacters` for Players, `GET /api/compendium?type=monster` for Monsters, and the campaign's existing NPC list for NPCs. No monster compendium entries exist yet (the bestiary hasn't been transcribed), so that tab shows an honest empty state explaining why, instead of fabricated stat blocks. Non-overlapping placement is a plain spiral search outward from a target cell against the scene's current token positions - simple and real, not a physics simulation. The per-token toolbar (Open Sheet, Target, hide/reveal, rename, conditions, add-to-combat, duplicate, delete) needed three new backend endpoints (`PATCH`/`DELETE /api/tokens/:id`, `POST /api/scenes/:id/combat/participants` to add one combatant to an already-active encounter) since nothing like per-token editing existed before this pass.

**What happened - three real bugs, each only visible by actually clicking through it:**
1. The old "+ Add Token" modal was reused as the browser's "Custom Token" fallback, but it still hardcoded new tokens to grid position (0,0) - a leftover from before auto-placement existed. At the scene's default zoom, (0,0) sits outside the visible viewport entirely, so newly added tokens just... didn't appear. Fixed by routing it through the same auto-placement helper as the browser's own Add button.
2. Selecting a token (clicking it) updated the `selectedTokenId` state correctly, but nothing ever told the token's Pixi sprite to actually redraw its selection ring - `selectedTokenId` was only ever read inside the render function, never watched. It happened to look like it worked in earlier screenshots because *other* events (a drag, a scene reload) coincidentally re-rendered tokens afterward; a bare click, tested directly for the first time this pass, revealed it never worked on its own. Fixed by re-rendering the relevant token(s) from the same watcher now driving the toolbar's position.
3. Hiding a token from players broadcast a `token:deleted` event to the *entire* room over the WebSocket - including the GM's own connection. The GM performing the hide watched their own token, and its whole floating toolbar, vanish along with it. The fix needed a genuinely role-aware broadcast (`broadcastToSceneByRole`, keyed off each connection's stored campaign role) rather than the existing all-or-nothing `broadcastToScene`: a GM always gets the true state: a player only gets what they're allowed to see. Token creation had the identical latent gap (a hidden token's creation was never broadcast to anyone, including a second GM's own tab) and got the same fix.

A fourth issue was caught before it shipped rather than after: the Token Browser drawer was first built with a full-screen modal-style backdrop to catch outside clicks, copied from the existing modal pattern. That silently blocked every drag event from ever reaching the canvas underneath - the exact interaction the whole feature exists for. Fixed by dropping the backdrop's pointer-capture entirely (`pointer-events: none` on the shell, `auto` only on the drawer itself) and closing only via its own button or Escape, since a drawer that has to coexist with dragging onto what's behind it can't also claim the whole screen for click-to-dismiss.

**What I'd change next time:** bug #2 is the one worth remembering hardest - "it looked right in a screenshot before" is not the same claim as "it works," and the only way to tell the difference is to test the exact interaction in isolation (one click, nothing else happening around it) rather than as part of a longer scripted flow that has other side effects doing the work by accident.

**Next step:** Stage 3 per the brief - wall types and draggable nodes, real fog tools, token vision, a layers popover, and map annotations/objects.

### 2026-08-23 — Stage 3: walls that mean something, fog a GM can actually work with

**Problem:** Stage 3 per the brief - wall types with real movement/vision consequences and draggable nodes, manual fog tools, a GM vision preview, and a layers popover.

**Choice and why:** walls gained a `type` (solid/door/window/terrain/invisible) and a `doorOpen` flag, both defaulting so every wall placed before this pass keeps working as a plain solid wall with no migration needed. The interesting design question wasn't the data model, it was blocking behaviour: walls have only ever affected *vision* (`computeVisibleCells` in the rules engine already existed); nothing had ever blocked *movement*. Rather than build a new system, `isMovementBlocked` reuses the exact same segment-intersection primitive vision already used, just filtered by a different predicate (`blocksMovement` vs `blocksVision` - a window blocks the former, not the latter; a door blocks both only while closed). It only applies to a *player's* move - a GM routinely needs to drop a monster behind a closed door without fighting their own token's collision. Fog tools needed one new endpoint, `PATCH /api/scenes/:id/fog`, that does a full replace of `revealedCells` - the client computes the desired cell set (drag-reveal, drag-hide, reveal-all, reset) the same way a token's automatic vision reveal already does, so the server doesn't need its own rectangle/geometry logic for what's fundamentally a GM authoring action.

**What happened - three more bugs only surfaced by actually clicking through it:**
1. Blocking real player movement exposed a UI gap that never existed before: a *rejected* move (wall in the way) never gets a `token:moved` confirmation, so a dragged token sprite was left visually stuck at the invalid drop point - the underlying data never changed, but nothing ever told the sprite to snap back. Fixed with a short timeout after sending a move: if the token's data position still hasn't changed, re-render it from that data.
2. Pressing Escape stopped working immediately after clicking any checkbox (toggling a door's "Open" state, for instance) - the keyboard handler's "don't hijack keys while the user is typing in a text field" guard treated *any* focused `<input>`, including checkboxes, as "typing." A GM who just opened a door and then hit Escape to close the panel found nothing happened. Fixed by only treating actual text-entry input types as "typing."
3. The GM's own fog view was either fully invisible (the old behaviour) or, once given a faint reference tint so the Fog tool would be usable at all, too faint to actually read - a revealed rectangle and the surrounding fog were only distinguishable with contrast boosted 3x in an image editor, not at the table. Bumped the GM-only tint from barely-there to something a glance can actually parse, while a player's fog stays exactly as opaque as before.

A fourth issue was cosmetic but would have read as a real bug: selecting a wall opens a floating edit panel that isn't scoped to the Walls tool being active, so switching straight to the new Fog tool left the wall panel and the fog panel stacked on top of each other in the same spot. Fixed by clearing the wall selection whenever the tool changes away from Walls.

**What I'd change next time:** bug #2 is worth a general rule, not just a note for this feature - "is the user typing text" and "does this element happen to be an `<input>`" are not the same question, and conflating them silently breaks every keyboard shortcut for as long as *any* checkbox anywhere on the screen has focus. Worth grepping for the same pattern anywhere else keyboard shortcuts get gated.

**Next step:** Stage 4 per the brief - targeting (already has a start: tokens can be marked targeted from Stage 2's per-token toolbar, with its own red ring, kept deliberately separate from *selection*), Combat/Chat tabs, and wiring a character's action into a roll → damage → HP update → chat card chain. Objects/drawings (map annotations, stickers, chests/traps/markers) is the one piece of Stage 3 explicitly not attempted this pass - it's a genuinely new scene-entity system, not an extension of walls/fog/tokens like everything else in this entry, and deserves its own pass rather than being squeezed in at the end of this one.

### 2026-08-23 — Stage 4: attack rolls without inventing a weapon system

**Problem:** the last stage of the brief - targeting, Combat/Chat/Journal tabs, and wiring a character action through to a roll, a hit/miss call, damage, and an HP update.

**Choice and why:** the honest constraint driving this whole stage: there is no weapon, item, or spell data anywhere in the compendium yet. The brief's own example ("Hero → Goblin Scout, Longbow, Attack: 18+7=25, HIT, Damage 6+4=10 Piercing") names a specific weapon with a specific attack bonus and damage die - none of that exists as real data, and it explicitly says not to fake systems that don't exist. So the attack/damage flow is generic rather than weapon-specific: a GM or player types an expression (`1d20+7`), the *server* rolls it (never trusted from the client, same pattern as every other roll in this app) and compares it against the target token's real, computed AC when the target is linked to a character - `loadCharacterSheet`, already used by the character-sheet API, was the only thing needed for that. A hit exposes an inline damage-expression input; applying it calls the same GM-or-owner HP-editing path that already existed on `PATCH /api/characters/:id`, just reached through a new roll-and-apply step instead of a raw form field. Targeting itself needed no new work this stage - it was already built in Stage 2's per-token toolbar (the red ring, kept deliberately distinct from the gold selection ring) and just needed a UI to actually use it from.

Advantage/disadvantage got added to the dice engine itself (`rollDice(expression, mode)`) rather than faked in the UI by rolling twice client-side - it only has defined meaning for a single d20 check, so it's silently a no-op on anything else. The sidebar became three tabs (Combat/Chat/Journal) instead of two stacked cards, and Journal is the existing `JournalList` component moved in wholesale, not rebuilt - there was already a real journal system from an earlier session, it just wasn't reachable from inside the VTT.

**What happened - verified end to end with a real character, not a stub:** built an actual Akkedis Fighter through the character wizard, linked it to a token, and ran the full chain live: selected an attacking token, targeted the character-linked one, rolled `1d20+100` (a guaranteed hit) and watched it correctly read the target's real AC (12) and print `HIT`; rolled `1d4` damage and watched the character's actual `currentHp` drop by exactly that amount, both in the chat card (`11 HP → 7 / 11 HP`) and live on the token's HP bar on the canvas. No part of that path used placeholder numbers.

**Visual result:** the newest map-2 capture shows how the four redesign stages now fit together as one workspace. The left side keeps two scenes visible with distinct thumbnails. The map owns the centre, with the vertical Select/Pan/Measure/Ping/Walls/Fog/Tokens rail on top of it, a Layers control in the opposite corner, and camera controls kept low and out of the way. The right column no longer tries to show everything simultaneously: Combat, Chat, and Journal are tabs, Chat is active, and dice rolling has become a small popover rather than a permanently expanded form.

Two small controls say a lot about the product becoming usable for a GM. “Preview as Player” makes fog and hidden-state authoring testable without opening another account, while Scene Settings keeps preparation tools separate from moment-to-moment play. The new Fog tool also gives manual visibility work an explicit home instead of hiding it inside general scene configuration.

The screenshot keeps one unresolved camera question visible: this map is much smaller than the logical grid, so Fit presents the entire scene and leaves most of the canvas as empty squares. That behaviour is internally consistent and useful while placing walls, fog, or tokens beyond the artwork, but it may not be the view a GM wants when beginning play. The existing Fill and 100% options help, though a dedicated “fit artwork” action still looks worth testing.

**Obstacle or surprise:** the two most useful bugs this stage were in the *test scripts*, not the product, which is itself a small data point - the systems held up, the harness didn't:
1. My first pass attacked the token with no linked character (nothing to compare AC against, by design) and then acted surprised the damage-apply input didn't appear - that's the honest "no AC, no hit/miss call" behaviour working exactly as specified, not a bug to chase.
2. My token-picking helper only ever varied the click point vertically from screen centre; the actual token sat off-centre horizontally by more than that vertical search ever covered, so it kept missing every token. Same root cause as the earlier stage's version of this problem - a screen-space assumption that doesn't hold once the map is panned/zoomed - fixed the same way: search a 2D grid of candidate points instead of a line, verified by the toolbar actually appearing.

**What I'd change next time:** the "generic expression, real target data" pattern this stage landed on is probably the right shape for as long as Crooked Moon's weapon/equipment data stays untranscribed - worth reusing rather than reinventing once spells or a real attack-bonus-from-weapon calculation eventually need the same architecture.

**Next step:** this closes the redesign brief's four staged phases. What's left and known-incomplete: map objects/drawings (Stage 3, explicitly deferred), a monster compendium (Token Browser's Monsters tab has real infrastructure and zero data behind it), and everything downstream of a real attack-bonus/weapon system once that data exists. Before another structural redesign, the current tabletop should be exercised with a populated scene in both GM and player preview modes; the remaining problems are increasingly about real play states rather than missing panels.

### 2026-08-23 — Fit was fitting the wrong thing

**Problem:** a precise bug report from actually looking at the screen, not just reading a diff - Fit still left an uploaded map occupying a small fraction of the viewport, surrounded by dark empty space, no matter how big the map itself was.

**Root cause:** `sceneBounds()` - the function every one of Fit/Fill/100% based its camera math on - computed bounds as *the union of the map image and the configured grid*, always taking whichever was bigger. The default grid (30x20 cells at 50px) is 1500x1000px; a real uploaded map is very often smaller than that. So Fit was correctly fitting "the map plus a mostly-empty 1500x1000 world" - just not the thing anyone actually meant by "fit the map." Worth noting for the pattern, not just the fix: this bug shipped in the *same* grid-alignment pass, weeks before, that first added the map/grid distinction at all - `sceneBounds()`'s union-of-both design was deliberate at the time (fitting either a small map on a big grid or a big map on a small grid), but nobody had actually looked at the small-map-on-default-grid case with a real screenshot until now.

**Fix:** replaced it with `mapBounds()` - the map image's bounds alone (falling back to the grid only when there's no map to fit to at all). Fit now computes `min(viewportW/mapW, viewportH/mapH)` with ~32px padding, uncapped below 100% *and* uncapped above it - the previous code technically already allowed zooming past 100% (`MAX_ZOOM = 4`), so a small map now correctly reports something like 151% instead of being stuck small because the bounds it was measured against were wrong, not because of any clamp. Fill and 100% got the same bounds fix, both still centred on the map rather than the world origin. As a second, related fix: the grid layer now clips its drawn lines to the map's own bounds when a map exists, instead of tiling out across the full configured grid regardless of the map's size - the effect the last screenshot's biggest complaint was actually pointing at, a grid-lined void surrounding a small centred map.

**Verified, not just unit-tested:** built five scenes from scratch (320x320 square, 2400x1800 very large, 480x960 portrait, 1280x640 landscape, 800x800 square) and screenshotted Fit/Fill/100% for each. Small map: Fit 151%, Fill 276% - confirms zooming past 100% actually works, not just permitted in theory. Very large map: Fit 27%, filling the viewport edge to edge with only the intended padding. Portrait and square maps correctly came out height-constrained and centred; landscape width-constrained. No scene showed the old symptom (a small map adrift in a large dark grid).

**What I'd change next time:** this is the second bug this project has shipped where a *composite* bounds calculation (map ∪ grid, in both this bug and the earlier grid-offset one) was individually reasonable for each input but wrong for the common case once actually looked at on screen at realistic proportions - "take the union/max of two things that can each independently be arbitrarily large" is a pattern worth being suspicious of on sight, not just after a user reports it.

**Next step:** per this correction, layout/camera work stops here - next up is the token-on-map experience the user flagged as the next visible thing to polish (already substantially built in Stages 2-4: selection ring, HP bars, targeting, contextual action HUD all exist and are tested) - re-verify it now that the camera actually frames the map correctly, since several of those features were only ever screenshotted against a tiny mis-fitted map.

### 2026-08-23 — Nine real monsters, and a license the project had been quietly relying on

**Problem:** the Token Browser's Monsters tab had real infrastructure and zero data behind it since the last stage - "the Crooked Moon bestiary hasn't been transcribed into rules data" was still true. Turned out to be smaller than expected once actually checked: the whole Bestiary chapter is 9 pages (170-178) of a 178-page book, and most of it isn't a monster list at all - it's a Monster Points toolkit (D&D-DMG-style point-buy traits for a Ref to build custom creatures) with only 9 actual named stat blocks at the end, from an Orc Warrior (CR 1) up to Mammon, Prince of Greed, a full CR 20 boss-tier devil with a spell list.

**A find worth its own paragraph:** transcribing that chapter surfaced the rulebook's own license section, which this project had apparently never read closely before - the "Licensed Chapters" (Species, Classes, Combat, Equipment, Spells, Bestiary, and several others - effectively everything this project has been transcribing all along) are released under CC-BY-4.0 with a specific required attribution statement, explicitly excluding lore/setting text and art. Nothing in the repository stated that attribution anywhere. Added `NOTICE.md` at the repo root with the exact required statement before doing anything else - small, purely additive, and it was overdue given how much of this project is already built from that license.

**Choice and why:** followed the existing wiki-to-rules-*.ts pattern exactly - transcribe into the wiki first (a property table per monster matching the source stat-block fields, plus labelled prose sections for Attacks/Features/Traits and Feats/Skills/Equipment/Strategy/Monster Points/Spells), then a parser script converts it to `rules/legacy/monsters.json`, loaded by the same generic `seed-rules.ts` that already handles species/classes/backgrounds - no new loading code needed. Unlike those three, monsters don't grant a player character anything by choice, so there's nothing meaningful to parse into Grants/Choices - everything just lands as reviewable structured text in `data`, the same "don't force ambiguous prose into a mechanical effect" principle the species converter already established.

**What happened:** the parser's label-matching regex assumed a bold label was just letters/spaces (`**Features:**`, `**Skills:**`, etc.) - which covered 8 of the 9 monsters fine, but Mammon's own section is titled `**Spells (Arcane, Fire):**`, and the parenthetical silently broke the match. Not an error, not a crash - the regex just moved on to the next label it *did* recognize, and Mammon's entire spell list (six fully detailed spells including a CR-20-appropriate Fire Storm and Counterspell) quietly vanished from the compendium entry with no signal anything was wrong. Caught by actually inspecting the parsed JSON output per-monster rather than trusting "the script ran without errors." Fixed by widening the label match from a whitelisted character class to "anything up to the last `:**` on the line."

**What I'd change next time:** this is the same shape of bug as the wall-type-default one a few entries back - a regex or type that's *correct for every case tested* is not the same claim as *correct*, and the only way to close that gap is checking output against every real input, not just the ones that happen to be simple.

**Next step:** the Monsters tab now shows all 9 creatures with real names, sizes, and creature types pulled straight from the stat blocks (verified live via Playwright: `Orc Warrior - Medium Fire`, `Hunter Oni - Large Giant, Fey`, `Mammon, Prince of Greed - Medium Devil`, etc.). Drag-and-drop and auto-placement onto the map, already built in Stage 2, work identically for these as they do for NPCs - nothing else needed changing. Still open: no monster tokens have been battle-tested in an actual combat/targeting/attack-roll flow yet (Stage 4's attack system was only verified against a player character's AC).

### 2026-08-23 — Animated dice, without letting an animation library make up numbers

**Problem:** a request for dddice-style 3D physics dice, referencing dddice.com's own hosted rooms as the visual target.

**Choice and why:** dddice itself turned out to be a hosted SaaS - its JS SDK needs an account and an API key, and every roll would depend on their servers being up. That's a real external dependency this project doesn't have anywhere else (every roll today is computed by *this* server, from `apps/server/src/rules/dice.ts`, and broadcast to the room - nothing about dice currently leaves the app's own infrastructure). Found `@3d-dice/dice-box` as the self-hosted MIT alternative with the same visual style, but its own GitHub issue tracker confirmed the maintainer hasn't built forced/predetermined results yet - it only knows how to roll a genuinely random result itself. That's a real problem for this app specifically: every roll here is already server-authoritative (chat rolls, attack rolls, damage rolls - established policy since early in the WebSocket work), so a dice animation that lands on its *own* random number, independent of the number the server already computed and is about to display in the log, would mean the tumbling dice and the reported result could visibly disagree.

Used `@3d-dice/dice-box-threejs` instead - an older sibling package in the same project family, specifically forked to add forced-result notation (`Box.roll("2d20@13,6")`), still MIT, still fully self-hosted (Three.js + Cannon-es physics, no API key, no external service). Its own README states plainly why it exists: "this project was forked for it's predeterministic rolling capability."

**What happened:** the package ships no TypeScript declarations and thin docs, so its actual API (constructor takes a CSS selector plus config; a separate `async initialize()` must run before the first roll; `roll()` returns a promise resolving when the physics settles) was read directly out of the installed package's own minified source rather than trusted from the README summary alone - worth doing given the docs turned out to be incomplete on at least one point (the `assetPath` config option isn't mentioned in the README's config table at all, only discoverable by grepping the bundle for where texture/sound URLs get built). Loaded lazily via dynamic `import()` on the first actual roll - confirmed in the production build output as its own 545KB chunk, separate from the main GameView bundle, so nobody pays that cost until a roll happens.

**Verified, not just typechecked:** rolled `2d20` through the existing chat dice popover and watched the physics-animated dice actually land - the two rendered 3D dice showed 13 and 6 on their top faces, matching the chat log's server-reported `[13, 6] = 19` exactly. Confirmed the auto-hide fires (component fades out ~2.2s after the roll settles) by polling its active state on a timer rather than guessing a fixed wait - the first test script's own wait was too short and looked like a bug until timed properly; the real end-to-end time (asset lazy-load + physics settle + hide delay) is closer to 5-6 seconds on a roll's first use in a session, faster after the box is already initialized.

**What I'd change next time:** "check the maintainer's own issue tracker before picking a library for a specific feature" is now a repeated, useful habit this session - the flagship, better-known package would have been the wrong choice here, and the only way to know that was reading the actual GitHub issue rather than the marketing page.

**Next step:** dice now animate for every connected player on chat rolls, attack rolls, and damage rolls alike, all still server-authoritative. Not yet wired: the dungeon-turn-adjacent mechanics research from earlier in this session (usage dice, Power Roll, Tier/Doom) that turned out to belong to a different, unrelated game and was explicitly ruled out - worth remembering if "roll animation" ever gets requested for a mechanic that isn't actually in the original rulebook.

### 2026-08-23 — From map tools to a play console

**Problem:** the redesigned VTT could author scenes and resolve a generic attack, but it still placed most of the player's moment-to-moment character context elsewhere. During play, selecting a character should answer immediate questions—what can I do, how many actions remain, what am I carrying, and what can I reach—without leaving the map.

**Choice and why:** added a persistent action bar beneath the canvas and an Inventory tab beside Combat, Chat, and Journal. The action bar uses the real Crooked Moon action economy: three Actions and one Reaction, with quick actions for Stride, Step, Strike, Parry, Potion, and Spell. Selecting Strike opens the existing combat flow rather than creating a second attack system. The header also brings the most common scene controls—grid distance, snap state, and layers—into view without reopening Scene Settings.

The inventory panel establishes the intended physical shape of equipment: equipped slots, quick-access belt slots, a backpack, charges, and Bulk. Two rules behind that presentation are real and sourced from the book: normal carrying capacity is `6 + Strength` Bulk with a hard maximum of `10 + Strength`, and many tools track charges. The actual items shown are deliberately demo state, however. Characters do not yet have a persistent inventory model or item API, and rearranging these slots currently lasts only in the browser component.

The same boundary applies to the action pips. Their costs match the book, but remaining AP and Reaction are local UI state, reset when the round or selected character changes. They are not yet server-authoritative turn resources. Calling this out matters: the screenshot looks increasingly complete, but visual completeness must not be allowed to disguise which systems survive a reload or synchronize to another player.

**Visual result:** this is the first capture with several different token types placed together on a real map—Wolf, Ash Cultist, and a player token—inside a partially explored fog shape. The VTT now reads less like a set of scene-editing tools and more like a session console. Scene thumbnails remain on the left, the canvas holds the centre, and the right rail is now character-aware: Inventory is active but honestly reports “No character selected” until a linked token is chosen. Across the bottom, the empty character summary and full AP/Reaction pips make the selection dependency equally visible instead of silently showing invented character data.

The screenshot also demonstrates why populated visual checks are more valuable than empty ones. Fog, tokens, labels, the map boundary, camera framing, and the surrounding controls can finally be judged together. The map is now correctly fitted to its own artwork rather than the larger logical grid, fixing the empty-space problem documented in the previous captures, while unexplored cells remain meaningfully dark.

**What I'd change next time:** visual prototypes for gameplay state should carry an explicit implementation label while they are local-only. A small “prototype” marker on Inventory and AP tracking would make the boundary obvious to testers without requiring them to read source comments or this build log.

**Next step:** turn one of these two convincing prototypes into durable game state. Persistent inventory is the larger vertical slice—item compendium data, character inventory storage, equipment effects, API permissions, and live updates—while server-authoritative AP tracking is smaller but depends on clarifying exactly when turns begin, end, and reset. Either should be completed end to end before adding more action-bar buttons.

### 2026-08-23 — Making inventory feel carried, not queried

**Problem:** persistent inventory was working, but every slot had nearly the same visual weight. An empty backpack looked like a database grid, while a sword or torch had to compete with dotted placeholder boxes for attention.

**Choice and why:** kept the existing inventory API and slot model, then rebuilt the presentation around the physical loadout. Eighteen curated Game-icons.net SVGs now cover the current weapons, armor, tools, supplies, and containers, with a neutral crate fallback for free-form item names. Empty slots fade into the charcoal surface; occupied slots receive stronger artwork and borders; equipped items use gold emphasis; quick-access items get a warmer treatment. Lucide icons handle interface-only actions such as add, remove, empty state, and overflow controls so fantasy artwork and application controls remain visually distinct.

Slots now show only what is useful at a glance: item name, Light/Bulk value, and charge state. Hovering exposes a compact native summary, while clicking opens the existing item inspector for Bulk, charges, AC bonus, Use, and Drop. Dragging between Equipped, Quick Access, and Backpack highlights a valid destination in gold and persists the swap through the existing backend.

**Boundary kept explicit:** the requested richer item card includes description, price, traits, and quantities, but those fields do not exist in the current inventory schema or an item compendium yet. They were not invented for the visual pass. Likewise, an equipped Longsword does not automatically rewrite Strike until weapons have real damage, trait, handedness, and proficiency data. The interface is ready for those connections without pretending they already exist.

**What happened:** the frontend build stayed clean after adding `@lucide/vue`; the initially installed `lucide-vue-next` package immediately reported itself deprecated, so it was removed and replaced with Lucide's current official Vue package before any UI code depended on it. The Game Icons artwork was vendored locally, given transparent backgrounds, and attributed by author in `NOTICE.md` under CC BY 3.0.

**Next step:** transcribe the equipment catalog into real item definitions with stable icon IDs. That unlocks the detailed hover card and lets equipped weapons, armor, focuses, and consumables connect to Strike, AC, spells, and quick-use actions from authoritative data rather than label matching.

### 2026-08-23 — The campaign page becomes the table's front door

**Problem:** the campaign details page was still a directory of data: a name, a few small party cards, a current quest, and long management sections. The new mockup asked for something more useful at game time—a live lobby where friends can see who is present, which characters are coming, whether everyone is ready, what scene is active, and whether the session is live before opening the VTT.

**Choice and why:** rebuilt the page around three real layers of state. Campaign session status (`offline`, `live`, or `paused`), its start time, and current scene now persist in SQLite through migration `0010` and a GM-only session endpoint. Campaign-lobby presence and ready flags travel over a dedicated authenticated WebSocket so two open browsers update each other immediately. Party cards come from the existing campaign characters, including their real HP, MP, AC, proficiency bonus, portrait, owner, and class levels. The activity panel combines actual journal entries, quest updates, and member join dates instead of manufacturing a convincing-looking history.

The page now works as a table front door: a dark-fantasy campaign header, Start/Resume and Open VTT actions, a shared party roster with empty-character slots, live presence, ready controls, session management, current-scene context, activity, and the existing quests/journal/NPC/member tools below it. Campaign members can now read the full party roster while the separate character mutation routes still restrict editing to the owner or GM—the useful distinction is between seeing your companions and being allowed to change their sheets.

**Boundary kept explicit:** “Connected” currently means the member has this campaign lobby open. It does not yet merge connections from the VTT scene socket, character sheet, or other browser locations into a single global presence service, so the interface honestly labels connected members “In Campaign Lobby” rather than pretending to know more. Ready state is also deliberately ephemeral: it resets when the lobby WebSocket disconnects, which fits pre-session readiness better than storing yesterday's answer forever.

**What happened:** the first full test run exposed one intentional permission change as an outdated test: it still expected a player to receive only their own character from the campaign roster endpoint. That was correct for the old details page but incompatible with a shared lobby. The test now asserts both party members are visible, and a new test covers the more important boundary introduced here—players cannot start, pause, or end a session, while the GM's session state survives a fresh request. The WebSocket-heavy tests could not bind to localhost in the restricted test sandbox (`listen EPERM`); the ordinary API suite and new lobby tests pass, and both frontend and backend production builds compile cleanly.

**Next step:** unify lobby presence with VTT presence so the campaign page can accurately say “In VTT” or “Viewing Character Sheet,” then persist a selected campaign character per member rather than inferring it from whichever character they own. That would make multi-character players and observers unambiguous without weakening character permissions.

### 2026-08-23 — Turning the compendium into a book without turning it into a prop

**Problem:** the compendium worked, but it looked like the rest of the application's dark card dashboards. The new visual brief asked for an old leather-bound field manual: parchment spreads, physical category tabs, entry previews, multi-page articles, and actual page deformation. The dangerous version of that redesign would have been a beautiful static mockup that quietly discarded the search, routes, and real rules data.

**Choice and why:** kept the existing compendium API and `CompendiumEntry` records untouched, and rebuilt only the reading surface. StPageFlip (`page-flip`) now owns the restrained 650ms page bend, drag/swipe handling, shadows, desktop spreads, and portrait fallback. Vue still owns the contents of each page: the same live entry collection drives search, category counts, result selection, previews, and full articles. Both `/compendium` and `/compendium/:type/:slug` now render the same book component, which preserves deep links without sending full entries back to the old card-based article view.

The full-entry renderer is deliberately type-tolerant. It starts with the entry description, turns `properties` into an inked table, renders feature/path-like arrays as named sections, includes primitive rule fields, and carries grants and choices onto later pages. A simple content-weight pass groups those sections into multiple parchment pages rather than hiding an enormous scroll region inside one fake sheet. That lets the nine monster records, backgrounds, species, and classes use the same engine while still displaying the structure already present in their data.

**Visual result:** the compendium now sits inside a worn dark-leather frame against the charcoal application shell. Warm parchment, uneven edge shading, a central book shadow, brass-toned borders, protruding category tabs, entry emblems, drop caps, page numbers, and fabric bookmark ribbons create the old-manual silhouette without importing unlicensed artwork. Search remains an ordinary responsive input, results remain buttons, and accessible Previous/Next controls plus left/right arrow keys mean nobody has to perform a precise page drag.

**Boundary kept explicit:** saved-entry ribbons use browser local storage because no per-user favorites table or API exists yet. They survive reloads on that browser but do not synchronize between devices. The optional closed cover was also deferred; starting open gets the core browse/read loop working before adding a ceremonial animation in front of it. Item actions such as “Add to Character” remain absent because the compendium still has no authoritative item catalog connection for that operation.

**What happened:** StPageFlip's npm package ships usable JavaScript but no TypeScript declaration file, so the first production build failed even though the browser code was valid. Added a narrow local declaration covering only the constructor, settings, page-update methods, flip controls, and event used here rather than declaring the whole dependency as `any`. A second integration detail mattered more: StPageFlip physically moves the supplied page elements into its own rendering block, and its `destroy()` method removes the root element. Reinitializing the engine after every selected entry would therefore tear Vue's book node out of the page. Dynamic content now uses the library's intended `updateFromHtml()` path and preserves the same engine/root.

**Next step:** exercise the book visually with the largest class and monster entries, then tune the section-weight pagination where a real table or unusually long feature lands near a page boundary. After that, a hard leather cover can be added as page zero without changing the working search-and-read architecture underneath it.

### 2026-08-23 — Fixing a silent class-parser undercount (11 of 12 classes had a missing subclass Path)

**Problem:** the 12 class wiki pages were machine-transcribed from the OCR'd sourcebook using a Python extraction script, but Fighter — the one class already hand-transcribed as a trusted reference — has 10 subclass Paths, and the script only found 9. Since the parser's Path-boundary detection relies on counting exactly 4 CL-tagged features (CL 3/7/13/19) per Path before declaring a boundary, an undercount doesn't just drop a feature, it can drop an entire Path.

**Choice and why:** traced it instead of re-running with tweaked heuristics blind. Fighter's Pike-man Path has a CL19 row ("Hundred Spears strike") that, unlike every other CL row in the book, has no double-space gap between its name and description — the OCR ran the whole line together as one column. The strict `name<gap>desc` regex silently failed to match it, so the parser kept scanning for a 4th feature past the Path boundary, ate the next Path's name line ("Death-knight") and stole its CL3 feature to pad Pike-man back up to 4 — a real Path (Death-knight, minus its first feature) then got misdetected as starting from its CL7 row instead. Fixed by loosening the CL-row match to only require a number and *some* whitespace, falling back to "whole rest-of-line is the name, description starts on the next physical line" when no double-space split exists. Separately fixed a real span-boundary bug: Weaver (the last of the 12 classes) had no marker between its own last Path and the top-level "Multiclass" chapter heading, so the parser was swallowing "Multiclass" as if it were a 14th Weaver Path — same fix pattern as the earlier Yami/Extended-Species species bug, truncate the span at the literal heading text.

**What happened:** Fighter's script output (not written to disk — Fighter is skipped since it's the hand-done reference) now shows exactly 10 Paths matching the trusted file. All 11 other classes were regenerated, re-parsed via `wiki-to-rules-classes.ts`, and reseeded; the compendium now serves 12 classes, up from checking in 9-or-fewer Paths worth of subclass data (a couple of classes still occasionally mis-split a lone garbled Path name from wrapped prose — flavor-text quality issue, not a count/boundary bug, deferred since Paths aren't wired into any live mechanic yet).

**Lesson:** don't trust a heuristic parser's boundary-detection logic just because the total row/feature counts look internally consistent (9 paths × 4 features each looked "clean") — cross-check against one known-correct hand transcription before trusting it across a whole content type.

### 2026-08-23 — Rebuilding inventory around a physical Hands/Belt/Backpack model with wounds

**Problem:** the inventory panel modeled carried gear as a generic 5-slot "Equipped" row (weapon/shield/armor/focus/other) plus Quick Access (6) and Backpack (15) - a conventional RPG equipment grid, not the game's actual physical model. The real design (confirmed against a reference spreadsheet the user later provided) is: exactly 2 Hands, 4 Belt, 10 Backpack, plus a Stamina resource and a mechanic where taking a wound permanently disables one specific Backpack slot rather than just reducing a carry-capacity number.

**Choice and why:** replaced the slot ID scheme outright (`hand:0-1`, `belt:0-3`, `backpack:0-9`) rather than keeping the old `equip:*` slots around unused - AC's armor bonus previously summed only `equip:armor`/`equip:shield`, so with those slots gone `loadArmorBonus` now sums every inventory item's `acBonus` regardless of slot (a shield held in a Hand still grants its bonus; nothing enforces that only "armor-like" items carry one, matching how the rest of this build already trusts freeform item data rather than a real item catalog). Wounds are tracked as `characters.woundedBackpackSlots`, a JSON array of slot indices, not a new table - it's small, per-character, and the existing `revealedCells` column on scenes already established that pattern for this codebase. A wound that lands on an occupied slot doesn't delete the item: `dropInventoryItemToScene` moves it into a new `scene_dropped_items` table at the character's own token position in whatever scene the wound happened in, so it becomes real, pickup-able world loot - rendered on the map as a small marker beside the token (reusing the exact Container-in-a-Map/`cellToPixel` pattern `renderToken` already established, just simpler). Picking it up is a real POST that validates the destination slot isn't already occupied or wounded before moving the row back into `character_inventory_items`.

**What happened:** built and end-to-end verified via direct API calls (wound an occupied slot → item drops at the token's exact position → re-wounding the same slot 409s → picking into the wounded slot 400s → picking into a valid slot succeeds and the item reappears in inventory → healing clears the wound → a voluntary drop of a Hand item removes its AC bonus). Screenshotted the rebuilt panel and the wound-picker modal via Playwright against the live dev server - matches the physical layout, and the dark blood-red "WOUNDED" slot treatment is unmistakable at a glance rather than a small badge on an otherwise-normal slot.

**Boundary kept explicit:** the spec asked for literal HTML5 drag-and-drop between the map canvas and the inventory panel (Backpack↔Ground). Pixi renders to WebGL, not DOM nodes, so native drag-and-drop across that boundary is materially harder to wire reliably than within the DOM-only inventory panel (which still drags normally between Hand/Belt/Backpack). Ground interaction is button-driven instead - a "drop to ground" icon in the item inspector, and a click-to-open Inspect/Pick-Up popover on the map marker - same functional outcome, deliberately not the literal gesture.

**Stamina:** The original rulebook has no "Stamina" resource anywhere in the source text (confirmed via grep) - it's a house-rule resource added to match the reference spreadsheet, tracked exactly like Favor (freeform current/max, GM-adjustable, no formula) rather than inventing rules the book never states.

### 2026-08-23 — Letting a player bring an existing character into a new campaign

**Problem:** a campaign member with no character yet in that specific campaign only ever saw one option: "Choose Character," which always routed to character creation. A player who already owned a character from a different campaign (or an unassigned one) had no way to reuse it - they'd end up creating duplicate characters just to join a new game.

**Choice and why:** added `campaignId` to the character PATCH input so an existing character can be reassigned, restricted to the character's owner (not just anyone who can manage it, e.g. a GM) and validated against real campaign membership the same way character creation already is. The party roster's "Open Slot" card now offers both "Create New" and, when the logged-in user owns at least one unassigned character, "Use Existing" - a small picker modal listing them.

**What happened:** verified end-to-end (a GM invites a player who already owns a standalone character → the player opens the campaign → picks their existing character from the modal → it appears in the party roster immediately, stats and all) via a Playwright screenshot against the live dev server.

### 2026-08-23 — Fixing the book-shaped box

**Problem:** the first interactive-book pass had the right components but the wrong silhouette. StPageFlip sized the parchment spread while the surrounding leather frame independently stretched to the viewport, leaving a large brown void below shorter pages. At a glance it read as two beige web panels inside a container, not a physical object.

**Choice and why:** made the cover follow the useful spread height and reserved only a narrow strip beneath it for the page block. That strip uses layered, slightly irregular repeating lines to suggest stacked paper. The remaining depth is now purposeful: a near-black textured leather cover, embossed inset border, brass corner fittings, a projecting clasp, and a focused center-binding shadow. None of this is a baked screenshot; the parchment remains semantic HTML and the page engine still bends the actual content.

Typography was increased across the index, preview, and full articles, which meant reducing the visible index from nine cramped entries to seven readable ones per page. Results now read as a dotted rulebook index instead of cards. The search field looks printed into the parchment, tabs use uneven clipped silhouettes and protrude on hover, the full-entry action became an illuminated plaque, and Previous/Next controls now live on the leather immediately beside the page edges. Paper gained restrained foxing, fibers, uneven edge tone, irregular clipping, and a center curvature overlay while keeping the text area clean.

**What happened:** this was chiefly a proportions problem, not a missing-decoration problem. Adding more texture before fixing the independently-sized frame would merely have produced a richly textured empty box. The production build remained clean after restructuring the cover hierarchy and adding the physical hardware elements.

**Next step:** capture the revised object at desktop and narrow portrait widths with real long entries. The content-weight paginator still estimates page capacity from text and row counts, so the larger typography makes visual checks against the longest class progression and monster features especially important.

### 2026-08-23 — One volume, not sixty-eight separate books

**Problem:** the page-turn animation worked, but the book only contained the index, preview, and whichever single entry was selected. Reaching the end of that article also reached the end of the physical book. That made page turning a decorative way to open one record rather than a way to read through the Compendium.

**Choice and why:** the client now builds one stable continuous page sequence from every real compendium entry. Entries are sorted by the established chapter order—Species, Classes, Backgrounds, Traits, Feats, Spells, Items, Monsters, Conditions—and alphabetically within each chapter. Each entry still goes through the content-weight paginator, but its resulting sheets are appended to the same StPageFlip instance. The first page of a new category carries a chapter label, while finishing an article naturally turns into the next entry and eventually the next chapter.

Search results, bookmarks, deep links, and Read Full Entry now resolve an entry ID to its first physical page and flip directly there. Category tabs do the same for the first available entry in their chapter. During ordinary forward/backward reading, the current page updates the selected entry, active category tab, and URL with `replace` rather than filling browser history with every individual sheet. The index and live preview remain the first spread, so the book still has a useful table of contents rather than opening immediately in the rules text.

**What happened:** the important architectural change was to stop treating `articlePages` as a computed property of `selected`. A new `continuousPages` collection carries the entry, page sections, part number, and chapter-boundary flag for every sheet. That gives every navigation path one shared page-number lookup instead of rebuilding the page engine whenever selection changes.

**Next step:** add an alphabetic/category contents spread for chapters with many entries—especially Backgrounds—so readers can jump deeper than the first page of a chapter without searching, while preserving the continuous physical order now established.

### 2026-08-23 — Stopping the parchment flash between pages

**Problem:** the continuous volume introduced a visible flash during a page turn. Two separate systems were modifying the same visual layers: StPageFlip was transforming them through the spine while Vue's flip callback changed the selected entry, category filter, preview, and route. The parchment also had `clip-path` and filtered drop shadows applied around the animated stack, both of which can force the browser to recompose a transformed layer mid-animation.

**Fix:** a physical flip now mutates only the small current-page counter used by the edge controls. The continuous article DOM stays unchanged for the entire turn. The highlighted chapter tab is derived from that page number instead of rewriting the index filter or selected preview, and deliberate jumps from search, tabs, bookmarks, and deep links still update the route normally. Removed `clip-path` and the parent `filter: drop-shadow()` from the animated sheets; worn edges remain represented by parchment gradients, borders, irregular corner radii, and the stacked page block without asking the compositor to combine clipping, filtering, and 3D transforms at once.

**Next step:** if a particular browser still shows a seam, record which browser/GPU and whether it occurs on dragging or button-driven turns—the remaining cause would then be inside StPageFlip's own portrait/landscape render path rather than Vue changing its pages underneath it.

### 2026-08-23 — Giving character choices their faces

**Problem:** Choose a Species and Choose a Class presented initials or one generic crossed-swords mark, even though the supplied rulebook contains distinct illustrations for every one of those choices. The list was mechanically usable but visually erased much of the identity the book gives Akkedis, Aqua, Fighter, Weaver, and the rest.

**Choice and why:** extracted the illustrations directly from the local PDF's embedded image objects rather than cropping page screenshots. Each rulebook page contains a full-page template image plus separate RGB artwork and transparency mask; the extraction pairs those layers, trims transparent space, and exports a bounded WebP keyed by the same compendium slug the character creator already uses. That produced 39 species and 12 class assets in about 2.1 MB total. The cards and selected-detail panels now resolve artwork through one `choiceArt()` path, so no second data map or backend field was needed.

The scrolling choice grid also received a themed scrollbar: a narrow charcoal track, brass-gold thumb, inset highlight, and brighter hover state, with both Firefox's standard properties and WebKit pseudo-elements covered.

**Boundary kept explicit:** the rulebook's CC-BY-4.0 license covers its licensed rules chapters but explicitly excludes art and pictures. `NOTICE.md` now records that these images came from the user's local supplied PDF and that including them in a working copy is not permission to redistribute or publish them. That needs resolving with the relevant rights holders before a public build ships.

**Next step:** use the same species/class art in the character review and finished character sheet only after deciding whether those surfaces should show the chosen ancestry/class or remain focused on the player's uploaded portrait.

### 2026-08-23 — Typesetting the pages after building the book

**Problem:** the leather, page block, tabs, and flip physics finally read as a physical tome, but the rules inside still looked like a compact data export. Body text and tables were small, sparse pages had no intentional visual rhythm, repeated “continued” titles did not describe what the reader had reached, and text-bearing Previous/Next overlays pulled the composition back toward a web interface.

**Choice and why:** increased full-entry body text to book-reading size, enlarged section headings and tables, and lowered the paginator's page-weight threshold from 1800 to 1500 characters-equivalent so the larger type does not silently overflow the parchment. Continuation pages now take their running header from the first section on that sheet—“Doppelganger — Grants,” for example—instead of repeating a generic label. Sections receive ornamental separators, headers carry a small raven/feather rule, and alternating parchment-tinted table rows give label columns a clear rulebook hierarchy.

Empty space now carries restrained, code-native marginalia rather than licensed illustrations: small feather/raven marks, a rotating handwritten phrase, aged stains and fibers, and a folded page corner. Navigation became two small corner controls attached to the bottom page edges, with accessible labels and the same keyboard behavior underneath. The gutter gained a wider curved falloff plus narrow inner highlights; tabs vary slightly in width and angle, while the clasp gained mounting brackets and layered metal tones so both read as attached physical objects.

**Boundary kept explicit:** all new ornamentation is CSS and typographic symbols. No CROOKED MOON PDF artwork was copied into the Compendium pages; the separately extracted species/class illustrations remain limited to the character-choice work documented in the previous entry and carry their own distribution warning.

**Next step:** visually inspect the most data-dense class progression and the sparsest species entry at normal desktop zoom. The paginator is intentionally heuristic, so those two extremes are the right evidence for whether the new 1500-weight page boundary needs per-section keep-together rules.

### 2026-08-23 — Opening inventory as a field bag

**Problem:** the inventory model had already become real—two Hands, four Belt slots, ten Backpack slots, wounded compartments, persistent swaps, ground drops, pickups, Bulk, and Stamina—but its only complete view was still the narrow right sidebar. The new leather-satchel reference asked for inventory to feel like something a player opens over the map rather than another application panel.

**Choice and why:** reused `CharacterInventoryPanel` instead of creating a second bag inventory implementation. The bottom-HUD Inventory action now toggles a modal in the VTT itself, passing the same selected character, scene, GM permission, and mutation handlers as the sidebar. A small shared revision counter refreshes both component instances after any use, add, swap, drop, or wound, so the bag and sidebar remain views of the same persisted server state rather than drifting local copies.

The overlay is built from real DOM compartments and CSS, not the supplied reference flattened behind click zones. A worn near-black leather shell, top flap, stitched CROOKED MOON plaque, recessed interior, brass fittings, and double-seamed pockets reproduce its physical hierarchy. Existing Hands become two broad upper pockets, Belt remains four medium pockets, and Backpack remains a fixed two-by-five grid. Wounded positions retain their number and API behavior but now show crossed torn seams and dark red damaged leather. Item icons, labels, Bulk, charges, selection, valid-drop glow, inspector actions, Stamina, and the lower Bulk plaque all remain interactive.

**Interaction:** opening dims and softly blurs the map while leaving the VTT visible. The bag uses a restrained 280ms lift/open animation and closes from the same Inventory action, its close stud, outside click, or Escape. None of those paths recreate or clear inventory state.

**Boundary kept explicit:** world loot support was already real before this visual pass—dropping an item or wounding an occupied Backpack slot creates a scene item at the linked character token, and pickup requires an available non-wounded slot. This pass did not invent ground-item behavior or broaden permissions; it exposed the existing system through the new physical overlay.

**Next step:** visually exercise the bag with long item names, ten-charge tools, multiple wounds, and a narrow viewport. The mechanics are shared and compiled; the next useful evidence is whether every compartment remains readable under those populated edge cases.

### 2026-08-23 — Auditing session start/play for both roles turned up a silent-desync class of bug

**Problem:** asked to review "how the game starts and plays" for both the GM and player side rather than a specific reported symptom, so this was a deliberate read-through of the campaign lobby, session control, presence, and combat code paths rather than a targeted fix. Found four real issues, three of them in the same family: state that goes quietly stale with no signal to the user.

**Findings and fixes:**
- **No WebSocket reconnection anywhere** (`GameSocket` and `CampaignPresenceSocket`, the two client-side websocket wrappers for the VTT room and the campaign lobby). A dropped connection - wifi blip, laptop sleep, a dev server restart - was permanent and silent: the raw socket died, `send()`'s `readyState` guard quietly turned into a no-op forever after, and nothing told the player their moves/chat/dice had stopped reaching anyone. Over a real multi-hour session this was going to happen and nobody would know why the table had gone quiet. Both classes now auto-reconnect with backoff (0.5s→15s) and expose a `status`; `GameView` shows a small pulsing "Reconnecting…" badge and refetches scene/combat/dropped-items state on reconnect, since rejoining the room doesn't replay whatever broadcasts happened while offline.
- **"Add to Combat" never actually rolled initiative.** The per-token add-to-an-active-fight flow pre-filled its initiative input with the character's raw initiative *bonus* and submitted that field as-is - the literal turn-order value, not a modifier to roll against. `Start Combat` (the bulk "roll for everyone on the map" flow) has always done this correctly by omitting `initiative` and letting the server roll `1d20 + bonus`; the per-token flow just never matched it. The practical impact: any monster token added mid-fight (no linked character → bonus 0) landed on initiative 0 *every single time*, guaranteed last place, no die ever actually rolled. Fixed by defaulting the field to "let the server roll," only sending an explicit value when the GM types one.
- **A GM starting/pausing/ending a session broadcasts to nobody.** `PATCH /campaigns/:id/session` updated the database and returned the new state to the caller, but any other player already sitting on the campaign lobby page had no way to find out - the presence websocket only ever broadcast ready-toggle events. They'd see a stale "OFFLINE" status and a stale "Party Ready" count until they manually reloaded. Added a `session:updated` event to the same lobby socket and a broadcast call from the session route.
- **Ready-state could get stuck true.** The lobby presence broadcast deduped a user's connections by OR-ing every connection's `ready` flag together (`current.ready || connection.ready`) rather than trusting whichever connection was actually current. A user with more than one live connection - most commonly a stray one left over from a reconnect - could end up permanently unable to clear "Ready" back to false, since the OR always won with whichever connection had ever said true. Fixed by keeping only the most-recently-connected socket per user instead of merging.

**What happened:** all four verified directly against the running dev server rather than by reading the fix and assuming it worked - a small `ws` script that rolled combat initiative 8 times and confirmed the results actually varied (previously the pre-fill bug meant they'd all match the literal bonus), a script asserting a `session:updated` event actually arrives on an already-open presence socket after a PATCH, and a script opening two connections for the same user to confirm the second one correctly supersedes the first's stale `ready:true`.

**Lesson:** a request to "check for errors" across a whole subsystem is worth taking literally as a read-through, not just a fix for whatever's already been reported - three of these four bugs share a root cause (state that changes on the server with no live path back to an already-connected client) that a symptom-driven bug report would likely have surfaced one at a time, if at all, since each individually just looks like "huh, that seems stale" rather than a repeatable, provable failure.

### 2026-08-23 — A displayed but unusable "Campaign Code"

**Problem:** while play-testing multiplayer with a second account in a second browser, a freshly registered account saw zero campaigns despite the campaign page prominently displaying a "⌘ Campaign Code." That code turned out to be purely decorative - `campaign.id.slice(0, 8).toUpperCase()` computed client-side for display, with no endpoint anywhere that accepted it. The only way to join a campaign was the GM inviting an exact email address first; a UI element that looks like a join mechanism but isn't one is worse than not showing it at all.

**Choice and why:** built the missing other half rather than removing the display. `POST /api/campaigns/join` takes the 8-character code, resolves it with a `LIKE 'xxxxxxxx%'` prefix match against the campaign id (case-insensitive - a user will very reasonably type or paste it in lowercase), and adds the requester as a player if they aren't already a member; re-joining with the same code is idempotent (200, not a duplicate-row error) rather than requiring the client to track "have I already joined this." A "⌘ Join Campaign" button next to "New Campaign" opens a one-field modal and routes straight into the joined campaign on success.

**What happened:** verified end to end against the running server - a fresh account starts at 0 campaigns, a wrong code 404s, the real code (typed lowercase, the way a person actually would) succeeds and the campaign appears in their list, and joining twice doesn't error or duplicate the membership - then confirmed the same flow through the actual browser UI with a screenshot of the modal and the resulting navigation.

### 2026-08-23 — Discoverable public campaigns

**Problem:** the join-by-code fix above still requires a GM to hand someone a code out of band. Asked directly to make campaigns browsable the way "the one I'm running" should be - a stranger with an account should be able to find and join an open table without the GM doing anything first.

**Choice and why:** added `campaigns.isPublic`, defaulting to `false` for both new and existing campaigns - visibility is an explicit opt-in a GM sets from a (previously nonexistent, previously just a dead anchor link) Campaign Settings modal, not a surprise default. `GET /api/campaigns/public` is a single joined query over `campaigns`+`campaignMembers`+`users`, grouped in application code into one card per campaign (GM display name, player count excluding the GM, session status) and filtered to campaigns the requester isn't already a member of - joining one belongs in "Your Campaigns," not staying in a discovery list once it's already joined. The "Join" action on a discovered campaign reuses the exact same `/campaigns/join` endpoint from the code-entry flow, just with a code derived client-side from the campaign's own id (`id.slice(0, 8)`) instead of one a human typed - no new join mechanism, just a second way to supply the same input.

**What happened:** verified against the running server - a new campaign starts private and absent from a stranger's discover list; marking it public (GM-only, a non-GM member gets 403) makes it appear with the correct GM name and player count; joining moves it out of discover and into the joiner's own list; re-joining is still idempotent. The browser screenshot of the Discover tab surfaced a second real public campaign already marked public by an earlier session, alongside the test fixture - confirming the feature reads real state rather than only the data the verification script created.

### 2026-08-23 — The campaign page as a real Lobby → Live state machine

**Problem:** the campaign detail page had almost every piece of a real multiplayer lobby (presence, ready toggle, a character card, session status, an activity feed) but presented them as an undifferentiated dashboard rather than a flow. "2/2 connected" next to "OFFLINE" read as contradictory rather than "lobby's full, game hasn't started." Ready was a single global button below the whole roster instead of living on the player's own card. The GM's only session control was a small "Start/Resume Session" button crammed into the hero next to unrelated links, with no visible ready count or scene choice before committing. And the single highest-priority gap: the page had no obvious "enter the game" action at all when no session was live - `Open VTT` only rendered once `sessionStatus !== 'offline'`, which is exactly backwards from what a user actually needs on first landing on a fresh campaign.

**Choice and why:** rebuilt the page around the explicit state machine already implicit in the data (`sessionStatus`: offline → live → paused, plus each connection's own `ready` flag) rather than adding more dashboard tiles. Lobby (`X / Y ONLINE`, from the presence socket) and Session (`NOT STARTED` / `LIVE` / `PAUSED`, from `campaign.sessionStatus`) are now two clearly separate facts in the hero, never one conflated status word. A new `session-control` panel renders one of four framings from the same two facts: GM-before-start (ready count + a real scene `<select>` + Start Session), GM-during (live/paused status + Pause/End), player-before-start (waiting message + ready count), player-during (status + Open VTT) - each is what a person in that seat actually needs to know right now, not a shared generic block. Ready moved onto each player's own card as a real toggle (theirs) or a read-only status (everyone else's), replacing the single button below the roster; a ready card gets a visible green border, not just a text-color chip easy to miss. The party grid switched from a fixed 3-column layout to `repeat(auto-fill, minmax(260px, 1fr))` so 1-2 players don't leave the same cramped-card-in-a-sea-of-emptiness look the original screenshot showed. The secondary tabs (Activity/Quests/Journal/NPCs/Members) now sit behind native `<details>` disclosures - deliberately native rather than a custom accordion, since a closed `<details>` still auto-expands on anchor navigation (e.g. clicking "Invite Player" still jumps straight to the Members form), so nothing that used to work via `#anchor` links silently broke.

**The launch-action gap, fixed separately after review:** a first pass still left `Open VTT` conditionally hidden until a session went live - fine once playing, useless for the very first click on a brand new campaign. Added a single always-present primary action at the bottom of the hero's button stack (`Invite Player` → `Campaign Settings` → the primary action, gold-styled, full width, impossible to miss): `Open Map` normally, `Resume Session` once live. It targets the campaign's current/most-recent scene, or falls through to the scene-selection lobby (`GameLobbyView`) rather than a dead link when the campaign has no scenes yet at all.

**What happened:** screenshotted all three real states end to end against the running server (GM before starting, a player marking ready live via the socket - card immediately shows the green border and "✓ READY", GM after starting with Pause/End and a real connected count) - each matches the state-machine wireframe directly rather than approximately. Also swapped the generic rook `♜` sigil for a raven `🐦‍⬛` and gave the GM a gold-ringed avatar plus a "👑 GM" badge sitting right next to their name in Session Presence instead of a lone `<em>GM</em>` off at the far right of the row.

**Deferred, explicitly out of scope for this pass:** per-user presence location (In Lobby / In VTT / Viewing Character / Idle) beyond the existing connected/offline binary, a lobby chat strip, and campaign artwork upload (the raven emoji replaces the rook as a quick win, but there's no image-upload path for a campaign yet) - each is a real, separable feature rather than a finishing touch on this one.

### 2026-08-23 — A player's own token was invisible under their own fog

**Problem:** reported as "tokens not mapping between user and DM" with two screenshots side by side - the GM's view showed a token clearly placed on the map; the player's view of the identical scene was almost solid black, no token visible anywhere, not even their own.

**Choice and why:** traced rather than guessed. `revealFromToken` (apps/server/src/services/fog.ts) has always correctly no-op'd for a token with `visionRadius: null` - by design, since a monster or prop token shouldn't force a fog reveal. But `placeTokenFromBrowser` in GameView.vue - the only path that creates a token from dragging a party character (or a monster/NPC) out of the token browser onto the map - never set `visionRadius` at all for *either* kind, so it always defaulted to `null`. A player character token with no vision radius never reveals anything, ever - not even the cell it's standing on. Combined with fog rendering *above* the token layer for a real player (`fogLayer` is added after `tokenLayer` in the Pixi child order, and a player's unrevealed cells are fully opaque, not the GM's translucent reference tint), the practical result was a completely black screen that swallowed the player's own token along with everything else. The GM saw the token fine because a GM's fog is never opaque regardless of what's revealed.

Fixed by setting `visionRadius: payload.characterId ? 6 : null` at token creation - `characterId` reliably distinguishes a party-character payload from a monster/NPC one (TokenBrowser always sets it `null` for the latter two), and `6` matches the default already used by the separate "Add Custom Token" form, so this isn't a new number invented for this fix.

**What happened:** every character-linked token already sitting in the dev database - 20 of them, from real campaigns and earlier test fixtures alike - had this exact bug baked in from creation. Backfilled all of them in one pass: set `visionRadius: 6` and re-ran the real `revealFromToken` logic against each token's current position (not just the column - a token that's *always* had null vision has zero revealed cells to its name, so setting the number alone wouldn't have shown anything until its next move). Verified with a fresh end-to-end token placement matching exactly what the browser now sends: player's view went from solid black to a normal revealed circle around their own token on first load, no move required.

### 2026-08-23 — A real item catalog, currency, and the start of a wired-together economy

**Problem:** asked to work through a 30-item wishlist for the inventory system, told explicitly to ground it in the actual rulebook rather than invent generic RPG features. The book turned out to have a full Equipment chapter - real weapon/armor/gear tables with prices, damage, bulk, and a traits/groups glossary - that nothing in the app had ever touched; every inventory item so far was freeform label+bulk text with zero reference data behind it.

**What shipped, in dependency order (each is real, sourced, and verified against the running server - not stubbed):**
- **Item compendium** (214 entries: 117 melee weapons, 24 ranged, 29 armor/shields, 44 adventuring gear) transcribed from the Equipment chapter's actual tables, plus a 49-entry trait glossary and weapon/armor group critical-effect text, served through the existing generic `type: "item"` compendium type that had sat unused since the schema was written.
- **Currency**: `characters.currentCopper`, rolled at creation from each class's own real starting-gold text (`"5d10×10 gold pieces..."`, varies per class, already present in the transcribed class data) rather than a fixed number. Stored in copper (the book's own smallest denomination, `1pp = 10gp = 100sp = 1000cp`) so display formatting never loses sub-gold precision, with GM-only inline editing.
- **Item picker**: the inventory panel's "add item" form now searches the real catalog as the GM/player types; picking a result auto-fills Bulk and AC Bonus from real data. Typing something not in the book still falls through to a freeform label - no capability lost, just a much better default path.
- **Attack roll auto-fill**: the Attack Panel's expression now starts at `1d20 + PB + Strength` (the real to-hit formula, confirmed against source line ~244 - a raw ability score added directly, not a D&D-style modifier, matching how AC and initiative were already computed here) whenever the selected attacker changes, instead of a bare `1d20` - still fully editable for a Finesse/Dexterity build.

**Obstacle:** the Equipment tables' OCR had two separate spacing problems layered on top of each other - most rows use wide column gaps, a handful (some Heavy Armor entries) are single-spaced and glue Name/Price/AC into one token, and several prices/groups wrap across physical lines mid-row. Column-position splitting alone couldn't handle both; switched to a content-pattern regex (`name, then whatever looks like a price, then AC, then bulk...`) that works regardless of spacing, plus a merge pass for the wrapped multi-line cases. The same trait-glossary-as-disambiguator trick from the class-parser fix (a bare continuation line is trait-continuation only if it's a *known* trait name, otherwise it's a split name fragment) carried over directly.

**What's still open from the 30-item list** (not silently dropped - genuinely deferred, roughly in the order they'd be tackled next): server-side bulk/encumbrance enforcement and Bag-of-Holding containers; rest-action wiring with charge/light-source refresh; torches/lanterns actually extending a token's light radius (the vision-radius fix above gives every player token a flat baseline, not yet an equippable light source that changes it); wound-from-damage automation; GM tools (bulk inventory glance, direct transfer, admin add/remove, manual loot placement, monster loot tables); weapon-group proficiency gating and Reach/Two-Handed range enforcement in combat; Masterwork/Magic item tiers; multiclass-aware equip gating; and inventory UX polish (real trait tooltips, filter/sort, an encumbrance confirmation prompt).

### 2026-08-24 — Giving the item catalog a pixel-art visual language

**Problem:** the first artwork pass mixed public-domain icons with painterly generated cutouts. The individual images were attractive, but the high-resolution painted finish made the generated origin conspicuous and did not feel like one intentional game inventory.

**Choice and why:** switched the generated assets to deliberate low-resolution fantasy pixel art: hard pixel clusters, a limited charcoal/umber/aged-bronze palette, crisp dark outlines, sparse dithering, transparent backgrounds, and no surrounding tile. After approving the Artisan's Outfit proof, completed all 11 Clothing icons as distinct renders rather than palette-swapped copies. They are stored as 128×128 RGBA assets so they stay sharp in the inventory while retaining enough detail for the hover card.

**Catalog work underneath it:** before multiplying the artwork, recovered the book's Clothing, Instruments, Spell Focus, and Books tables from pages 129–130 into the wiki. The generated item catalog now contains 248 definitions instead of 214, and the artwork audit includes the new exact generated mapping. This matters because an exhaustive icon pass is only exhaustive if the authoritative item list is complete first.

### 2026-08-24 — Turning the local game into one deployable web service

**Problem:** CROOKED MOON already behaved like a browser game locally, but production hosting adds a different class of failure: an ephemeral container can erase SQLite data and uploaded maps, a proxy changes how secure cookies and WebSockets behave, and a normal platform restart can interrupt an active session while the database is still writing. Splitting the current app across several hosting products would also have created unnecessary cross-origin, authentication, and real-time networking work.

**Choice and why:** kept the existing architecture intact and packaged it as one Railway service. Fastify remains the public server for the API, WebSockets, uploads, and the built Vue application; SQLite, uploaded maps, imported asset-library files, and backups all live beneath one mounted `/data` volume. A centralized runtime config now validates `PORT`, persistent paths, and a production-strength `SESSION_SECRET`. The service exposes separate liveness and database-readiness endpoints, uses WAL plus a busy timeout, handles `SIGTERM` by closing Fastify and SQLite cleanly, and includes an online SQLite backup command. The container startup still runs migrations and the idempotent rules seed before starting Node, so deployment does not require a separate manual release step.

**Obstacle:** the first shutdown test exposed a subtle container bug: the shell running the migration/seed/start chain was PID 1, so Railway's `SIGTERM` reached the shell rather than Node and the application's graceful-shutdown handler never ran. Changing the final launch to `exec node dist/server.js` replaces that shell with Node. A second container test then showed the expected `Graceful shutdown started` and `Graceful shutdown complete` messages.

**What happened:** built the production image, started it against a named Docker volume, checked `/health`, `/ready`, and a deep Vue route, registered a user, destroyed the container, and successfully logged that user in from a replacement container using the same volume. The schema, server, and web builds pass, as do all server tests. The first real Railway upload then exposed a platform-specific constraint that local Docker could not: Railway rejects a Dockerfile-level `VOLUME` declaration because its volume is attached through the service configuration. Removing that redundant instruction allowed the same image to build and deploy. CROOKED MOON is now publicly served from `https://web-production-c7c42.up.railway.app`, backed by a persistent `/data` volume; live `/health`, `/ready`, and deep Vue-route checks all return HTTP 200. The remaining operational proof is a two-browser play session followed by a Railway restart to observe reconnects and persistence under real use.

### 2026-08-24 — Moving the real table out of the development database

**Problem:** the newly deployed production database correctly started clean, but the actual table still lived inside a local development database mixed with hundreds of accounts and campaigns created by automated browser checks. Copying that database wholesale would have polluted production and made the real campaigns almost impossible to distinguish from fixtures.

**Choice and why:** exported only the old DM account's three campaigns (`test2`, `test`, and a third test campaign) and their complete dependency graph, plus the four standalone DM characters and Feathra. Campaign ownership, character ownership, token ownership, and campaign membership were deliberately remapped to the already-registered production account `TheRealBen`; no test credentials or password hashes were imported. Seven referenced map and portrait uploads were copied separately and checksum-verified. The database import ran as one SQLite transaction after a successful dry run against an exact production backup, so any missing foreign key or duplicate would have rolled the whole operation back.

**What happened:** production now contains three GM memberships, five characters, eight scenes, seven tokens, five inventory rows, and three combat encounters under `TheRealBen`, with `PRAGMA foreign_key_check` returning no errors. Every migrated media URL returns HTTP 200. Transactionally safe backups from both immediately before and immediately after the migration remain on the persistent Railway volume.

**Follow-up:** restored the paired `firefox` player data as a real separate production identity rather than leaving it under the GM. A later browser check uncovered two production users with the same display name: the imported placeholder `player-test@localhost.dev` and the actual login `firefox@gmail.com`. Feathra and `cabin` had been assigned to the placeholder, making them invisible to the real browser session even though the data was present. A backed-up transaction moved both characters, Feathra's token control, and the `test2` and third-campaign memberships to the actual login while preserving its existing membership. An authenticated `/api/characters` request as `firefox@gmail.com` now returns both Feathra and `cabin`; the foreign-key audit is clean and pre/post backups remain on the Railway volume. `Open Table Adventure` stayed excluded because that unrelated fixture-owned campaign was not part of the production migration.

### 2026-08-24 — The `x = 0` scene-access red herring

**Problem:** the GM could see Feathra placed in Village at `(0, 11)`, while the Firefox player account still showed “Waiting for the GM.” Because zero is falsy in JavaScript, the map-edge coordinate was the obvious suspect.

**What the trace found:** scene access never consults token coordinates. The player scene endpoint authorizes a scene by matching the signed-in user to a token's `ownerUserId`; direct scene access applies the same ownership rule. The production row had a real Feathra `characterId`, the restored Firefox `ownerUserId`, `gmOnly = false`, and `(0, 11)`. An authenticated production request as Firefox returned HTTP 200 with Village, confirming that the earlier failure came from the account/token ownership mismatch corrected during migration—not from coordinate truthiness. The lobby and VTT poll accessible scenes every two seconds, so placement, transfer, and removal update an already-open player view without exposing the GM scene list.

**Regression protection:** added endpoint-level cases for `(0, 0)`, `(0, 5)`, `(5, 0)`, and the reported `(0, 11)`. Each creates a real character-linked player token, verifies that the server preserves the zero coordinate and ownership linkage, confirms Village appears in the player's accessible-scene list, and confirms the player can load the scene. The complete server suite passes with 67 tests, and the Vue typecheck plus production build also pass.

**Second finding from the live retest:** deleting and re-adding Feathra's map token reproduced “Waiting for the GM,” but for a subtler reason. The GM tab still held the placeholder account's old ownership ID in memory and sent it with the new token, even though the linked Feathra character already belonged to `firefox@gmail.com`. The server previously trusted both fields independently, allowing one token row to say “this is Feathra” and “this belongs to somebody else.” The live row was repaired from its linked character, restoring Village immediately. Token creation now treats the linked character as authoritative: it verifies that the character belongs to the scene's campaign and derives `ownerUserId` from the character record, ignoring stale client ownership. The edge-coordinate tests deliberately submit a bogus owner ID and prove that the server corrects it.

### 2026-08-24 — Splitting free static hosting from the live game server

**Goal:** give CROOKED MOON a shorter, free frontend address without pretending GitHub Pages can run a multiplayer Fastify/WebSocket/SQLite application. The compiled Vue client now lives in a GitHub Pages project subdirectory, while Railway remains the API, WebSocket, database, upload, and permission server.

**Technical work:** the Pages build uses the project subdirectory as its Vite base and hash routing so refreshing a nested screen never asks GitHub's static server for a nonexistent file. A single URL layer routes REST and WebSocket traffic to Railway, bundled artwork to the Pages subdirectory, and uploaded maps/portraits plus imported asset-library files back to Railway. Railway allows credentialed browser requests only from the two configured GitHub Pages origins and its existing frontend; production cookies use `SameSite=None; Secure` for the cross-site client. The public repository contains only 244 compiled frontend files—no SQLite database, uploads, rulebook source, backend source, or secrets.

**Verification:** the Pages document, hashed JavaScript bundle, and representative inventory artwork all return HTTP 200. Railway's live preflight response for `https://benhaddley.github.io` returns the exact origin plus `Access-Control-Allow-Credentials: true`, and the associated Railway deployment completed successfully. The existing full server suite remained at 67/67 passing, while a Pages-specific Vue typecheck and production build passed with the Railway API origin embedded.

### 2026-08-24 — Recompiling on the real ruleset, and fixing the wound mechanic the audit flagged as wrong

**Problem:** the previous milestone (not yet logged) was discovering that the entire implementation had been built against the wrong rulebook, and pivoting to the real one (the publisher's official 37-page playtest PDF): three characteristics (Agility/Mind/Strength) instead of six ability scores, Stamina as the only health resource instead of HP/MP, 2d10 tier tests instead of d20-vs-AC. Rewriting `characters` (schema.ts) to match left the app in a deliberately broken state - Phase 1 (the 2d10 test engine) and Phase 2 (the schema) were done, but nothing downstream had been updated yet, and the user's own audit instructions were explicit: stop, write a migration audit document first, don't touch more files until the audit says what's reusable. That audit also caught a specific implementation bug in the not-yet-built wound mechanic: the plan on file had a wound making a Backpack slot unusable and auto-dropping whatever was in it, but the real rule is that the slot and its item coexist - a wounded slot that also holds an item just costs Speed -1, and death only comes from all 10 Backpack slots being wounded, not from any single one.

**Choice and why:** finished getting `apps/web` compiling first (~112 TypeScript errors across 7 files, all mechanical field-renames: HP/MP/AC/PB/level references becoming Stamina/A/M/S) before touching any new mechanic, so every step after that had a working baseline to test against. Along the way, `pnpm run db:generate` refused to run non-interactively (drizzle-kit's rename-vs-drop/add prompts need a real TTY), so the migration for the schema's dropped/added columns had never actually been generated - the tables were still the old shape. Hand-wrote migration `0020` (SQLite's create-new-table/copy/drop/rename dance, since SQLite can't just relax a `NOT NULL` constraint in place) plus its matching drizzle snapshot JSON, verified by running it against a real in-memory test database rather than trusting it by inspection alone.

**The wound fix itself:** reworked the wound routes (`POST/DELETE /api/characters/:id/wounds`) to stop calling `dropInventoryItemToScene` - wounding a slot now just marks it, full stop. Added `computed.speedPenalty` (count of wounded Backpack slots that still hold an item) and `computed.isDead` (all 10 wounded) to the character sheet, computed in `loadCharacterSheet` rather than stored, so the rule lives in one place. Reworked `CharacterInventoryPanel.vue`'s Backpack grid so a wounded+occupied slot renders the item normally with a small corner wound badge instead of hiding it behind a "wounded, unusable" placeholder, and removed the two-step "this will drop your item, continue?" confirmation that no longer applies.

**Obstacle:** fixing the schema and the wound routes wasn't enough on its own - the shared `@crooked-moon/schema` package resolves through its compiled `dist/` output, not source, so `apps/web` kept reporting `computed.speedPenalty` as nonexistent even after the type was added, until `pnpm run build` inside `packages/schema` caught it up.

**What happened:** both apps typecheck clean, and the full server test suite passes (99/99) - though getting there meant rewriting five test files (`characters`, `combat`, `game-socket`, `item-links`, `campaigns`) that were still asserting on the deleted ruleset (AC, HP, `abilityScores`, a seeded `rules/legacy/` compendium that the earlier "remove the old rules" pass had emptied out). One test's title had drifted further than its assertion - "rejects a starting level above 1" was passing only because its payload happened to fail for an unrelated reason (an unknown class id), even though that level restriction had already been deliberately removed; deleted the test outright rather than leave a checkmark asserting a rule that no longer exists. `item-links.test.ts` needed a small synthetic in-test compendium fixture (a fake "item.dagger" row inserted directly, not any real transcribed content) since the item catalog it depends on no longer exists in `rules/legacy/`.

**What's still open:** the remaining phases from the migration audit's revised order - Action/Maneuver/Reaction economy replacing the old flat AP system, side-based initiative replacing per-token, real maneuvers, equipment-driven attacks (blocked on having any item compendium at all), inventory upgrades (magic slots, in-combat Draw From Pack), lighting, Usage Dice, Dungeon Turns, conditions effects, rest, spellcasting, crafting, and Village. Overland travel/Miasma stays flagged as likely-defer pending explicit confirmation; character creation/advancement remains blocked on the still-missing Characters booklet.

### 2026-08-24 — Three "stuck loading" screens turned out to be one root cause

**Problem:** with the revised-ruleset schema/wound-mechanic work compiling and passing tests, the actually-running app told a different story: `/characters` hung forever on "Loading your characters…", opening a campaign hung forever on "Gathering the party…", and the Compendium loaded its shell but reported zero entries. All three looked like separate bugs but shared a suspicious shape - infinite loading, not an error message.

**Root cause:** migration `0020` (the revised-ruleset characters-table rewrite from the previous entry) had been generated and verified against fresh, empty test databases, but never actually applied to the real local dev database - the dev database file was still running the old six-score/HP/AC schema underneath a server built for the new one. Every `/api/characters` query threw `no such column: strength`, and every screen that awaited that call without a `try/catch` (all three did - a bare `await` followed by `loading.value = false` never reaches that last line if the `await` throws) stayed on its loading state forever instead of surfacing an error.

**The harder half:** running `db:migrate` against the real, populated database exposed a second, genuinely tricky problem - migration 0020's characters-table recreation (needed to relax a `NOT NULL` constraint SQLite can't ALTER in place) failed with a real `FOREIGN KEY constraint failed`, because drizzle's migrator wraps every pending migration in one transaction, and SQLite's `PRAGMA foreign_keys` is a documented no-op once a transaction is already open - so the embedded `PRAGMA foreign_keys=OFF` never actually took effect against the 29 real characters and their linked tokens/conditions/inventory rows. (This never showed up against fresh test databases, which have no data to violate the constraint against.) Fixed with a one-off script that disables FK enforcement *before* opening a transaction - something the standard migrator can't do - applies 0020/0021 directly, and records them in `__drizzle_migrations` so a normal `db:migrate` run recognizes them as already done afterward. `PRAGMA foreign_key_check` came back clean.

**Choice and why (the loading screens themselves):** rather than patching just the one throw, added the full loading/success/empty/error state to every screen this touched (Characters, a character's own sheet, Campaign detail, Compendium, plus the Quest/Journal/NPC lists embedded in the campaign page) - each with an explicit Retry action, matching a real request from the project owner that a failed API call should never leave a screen looking like it's still working. Campaign detail went further: its `load()` used to await one giant `Promise.all` for the whole page, so any single failing request (even a decorative one like the quest feed) blanked the entire dashboard. Split into independently-loading sections - the campaign record itself still gates the page, but Party, Scenes, and the activity feed each load, fail, and retry on their own now.

**Two more findings surfaced along the way:** the 29 characters that predate this migration have no real revised-ruleset characteristics - the migration doesn't invent them, so they came out zeroed. Rather than let that look like real data, added a `ruleset_version` column (`"legacy"` for anything that existed before this migration, `"current"` for everything created after) and a visible "Legacy · needs migration" badge wherever a character renders. And `CharacterSheetView.vue` was one `.catch()` short of the same crash risk in a different shape - it looked up each of a character's classes from the compendium without a fallback, and every one of those 29 legacy characters point at a `"fighter"` classId that no longer exists post-cleanup, so opening any of their sheets would have thrown too. Fixed the same way the species lookup already handled it.

**What else changed:** the Compendium's old tab list (Species/Classes/Backgrounds/Traits/Feats/Spells/Monsters) was entirely old-ruleset taxonomy with nothing behind it anymore. Replaced it with Rules/Expertises/Conditions/Maneuvers/Reactions/Equipment, and seeded real (if compact) revised-ruleset content behind the first five - conditions, expertise categories, common maneuvers, the two named reactions, and short rules write-ups for the mechanics already condensed in the wiki's core rules page - so the book isn't an empty shell anymore. Character creation, which still asked for a species/class/background that no longer exist in the compendium (silently un-completable, not obviously broken), got replaced with an explicit "being migrated" notice rather than left as a dead end - real character creation stays blocked on the still-missing Characters booklet either way.

**Verification:** full server suite (99/99), both apps' typechecks, both production builds, and `git diff --check` all pass. Also smoke-tested directly against the running dev server (not just tests) - registered a user, confirmed `/api/characters` returns `200 []` instead of 500, created a campaign and confirmed its detail/members/characters/scenes endpoints all return cleanly, and confirmed a legacy character's stale `classId` really does 404 from the compendium (the exact case the sheet-view fix now survives).

**Remaining blocker:** this exact FK/transaction problem will resurface on any other already-populated database migration 0020/0021 hits for the first time - most notably the Railway production database, once this work is deployed there. The one-off fixup script (`apps/server/src/scripts/apply-0020-0021-manually.ts`) needs to run once before/instead of the normal `db:migrate` step on any such database; it hasn't been run anywhere but this local dev database yet.

### 2026-08-24 — Making the schema migration safe for a database that's actually in use

**Problem:** the previous entry's fix worked against the local dev database via a one-off script (`apply-0020-0021-manually.ts`), but that script was never audited for the thing it would actually need to survive: Railway's production database, which has real characters/tokens/inventory rows the local fixture only approximated. Running the normal `db:migrate` there would hit the exact same FK-violation failure the local database did - the project owner correctly flagged this as a known landmine before doing anything else.

**Choice and why:** rather than patch the one-off script in place, split the migration into a testable core (`lib/db-inspect.ts`, `lib/ruleset-migration.ts`) and two CLI tools built on it: `db:preflight` (read-only report - schema state, FK check, legacy character count, disk space, latest backup - never mutates anything) and `db:migrate:ruleset` (the authoritative, idempotent migration command: file lock, mandatory backup via SQLite's real Online Backup API, WAL checkpoint, `foreign_keys=OFF` before opening its own transaction, `0020`'s DDL, FK check, `0021`, journal backfill, final schema assertions). Schema state is always read from `sqlite_master`/`PRAGMA table_info` directly, never trusted from the migration journal alone - a manual or partial run can leave the journal out of sync with reality, and the tooling now backfills it rather than assuming it.

**Testing it against something real:** rather than build another synthetic fixture, copied the actual pre-migration backup from the previous entry's local database - 29 real characters with their real `character_class_levels`/`tokens`/`character_conditions`/`character_inventory_items` rows - into a committed test fixture (`apps/server/test/fixtures/pre-0020-populated.sqlite`). The test suite runs the real migration logic against it and checks the things that actually matter: `PRAGMA foreign_key_check` clean afterward, every row count preserved, every character id unchanged, every dependent row still resolving to the same character. It also simulates interruption at the two points that matter given this design (a transaction-wrapped DDL step either fully commits or fully rolls back, so "crashed mid-copy" and "crashed mid-rename" are indistinguishable from the outside - both just roll back) and confirms a retry recovers cleanly either way.

**Obstacle - one found by re-reading my own script:** the first version of the migration CLI called `process.exit()` from inside a `try` block wrapping a lock file acquired earlier. `process.exit()` terminates immediately and skips any pending `finally` - so every single run, including a totally successful no-op ("already migrated, nothing to do"), leaked a stale lock file that never got cleaned up. Caught by testing the script's actual exit behavior, not just its logic; fixed by using `process.exitCode` and `return` instead of `process.exit()` everywhere inside `main()`, so the lock's `finally` always runs.

**A second, quieter danger caught by writing the destructive-replay test rather than just the happy path:** migration `0021`'s SQL unconditionally sets `ruleset_version = 'legacy'` on every character row that exists when it runs. If it were ever accidentally replayed after real revised-ruleset characters existed, it would silently relabel them all as legacy. The idempotency guard (skip `0021`'s SQL entirely once the `ruleset_version` column is already present) is the only thing preventing that - now locked in by an explicit test, not just an implicit assumption.

**What else got cleaned up along the way:** The old dev database file (plus its `-wal`/`-shm` files) had been committed to git before the relevant `.gitignore` rules existed. Verified nothing - no CI, no Dockerfile stage, no test - actually depended on it being tracked (`.dockerignore` already excludes `data/` from the build context entirely) before untracking it with `git rm --cached` (kept on disk) and tightening `.gitignore` with an explicit carve-out for the new committed test fixture.

**Verification:** 113/113 server tests pass (10 new migration tests + 4 new seed-idempotency tests), both typechecks pass, both production builds pass, `git diff --check` passes. Also ran the actual CLI end-to-end against fresh copies of the real fixture multiple times - full migration, idempotent re-run, `--force`/no-backup override, and concurrent-run lock rejection all behave exactly as designed.

**Deliberately not done:** nothing was run against the real Railway database. A production migration runbook had the exact commands and expected output for that, gated on explicit approval.

### 2026-08-24 — "Push the new code" turned out to mean "run the migration too"

**Problem:** asked to deploy, the obvious next step was to check what Railway's real database actually looked like before touching anything - and it didn't match what the previous entry's tooling assumed. A live, read-only inspection over `railway ssh` found production's migration journal only goes up to `0018`; migration `0019` (which creates `character_levels`/`campaign_invites`, committed locally weeks ago) had never been deployed there at all. The migration tooling only knew how to handle `0020`/`0021` - it would have refused this as an "unexpected intermediate state" the moment it actually ran.

**A second problem, more dangerous than the first:** the Dockerfile's boot command ran `node dist/scripts/migrate.js` - the *plain*, unsafe migrator - on every single container start. Deploying the new code as-is would have triggered exactly the FK-violation failure this whole effort exists to avoid, automatically, the moment the new container tried to boot, with no human in the loop and no chance to review a preflight report first. And separately: the new server code queries columns (`strength`/`agility`/`mind`) that don't exist in the old schema at all - so even if the DB migration were skipped, shipping the new code alone would have reproduced the exact "characters/campaign stuck loading" bug on production that the first recovery milestone existed to fix.

**Choice and why:** generalized the migration tool to detect four real starting points (a brand-new database with no schema at all, pre-`0019`, pre-`0020`, and post-`0020`-pre-`0021`) instead of assuming one, added a safe `apply0019` step (plain additive DDL, no table recreation, so no FK-transaction hazard) ahead of the existing `0020`/`0021` handling, and replaced the Dockerfile's boot sequence with the safe migration CLI → `migrate.js` → seed - the safe tool runs first and is a no-op both on a fresh database (nothing to do yet) and once already migrated, so it's fine to leave in the boot sequence permanently rather than just for this one deploy.

**Verification that actually matters here:** built the real production Docker image locally, derived a second test fixture by reverse-applying `0019`'s schema from the existing real backup (so it genuinely matches production's actual starting point, not a guess), and ran the container against it end to end - watched the full boot chain complete, smoke-tested `/health`/`/api/characters`/`/api/compendium` against the live container, then restarted the same container and confirmed the second boot correctly no-op'd instead of trying to re-migrate. This caught a real bug the unit tests alone hadn't: the migration CLI treated "database file doesn't exist yet" as a hard failure (`fileMustExist: true` throwing), which would have broken the boot sequence on a genuinely fresh deployment - the exact opposite of a populated database, but a case the tool needed to handle gracefully too.

**Still not done:** nothing has been pushed to Railway. The preflight report from the live production inspection was written up in the production migration runbook, ready to review before approving `railway up`.

### 2026-08-24 — Finding the game's actual name unlocked the missing rulebook

**Problem:** the whole revised-ruleset migration had been running with one real gap: character creation, advancement, and the item/equipment catalog were all explicitly delegated by the Rules Book to a separate "Characters booklet" that nobody had a copy of - every character-creation-adjacent row in the migration audit was marked `BLOCKED_ON_CHARACTERS_BOOKLET`, and the character creator built this session deliberately stayed to name+characteristics only rather than guess at what that booklet might contain.

**How it resolved:** a web search for the game's actual title (previously only known as "Crooked Moon") turned up the publisher's own playtest edition, and with it the fact that a free playtest packet exists containing all four planned rulebooks - Core (already had it), Characters, Ref, and Dungeons - plus inventory cards and a full changelog. The user downloaded the official bundle and placed it in `docs/`.

**What the Characters booklet actually contains:** a complete character-creation procedure (roll a Background from 36 options via 2d6, which sets one characteristic to 2 and grants Stamina/expertises/a starting trait/equipment; remaining characteristics are a player choice of "1 and 0" or "-1 and 2"; every PC starts with Speed 5 and a shared equipment baseline), a fully-specified XP/TXP advancement system (two separate threshold tables - one for expertise/Stamina bonuses, one for characteristics, capped at 4), 23 trait trees (~276 individual traits total - confirming a number the earlier community-sourced wiki page had only guessed at), and a complete equipment catalog (weapon types/qualities, armor types, upgrade materials, weapon and armor enchantments) plus the full Village system (all 12 institutions' founding costs, services, and advancement tables; Prosperity; retirement).

**Choice and why:** rewrote the wiki's character/inventory and village pages from scratch against the official source rather than patching the old community-sourced versions - both pages were full of "Unresolved" placeholders that the real book directly answers, and several of the community sheet's numbers (36 backgrounds, ~276 traits) turned out to already be correct, which is worth confirming explicitly rather than leaving as a guess that happened to be right. Kept the same restraint as the Core Rules page: condensed facts, formulas, and category counts, not bulk transcription of the ~276 traits' individual effect text or the full item price tables - those stay in the source PDF.

**What's still open:** the Ref Book (monster stats, GM-side rules) and Dungeons Book are sitting in the same folder, downloaded but not yet read. Favor - a column that's existed in this codebase's schema since before the revised-ruleset migration - still hasn't turned up in either rulebook read so far; the Ref Book is the last place it could reasonably be before treating it as a leftover house-rule to remove. Actually wiring any of this into character creation (background selection, trait purchasing, the advancement UI) is unstarted - this pass was documentation only, per the literal ask.

### 2026-08-24 — Equipment-driven combat: real weapons, real armor, a real damage chain

**Problem:** asked to build out everything the Characters Book roadmap unlocked, starting with Tier 2 (equipment) per the roadmap's own recommended order. Combat had been stopgapped since early in the revised-ruleset migration - `combat:attack` took a bare characteristic pick with no weapon behind it, and `combat:damage` was a flat Stamina subtraction with an explicit "no AD chain yet" comment, because no item data existed to compute either from.

**What got built:** `rules/` weapon and armor JSON - 25 real compendium entries (19 weapons + 2 ammunition types + 4 armor/shield types) with exact damage values sourced from the Characters Book bundle's separate Inventory Cards PDF (the Characters Book's own weapon price table omits damage, so this was checked before writing anything rather than guessed). the server's damage rules module - the Armor Defense → Stamina chain, with a `piercing` flag that skips absorption. `combat:attack` (`packages/schema/src/scene.ts`, `apps/server/src/routes/game-socket.ts`) now takes a real `weaponItemId`, resolves it server-side, derives the attack characteristic from the weapon itself (or a client choice for dual-characteristic weapons like the Hammer), and on a tier-2/3 hit automatically computes and applies damage in the same action - weapon damage is a fixed formula (tier bonus + characteristic), not a dice roll, so there's no separate "apply damage" step for a weapon hit anymore. `combat:damage` (GM-fiat, for traps/spells/area effects) now also routes through the same real AD chain instead of a flat subtraction. `GameView.vue`'s Attack Roll panel gained a real weapon dropdown (replacing a freeform "1d20+7" field whose value was never actually sent anywhere) and a GM-only fiat-damage mini-form with a Piercing checkbox.

**Choice and why:** Armor Defense is recomputed fresh from equipped items each hit rather than tracked as a depleting/repairable resource per item - the real rule's "reduces armor to 0 AD" language implies a persistent pool, but modeling that needs a schema change (the already-flagged `acBonus` → `armorDefense` rename in the migration audit) that's out of scope here. Flagged explicitly in `damage.ts`'s module comment rather than silently simplified. Auto-applying damage on a weapon hit (instead of keeping the old manual "type in a damage expression" GM step) is a deliberate behavior change, not just a data upgrade - it's the actually-correct reading of the rules once the formula is deterministic, and it collapses two player-visible steps into one.

**Verification:** both new schema/server/web typechecks and production builds pass clean. `apps/server/test/game-socket.test.ts`'s combat test was rewritten to seed real revised-ruleset compendium data and equip a real Sword/Light Armor via the actual inventory routes, forcing a guaranteed tier-3 hit (Strength set to 20 via a direct DB write, so the roll is irrelevant to the outcome) to assert the full chain deterministically: 26 raw damage, 5 absorbed by armor, 10 Stamina lost (floored - the target only had 10 to lose), plus a separate assertion that GM-fiat piercing damage skips absorption even with armor equipped. All 119 server tests pass.

**Still not done (Tier 2 of the roadmap):** gear items, spellbooks, and enchantments aren't compendium rows yet (their full data is already captured from this session's research, just not written to `rules/`). Weapon/armor upgrade materials and the ~35 enchantments are unstarted. The rest of the roadmap - Tier 1 (character creation core), Tier 3 (expertise/advancement/traits), Tier 4 (Village), Tier 5 (pets/hirelings/vehicles) - hasn't been started in code; continuing there next.

### 2026-08-24 — Real character creation: 36 Backgrounds, applied for real

**Problem:** continuing down the Characters Book roadmap after Tier 2, Tier 1's character creator was still name+characteristics-only - correctly scoped back when species/class/background were all unconfirmed, but now stale: the Characters Book fully specifies Background-driven creation, and the creator hadn't caught up.

**What got built:** a research agent read the Characters Book's Backgrounds section (pages 1-6: the 2d6 row/column lookup table plus all 36 alphabetical stat blocks) and transcribed every field - characteristic adjustment, Stamina, starting trait, expertise uses, equipment - which became `rules/` background JSON (generated from a small script rather than hand-typed, to avoid transcription slips across 36 entries; verified against the real Zod schema and seeded). `CharacterCreateView.vue` now runs the real procedure: roll 2d6 or pick a Background directly, resolve its characteristic choice (fixed/choice-of-two/any of the three), choose the remaining two characteristics as "1 and 0" or "-1 and 2" assigned however the player likes, and take Stamina from the Background. `POST /api/characters` now applies what's actually storable today: real inventory rows for the Background's equipment (using the real weapon/armor item refs from the Tier 2 work where they match, label-only rows otherwise) plus the universal Knife/Rope/6 Rations every PC gets, and a server-rolled 3d6 starting gold (plus any Background gold bonus, e.g. Merchant's extra 50gc) - server-rolled rather than client-supplied, consistent with every other roll in this app being server-authoritative.

**Choice and why:** a Background's starting trait and expertise-use grants are shown to the player as informational text during creation but aren't persisted anywhere on the character. Inventing a fake trait/expertise ledger just to make creation look "complete" would be worse than being honest that Tier 3 (expertise/advancement/traits) doesn't exist yet - the real ledger needs real per-character storage this pass didn't build. Same reasoning for a Background-granted pet (e.g. Knight's riding horse): skipped entirely rather than added as a mislabeled inventory row, since there's no pet-ownership model (Tier 5) yet either.

**Verification:** new server tests seed the real Background compendium data and assert against real HTTP responses - a Bodyguard's Ball bearings/Light Armor/Shield/Sword/Torch land as real inventory rows (with Sword/Shield resolving to actual weapon/armor compendium data), the universal Knife/Rope/Ration(6) are always present, a Merchant's gold bonus stacks correctly on the 3d6 roll, and a Knight's pet grant produces no inventory row at all. All 122 server tests pass, both typechecks and both production builds are clean. Also drove the actual creator in a real Chromium session end to end (register → roll a Background → assign remaining characteristics → submit) and confirmed the resulting character sheet showed the right Stamina, characteristics, and a real 3-18 gold roll - not just that the request succeeded.

**Still not done:** the NPC village connection step (blocked on Tier 4/Village not existing yet) and the whole rest of the roadmap - Tier 3 (expertise/XP/traits), Tier 4 (Village), Tier 5 (pets/hirelings/vehicles) - are unstarted.

### 2026-08-25 — Deployed the Tier 1/2 work (the old blocked notice was still live)

**Problem:** the user reported production still showed the old "Character creation is being migrated... deliberately blocked" notice - the entire Tier 1/2 build from the previous two sessions (real Background-driven creator, equipment-driven combat, 91 new compendium entries) had been built and tested locally but never actually pushed.

**Verification before deploying:** checked production directly over `railway ssh` (not `railway run`, which - as established earlier this migration - executes locally, not on the container) rather than assuming it was safe. Schema state: `post-0021`, fully migrated, FK-clean, 6 existing (legacy) characters - unchanged since the last real deploy. Confirmed no schema/migration changes were made this pass (Tier 1/2 only touched application code and compendium JSON, no `db/schema.ts` edits), so this was a much lower-risk push than the earlier 0019/0020/0021 migration deploy - no new migration step to rehearse, just code plus an idempotent compendium reseed.

**Choice and why:** ran a full clean build (schema → server → web, matching the Dockerfile's own build steps exactly) locally first rather than trusting the last successful build was still current, then asked for explicit go-ahead before `railway up --ci` given it's a real production push, even though the risk was low.

**Verification that it actually landed:** watched the boot log confirm the exact expected sequence (migration no-op → 91 compendium entries seeded → server listening), then fetched the live compendium API (36 Backgrounds, 25 items) and the live `CharacterCreateView` JS chunk directly by URL to confirm zero occurrences of the old "deliberately blocked" text and the real "Roll 2d6"/Background UI strings present - not just that the deploy command exited 0.

### 2026-08-25 — Redesigned the character creator as a step-by-step builder

**Problem:** the freshly-deployed Background-driven creator worked correctly but had a real UX problem: everything crammed into a narrow left column with most of the screen empty, and no sense of "here's the process" - one long form rather than a deliberate character-building flow.

**What changed:** the user gave a detailed, specific redesign brief (a 3-column workspace: step list on the left, active step in the center, a persistent live preview on the right; Background as visual cards instead of a dropdown; a sticky bottom nav; a Review step before creation is allowed). Rebuilt `CharacterCreateView.vue` around that: six steps (Identity, Background, Characteristics, Traits & Expertises, Equipment, Review), a single reactive `draft` object as the one source of truth so the preview and every step read the same state rather than each computing their own copy, background selection as a searchable card grid (each card showing the characteristic/Stamina/trait/expertise-count/item-count at a glance), a 2d6 roll that scrolls to and pulses the resulting card, gold-flash highlighting on preview values when a choice changes them, and step-sidebar navigation that only unlocks forward once a step's requirements are met (so `Continue` can't be used to skip past an incomplete step, and clicking ahead in the sidebar is blocked the same way).

**Choice and why:** kept Traits & Expertises and Equipment as their own steps even though neither has any interactive choice yet (no trait/expertise ledger exists - see Tier 3 of the roadmap) - showing them as dedicated, readable steps rather than folding them into Background is what the brief asked for, and it's honest about what a Background actually grants without pretending those systems are wired up.

**Verification:** typecheck and production build clean. Drove the full six-step flow in a real Chromium session end to end - confirmed Continue is disabled with no name, disabled again on the Characteristics step until the remaining-stat choice is made, the review step shows every choice correctly, and the final Create Character call produces a real character. Screenshotted each step to confirm the layout actually renders as designed (card grid, live preview, sticky footer), not just that the code type-checks.

**Deployed:** same low-risk shape as the last two pushes - no schema changes, so `railway up --ci` plus the automatic boot-time reseed was the whole deploy. Confirmed the live site is serving the new bundle by fetching the actual `CharacterCreateView` JS chunk from production and checking its hash matches the local build.

### 2026-08-25 — The Tokens > Players list went stale mid-session

**Problem:** the user noticed the GM's Tokens drawer "Players" tab (the list you drag from to spawn a player's token onto the map) could go stale during a live session - it only ever loaded once on mount and refetched on WS reconnect, so a new campaign member's character, or a replacement PC after death, wouldn't show up for a GM who'd had the scene open the whole time.

**Root cause:** `character:updated` broadcasts only reach scenes where that character already has a placed token (`broadcastCharacterUpdate` queries `tokens` for the character's scene placements) - a brand-new character has no token anywhere yet, so its creation produces no WS signal at all into the scene the GM is looking at. There's also no "campaign roster changed" broadcast concept in this app (WS rooms are per-scene, not per-campaign).

**Choice and why:** added a third poll (`partyCharactersPoll`, 15s) alongside the two that already exist for the same class of problem (`storagePoll`, `playerScenePoll`) rather than building new per-campaign broadcast infrastructure for something this infrequent - matches the codebase's existing "poll for what WS genuinely can't push" pattern instead of introducing a new one.

**Verification:** spun up a real two-browser-session test - a GM with the scene already open and the Players tab visible, then a second, newly-registered player creating a character mid-session through the wizard - and confirmed the GM's already-open list picked up the new character within the poll window with no reload. Typecheck and production build clean.

### 2026-08-25 — Local asset folders: browse from disk, upload only what's placed

**Problem:** a bulk-imported Forgotten Adventures pack (300k+ files) would have needed the server's own disk to hold the whole thing to be browsable - a real constraint on a small Railway volume, and the exact shape of thing that already caused a storage outage once this session. The user asked for an alternative: browse a local folder directly, and only send the server what actually gets placed.

**Two architectures considered:** true peer-to-peer (DM's browser streams image bytes directly to each connected player via WebRTC, server never stores anything) versus local browsing + upload-on-place (DM grants folder access via the File System Access API, browses entirely client-side, and only the one file that's actually placed gets uploaded - same as any other image upload this app already does). Went with the second: P2P needs a TURN server for reliable NAT traversal (real ongoing cost/complexity) and is fragile for actual play - a closed DM tab or a player joining after an asset was placed both break it. Local-browse-plus-upload gets nearly all the same storage win (server only ever holds what's genuinely used, not the whole pack) with none of that fragility, and reuses upload/serving code that already exists rather than building a new delivery mechanism.

**What got built:** `apps/web/src/services/localAssetFolder.ts` wraps the File System Access API (`showDirectoryPicker`, IndexedDB-persisted directory handle so a GM doesn't re-grant every session, a recursive walk that reads only file *metadata* to build a searchable index, and on-demand local preview via `URL.createObjectURL` - none of this touches the server). `AssetsDrawer.vue` gained a "My Computer" source alongside the existing server library, sharing the same grid/list/selected-panel markup by making `thumbnailUrl()`/`displayedAssets`/`place()` source-aware rather than duplicating the rendering. Placing a local asset uploads it through a new `POST /api/asset-libraries/local-upload` (`uploadLocalAsset` in `asset-import.ts`) that hashes the content, thumbnails it exactly like a bulk import would, and upserts it under a shared "My Computer" library - the relativePath *is* the content hash, so the existing `(libraryId, relativePath)` unique constraint gives free deduplication with no schema change. From there it's a normal `assetFileId`, placed through the exact same route every other asset already uses.

**A real scoping limit, not a bug:** HTML5 drag-and-drop needs its payload synchronously at dragstart, but a local file needs an async upload first to get a real id - so local-mode cards are click-to-place only, not drag-and-drop. Chose to disable dragging cleanly for local mode rather than fake a payload before the upload resolves.

**A bug caught by actually running it:** the local-folder state block referenced `search` (a ref declared later in the same `<script setup>`) inside an `{ immediate: true }` watcher, which evaluates synchronously during setup - a genuine temporal-dead-zone crash that `vue-tsc` didn't catch (TypeScript doesn't track runtime declaration order within a function scope) but a real browser session did immediately. Fixed by moving the block after `search`'s declaration. Caught before it shipped only because component behavior was verified in an actual browser, not just typechecked.

**What couldn't be automated:** `showDirectoryPicker()` opens a native OS dialog that Playwright/CDP has no hooks into (unlike `<input type=file>`, which it can drive directly) - there's no way to script "actually pick a folder." Verified instead that the button correctly invokes the picker (confirmed via the real browser error when there's no user gesture to satisfy it: `"Failed to execute 'showDirectoryPicker'... The user aborted a request"`) and fails gracefully into the UI's error state rather than crashing - the picker itself is a well-established, unmodified browser API, so the actual implementation risk was entirely in the surrounding code, which is what got tested. The server-side upload → thumbnail → dedupe → place round trip is fully covered by a real test (`local-asset-upload.test.ts`) instead.

**Also fixed in passing:** hit an unrelated pre-existing bug while testing - a concurrent session's new Tier 3 migration (`pending_xp` column) had landed in code (picked up automatically by the shared dev server's watch-mode reload) but hadn't been applied to the shared local dev database yet, so `GET /campaigns/:id/characters` 500'd for everyone. Ran the migration locally to unblock testing - safe and additive, doesn't touch anyone's data or commits.

## Notes for the next entry

When the next milestone lands, record:

- what changed;
- the user-facing reason for it;
- one concrete technical decision;
- one obstacle or surprise;
- evidence worth saving (a screenshot, code excerpt, diagram, or before/after example).

### 2026-08-25 — The map starts following the revised combat rules

**Problem:** the VTT already used the map as the input surface, but its bottom bar still exposed the previous three-AP action model (`Stride`, `Step`, and `Charge`). It also previewed ranges with Euclidean circles and trusted the browser to keep an attack in range, even though the revised ruleset uses squares, counts diagonals normally, and requires line of effect.

**What changed:** replaced the AP display with one Maneuver, one Action, and one Reaction. A Maneuver uses its own slot first and can then consume the Action slot, producing the book's “one Maneuver + one Action, or two Maneuvers” turn. The map actions are now `Move`, `Shift`, `Strike`, `Interact`, and the deliberately-unimplemented structured `Spell` picker. Range previews use square distance, selected weapons supply their real melee/ranged reach, and walls or closed doors show a blocked-line-of-effect error. Attack results now float `MISS`, `TIER 2`, `TIER 3`, or `CRIT` over the target; Armor Defense and Stamina losses follow as separate map feedback. Tokens gained readable badges for Blessed, Grabbed, Prone, Vulnerable, Unconscious, and Weakened instead of six identical gold dots.

**Important technical decision:** the same validation now runs server-side. A forged WebSocket request cannot attack a token in another scene, exceed the selected weapon's range, or shoot through a vision-blocking wall. The shared server rule lives in a shared server tactics module; the client preview is guidance, not authority.

**Obstacle:** the worktree already contained a large, unfinished revised-ruleset migration from another session. This pass preserved it and changed only the tactical seams needed here. The focused tactical tests pass and the schema, server, and web production builds are clean. The broader suite reached 118 passing tests, but seven socket tests could not open localhost ports inside the sandbox (`listen EPERM`), so they still need the normal browser/socket environment before this milestone is deployed.

### 2026-08-25 — The inventory stops pretending everything is a sword or pouch

**Problem:** adding item names to the catalog was not enough. The inventory resolver still sent every unknown weapon to one sword image and most ordinary gear to one pouch, which made a Shortbow look like a sword and a Torch, Ration, and Quiver all look like the same bag.

**What changed:** generated a first revised-ruleset-specific pixel-art set for the six incorrect items visible in the player's inventory: Shortbow, Spear, Torch, Ration, Quiver of Arrows, and Light Armor. The transparent masters were reduced to compact 64×64 game assets and wired to both canonical `item.*` IDs and imported legacy item IDs. Reviewed legacy label mappings were added too, so old inventories without item references get the correct art immediately rather than waiting for a database backfill.

**Technical decision:** kept the icon identity policy centralized in `packages/schema/src/item-icons.ts` and the artwork manifest. Components still ask one resolver for an icon; they do not contain their own item-name conditionals. This fixes the current inventory while leaving a repeatable queue for the rest of the catalog.

**Verification:** inspected the six optimized sprites on the same near-black background used by the leather bag, confirmed all retained alpha, then passed the schema, server, and web production builds plus `git diff --check`.

### 2026-08-25 — Item artwork reaches the compendium

**Problem:** the item catalog and player inventory shared real item data, but not their visual identity. Equipment still appeared in the compendium as the same generic diamond even when a specific pixel-art asset already existed.

**What changed:** the compendium now asks the same centralized item-art resolver used by player inventories. Equipment artwork appears in search results, the large selected-entry medallion, and the heading of the item's first full page. Non-item rules retain their chapter emblems, and the internal asset path is no longer printed as if it were rules text.

**Technical decision:** the book does not maintain a second artwork manifest or guess from item names. That keeps imported legacy items, canonical revised-ruleset entries, inventory slots, map drops, and compendium pages aligned through one resolver. The sprites remain deliberately crisp with pixelated scaling at every book size.

**Verification:** the web typecheck and production build complete successfully, and `git diff --check` reports no malformed changes.

### 2026-08-25 — The expedition reward loop begins

**Problem:** characters could carry loot, but progression was still two unrestricted numbers on a database row. There was no distinction between treasure found in a dungeon and XP actually recovered after resting, and a client could PATCH its own totals.

**What changed:** recovered XP now enters a server-owned pending ledger, only a campaign GM can award it, and completing a rest settles it into both spendable XP and lifetime TXP. The character sheet shows all three values and exposes every earned Expertise/Stamina and Characteristic threshold. Claims are recorded in a unique advancement ledger, so refreshing or repeating a request cannot grant the same reward twice. Rest also restores Stamina and removes one wound.

**Technical decision:** progression is an append-only history plus derived availability, not a collection of client-side flags. The threshold tables live in one server rules module, while the browser only presents choices the server reports as available. Direct XP/TXP fields were removed from the general character PATCH route.

**Verification:** a new integration test exercises GM award, player rejection, rest settlement, all thresholds through 5,000 TXP, characteristic improvement, and duplicate-claim rejection. The focused character suite passes all 11 tests; schema/server/web production builds and `git diff --check` pass. Seven pre-existing WebSocket tests still require an environment allowed to listen on localhost and fail in this sandbox with `EPERM`, not assertion failures.

### Expertise becomes a real character resource

The progression screen no longer stops at “expertise uses ready to allocate.” Every character now has a named expertise ledger built from the confirmed General, Spellcasting, and Weapon lists. A Background's starting expertises are copied from the real compendium data, including for existing characters the first time their progression loads. Advancement-earned uses can be assigned to a new expertise or added to one the character already knows.

The important boundary is server authority: the browser cannot invent an expertise, allocate more uses than the character earned, spend another player's uses, or spend below zero. Current and maximum uses are stored separately, and completing a rest refreshes every expertise to its maximum. The sheet shows the ledger, supports allocation, and exposes a deliberate Spend action that future roll dialogs can call instead of maintaining a second counter.

The focused character integration suite now passes 12 tests, including Background restoration, allocation into an existing expertise, ownership rejection, spending, and rest recharge. Schema, server, and web production builds also pass.

### Expertises enter the actual roll pipeline

The ledger only becomes gameplay once a roll can spend it. Weapon attacks now optionally carry a matching Weapon expertise ID; the server verifies that it belongs to the attacker, matches the weapon type, still has a use, and atomically consumes it before raising the resolved tier once. A new structured General Test flow identifies its token, characteristic, purpose, and optional General expertise instead of trying to attach character resources to the old anonymous freeform dice roller. Both results appear in the table log and on-map feedback. Structured spellcasting remains the same future seam until real spells exist.

### A character's career can end

Character lifecycle is now persistent. Filling the tenth Backpack wound marks a character dead permanently; healing a database wound later does not resurrect them. A dead or retired character is rejected by rest and roll/attack endpoints, including direct WebSocket calls. At 60,000 TXP, the owner can retire the character into the village and select one of the five confirmed lasting benefits; retirement detaches their active tokens. The character library and sheet distinguish Down, Dead, and Retired rather than presenting all three as temporary health states.

### 2026-08-25 — The GM gets a safety net

**Problem:** live VTT mutations were immediate and ephemeral. Moving or editing the wrong token left no durable record and no safe way back, while the campaign's apparent activity list was only reconstructed from journals, quests, and membership dates.

**What changed:** campaigns now have a real audit stream recording the actor, time, entity, summary, and before/after state. Token moves and GM token edits are the first audited actions. The campaign dashboard shows recent events to the GM and offers Undo when the event is reversible.

**Technical decision:** undo is a guarded compensating change, not a blind database rewind. Before restoring an event's previous state, the server confirms that the token still matches the event's recorded after-state. If somebody changed it again, undo returns a conflict instead of erasing newer work. The undo itself is also written to the audit stream.

**Verification:** the focused token suite passes all four tests, including edit → audit → undo → persisted scene state and duplicate-undo rejection. Schema, server, and web production builds pass, as does `git diff --check`.

**Deployment surprise:** the first Railway rollout started cleanly but skipped migrations 0022-0023. Migration 0021 had previously been assigned a future timestamp, so Drizzle treated the newly generated migrations as older despite their larger sequence numbers. Live verification caught the missing `pending_xp` column before the deploy was called complete. Reordered the journal timestamps, redeployed from the fresh pre-deploy backup, and verified all three new tables plus the column exist while all eight production characters remain intact.

### 2026-08-25 — Deleting an asset library left its files behind

**Problem:** the local-folder work landed on production with a test import still sitting there - 2,758 thumbnails (47MB) uploaded purely to prove the placement mechanism worked, no longer needed once "My Computer" was live and tested. Deleting it through the existing `DELETE /api/asset-libraries/:id` route returned 204, the library disappeared from the drawer - but production's disk usage didn't move. The route only ever deleted database rows; the actual thumbnail files (and, for a bulk-imported library, its extracted originals) were never touched.

**Choice and why:** fixed the route to also remove the library's own directory and its `.thumbnails/<libraryId>/` cache after the DB rows are gone, both via `rm(..., { recursive: true, force: true })` so it's a safe no-op for a library (like the "My Computer" one) that only ever received individually-uploaded files and never had a bulk-extracted directory in the first place. Freed the 47MB by hand via `railway ssh` first, then shipped the fix so the next deletion - through the UI, not a manual SSH cleanup - actually reclaims the space itself.

**Verification:** a new test uploads a file, deletes its library, confirms the thumbnail file is actually gone from disk (not just the DB row), confirms the library no longer appears in `/asset-libraries`, and confirms re-uploading identical content afterward gets a fresh id rather than colliding with anything left over. All 131 server tests pass. Verified live: production's available disk went from 238MB to 284MB after the manual cleanup, and stayed there after redeploying the fix.

**Also clarified:** token portraits (players/monsters/NPCs) don't have this problem - each is uploaded individually, one per character/monster/NPC as it's actually created, so storage there already scales with real use rather than a bulk pre-loaded pack. Nothing to fix on that side; flagged to the user rather than assumed.

### 2026-08-25 — Map props become editable objects

**Problem:** the asset drawer could place a house, tree, rug, or corpse, but after placement the GM could only select or duplicate it. A single uniform scale made every prop behave like a token and made precise map dressing frustrating.

**What changed:** selected props now receive a rotated transform frame with eight resize handles and a rotation handle. Handle sizes remain constant on screen as the map zooms. Dragging the body moves the prop; corners and edges resize in the prop's rotated local axes; Shift snaps rotation to 15°; and Escape restores the pointer-down transform. The Inspector exposes position, width, height, rotation, aspect lock, flips, layer/order, locking, duplication, deletion, and reset controls.

**Technical decision:** `scaleX` and `scaleY` are the canonical persistent dimensions. The old `scale` column is retained only long enough to migrate existing props into both axes and is omitted from API responses. Pointer movement is a local Pixi preview; one authoritative PATCH occurs on pointer-up, which the existing scene WebSocket then broadcasts to players.

**Safety:** locked props cannot be moved, resized, rotated, or deleted, and that restriction is enforced by the server. Transform inputs are finite and bounded by the shared schema. The overlay lives on a GM-only render layer above the map and never appears in player view.

**Verification:** schema, server, and web production builds pass. The local asset round-trip suite now covers non-uniform transform persistence plus locked-transform and locked-delete rejection.

### 2026-08-25 — Longbow is finally a bow

**Problem:** the compendium had begun displaying item artwork, but entries without an icon stored in their database row still fell straight through to a category-wide fallback. For weapons, that fallback was a sword. The result was a Longbow page proudly displaying a blade.

**What changed:** added compact 32×32 pixel sprites for Longbow, Crossbow, Axe, Warhammer, and Flail, then introduced reviewed name-level fallbacks for the active revised-ruleset combat catalog. Polearms now use the Spear silhouette, chopping weapons use the Axe, blunt weapons use the Warhammer, bows remain bows, shields display a shield, and armor and ammunition use their corresponding art. Explicit item artwork still has first priority.

**Technical decision:** the compatibility mapping lives in the shared item resolver rather than in the compendium component. That immediately corrects older seeded rows and keeps compendium pages, player inventory, and ground loot consistent without requiring a destructive production-data rewrite.

**Verification:** focused tests prove Longbow, Crossbow, and Handaxe resolve to their reviewed sprites; the schema and web production builds pass, and `git diff --check` is clean.

### 2026-08-25 — The campaign gains a world between dungeons

The latest milestone closes the largest remaining Characters Book gaps locally. Replacement characters now receive server-rolled Background offers and can receive the Ref's optional lowest-party-TXP/equipment catch-up without trusting browser-supplied totals. All 276 traits have become purchasable tree data rather than a future placeholder.

The Ref Book now contributes 65 creature stat blocks and ten structured encounter tables. The GM's existing token browser became the encounter assembly surface: creatures can be searched, limited by Power, inspected for their actual Stamina, Speed, Slots, Reactions, and characteristics, then placed on the current scene.

The campaign dashboard also gained a persistent Village ledger. It begins with the five required level-1 institutions, tracks all twelve possible institutions, Prosperity, the 10-day cycle, the confirmed merchant sale rate, server-rolled Village events, and each character's important NPC connection. Pets, hirelings, and vehicles live alongside the village; hireling pay is derived from Power, and the three confirmed vehicles retain their real capacity and animal requirements.

Finally, crafting is no longer a note beside an item. The Compendium contains 70 exact armor/weapon material and enchantment recipes plus the sale-listed crafting materials. A project selects a recipe and inventory target, tracks its crafting goal, supports personal or institution work and rush jobs, and applies its completed upgrade to that exact item. The four-use enchantment maximum is enforced at the database boundary to protect it from concurrent requests.

Nothing in this milestone was pushed or deployed. Focused Village/crafting integration tests pass, the schema/server/web production builds pass, and the full revised-ruleset seed validates at 525 entries. The broad suite still has localhost-listening tests that require a less restricted environment, while an unrelated concurrent asset-snapshot branch remains outside this milestone.

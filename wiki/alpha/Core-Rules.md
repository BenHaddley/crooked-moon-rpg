# Core Rules

[⬅ Home](../Home.md)

> Source: `docs/01 Crows The Rules Book for Playtest 2.pdf` (official MCDM Productions playtest 2 rules booklet, dated 2026-08-18, 37 pages). This page is a condensed mechanical reference in our own words for building the app's rules engine — not a transcription. Exact wording, full random tables (Miasma effects, magic backlashes), and setting lore live only in the source PDF.
>
> **2026-08-25 update:** several sections below were cross-checked and expanded against a second, independent PT2 source — the community Foundry VTT project [`DimitroffVodka/crows_playtest`](https://github.com/DimitroffVodka/crows_playtest)'s `docs/RULES-BREAKDOWN.md` (`playtest-2` branch), which its developer built by OCR-transcribing the actual PT2 rulebook and cites by line number (`L####`). That source is dated 2026-08-22 — the same day as the official 8/22 playtest-packet hot-fix — so treat it as current. New material added this pass: exact probability/edge-bane resolution tables, the full maneuver/attack/reaction rules, hazards, and precise crafting/travel numbers that the original condensed pass on this page didn't capture. See [Known Issues and Errata](Known-Issues-and-Errata.md) for rulebook ambiguities and self-contradictions found along the way.

**Corrections to earlier pages in this wiki**, now that the real rules book is available:
- Spellcasting has **6 disciplines**: Alteration, Benefaction, Conjuration, Elemental, Illusion, Necromancy — the "Alchemy" and "Enchanting" entries under "Spellcasting Schools" on the character sheet extraction were miscategorized; those are **general expertises** (crafting-related), not spellcasting disciplines.
- Turn structure is **one maneuver + one action, OR two maneuvers** — not literally "two maneuvers and one action" every turn.
- General expertises number **18, not 17** — the earlier pass on this wiki dropped **Pick Lock** from the list (it's retained as its own expertise in PT2 despite overlapping Thievery by design).

## Dice & tests

- Tests roll **2d10 + a characteristic** (or 0, for a flat test). d10s and d6s are the only dice used. There is deliberately no social characteristic — talking is resolved by talking, not a roll.
- Three result tiers: **11 or lower = tier 1** (fail/setback), **12–16 = tier 2** (partial success/success at a cost), **17+ = tier 3** (full success).

Base probabilities on a raw 2d10 (before any modifier):

| Characteristic | Tier 1 | Tier 2 | Tier 3 |
|---|---:|---:|---:|
| +0 | 55% | 35% | 10% |
| +2 (starting max) | 36% | 43% | 21% |
| +4 (PC hard cap) | 21% | 43% | 36% |

A flat 55% failure rate at +0 is the number the rest of the system is built to claw back from (edges, expertise, assists).

- **Crit**: raw (unmodified) 2d10 = 19–20 (3% of rolls) → tier 3 regardless of banes or other penalties, plus a bonus effect defined per test type.
- **Doom**: raw 2d10 = 2–3 (3% of rolls) → tier 1 regardless of edges/expertise/other bonuses, plus a major setback. Nothing rescues a doom and nothing spoils a crit — together they're 6% of all rolls that bypass the modifier system entirely.
- **Four separate modifier channels**, applied in this order: (1) **Characteristic** — one only, pre-roll; (2) **flat Bonus/penalty** (±N, stacks — e.g. a masterwork tool's +2, Surprised's +1, squeezing's +1: flat numerics on purpose, not edges); (3) **Edge/Bane** — pre-roll, see below; (4) **Expertise** — the only **post-roll** channel, one per test, spent after seeing the result.
- **Edge/Bane resolution**: clamp each side to a max of 1 counted "double" first, then resolve — a single edge is **+2**, a single bane is **−2**; **two or more of the same** shifts the result **tier ±1** instead of stacking numerically (max tier 3 / min tier 1). One edge and one bane cancel exactly; e.g. three edges and one bane nets to a single **+2** edge, not a bigger bonus — "regardless of how many individual edges contribute," per the rule text. A double edge at +0 *eliminates tier 1* outright (barring a doom); a double bane eliminates tier 3 (barring a crit).
- **Expertise**: spent to bump a test's result up one tier (max tier 3), **one expertise and one use per test**, after the roll. All uses refresh on finishing a rest — **except resting inside the Miasma**, which doesn't restore them (see Overland Travel below). Cannot rescue a doom. Three categories, gated by what they apply to:
  - **General (18)**: Alchemy, Athletics, Blacksmithing, Enchanting, Endurance, Gymnastics, Handle Pet, Historical Lore, Lift, Magic Lore, Monster Lore, Nature Lore, Navigate, Pick Lock, Religious Lore, Search, Stealth, Thievery — exploration, investigation, crafting tests.
  - **Spellcasting (6)**: Alteration, Benefaction, Conjuration, Elemental, Illusion, Necromancy — castings only.
  - **Weapon (6)**: Bashing, Bow, Chopping, Slashing, Stabbing, Unarmed — weapon attacks only (see [Weapons](Weapons.md)).
  - Overlap between expertises is intentional (a magic sword could plausibly be identified by Blacksmithing, Enchanting, or Magic Lore) — the player argues, the Ref rules. **"You're An Expert":** simply having the matching expertise can waive a test entirely at the Ref's discretion, converting expertise from a passive bonus into a resource decision made every relevant test.
- **Resistance Rolls (RR)**: reactive tests made against an external danger (poison, explosions, mind effects), same 2d10+characteristic/tier structure. Gymnastics is the conventional expertise for Agility RRs, Endurance for Mind/Strength RRs. A crit on an RR can counter-harm the source; a doom adds 1d10 damage.
- **Assist**: a helper makes their own test *before* the main test; tier 1 → **−1** penalty to the assisted test, tier 2 → **+1**, tier 3 → **+2**. Expires after 1 combat turn. In combat it costs whatever the assisted test would cost (maneuver/action/reaction).
- **Group test**: everyone assists a nominated leader; the leader's roll decides the outcome for the whole group. If that roll costs something on a tier 2, the cost falls on the leader *and* anyone whose assist gave them a penalty.

## Characteristics

Three scores: **Agility (A)**, **Mind (M)**, **Strength (S)** — each ranges -5 to 5. New PCs start each score between -1 and 2; +4 is the max without magical help.

## Sizes

Six size categories (Tiny → Small → Medium → Large → Huge → "Holy Shit!"), each with a grid-squares-occupied and reach value; Medium (human-sized) is 1 square, reach 1.

## Combat

- Grid-based, 5ft squares, distance measured in squares (**diagonals cost the same as orthogonals**).
- **Side initiative, re-rolled every round**: one player rolls 1d10; 6+ means the PCs and allies act first that round, else enemies do. Within a side, players choose their own turn order.
- **Turn = one maneuver + one action, or two maneuvers.** Plus **1 reaction per round**, usable on anyone's turn (not just your own).
- **Surprised** creatures skip their first turn and take a **+1 bonus** (a flat bonus, not an edge) against attacks targeting them.
- **Size/reach**: Tiny/Small/Medium occupy 1 square with reach 1; Large is 2×2 with reach 2; Huge is 3×3 with reach 2; Holy Shit! is 4×4 with reach 3. Can't stop in another creature's space if within one size category of them; enemy-occupied spaces count as difficult terrain.

### Maneuvers

Move Speed · Shift (1 square, no opportunity attacks — can't Shift into/within difficult terrain) · Command (a pet) · Draw From Pack/Belt · Pick Up Item · Dump Backpack · Stand Up · **Grab** · **Escape Grab** · **Knockback**. The three contested ones are ordinary tiered tests:

| Maneuver | Test | Tier 1 | Tier 2 | Tier 3 |
|---|---|---|---|---|
| Grab | 2d10+S | target may counter | Push 1, or Shift | target is grabbed |
| Escape Grab | 2d10+A or S | grabber may counter | you escape, but grabber may counter | you escape + move 1 free |
| Knockback | 2d10+S | target may counter | Push 1 | Push 2 |

Note the recurring pattern: **failing a contested maneuver hands the opponent a counter.** Also: **Taunt** (action) — a creature within 10 squares takes a bane on attacks that don't include you. **Ready an Action** — name a trigger, spend your reaction when it fires.

### Attacks

Tier 1 = **miss**, tier 2–3 = **hit**, damage per the weapon or spell card (see [Weapons](Weapons.md)). **Unarmed strike** (always available, no item needed): `2d10 + A or S` — T1 target may counter, T2 `1 + A or S`, T3 `2 + A or S`.

- **Melee:** on a miss, the target may counter (see Reactions).
- **Ranged:** −2 per square beyond normal range (a penalty, not a bane); **bane** if the target is adjacent to you; a miss with allies adjacent to the target means rolling any die — odd hits a random ally for tier 2 damage; a doom with allies adjacent auto-hits an ally for tier 3. Fired ammunition is destroyed; thrown weapons can be recovered.
- **Crit on an attack** grants an extra action.
- **Multiple targets**: one roll, but per-target edges/banes can resolve to different tiers per target.
- Edge sources: **flanking** (allies on opposite sides of the enemy — blocked if either flanker is prone or grabbed), **high ground** (≥1 square above), attacking a prone target in melee, attacking while hidden.

### Reactions

One per round. Two universal ones:

- **Counter** — when an adjacent attacker gets tier 1 on a melee attack, Grab, Knockback, or Escape Grab against you, you deal your weapon's tier 2 damage back; on their doom, tier 3 instead. Does **not** trigger off a tier-1 opportunity attack.
- **Opportunity attack** — triggers when a creature leaves your reach (unmodified by weapon reach).

### Movement, forced movement, and line of effect

- Difficult terrain costs +1 per square moved into; swimming/climbing cost +1 unless you have that speed type; fully submerged without a swim speed imposes a bane on Agility and Strength tests.
- **Jumping**: `2d10 + A or S` (edge if you moved 2+ squares first) — T1 = 0 squares, T2 = 2 squares distance/1 height, T3 = `2 + A or S` (minimum 3) distance/1 height.
- **Teleport**: no opportunity attacks provoked, needs line of effect to the destination, can't land in an occupied space, ends grabs both ways, keeps you prone if you already were.
- **Flying**: knocked prone or reduced to speed 0 → you fall.
- **Push X** (straight line directly away) and **Slide X** (any direction, non-vertical) both ignore difficult terrain and provoke nothing, except that being pushed/slid into damaging terrain still hurts you. Neither can force a creature into an occupied space. Mundane forced-movement effects can't move anything larger than the source; magical ones can. "Vertical" effects can move a target up/down, and any forced move against a flying creature is automatically vertical.
- **Toppling an object** onto a creature its size or smaller: `1d10 + 2d10 per size category larger` (a Huge object on a Medium creature = 5d10). Toppling by hand: `2d10 + S` (bane if the object is one size larger than you, double bane if two); a tier-2 result topples it but costs you `1d6` piercing damage.
- **Line of effect**: any unobstructed corner-to-corner line grants it; fragile obstructions may not block at all. **Cover** (half a creature's form behind something solid) imposes a bane on attacks against them. **Light concealment** (fog, rain) imposes a bane on attacks and discern/search tests. **Heavy concealment** (including invisibility) imposes a **double bane**, plus you must guess the target's square — a wrong guess auto-misses.

## Damage, Stamina, and Wounds

Damage flows through three layers in strict order: **Armor Defense (AD) → Stamina → Wounds**.

- **AD belongs to items, not creatures** — each suit of armor and each shield has its own separate AD pool (see [Armor and Ammunition](Armor-and-Ammunition.md)); with more than one source, the defender chooses which pool depletes first. At 0 AD an item stops absorbing until repaired (a rest activity). **Piercing (P)** damage skips AD entirely and hits Stamina directly.
- **Stamina 0** kills a Ref-controlled creature outright. A player may ask for unconsciousness instead of death for their PC — the Ref may allow it, leaving them at 1 Stamina, waking at the end of the current DT.
- **Wounds are for PCs, humans, and animals only** — monsters have no slots and simply die at 0 Stamina. Taking damage while already at 0 Stamina gives 1 wound per point past 0, and **each wound fills one backpack slot of the wounded creature's choice**. Losing backpack capacity to wounds is the game's core injury/encumbrance coupling — a bloody-but-successful delve brings home less loot, because slots are shared between wounds and treasure. All slots wounded = dead.
- **Conditions** are strictly boolean (no stacking a second instance of one you already have — a new instance simply resets the first's duration):

| Condition | Effect | Ends |
|---|---|---|
| Blessed | Edge on all tests; attacks deal bonus damage = the characteristic used | end of DT |
| Grabbed | Speed 0, can't flank, attacks against you gain an edge, you move with your grabber | grabber releases/dies/is prone/unconscious/moves out of range, or you Escape Grab |
| Prone | Speed halved, bane on your melee attacks, can't flank, melee attackers vs. you gain edge, ranged attackers vs. you take bane | Stand Up maneuver |
| Vulnerable | Take an extra 1d6 damage each time you take damage | end of DT |
| Unconscious | Prone, speed 0, no actions, auto-doom on Agility/Strength tests, double bane on Mind-to-notice, attacks against you auto-hit at tier 3 | any damage taken; a shout within 10 squares |
| Weakened | Bane on all tests | end of DT |

  Three of the six expire at end-of-DT, tying conditions directly to the dungeon clock. **"Boned" is not a PT2 condition** — it's leftover Playtest 1 terminology still printed on two spell cards; see [Spellbooks](Spellbooks.md)'s note.
- **Usage Dice (UD)**: a pool of **d6s** tracked per item/effect. Roll all of an item's dice at the appropriate trigger (usually end of DT); each die showing **1 or 2 is removed**. At 0 UD the effect ends. Four expiry modes: **Useless** (spent for good), **Refuel** (restored with a named item), **Rest** (restored on rest), **Activate** (rolled on use rather than end of DT) — a 2-UD torch doesn't have a fixed lifespan, it has a decay curve.

## Hazards

- **Falling**: `1d6` piercing damage per 10 feet. A reaction RR (`2d10+A`) reduces it — tier 2 by 1d6, tier 3 by 2d6.
- **Starvation**: one starvation wound per day without food; all such wounds clear the instant you eat.
- **Suffocation**: hold your breath for `3 + Strength` rounds, then take `1d6` per round after that.

## Inventory

- **2 hand slots, 4 belt slots, 10 backpack slots** per PC — clothes and the backpack itself are free. Multi-slot items must occupy **adjacent slots in the same container** (no spanning hand+belt, no non-contiguous backpack slots). **Stacking** is same-kind only (5 potions, 3 locks, 2 oil flasks per slot are the printed examples — hands never stack).
- **250 gc of loose coin per slot** — the reason to buy a coin purse.
- **6 magic item slots**: Head, Neck, Waist, Arms, Finger, Feet — a separate axis from hand/belt/backpack, one worn item each. **Overload penalty**: putting two magic items in the same slot means you can't rest, and you take **1d6 wounds at the end of every DT** until resolved.
- Swapping items between slots is free outside combat. In combat: rearranging hands/belt costs a maneuver (you may drop things free as part of it); **getting something out of your backpack** costs a maneuver — declare the item, roll **1d10**, success if the result is ≥ at least one of the item's backpack slot numbers. So where you pack something determines how fast you can reach it under pressure — slot 10 is nearly always reachable, slot 1 almost never.
- Carrying a corpse costs slots by size, plus whatever it's wearing: Tiny 1 (stacks 3) · Small 2 · Medium 4 · Large 8 · Huge 16 · Holy Shit! 32 — hauling a Medium body costs 4 backpack slots, nearly half a PC's capacity.

## Dungeon turns & resting

- **Dungeon Turn (DT) = 30 minutes of real time** by default (configurable to 60/relaxed, 20/intense, or "1d6 rooms" for groups that dislike timers), representing an unspecified amount of in-fiction time. Fiction time is explicitly *not* correlated to it. Combat pauses the DT clock. Outside a dungeon, 2 hours of fiction = 1 DT for usage-dice purposes.
- **End of DT**: usage dice roll, end-of-DT effects/conditions expire, and the Ref makes an **encounter check** — roll `1d10 ≥ EN`. Default **EN 9**; **EN 8** if the level is crowded (20+ creatures) *or* the party left obvious chaos; **EN 7** if both. Rolling a 10 triggers the encounter immediately; a lower roll that still triggers means the Ref telegraphs a sign now (a distant roar, a half-eaten corpse) and the encounter lands next DT.
- **Greed Bonus**: treasure found in the **first three DTs** of a dungeon's first entry is worth **+30% / +20% / +10%** respectively — once per dungeon per group of players (explicitly including different characters played by the same people). A deliberate mechanical push against over-caution.
- **Resting** requires 6 uninterrupted hours (4+ asleep) and consuming 1 ration — restores **all Stamina**, **all expertise uses**, and **1 wound of your choice**. At the halfway point, end-of-DT effects/UD rolls trigger once; starting a rest ends the current DT with no encounter check, and a fresh DT begins when the rest ends. **In town**: up to 4 rest activities per day without sleeping (~2h each, benefit lands after); Tend Wounds is the exception and still needs 4h sleep, once per day.
- One optional **rest activity** per rest:

| Activity | Effect |
|---|---|
| Craft Equipment | One crafting roll (see Crafting below) |
| Harvest | Destroy a corpse for parts: `1d6` (Medium or smaller) / `2d6` (Large) / `3d6` (Huge) / `4d6` (Holy Shit!) |
| Identify Item | Learn a magic item's properties |
| Prepare for Task | **+2** to a specific named task in a specific place, lasting until your next rest |
| Repair Armor | Restore one armor/shield to full AD |
| Seclude Camp | **−1 EN** for this rest's encounter check (one per group; doesn't require finishing the rest) |
| Tend Wounds | Pick a target with ≥2 wounds, **not yourself** — they lose 2 wounds instead of 1 |

- **Light** has three levels — notation `X/Y` means X squares bright, Y squares dim beyond that. **Dim** imposes a bane on attacks and on tests to discern/search; **Darkness** imposes a **double bane** on the same, plus against a silently-moving target you must guess their square (wrong guess = automatic miss). Campfires by size: Tiny 0/5, Small 5/5, Medium 10/10, Large 15/15, Huge 20/20. Dousing a UD-tracked light source still costs a UD roll — you can't dodge decay by snuffing it early.

## Overland travel

- Measured in **5-mile hexes**. Daily procedure: set pace → everyone declares a travel role and tests → encounter check → explore any destination in DTs → rest → Miasma RR → repeat.

| Pace | Hexes/day | Encounter Number (EN) | Role tests |
|---|---:|---:|---|
| Slow | 1 | 8 | edge |
| Normal | 2 | 7 | — |
| Fast | 3 | 6 | bane |

  Pace is capped by the **slowest** creature/mount/vehicle in the group: speed ≤3 loses a hex, speed 7–9 gains one, speed 10+ gains two. Roads add a hex but reduce EN by 1; crossing water or going upstream costs a hex, downstream gains one. **EN can never exceed 10.**
- **Travel roles**: Supporter, Guide (one only), Scout, Tracker — up to 3 creatures per role except Guide; anyone else can assist. A vacant role forgoes both its benefit and its risk. Each role offers several 2d10+characteristic tiered task tests (e.g. Follow Safe Route grants edges on the Miasma RR, Make Camp raises the rest's EN or buffs crafting, Support Everyone). *Note: the rulebook itself is inconsistent about this role's name — "providers," "Tracker," and "forage role" all appear for what looks like the same role; see [Known Issues and Errata](Known-Issues-and-Errata.md).*
- **Getting lost**: the Ref secretly rolls 1d6 per hex exited (counting clockwise from north) and tracks the group's true position; the Guide can test to get back on track, or the group finds a map/landmark.
- **The Miasma** — a corrupting magical haze covering outdoor Cornath (residue of the Necromancer War), unable to enter spaces fully enclosed in stone or metal. Resting in it **doesn't restore expertise uses** (everything else about the rest still works). At the end of every rest taken in it, each human tests `2d10 + M`: **T1** → gain a level of **cruelty** and roll on the Miasma Effects table (paired good/bad effects, e.g. despondent but an edge on sneaking); **T2** → nothing; **T3** → clear all your cruelty, or bump a companion's result up a tier. Each cruelty level is a cumulative **−1 to future Miasma RRs** — a debt spiral, cleared only by resting somewhere Miasma-free. **13+ cruelty → your character becomes a permanent Ref-controlled NPC.**

## Spellcasting

- Magic lives in **spellbooks**, not casters — anyone holding one can try to cast it. A spellbook must be in a **hand slot** to use. See [Spellbooks](Spellbooks.md) for the 25 confirmed spells.
- A spell lives in a spellbook with a **rank** (0–5, higher = more powerful) and a **discipline** (the 6 listed above under "Corrections").
- **Casting time**: Action, Maneuver, Reaction (cast in response to a trigger), or Out of Combat (10 min, non-combat-only).
- A spell's description specifies its **target** (a count, or "All"; can restrict to allies/enemies/creatures/objects/summoned), **range**, **area of effect** (Aura X / Cube X / Line A×B), and **duration** (Instant, until end of the current DT, or tracked in usage dice).
- **Casting is always a Mind test** — only the matching spellcasting expertise can improve it. **Spellbook usage dice are rolled on every single cast** and refresh on rest — but **a crit means you skip the UD roll entirely**, so a crit is effectively a free cast.
- **Magic backlash** — two triggers, deliberately simpler than Playtest 1: (1) a **doom** on a casting, or (2) the **chaos roll** — on a non-doom tier-1 casting, roll 1d6; a 1 triggers a backlash. ⚠ Playtest 1's GM-secret, world-level "Chaos Count" accumulator is **gone** in PT2 — see [Known Issues and Errata](Known-Issues-and-Errata.md) for the six Discipline Mastery traits that still print the old term. Backlash resolution: the Ref rolls `d100 + the spell's rank` on a 105-row Backlashes table — the backlash happens *instead of* the spell, but the spellbook's UD is still rolled. Higher-rank casting skews the roll toward the table's more severe end (91–105 are permanent/fatal-tier results, including character-ending outcomes at the very top).
- **Summoned creatures** behave like pets but need no command test.

## Crafting

- Craftable items list a required **expertise with enough uses**, **materials** (sometimes harvested from a monster corpse via the Harvest rest activity), and **tools** tied to that expertise (Alchemy → alchemist's tools, Blacksmithing → blacksmith's tools, Enchanting → enchanter's tools).
- A **crafting roll** happens during the Craft Equipment rest activity — a special Mind test that keeps its **full numeric total, no tiers**, as "crafting points" toward the item's stated **crafting goal**. Enough accumulated points across one or more rests completes the item; surplus points roll over into a second copy of the same item.
- Crafting-roll special rules that break the normal test framework: minimum total is **1** however bad the roll, **unless you doom** (which yields **0**); a **crit** grants another crafting roll in the same rest activity; a **double edge or an expertise** grants a flat **+4** instead of its usual effect, and a **double bane** is **−4**; you may apply **up to two expertises** to a single crafting roll — the one deliberate exception to "one expertise per test."
- Multiple creatures resting together, all meeting the item's prerequisites, can pool crafting rolls toward the same item.
- **Identifying magic items**: ask a relevant NPC, use the Identify Item rest activity, or experiment (risking a harmful or cursed result). Or test `2d10 + M`, once per item ever: T1 = you accidentally activate it harmfully, T2 = nothing, T3 = full properties revealed.

## Creature stats

Monsters and NPCs use the same characteristic/Stamina/test framework as PCs, with four differences (see [Monsters](Monsters.md) for a sample bestiary): a **Power** rating (0–50 threat scale, though the actual bestiary sample only reaches into the low double digits), **no inventory slots** (they simply die at 0 Stamina, unlike PCs/humans/animals which take wounds), limited-use **X/Rest** features (a crit refunds one use), and a stated number of **reactions** (1 by default, some have more). A creature forced to release grabbed targets when grabbing a new one releases an equal number.

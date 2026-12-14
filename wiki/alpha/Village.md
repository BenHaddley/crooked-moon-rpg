# Village

[⬅ Home](../Home.md)

> Source: `docs/MCDM Crows Public Playtest August-Sept 2026/02 Crows Characters Book for Playtest 2.pdf` (official MCDM Productions playtest 2 Characters booklet). Supersedes the earlier version of this page, which was built from a community-run spreadsheet before the official Characters booklet was available — every mechanic below is now confirmed directly from the source book.

A settlement-level economy layer, tracked per-village rather than as a battlemap Scene (see `docs/playtest2-migration.md`'s Village phase).

## The village itself

Every Cornath settlement lives inside a ruin, enclosed against the Miasma and the monsters in the wilds. A campaign's **starting village** begins with a Blacksmith, Crypt, General Store, Inn, and Temple (all 1st level) plus one other institution the group picks together, and gets a name chosen by the group. PCs can visit **other villages** to trade/rest (same rules, but the group doesn't invest in or track them — only their own home village), and can found an **additional village** later for 15,000 gc (10 days to establish).

Each PC has a small **home** in the village — a secure place to store equipment/treasure, and while in the village a PC doesn't need to track food or shelter.

## Prosperity

A single number per village, **0 at the start of a campaign**, ranging **-10 to 10**. Raising it costs money (spend 10,000+ gc in a village during a cycle on institution goods to raise Prosperity by 1); it drops by 1 automatically at the end of any cycle where nothing raised it. Prosperity affects two things directly:
- **Sale price** you get selling items to the village (a Sale Percentage table runs from 30% at Prosperity -10 up to 70% at Prosperity 10).
- **Village Events** (see below) — the roll is `1d10 + Prosperity`, so a higher Prosperity skews toward the beneficial end of the table and a lower one toward the harmful end.

## Village Cycle

A cycle is **10 days**. At the end of each cycle: merchants restock, institutions can be upgraded, and the Ref rolls once on the Village Event table (`1d10 + Prosperity`) — a d20-ish spread from "a monster attack destroys an institution" at the very low end through "a group of villagers want to found a new institution" at the very high end, with most results being small, mixed merchant-stock/pricing swings.

## Institutions

Each institution has a **Founding Price** (gc to establish it, effective next cycle), a **Level** (1st to start, raised by paying its own Advancement Table price, effective next cycle), and either an **Artisan** role (crafts items given the materials, at a crafting-roll bonus equal to level) or a **Merchant** role (buys/sells specific goods), sometimes both. Confirmed institutions:

| Institution | Founding Price | Role | What it does |
|---|---|---|---|
| Alchemist | 3,000 gc | Artisan + Merchant | Crafts/sells alchemy items, alchemist's tools; identifies alchemy items for 10 gc |
| Auction House | 2,000 gc | Merchant | Buys any valued item; occasionally sells a unique magic item |
| Barracks | 3,000 gc | Merchant | Hireling recruitment, up to a level-gated max power |
| Beacon | 4,000 gc | Special | A Miasma-pushing tower; its cleared radius grows with level (1 hex at 1st, up to 6 hexes at 5th w/ full Prosperity) |
| Blacksmith | 3,000 gc | Artisan + Merchant | Crafts/sells blacksmithing items, armor repair, magic weapons/armor |
| Bookseller | 3,000 gc | Merchant | Buys/sells spellbooks (by rank) and lore books |
| Crypt | 2,000 gc | Special | Interred dead PCs grant a one-time **boon** (Cooperation, Disappearance, Escape, Flight, Fury, Greed, Knowledge, Rescue, Swiftness, or Vitality) another crow can pray for and use once |
| Enchanter | 3,000 gc | Artisan + Merchant | Crafts/sells enchanted items, personal wards at 4th level |
| General Store | 1,000 gc | Merchant | Buys/sells non-weapon, non-armor mundane gear |
| Inn | 1,000 gc | Special | Free lodging for villagers; gambling (Over/Under 7, Guess the Number) as a rest activity |
| Stables | 2,000 gc | Merchant | Pets, vehicles, vehicle repair, animal feed |
| Temple | 2,000 gc | Artisan + Merchant | Alchemy/blacksmithing/enchanting crafting; wound removal for 100 gc/wound; item recovery via a ritual |

Selling to any merchant institution uses the Prosperity-based Sale Percentage above; buying availability is generally gated by the institution's level.

## NPC Connections

Every PC creates (or joins) an NPC in their village called a **connection** — pick a relationship and one of ~13 confirmed benefit types (Animal Lover, Caretaker, Concerned, Crafty, Foodie, Magic Enthusiast, Money Bags, Monster Collector, Rival, Smarty Pants, etc.), each granting a small recurring in-village perk (e.g. Caretaker heals extra wounds when you rest at their home; Money Bags will loan you gc).

## Retirement

A PC with **60,000+ TXP** (total XP earned) can retire to become a village NPC instead of continuing to delve, choosing one lasting benefit (Best Steward Ever, Crow Daddy, Generous Benefactor, Master Mentor, or Work With My Hands) — e.g. Master Mentor lets other PCs learn up to 3 of the retired PC's traits at half XP cost.

## Superseded from the earlier version of this page

- "Total Cycles / Day in Cycle" — a cycle is confirmed as exactly 10 days.
- "Crypt Boons" — now fully confirmed (10 named boons, spent once each).
- "Miasma resistance tests" — confirmed as an overland-travel mechanic, not a village one (see [Core Rules](Core-Rules.md)); the **Beacon** institution is the village-side Miasma mechanic instead.

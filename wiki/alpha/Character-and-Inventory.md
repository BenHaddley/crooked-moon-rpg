# Character and Inventory

[⬅ Home](../Home.md)

> Source: `docs/MCDM Crows Public Playtest August-Sept 2026/02 Crows Characters Book for Playtest 2.pdf` (official MCDM Productions playtest 2 Characters booklet). Supersedes the earlier version of this page, which was built from a community-run spreadsheet before the official Characters booklet was available (linked below for provenance): https://docs.google.com/spreadsheets/d/1SIEakkKVnm9uvZIb7FzXdTeJaPUR7c7L5fyrjIiR7io/edit

## Core characteristics

Three: **Strength**, **Mind**, **Agility** (also see [Core Rules](Core-Rules.md)). No species/ancestry concept exists anywhere in the Characters booklet — character creation runs entirely off Background + characteristics + trait + equipment, confirmed absent rather than merely unresolved.

## Resources

- **Stamina** (current/max) — the only life/health-equivalent resource. No separate HP, no Mana/MP.
- **Unspent XP / Total XP (TXP)** — see Advancement below, now fully confirmed.

## Conditions

Blessed, Grabbed, Prone, Vulnerable, Unconscious, Weakened — see [Core Rules](Core-Rules.md). ("Boned" from this page's earlier version doesn't exist in any official source and was a stray community-repo term - already flagged and removed.)

## Expertises (not "Skills")

The changelog between playtest 1 and this playtest explicitly states **skills were removed and replaced by expertises** - this page's old "Skills" heading was pre-that-change terminology. Three categories, matching [Core Rules](Core-Rules.md)' expertise system:
- **General (18):** Alchemy, Athletics, Blacksmithing, Enchanting, Endurance, Gymnastics, Handle Pet, Historical Lore, Lift, Magic Lore, Monster Lore, Nature Lore, Navigate, **Pick Lock**, Religious Lore, Search, Stealth, Thievery — corrected 2026-08-25: an earlier pass on this page dropped Pick Lock, which is retained as its own expertise in PT2 despite deliberately overlapping Thievery.
- **Spellcasting (6):** Alteration, Benefaction, Conjuration, Elemental, Illusion, Necromancy (matches [Core Rules](Core-Rules.md); see [Spellbooks](Spellbooks.md) for the 25 confirmed spells)
- **Weapon (6):** Bashing, Bow, Chopping, Slashing, Stabbing, Unarmed (see [Weapons](Weapons.md), including the always-available baseline Unarmed Strike)

## Crow Creation (character creation procedure - now fully confirmed)

1. **Roll for Background** - roll 2d6 (first die = left/tens column, second = right column) on the Backgrounds table (36 entries, d6+d6, alphabetical - see below).
2. **Record Statistics** - your background sets expertise uses, a Stamina score, and a starting trait (from a trait tree - see below). Every PC has **starting Speed 5**.
   - **Characteristic Adjustments:** your background sets ONE characteristic to **2** (sometimes it's fixed, sometimes a choice between two named characteristics). Your remaining two characteristics are your choice of **"a 1 and a 0"** or **"a -1 and a 2."**
3. **Name and Feature** - a name and one distinguishing, freeform feature (tattoo, voice, personality trait, etc.)
4. **Equipment Cards** - your background grants specific starting equipment. Every PC additionally starts with an empty coin purse, a knife, a rope, 6 rations, and **3d6 gc**.
5. **Village Stuff** - make an NPC connection in your village (see [Village](Village.md)); if this is your group's first character, work together to found the village.

### Backgrounds (36, confirmed exhaustive)

Presented alphabetically in the book, selected via 2d6: Acolyte of the Gardner, Acolyte of the Healer, Acolyte of the Smith, Acolyte of the Three, Acolyte of the Warrior, Alchemist, Apprentice Mage, Archer, Assassin, Beggar, Blacksmith, Bodyguard, Cartographer, Conjurer, Cook, Duelist, Entertainer, Executioner, Farmer, Gladiator, Hunter, Hydromancer, Illusionist, Keraunomancer, Knight, Merchant, Miner, Noble, Pugilist, Pyromancer, Sage, Soldier, Thief, Tinkerer, Transmuter, Village Watch. Each grants: one characteristic set to 2 (fixed or a choice of two), a Stamina score (5, 7, or 9 depending on background), 1 starting trait, a short list of expertise uses, and a specific equipment loadout (weapon/tool + spellbooks where relevant + a torch). **Full per-background stat table (characteristic bonus, Stamina, starting trait, expertise list, equipment) now at [Backgrounds](Backgrounds.md)** — pulled from a community source and flagged there as needing a PT2 re-check on exact expertise/trait-tree naming.

## Advancement

XP-based, not flat levels. Whenever the party recovers treasure/equipment outside the village that wasn't bought/crafted/already owned, **each PC gains XP equal to the item's gc value ÷ number of players** (unique items have no gc cost - their XP value is printed on their card instead). XP/TXP can only be spent/gained **after finishing a rest**.

**Expertise & Stamina Advancement** (from Total XP): at TXP 100 / 500 / 1,250 / 2,250 / 3,500 / 5,000 / 10,000 / 20,000 / 30,000 (and every 30,000 after), you get a bonus - choose one of: **3 expertise uses** (any combination, capped per-expertise by a rising max: 2 uses through the 6th bonus, then 3, then 4 from the 8th bonus on), **+2 max Stamina**, or **1 expertise use + 1 max Stamina**.

**Characteristics Advancement** (from Total XP, separate track): at TXP 5,000 / 15,000 / 30,000 (and every 30,000 after), **+1 to one characteristic, to a max of 4** (confirms `MAX_UNAUGMENTED_CHARACTERISTIC = 4` already in this codebase). If all three characteristics are already at 4 when this bonus triggers, +2 max Stamina instead.

**Buying traits:** after a rest, spend XP on any trait connected (via the tree's lines) to a trait you already have - starting traits (top of each tree) cost 500 XP; each trait can only be bought once.

**Minimum Modifier:** any increase/decrease tied to a characteristic has a minimum of 1, even if the characteristic itself is 0 or negative.

**New PC after death:** roll on the Backgrounds table an extra number of times equal to the dead PC's number of Advancement bonuses received, and pick any background from the results. If badly behind the party's TXP, the Ref can start the new PC at the lowest TXP in the party and hand over half that value as one-time equipment gc.

**Retirement:** a PC with 60,000+ TXP can retire into the village as an NPC - see [Village](Village.md).

## Trait Trees (23 confirmed, 12 traits each = 276 total)

Alchemy, Alteration, Archery, Armor, Bashing, Benefaction, Blacksmithing, Camping, Chopping, Conjuration, Elemental, Enchantment, Illusion, Knowledge, Leverage, Necromancy, Pets, Reputation, Slashing, Stabbing, Thievery, Travel, Unarmed. Each tree is a 4-tier grid (three traits at 500 XP/"Starting", then rows at 1,000 / 1,500 / 2,000 XP), thematically grouped (e.g. Alchemy = "creating and using acid, poisons, potions, and bombs"; Travel = "fast, safe, and profitable overland travel"). **All 276 traits are now catalogued (name, tier/column, connects-to, and a short paraphrased mechanical gist per trait — not verbatim book text, per this project's copyright practice) at [Trait Trees](Trait-Trees.md)**, sourced from a community transcription and flagged there as Playtest-1-dated, unconfirmed against PT2. [Starting Traits](Starting-Traits.md) remains the older, narrower page covering just the 36 traits each Background can grant at creation.

## Inventory

**2 hand slots, 4 belt slots, 10 backpack slots** - confirmed exactly matching [Core Rules](Core-Rules.md). Currency is **gold coins (gc)**; a slot holds 250 loose coins or one purse holding up to 500 gc.

### Equipment categories

- **Gear** - mundane non-weapon, non-armor equipment (rope, torch, lantern, lockpick set, spyglass, etc.), each with a standard/fine/masterwork price tier. Full table at [Gear, Consumables, and Loot](Gear-Consumables-and-Loot.md).
- **Weapons** - six types (bashing, bow, chopping, slashing, stabbing, unarmed), each with qualities like Brutal, Cumbersome, Disengage, Dismember, Light, Parry X, Pummeling, Reload. **19 base weapons confirmed** (not 17 as an earlier pass on this page had it, and there's no "Flail" — that entry doesn't appear in the validated 19-weapon list): Hammer, Mace, Mace (Polearm), Maul, Knife, Sword, Glaive, Greatsword, Handaxe, Axe, Halberd, Greataxe, Stiletto, Spear, Pike, Warpick, Shortbow, Longbow, Crossbow — plus ammunition (arrows, bolts). **Full stat table, and the always-available baseline Unarmed Strike, at [Weapons](Weapons.md).** Weapons can be upgraded with better materials (steel/archmage obsidian/necromancer silver/star diamond/elemental essence) and enchanted (17 confirmed weapon enchantments - Absorbing, Dancing, Defending, Exploding, Flaming, Frosty, Gashing, Hewing, Hungry, Impact, Infinity, Lightning, Poisoning, Raging, Returning, Slaying, Sworn Foe, Teleporting, Vicious, Weakening).
- **Armor** - four types (Shield, Light, Medium, Heavy), each with a fixed AD/slot/price — full table at [Armor and Ammunition](Armor-and-Ammunition.md); also upgradeable by material and enchantable (18 confirmed armor enchantments, several overlapping the weapon list plus armor-specific ones like Climbing, Passthrough, Silent, Speedy, Waterwalking).
- **Crafting materials** - generic-per-material inventory cards (ore/wood/monster-part bars and logs), most found via adventuring, some purchasable.
- **Pets** - owned animals with their own backpack-style inventory slots and a harness; can wear barding (armor, at a size-based price/slot multiplier); befriended via a 2d10+Mind test. Sample pet stat blocks (Cat, Dog, Goat, Horse) at [Monsters](Monsters.md).
- **Hirelings & Vehicles** - NPCs and carts/wagons hired/bought in the village, with daily pay, Stamina, and (for vehicles) animal-team requirements.

## Unresolved / not yet transcribed

- Full price/effect tables for weapon/armor materials and enchantments (names are confirmed above, exact numbers aren't).
- The Ref Book (monster stats, GM-side rules) and Dungeons Book (premade dungeons) remain mostly unread — [Monsters](Monsters.md) has a partial 11-creature sample pulled from a community source as a first, incomplete fill of that gap.
- See [Known Issues and Errata](Known-Issues-and-Errata.md) for confirmed rulebook ambiguities and self-contradictions (e.g. the "chaos count" terminology surviving in six Discipline Mastery traits after PT2 replaced the mechanic).

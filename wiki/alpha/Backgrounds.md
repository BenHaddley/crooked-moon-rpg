# Backgrounds

[⬅ Home](../Home.md)

> Source: community Foundry VTT system [`DimitroffVodka/crows_playtest`](https://github.com/DimitroffVodka/crows_playtest) (`playtest-2` branch), `src/packs/crows-backgrounds/*.yaml`. **This data is Playtest 1 (dated 2026-05-26) and has not been touched since** — unlike [Core Rules](Core-Rules.md)' baseline test/attack mechanics (which a separately-sourced PT2 document confirms), nothing here has been reconfirmed against the actual Playtest 2 Characters Book. Two concrete signs of drift, visible in the raw data itself:
>
> - **Expertise names are Playtest 1 terms.** The "Skills/Expertises" column below still uses `climb`/`jump`/`swim` (merged into **Athletics** in PT2), `sabotage`/`sleightOfHand` (merged into **Thievery**), `handleAnimal` (renamed **Handle Pet**), and `pickLock` (retained as **Pick Lock**, per [Character and Inventory](Character-and-Inventory.md)'s confirmed PT2 remapping). Read each entry through that mapping, not literally.
> - **Four starting-trait trees don't exist in the confirmed 23-tree PT2 list**: Beggar and Miner cite a "**Scavenging**" tree, Blacksmith cites "**Smithing**," and Village Watch cites "**Polearm**." None of those names appear among the 23 confirmed trait trees (Alchemy, Alteration, Archery, Armor, Bashing, Benefaction, Blacksmithing, Camping, Chopping, Conjuration, Elemental, Enchantment, Illusion, Knowledge, Leverage, Necromancy, Pets, Reputation, Slashing, Stabbing, Thievery, Travel, Unarmed) — these are stale PT1 tree names, almost certainly renamed/merged (Smithing→Blacksmithing seems safe to assume; Scavenging and Polearm's PT2 fate is unconfirmed).
>
> Treat the **Background list, characteristic bonus, Stamina, and equipment loadout** columns as solid (structural facts unlikely to have changed), and the **exact expertise/skill names and starting-trait tree names** as needing a PT2 source check before use in the app.

## All 36 backgrounds (2d6 table, alphabetical)

| Background | Characteristic → 2 | Stamina | Starting Trait | Expertises granted (PT1 names) | Starting equipment |
|---|---|---:|---|---|---|
| Acolyte of the Gardner | Mind | 5 | Enchantment: Material Transfer | handleAnimal, natureLore, navigate, religiousLore, swim, benefaction, elemental | holy symbol, torch |
| Acolyte of the Healer | Mind | 7 | Benefaction: Enhanced Healing | alchemy, lift, religiousLore, benefaction, bashing | holy symbol, lantern, mace, oil flask |
| Acolyte of the Smith | Mind | 7 | Enchantment: Hands for Tools | alchemy, blacksmithing, enchanting, religiousLore, benefaction | holy symbol, magnifying glass, torch |
| Acolyte of the Three | Mind or Strength | 7 | Necromancy: Soul Absorption | magicLore, monsterLore, religiousLore, necromancy, chopping | axe, torch |
| Acolyte of the Warrior | Mind or Strength | 9 | Benefaction: First Responder | religiousLore, benefaction, chopping | axe, holy symbol, torch |
| Alchemist | Mind | 5 | Alchemy: Midnight Oil | alchemy, enchanting, magicLore, monsterLore, sabotage, search, bow | acid vial, alchemist's tools, bucket, healing potion, lantern, oil flask |
| Apprentice Mage | Mind | 5 | Alteration: Alteration Stone | enchanting, magicLore, monsterLore, alteration, conjuration, elemental, illusion | — |
| Archer | Agility | 7 | Archery: Point Blank | climb, hide, sneak, bow, unarmed | quiver of 20 arrows, shortbow, spyglass, torch, whistle |
| Assassin | Agility | 5 | Thievery: Seize the Advantage | climb, gymnastics, hide, pickLock, sneak, bow, slashing | extra knife, poison vial, quiver of 20 arrows, shortbow, torch |
| Beggar | any | 7 | Scavenging: More for Less | endurance, hide, lift, search, sneak | lock, pot, string, tent, torch |
| Blacksmith | Strength | 7 | Smithing: Double Duty | blacksmithing, endurance, lift, sabotage, bashing | bell, chain, maul, smith's tools, torch |
| Bodyguard | Strength | 9 | Armor: Interposing Arm | endurance, hide, slashing | ball bearings, light armor, shield, sword, torch |
| Cartographer | Mind | 7 | Travel: Orienteering | historicalLore, monsterLore, natureLore, navigate, search | compass, journal, lantern, lore book (historical), oil flask, quill and inkpot |
| Conjurer | Mind | 7 | Conjuration: Jumper | handleAnimal, magicLore, monsterLore, navigate, conjuration | chain, torch |
| Cook | any | 7 | Camping: Hearty Meals | alchemy, endurance, lift, natureLore, slashing | cook's utensils, hearty ration ×2, pot, torch |
| Duelist | Agility | 9 | Slashing: Finesse the Blade | gymnastics, historicalLore, slashing | light armor, lore book (historical), mirror, sword, torch |
| Entertainer | Agility | 5 | Camping: Song of Rest | climb, endurance, gymnastics, handleAnimal, historicalLore, jump, sleightOfHand | 10-foot pole, chalk, mirror, musical instrument (lute), torch |
| Executioner | Strength | 9 | Chopping: Chop 'Em Down | lift, chopping, unarmed | chain, greataxe, ladder, lock, torch |
| Farmer | Strength | 7 | Pets: Buddy | blacksmithing, endurance, handleAnimal, lift, natureLore | 10-foot pole, animal feed ×6, goat (pet), pot, torch |
| Gladiator | Strength | 9 | Stabbing: Bury the Point | jump, lift, stabbing | light armor, mirror, pike, rage potion, torch |
| Hunter | Agility | 5 | Travel: Foraging Expert | handleAnimal, hide, natureLore, navigate, sneak, swim, bow | animal feed ×6, dog (pet), quiver of 20 arrows, shortbow, torch |
| Hydromancer | Mind | 7 | Elemental: Water Shield | alchemy, enchanting, magicLore, swim, elemental | journal, quill and inkpot, torch |
| Illusionist | Mind | 5 | Illusion: Lasting Illusion | hide, magicLore, monsterLore, pickLock, search, sneak, illusion | card deck, whistle |
| Keraunomancer | Mind | 7 | Elemental: Hurl the Storm | blacksmithing, enchanting, magicLore, elemental, bashing | mace, mirror, torch |
| Knight | Strength | 9 | Slashing: Swordplay | handleAnimal, historicalLore, slashing | animal feed ×6, greatsword, horse (pet), lantern, light armor, oil flask |
| Merchant | Mind | 7 | Camping: Plotting | historicalLore, lift, navigate, search, sleightOfHand | journal, lantern, merchant's scales, oil flask, quill and inkpot, 50 gc |
| Miner | Strength | 7 | Scavenging: Lasting Light | climb, endurance, lift, navigate, stabbing | chalk, grappling hook, lantern, oil flask, pickaxe, shovel |
| Noble | Agility or Mind | 7 | Reputation: Call Daddy | handleAnimal, historicalLore, religiousLore, sneak, bow | animal feed ×6, horse (pet), lantern, lore book (historical), oil flask, 50 gc |
| **Pugilist** | Agility or Strength | 9 | **Unarmed: Pack a Punch** | climb, jump, unarmed | chalk, light armor, lore book (monsters), rage potion, torch |
| Pyromancer | Mind | 5 | Elemental: Make It Burn! | alchemy, enchanting, magicLore, swim, elemental | magnifying glass, string, torch |
| Sage | Mind | 5 | Knowledge: Cram | historicalLore, magicLore, monsterLore, natureLore, navigate, religiousLore, sabotage | journal, lore book (monsters), lore book (nature), quill and inkpot, torch |
| Soldier | Strength | 9 | Armor: Stalwart | endurance, bow, stabbing | light armor, quiver of 20 arrows, shortbow, spear, torch |
| Thief | Agility | 5 | Thievery: Stealthy | gymnastics, hide, pickLock, sabotage, search, sleightOfHand, sneak | crowbar, grappling hook, knife (extra), lockpick set, torch |
| Tinkerer | Mind | 5 | Knowledge: Improvised Equipment | alchemy, blacksmithing, enchanting, pickLock, sabotage, search, chopping | alchemist's tools, blacksmith's tools, handaxe, lockpick set, torch |
| Transmuter | Mind | 5 | Alteration: Lasting Alteration | alchemy, blacksmithing, enchanting, magicLore, pickLock, sabotage, alteration | chalk, torch |
| Village Watch | Strength | 9 | Polearm: Begone | jump, search, stabbing | chain, lantern, light armor, oil flask, pike, whistle |

Every background also grants the universal starting kit (empty coin purse, knife, rope, 6 rations, 3d6 gc) per [Character and Inventory](Character-and-Inventory.md) — not repeated in the equipment column above.

## Pugilist detail

See [Weapons — Unarmed Strike](Weapons.md#unarmed-strike-baseline-rule-not-a-weapon-card) for the baseline unarmed attack, and [Trait Trees — Unarmed](Trait-Trees.md) for the full tree. The Pugilist's starting trait, "Pack a Punch," on file (PT1 text, unconfirmed for PT2 — a Patreon devlog reports a buff): *tier-3 unarmed/improvised-weapon hits deal bonus damage equal to Agility or Strength.*

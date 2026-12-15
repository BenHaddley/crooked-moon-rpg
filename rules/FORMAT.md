# Compendium content format

Every file under `rules/` (recursively) is a JSON array of compendium entries.
`pnpm seed:rules` validates each entry against `CompendiumEntrySchema` in
`packages/schema/src/compendium.ts` and upserts it into the database.

- `rules/srd-5.2/`: generated from the System Reference Document 5.2 (CC-BY-4.0)
  by `apps/server/src/scripts/import-srd.ts`. Don't hand-edit; re-run the importer.
- `rules/crooked-moon/`: content from *The Crooked Moon* (Legends of Avantris),
  recorded as **game mechanics plus short summaries written in our own words**.
  No passages copied from the book, no lore beyond one or two sentences per entry.

## Entry envelope

```json
{
  "id": "spell.acid-arrow",
  "type": "spell",
  "slug": "acid-arrow",
  "name": "Acid Arrow",
  "sourcePage": null,
  "wikiPageRef": null,
  "grants": [],
  "choices": [],
  "data": { "source": "srd-5.2", "...": "type-specific fields below" }
}
```

- `id` is always `<type>.<slug>`. `slug` is lowercase kebab-case, unique per type.
  When a Crooked Moon entry would collide with an SRD slug, prefix it with `cm-`.
- `data.source` is `"srd-5.2"` or `"crooked-moon"`.
- `sourcePage` is the book's printed page number where known, otherwise `null`.
- `data.summary` (optional on SRD entries, required on Crooked Moon entries) is one
  to three sentences describing the entry in plain language.
- Ability names are always full lowercase: `strength`, `dexterity`, `constitution`,
  `intelligence`, `wisdom`, `charisma`.
- Skill names are lowercase kebab-case: `acrobatics`, `animal-handling`, `arcana`,
  `athletics`, `deception`, `history`, `insight`, `intimidation`, `investigation`,
  `medicine`, `nature`, `perception`, `performance`, `persuasion`, `religion`,
  `sleight-of-hand`, `stealth`, `survival`.
- Rules text uses `**Bold.**` run-in headings and Markdown tables where needed.

A **feature** (used by species, classes, subclasses, feats, backgrounds, items,
monsters) is `{ "name": string, "level"?: number, "text": string }`.

## `species`

```json
"data": {
  "source": "crooked-moon",
  "summary": "…",
  "creatureType": "Humanoid",
  "size": ["Small"],              // more than one = the player chooses
  "speed": 30,                    // walking speed in feet
  "otherSpeeds": { "climb": 30 }, // optional
  "darkvision": 60,               // optional, feet
  "traits": [ { "name": "Fiendish Fortune", "text": "…" } ],
  "spells": [ { "spell": "minor-illusion", "level": 1 }, { "spell": "charm-person", "level": 3 } ],  // optional, spells the species grants by character level
  "spellcastingAbility": ["intelligence", "wisdom", "charisma"]  // optional, player picks one
}
```

Put fixed proficiencies in `grants` (`{ "kind": "skill_proficiency", "params": { "skill": "perception" } }`,
`{ "kind": "damage_resistance", "params": { "type": "fire" } }`) and player picks
in `choices` (`{ "kind": "skill_proficiency", "count": 1, "options": ["insight", "perception", "survival"] }`).

Other species choice kinds:

- `lineage`: pick one sub-option of a trait, e.g.
  `{ "kind": "lineage", "count": 1, "options": ["drow", "high-elf", "wood-elf"], "params": { "trait": "Elven Lineage" } }`.
  The chosen slug is stored in the character's `creationChoices.lineage`.
- `feat`: pick a feat by slug, e.g. the human's Versatile origin feat:
  `{ "kind": "feat", "count": 1, "options": ["alert", "skilled"], "params": { "trait": "Versatile" } }`.
- `language`, `ability_score_increase`, `damage_resistance` and `skill_or_tool_proficiency`
  follow the same `count` / `options` pattern.

## `class`

```json
"data": {
  "source": "srd-5.2",
  "summary": "…",
  "hitDie": 12,
  "primaryAbility": ["strength"],
  "savingThrows": ["strength", "constitution"],
  "skillChoices": { "count": 2, "options": ["animal-handling", "athletics"] },
  "weaponProficiencies": ["simple", "martial"],
  "armorTraining": ["light", "medium", "shields"],
  "toolProficiencies": [],
  "startingEquipment": "Choose A or B: …",
  "casterType": "none",           // "full" | "half" | "pact" | "none"
  "spellcastingAbility": null,    // ability name when the class casts spells
  "subclassLevel": 3,
  "table": { "1": { "proficiencyBonus": 2, "Rages": "2", "slots": [0,0,0,0,0,0,0,0,0], "cantrips": 0, "preparedSpells": 0 } },
  "features": [ { "name": "Rage", "level": 1, "text": "…" } ]
}
```

## `subclass`

```json
"data": {
  "source": "crooked-moon",
  "summary": "…",
  "class": "barbarian",           // slug of the parent class
  "features": [ { "name": "…", "level": 3, "text": "…" } ],
  "spells": { "3": ["bane", "inflict-wounds"] }   // optional, always-prepared spells by class level
}
```

## `background`

```json
"data": {
  "source": "crooked-moon",
  "summary": "…",
  "abilityScores": ["intelligence", "wisdom", "charisma"],  // the three the player can raise (+2/+1 or +1/+1/+1)
  "feat": "magic-initiate-cleric",                          // origin feat slug
  "skillProficiencies": ["insight", "religion"],
  "toolProficiency": "Calligrapher's Supplies",             // string, or null
  "equipment": "Choose A or B: (A) … 8 GP; or (B) 50 GP",
  "features": [ { "name": "…", "text": "…" } ]             // optional, extra Crooked Moon background features
}
```

## `feat`

```json
"data": {
  "source": "crooked-moon",
  "summary": "…",
  "category": "origin",           // "origin" | "general" | "fighting-style" | "epic-boon" | "dark-bargain"
  "prerequisite": "Level 4+",     // string or null
  "repeatable": false,
  "benefits": [ { "name": "…", "text": "…" } ]
}
```

Dark Bargains go here with `"category": "dark-bargain"`; put the bargain's price
or drawback in a benefit named `"Price"`.

## `spell`

```json
"data": {
  "source": "srd-5.2",
  "summary": "…",
  "level": 2,                     // 0 = cantrip
  "school": "evocation",
  "castingTime": "Action",
  "ritual": false,
  "range": "90 feet",
  "components": { "verbal": true, "somatic": true, "material": "powdered rhubarb leaf" },  // material: string or null
  "duration": "Instantaneous",
  "concentration": false,
  "classes": ["wizard"],
  "description": "…",
  "higherLevels": "…",            // string or null
  "attackRoll": "ranged",         // "melee" | "ranged" | null
  "savingThrow": null,            // ability name or null
  "damage": { "dice": "4d4", "types": ["acid"] }   // or null
}
```

## `monster`

```json
"data": {
  "source": "crooked-moon",
  "summary": "…",
  "size": "Medium",
  "creatureType": "Fey",
  "alignment": "Chaotic Evil",
  "armorClass": 15,
  "armorDetail": "natural armor", // string or null
  "hitPoints": 52,
  "hitDice": "8d8 + 16",
  "speed": { "walk": 30, "fly": 60 },
  "abilities": { "strength": 14, "dexterity": 16, "constitution": 14, "intelligence": 10, "wisdom": 12, "charisma": 16 },
  "savingThrows": { "dexterity": 5 },
  "skills": { "stealth": 7 },
  "damageVulnerabilities": [], "damageResistances": ["necrotic"], "damageImmunities": [], "conditionImmunities": ["frightened"],
  "senses": "darkvision 60 ft., passive Perception 11",
  "languages": "Common, Sylvan",
  "challengeRating": "3",         // string: "1/8", "1/4", "1/2", "1" … "30"
  "experiencePoints": 700,
  "proficiencyBonus": 2,
  "traits": [ { "name": "…", "text": "…" } ],
  "actions": [ { "name": "Claw", "text": "Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Slashing damage." } ],
  "bonusActions": [], "reactions": [],
  "legendaryActions": { "uses": 3, "text": "…", "actions": [ { "name": "…", "text": "…" } ] },  // or null
  "lair": null,                   // optional { "text": "…", "actions": [ … ] }
  "initiativeBonus": 3,           // optional; defaults to the Dexterity modifier
  "creatureTags": ["Vampire"],    // optional extra tags shown after the creature type
  "familiar": true,               // optional; marks a creature that can be bonded as a familiar
  "familiarRules": "…"            // optional; summary of the bond ritual and benefits
}
```

Stat block numbers, attack bonuses, DCs, damage dice and ranges are copied exactly;
the wording around them is paraphrased tersely.

## `item`

```json
"data": {
  "source": "srd-5.2",
  "summary": "…",
  "category": "weapon",           // "weapon" | "armor" | "gear" | "tool" | "potion" | "magic-item" | "curio" | "ammunition" | "focus" | "pack" | "mount" | "vehicle" | "trade-good"
  "rarity": null,                 // "common" | "uncommon" | "rare" | "very-rare" | "legendary" | "artifact" | null
  "attunement": null,             // null, true, or a string like "by a Wizard"
  "costGp": 15,                   // number or null (fractions allowed: 0.1 = 1 sp)
  "weightLb": 3,                  // number or null
  "weapon": { "category": "martial", "type": "melee", "damage": "1d8", "damageType": "slashing", "versatile": "1d10", "range": null, "properties": ["versatile"], "mastery": "sap" },
  "armor": { "category": "medium", "baseAc": 14, "dexCap": 2, "strength": null, "stealthDisadvantage": false },
  "charges": null,                // optional { "max": 7, "recharge": "1d6+1 at dawn" }
  "description": "…"
}
```

`weapon` and `armor` are `null` when not applicable. Shields use
`"armor": { "category": "shield", "baseAc": 2, … }`.

## `condition`

```json
"data": { "source": "srd-5.2", "summary": "…", "effects": ["…", "…"] }
```

## `rule`

```json
"data": { "source": "crooked-moon", "category": "campaign", "summary": "…", "text": "…" }
```

Use rules for campaign-specific systems (Threads of Fate, the Fated Tarot Reading,
Chaotic Curses, Hartsblight, Ghostlight Express hazards and the like). Tables of
effects become Markdown tables in `text`.

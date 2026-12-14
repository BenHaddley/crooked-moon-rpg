# Weapons

[⬅ Home](../Home.md)

> Source: community Foundry VTT system [`DimitroffVodka/crows_playtest`](https://github.com/DimitroffVodka/crows_playtest) (`playtest-2` branch), `src/packs/crows-weapons/*.yaml`. That repo's own cross-validation report (`docs/discrepancies/crows-weapons.md`) confirms all 19 entries below match the official inventory-card source **exactly, zero discrepancies** — but that validation pass is dated 2026-05-26, against the **Playtest 1** (May–June 2026) card set, and hasn't been re-checked against the Playtest 2 (August–Sept 2026) packet specifically. Treat as high-confidence but not yet PT2-reconfirmed; the 8/22/26 hot-fix note only called out ammunition, trait-tree, and map issues, not weapon cards, so these are likely still current. Damage formulas use **A** = Agility, **S** = Strength; "A or S" means the wielder's choice (or highest, if unstated) at time of attack.

## The 19 base weapons

| Name | Type | Melee | Ranged | Attack Stat | T2 Damage | T3 Damage | Qualities | Parry | Slots | Stack | Cost |
|---|---|---:|---:|---|---|---|---|---:|---:|---:|---:|
| Hammer | Bashing | 1 | 5 | either | 2 + A or S | 4 + A or S | Light, Pummeling | — | 1 | 2 | 10 gc |
| Mace | Bashing | 1 | 0 | strength | 3 + S | 6 + S | Pummeling | — | 1 | 1 | 12 gc |
| Mace (Polearm) | Bashing | 2 | 0 | strength | 3 + S | 6 + S | Pummeling | — | 2 | 1 | 15 gc |
| Maul | Bashing | 1 | 0 | strength | 4 + S | 8 + S | Pummeling | — | 2 | 1 | 15 gc |
| Knife | Slashing | 1 | 5 | either | 2 + A or S | 4 + A or S | Light, Disengage, Parry | 2 | 1 | 2 | 10 gc |
| Sword | Slashing | 1 | 0 | strength | 3 + S | 6 + S | Disengage, Parry | 4 | 1 | 1 | 12 gc |
| Glaive | Slashing | 2 | 0 | strength | 3 + S | 6 + S | Disengage, Parry | 6 | 2 | 1 | 15 gc |
| Greatsword | Slashing | 1 | 0 | strength | 4 + S | 8 + S | Disengage, Parry | 6 | 2 | 1 | 15 gc |
| Handaxe | Chopping | 1 | 5 | either | 2 + A or S | 5 + A or S | Light, Dismember | — | 1 | 2 | 10 gc |
| Axe | Chopping | 1 | 0 | strength | 3 + S | 7 + S | Dismember | — | 1 | 1 | 12 gc |
| Halberd | Chopping | 2 | 0 | strength | 3 + S | 7 + S | Dismember | — | 2 | 1 | 15 gc |
| Greataxe | Chopping | 1 | 0 | strength | 4 + S | 9 + S | Dismember | — | 2 | 1 | 15 gc |
| Stiletto | Stabbing | 1 | 5 | either | 2 + A or S | 5 + A or S | Light, Brutal | — | 1 | 2 | 10 gc |
| Spear | Stabbing | 1 | 0 | strength | 3 + S | 7 + S | Brutal | — | 1 | 1 | 12 gc |
| Pike | Stabbing | 2 | 0 | strength | 3 + S | 7 + S | Brutal | — | 2 | 1 | 15 gc |
| Warpick | Stabbing | 1 | 0 | strength | 4 + S | 9 + S | Brutal | — | 2 | 1 | 15 gc |
| Shortbow | Bow | 0 | 10 | agility | 1 + A | 2 + A | Cumbersome | — | 1 | 1 | 10 gc |
| Longbow | Bow | 0 | 20 | agility | 2 + A | 3 + A | — | — | 2 | 1 | 12 gc |
| Crossbow | Bow | 0 | 15 | agility | 3 + A | 6 + A | Reload | — | 2 | 1 | 15 gc |

**Note on the earlier wiki listing:** [Character and Inventory](Character-and-Inventory.md) previously listed a "Flail" among the confirmed weapons (17-item list, community-spreadsheet era). This 19-weapon official-card-validated list has no Flail — it has a 1-handed **Mace** and a 2-handed **Mace (Polearm)** instead. Treat "Flail" as superseded/incorrect.

## Unarmed Strike (baseline rule, not a weapon card)

Unarmed Strike isn't an inventory item — there's no card for it in the 19-weapon list above. It's written directly into the general Attacks rule instead, and every character always has access to it (no item, Background, or trait required). Verbatim, from the community repo's structural rules breakdown (itself built from the actual PT2 Rules Book master markdown, §6.3 "Attacks"):

> Unarmed strike: `2d10 + A or S` — T1 target may counter, T2 `1 + A or S`, T3 `2 + A or S`.

| Field | Value |
|---|---|
| weaponType | Unarmed |
| meleeRange | 1 *(inferred from the Medium-creature reach rule — not stated as a number on this specific line)* |
| rangedRange | 0 |
| attackCharacteristics | Strength, Agility |
| tier2Damage | 1 + (Agility or Strength) |
| tier3Damage | 2 + (Agility or Strength) |
| qualities | none listed |
| slots | 0 (not an item) |

This is confirmed PT2-sourced (dated 2026-08-22, same day as the official hot-fix). See the [Pugilist background note](Backgrounds.md) and the [Unarmed trait tree](Trait-Trees.md) for ways to build around it — note the Pugilist's exact "Pack a Punch" wording on file is still PT1-only and may be stale (a Patreon devlog post reports it "got a buff" for PT2; the exact new text hasn't been confirmed).

## Weapon qualities

Names only — this repo doesn't carry a glossary of exact mechanical definitions, so treat these as tags pending a read of the source PDF's weapon-qualities section: **Brutal, Cumbersome, Dismember, Disengage, Light, Parry X** (X = a numeric value, see Parry column above), **Pummeling, Reload**.

## Materials & enchantments

Not re-verified in this pass — see [Character and Inventory](Character-and-Inventory.md)'s existing summary (weapon materials: steel/archmage obsidian/necromancer silver/star diamond/elemental essence; 17 confirmed weapon enchantments).

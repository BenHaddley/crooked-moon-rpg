# Inventory Cards

[⬅ Home](../Home.md)

> Source: https://docs.google.com/spreadsheets/d/1wgLbEY0z6A5aVIphWTmoW6R16qIF1RCB6XmF7xUbuvA/edit — tabs: **Starting Items**, **Armor/Weapons**, **Crafting**, **Magic**, **Misc. Gear**, **Treasure**

Summary only — full item stat blocks live in the sheet. This page is a starting point for building the item compendium, not a complete transcription.

## Item fields (as seen)

Name, stack capacity (e.g. "Stack 1", "Stack /6"), a description/mechanics field, rarity tier (Fine, Masterwork — both with their own pricing), cost in **gc** (gold coins — the only currency denomination seen; no copper/silver/platinum split), attack/damage values, and special abilities.

Damage values reference the ability scores directly, e.g. a value like "2d10 + A or S" — consistent with the three-score model (Agility/Strength).

## Currency

Flat **gc** (gold coins) — no denomination tiers.

## Sample items seen

A handful of representative rows were readable from the fetched tab: a basic gear item with a rest requirement, a coin-storage container, a light melee/ranged weapon, rope, a stackable consumable ration, a light source, a couple of basic melee weapons at different price points, and a healing consumable that restores Stamina. Exact names, full stat lines, and the rest of each of the six category tabs need a direct read of the sheet — not reliably capturable through this fetch.

## Spell/ability resolution

Spells and abilities on this sheet resolve by **success tier** against a roll (bands roughly at ≤11, 12–16, and 17+) rather than a fixed target number comparison — a materially different resolution mechanic from the old (wrong-book) d20-vs-AC model. This needs its own dedicated review before touching combat code.

## Unresolved

- Full item list per category tab (only a handful of sample rows were readable)
- The Bulk/stack-capacity rule in full (whether it matches the old system's "10 Light = 1 Bulk" conversion at all)
- Full weapon/armor stat blocks
- Exact success-tier resolution mechanics (what determines the roll, what each tier means)

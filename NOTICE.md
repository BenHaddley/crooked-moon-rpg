# Attribution Notice

This project's rules data (`rules/legacy/`), wiki transcription (`wiki/`), and derived
game mechanics are built from *Crows RPG*, version 1.8.1, available at Clockwork Raven
on itch.io.

The rulebook's "Licensed Chapters" — Introduction, Species, Traits/Feats/Backgrounds,
Classes, Combat and Exploration, Equipment, Gods/Religion and Favor, Spells and Rituals,
and Bestiary and Encounter XP, including all their sub-chapters — are licensed under
Creative Commons Attribution 4.0 International ("CC-BY-4.0"). This covers the rules,
mechanics, and full lists in those chapters, but explicitly excludes lore/setting
material, art, and pictures, which remain All Rights Reserved to their respective owners
(see below).

Per the terms of that license, this project includes the required attribution statement:

> This work includes material and/or is made as complement on Crows RPG available at
> Clockwork Raven - itch.io. Which is licensed under Creative Commons Attribution 4.0
> International ("CC-BY-4.0") found at https://creativecommons.org/licenses/by/4.0/legalcode.en.

**Not covered by CC-BY-4.0** (per the rulebook's own license section) and excluded from
this project's transcription/rules data:

- Lore and setting material (only mechanics/rules are transcribed here)
- General and cover artwork — © Dean Spencer, used with permission, all rights reserved
- Page and cover template — Figu Design, on DriveThruRPG

This project's own code (this repository, excluding the rules data derived from the
source above) is not itself covered by CC-BY-4.0 and is licensed separately (see the
repository's own license, if any).

## Local rulebook illustrations

The species and class choice illustrations under
`apps/web/public/assets/compendium/` were extracted from the user's locally supplied
copy of *Crows RPG 1.8.1* for this application. They are **not** covered by the
rulebook's CC-BY-4.0 rules license; the book explicitly reserves its art and pictures
to their respective owners. Their presence in a local working copy is not a grant to
redistribute, sublicense, or publish them. Confirm permission with the relevant rights
holders before distributing a build or repository that contains these files.

## Inventory icon artwork

`apps/web/public/assets/items/rpg-items.png` is the **16x16 RPG items** sprite sheet,
sourced from [OpenGameArt](https://opengameart.org/content/16x16-rpg-items) through the
[Tiddybub/2d-assets](https://github.com/Tiddybub/2d-assets) CC0 asset collection. It is
made available under CC0 (public-domain equivalent); attribution is not required but
is included here for provenance.

The colored inventory sprites under `apps/web/public/assets/items/{weapons,books,gear,tools,fallback}`
are also local CC0 assets selected from OpenGameArt:

- **CC0 Sword Icons**, curated by AntumDeluge: `weapons/knife.png` (yd knife).
- **16x16 RPG Items (DB32)** by ARoachIFoundOnMyPillow: the book, purse/sack,
  weapon, armor, potion, and scroll sprites.
- **CC0 Tool Icons**, curated by AntumDeluge: `gear/hemp-rope.png` (7Soul1).
- **Anvil** by nightowl, Momentmal, and Jordan Irwin (AntumDeluge):
  `tools/smithing.png`.

All four OpenGameArt submissions mark these files CC0. Attribution is not required;
the names and pack titles are retained here and in `apps/web/src/data/item-assets.json`
for provenance. The images are served locally and are not hotlinked.

The inventory also uses a curated set of SVG icons from
[Game-icons.net](https://game-icons.net/), modified to use transparent backgrounds.
They are licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/):

- Icons made by **Lorc**: Broadsword, Armor Vest, Crystal Wand, Potion Ball,
  Plain Dagger, and Bandage Roll.
- Icons made by **Delapouite**: Backpack, Torch, Crowbar, Rope Coil, Meal,
  Waterskin, Spell Book, Coins, and Wooden Crate.
- Icons made by **Sbed**: Medical Pack and Spikes.
- Icon made by **Willdabeast**: Round Shield.

Original icons and author pages are available from Game-icons.net. The Wooden Crate
icon is used as the fallback for free-form inventory items without a specific mapping.

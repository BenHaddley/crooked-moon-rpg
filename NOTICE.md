# Attribution Notice

## System Reference Document 5.2

`rules/srd-5.2/` and the rules engine under `apps/server/src/rules/dnd/` are built from
the System Reference Document 5.2.

> This work includes material from the System Reference Document 5.2 ("SRD 5.2") by
> Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is
> licensed under the Creative Commons Attribution 4.0 International License, available
> at https://creativecommons.org/licenses/by/4.0/legalcode.

## The Crooked Moon

`rules/crooked-moon/` holds game mechanics (numbers, dice, ranges, prerequisites) for
content from *The Crooked Moon* by Legends of Avantris, so the app can run a campaign
for players who own the books. Descriptions are short summaries written for this
project; no text from the books is reproduced. *The Crooked Moon*, its setting, names,
text, maps and artwork remain the property of their owners and are not covered by any
licence in this repository. Book maps and art used in a local campaign live outside
the repository (`~/CrookedMoon-Assets/`) and must never be committed or distributed.

This project's own code is not covered by CC-BY-4.0 and is licensed separately (see the
repository's own license, if any).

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

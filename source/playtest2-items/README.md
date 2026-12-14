# Playtest 2 item catalog exports

Export these six tabs from the authoritative CROOKED MOON item spreadsheet as CSV
files and place them in this directory:

- `Starting Items.csv`
- `Armor Weapons.csv`
- `Crafting.csv`
- `Magic.csv`
- `Misc Gear.csv`
- `Treasure.csv`

Do not place character inventory sheets here. Player loadout workbooks are
migration input, not the item catalog.

Run:

```sh
pnpm --filter @crooked-moon/server catalog:items:pt2
```

The importer deliberately fails if any required tab is absent or empty. It
writes the review catalog to `review/playtest2-item-catalog/items.json`, the wiki
table to `wiki/alpha/Item-Catalog.md`, and review queues under `docs/`.

The review catalog is deliberately outside `rules/playtest2/`, so normal
seeding and deployment cannot include it until it is explicitly approved.

The complete public workbook can instead be converted with:

```sh
python3 scripts/extract-playtest2-item-cards.py <items-workbook.xlsx>
```

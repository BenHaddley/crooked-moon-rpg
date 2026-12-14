// Converts wiki/06-Equipment's Melee Weapons, Ranged Weapons, Armor, and
// Adventuring Gear, Clothing, Instruments, Spell Focus, and Books tables into
// rules/legacy/items.json compendium records
// (type: "item") - the first real item catalog this build has had. Items
// were previously entirely freeform label+bulk+charges on a character's
// inventory row (see packages/schema/src/inventory.ts); this doesn't change
// that storage model, it gives the picker something real to search instead
// of a blank text field.
//
// Same convention as wiki-to-rules-backgrounds.ts: a real parser over the
// actual wiki markdown tables, not hand-typed data, so re-running it after
// a wiki edit regenerates the JSON.

import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { CompendiumEntrySchema, type CompendiumEntry } from "@crooked-moon/schema";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../../..");
const wikiDir = resolve(repoRoot, "wiki/06-Equipment");
const outPath = resolve(repoRoot, "rules/legacy/items.json");
const itemAssetsPath = resolve(repoRoot, "apps/web/src/data/item-assets.json");
type ItemAsset = { icon: string; source: string; pack: string; license: string; match: "EXACT" | "CLOSE" | "FALLBACK" };
const itemAssets = JSON.parse(readFileSync(itemAssetsPath, "utf-8")) as Record<string, ItemAsset>;

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseTableRows(markdown: string): string[][] {
  const rows: string[][] = [];
  for (const line of markdown.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;
    const cells = trimmed
      .slice(1, -1)
      .split("|")
      .map((c) => c.trim());
    if (cells.every((c) => /^-+$/.test(c))) continue; // the |---|---| separator row
    if (cells[0] === "Name" || cells[0] === "Item") continue; // header row
    rows.push(cells);
  }
  return rows;
}

function stripBold(s: string): string {
  return s.replace(/^\*\*/, "").replace(/\*\*$/, "");
}

const entries: CompendiumEntry[] = [];
const seenSlugs = new Set<string>();
const seenIds = new Set<string>();
function addEntry(category: string, name: string, wikiPageRef: string, data: Record<string, unknown>) {
  const cleanName = stripBold(name);
  const nameSlug = slugify(cleanName);
  let slug = `${category}-${slugify(cleanName)}`;
  // A handful of names repeat within a category (e.g. two shields both
  // called "Reinforced ..." in the source book) - keep every real row
  // rather than silently dropping the second one to a slug collision.
  let n = 2;
  while (seenSlugs.has(slug)) {
    slug = `${category}-${slugify(cleanName)}-${n}`;
    n += 1;
  }
  seenSlugs.add(slug);
  let id = `item.${nameSlug}`;
  if (seenIds.has(id)) id = `item.${category}-${nameSlug}`;
  let idSuffix = 2;
  const idBase = id;
  while (seenIds.has(id)) id = `${idBase}-${idSuffix++}`;
  seenIds.add(id);
  const icon = itemAssets[id]?.icon;
  entries.push(
    CompendiumEntrySchema.parse({
      id,
      type: "item",
      slug,
      name: cleanName,
      sourcePage: null,
      wikiPageRef,
      grants: [],
      choices: [],
      data: icon ? { ...data, icon } : data,
    }),
  );
}

// 6.1/6.2 Melee & Ranged Weapons: | Name | Price | Damage | Bulk | Hands | Group | Traits |
for (const [file, category, ranged] of [
  ["6.1-Melee-Weapons.md", "weapon-melee", false],
  ["6.2-Ranged-Weapons.md", "weapon-ranged", true],
] as const) {
  const markdown = readFileSync(resolve(wikiDir, file), "utf-8");
  for (const [name, price, damage, bulk, hands, group, traits] of parseTableRows(markdown)) {
    if (!name || traits === undefined) continue;
    addEntry(category, name, `06-Equipment/${file}`, {
      category: "weapon",
      ranged,
      price,
      damage,
      bulk,
      hands,
      group,
      traits: traits
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    });
  }
}

// 6.3 Armor: | Name | Price | AC | Bulk | Group | Traits |
{
  const file = "6.3-Armor.md";
  const markdown = readFileSync(resolve(wikiDir, file), "utf-8");
  for (const [name, price, ac, bulk, group, traits] of parseTableRows(markdown)) {
    if (!name || traits === undefined) continue;
    addEntry("armor", name, `06-Equipment/${file}`, {
      category: "armor",
      isShield: group === "Shield",
      price,
      acBonus: Number(ac.replace(/[^\d-]/g, "")) || 0,
      bulk,
      group,
      traits: traits
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    });
  }
}

// 6.5 Adventuring Gear: | Item | Price | Bulk | Description |
{
  const file = "6.5-Adventuring-Gear.md";
  const markdown = readFileSync(resolve(wikiDir, file), "utf-8");
  for (const [name, price, bulk, description] of parseTableRows(markdown)) {
    if (!name || description === undefined) continue;
    addEntry("gear", name, `06-Equipment/${file}`, {
      category: "gear",
      price,
      bulk,
      description,
    });
  }
}

// 6.6-6.9: | Item | Price | Bulk | Description/Grants |
for (const [file, category] of [
  ["6.6-Clothing.md", "clothing"],
  ["6.7-Instruments.md", "instrument"],
  ["6.8-Spell-Focus.md", "spell-focus"],
  ["6.9-Books.md", "book"],
] as const) {
  const markdown = readFileSync(resolve(wikiDir, file), "utf-8");
  for (const [name, price, bulk, description] of parseTableRows(markdown)) {
    if (!name || description === undefined) continue;
    addEntry(category, name, `06-Equipment/${file}`, {
      category,
      price,
      bulk,
      description,
    });
  }
}

if (entries.length === 0) {
  throw new Error(`No item rows found under ${wikiDir} - have the table formats changed?`);
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(entries, null, 2) + "\n", "utf-8");
console.log(`Wrote ${entries.length} item entries to ${outPath}`);

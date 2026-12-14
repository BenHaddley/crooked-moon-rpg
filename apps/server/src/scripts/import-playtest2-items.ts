import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CompendiumEntrySchema, type CompendiumEntry } from "@crooked-moon/schema";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const sourceDir = resolve(repoRoot, "source/playtest2-items");
// Quarantined until the catalog and its migration are explicitly approved.
// Normal Playtest 2 seeding only reads rules/playtest2/, so generating this
// review artifact cannot silently change a rehearsal or deployment.
const catalogPath = resolve(repoRoot, "review/playtest2-item-catalog/items.json");
const wikiPath = resolve(repoRoot, "wiki/alpha/Item-Catalog.md");
const migrationPath = resolve(repoRoot, "docs/playtest2-item-migration.md");
const artPath = resolve(repoRoot, "docs/playtest2-item-artwork.md");
const artManifestPath = resolve(repoRoot, "apps/web/src/data/item-assets.json");

const tabs = [
  // Canonical definition tabs come first. Starting Items repeats many of
  // their cards as loadout choices and is merged into the existing item.
  { file: "Armor Weapons.csv", key: "arms", category: "armor-weapon" },
  { file: "Crafting.csv", key: "crafting", category: "crafting" },
  { file: "Magic.csv", key: "magic", category: "magic" },
  { file: "Misc Gear.csv", key: "gear", category: "gear" },
  { file: "Treasure.csv", key: "treasure", category: "treasure" },
  { file: "Starting Items.csv", key: "starting", category: "starting-item" },
] as const;

type CsvRow = Record<string, string>;
type ItemAsset = { icon: string; match: string };

function slugify(value: string): string {
  return value.normalize("NFKD").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function normalized(value: string): string {
  return value.normalize("NFKD").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

// Small RFC-4180 parser: quoted commas, quotes, and embedded newlines are all
// retained. Keeping this local avoids making catalog generation depend on an
// opaque spreadsheet package.
function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') { cell += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(cell.trim()); cell = ""; }
    else if (char === "\n") { row.push(cell.trim()); rows.push(row); row = []; cell = ""; }
    else if (char !== "\r") cell += char;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((candidate) => candidate.some(Boolean));
}

function records(csv: string, filename: string): CsvRow[] {
  const rows = parseCsv(csv);
  if (rows.length < 2) throw new Error(`${filename} has no item rows`);
  const headers = rows[0].map((header) => normalized(header));
  if (!headers.some((header) => ["name", "item", "item name"].includes(header))) {
    throw new Error(`${filename} needs a Name, Item, or Item Name column`);
  }
  return rows.slice(1).map((cells) => Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? ""]))).filter((row) => Object.values(row).some(Boolean));
}

function first(row: CsvRow, ...names: string[]): string {
  for (const name of names) if (row[name]?.trim()) return row[name].trim();
  return "";
}

function optionalNumber(value: string): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value.replace(/[^0-9.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : undefined;
}

const missing = tabs.filter((tab) => !existsSync(resolve(sourceDir, tab.file))).map((tab) => tab.file);
if (missing.length) {
  throw new Error(`Missing authoritative item exports: ${missing.join(", ")}. See source/playtest2-items/README.md`);
}

const manifest = existsSync(artManifestPath)
  ? JSON.parse(readFileSync(artManifestPath, "utf8")) as Record<string, ItemAsset>
  : {};
const entries: CompendiumEntry[] = [];
const usedIds = new Set<string>();
const entryByName = new Map<string, CompendiumEntry>();

for (const tab of tabs) {
  for (const row of records(readFileSync(resolve(sourceDir, tab.file), "utf8"), tab.file)) {
    const name = first(row, "name", "item", "item name");
    if (!name) continue;
    const nameKey = normalized(name);
    const priorEntry = entryByName.get(nameKey);
    if (priorEntry) {
      const sourceTabs = Array.isArray(priorEntry.data.sourceTabs) ? priorEntry.data.sourceTabs as string[] : [String(priorEntry.data.sourceTab)];
      const sourceTab = tab.file.replace(/\.csv$/i, "");
      if (!sourceTabs.includes(sourceTab)) sourceTabs.push(sourceTab);
      priorEntry.data.sourceTabs = sourceTabs;
      const sourceCards = Array.isArray(priorEntry.data.sourceCards) ? priorEntry.data.sourceCards as unknown[] : [priorEntry.data.raw];
      if (!sourceCards.some((card) => JSON.stringify(card) === JSON.stringify(row))) sourceCards.push(row);
      priorEntry.data.sourceCards = sourceCards;
      continue;
    }
    let id = `pt2.item.${slugify(name)}`;
    if (usedIds.has(id)) id = `pt2.item.${tab.key}.${slugify(name)}`;
    let suffix = 2;
    const base = id;
    while (usedIds.has(id)) id = `${base}.${suffix++}`;
    usedIds.add(id);

    const icon = manifest[id]?.icon;
    const known = {
      rulesetVersion: "playtest2",
      sourceTab: tab.file.replace(/\.csv$/i, ""),
      category: first(row, "category", "type") || tab.category,
      description: first(row, "description", "mechanics", "effect", "special"),
      stackCapacity: optionalNumber(first(row, "stack", "stack capacity", "stack size")),
      slots: optionalNumber(first(row, "slots", "slot", "slot cost")),
      costGc: optionalNumber(first(row, "cost", "cost gc", "price", "gc")),
      damage: first(row, "damage", "attack damage"),
      characteristic: first(row, "characteristic", "ability", "attack characteristic"),
      armorDefense: optionalNumber(first(row, "armor defense", "ad", "defense")),
      usageDice: first(row, "usage dice", "ud"),
      rarity: first(row, "rarity", "tier"),
      craftingExpertise: first(row, "crafting expertise", "expertise"),
      craftingMaterials: first(row, "crafting materials", "materials"),
      craftingGoal: optionalNumber(first(row, "crafting goal", "goal")),
      raw: row,
      ...(icon ? { icon } : {}),
    };
    const entry = CompendiumEntrySchema.parse({
      id,
      type: "item",
      slug: id.replaceAll(".", "-"),
      name,
      sourcePage: null,
      wikiPageRef: "alpha/Item-Catalog.md",
      grants: [],
      choices: [],
      data: Object.fromEntries(Object.entries(known).filter(([, value]) => value !== "" && value !== undefined)),
    });
    entries.push(entry);
    entryByName.set(nameKey, entry);
  }
}

if (!entries.length) throw new Error("The six exports contained no usable items");

const duplicateNames = new Map<string, CompendiumEntry[]>();
for (const entry of entries) duplicateNames.set(normalized(entry.name), [...(duplicateNames.get(normalized(entry.name)) ?? []), entry]);

const wiki = [
  "# Playtest 2 Item Catalog", "", "[⬅ Home](../Home.md)", "",
  "> Generated from the six authoritative item spreadsheet tabs. Do not edit this table by hand.", "",
  `**${entries.length} item definitions.**`, "",
  "| Item | Category | Source tab | Stack | Slots | Cost | Artwork |", "|---|---|---|---:|---:|---:|---|",
  ...entries.map((entry) => `| ${entry.name.replaceAll("|", "\\|")} | ${String(entry.data.category)} | ${String(entry.data.sourceTab)} | ${entry.data.stackCapacity ?? "—"} | ${entry.data.slots ?? "—"} | ${entry.data.costGc ?? "—"} | ${entry.data.icon ? "✓" : "Missing"} |`),
  "",
];

const migration = [
  "# Playtest 2 item migration review", "",
  "No fuzzy matches are applied automatically. Existing inventory labels are retained until an exact or reviewed alias exists.", "",
  "## Duplicate names requiring review", "",
  ...[...duplicateNames.values()].filter((matches) => matches.length > 1).flatMap((matches) => [
    `- **${matches[0].name}**: ${matches.map((entry) => `\`${entry.id}\``).join(", ")}`,
  ]),
  "",
  "## Player workbook", "",
  "Player loadout workbooks are intentionally treated as migration input, not an item-definition source.", "",
];

const art = [
  "# Playtest 2 item artwork queue", "",
  `Catalog items: ${entries.length}`, `Reviewed artwork mappings: ${entries.filter((entry) => entry.data.icon).length}`,
  `Missing reviewed artwork: ${entries.filter((entry) => !entry.data.icon).length}`, "",
  "| Item ID | Name | Category | Status |", "|---|---|---|---|",
  ...entries.map((entry) => `| \`${entry.id}\` | ${entry.name.replaceAll("|", "\\|")} | ${String(entry.data.category)} | ${entry.data.icon ? "REVIEWED" : "NEEDS ART"} |`),
  "",
];

for (const path of [catalogPath, wikiPath, migrationPath, artPath]) mkdirSync(dirname(path), { recursive: true });
writeFileSync(catalogPath, `${JSON.stringify(entries, null, 2)}\n`);
writeFileSync(wikiPath, wiki.join("\n"));
writeFileSync(migrationPath, migration.join("\n"));
writeFileSync(artPath, art.join("\n"));
console.log(`Imported ${entries.length} authoritative Playtest 2 items`);
console.log(`Artwork: ${entries.filter((entry) => entry.data.icon).length} reviewed, ${entries.filter((entry) => !entry.data.icon).length} missing`);

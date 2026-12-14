// Converts the transcribed wiki/09-Bestiary-and-Encounter-XP/9.1-Monster-Book.md
// page into rules/legacy/monsters.json compendium records, one per "### Name"
// stat block. Unlike species/classes/backgrounds, monsters don't grant a
// player character anything by choice - there's nothing here to parse into
// Grants/Choices, so everything just lands as reviewable structured text in
// `data` (a property table plus the stat block's labelled prose sections).
// Safe to re-run as more monsters get transcribed.

import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { CompendiumEntrySchema, type CompendiumEntry } from "@crooked-moon/schema";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../../..");
const wikiPath = resolve(repoRoot, "wiki/09-Bestiary-and-Encounter-XP/9.1-Monster-Book.md");
const outPath = resolve(repoRoot, "rules/legacy/monsters.json");

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function extractSourcePage(markdown: string): number | null {
  // "p.170-178" - a monster's individual page isn't tracked per-entry, so
  // every monster from this page cites the section's starting page.
  const match = markdown.match(/\*\*Source:\*\*\s*Crows RPG [\d.]+,\s*p\.(\d+)/);
  return match ? Number(match[1]) : null;
}

function extractPropertyTable(block: string): Record<string, string> {
  const properties: Record<string, string> = {};
  const rows = block.matchAll(/^\|\s*\*\*(.+?)\*\*\s*\|\s*(.+?)\s*\|$/gm);
  for (const row of rows) {
    properties[row[1].trim()] = row[2].trim();
  }
  return properties;
}

// Everything between the property table and the next "**Label:**" section is
// the free-form description paragraph.
function extractDescription(block: string): string {
  const afterTable = block.split(/\n\|.*\|\n\n/).pop() ?? block;
  const beforeFirstLabel = afterTable.split(/\n\*\*.+?:\*\*/)[0];
  return beforeFirstLabel
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n\n");
}

// Captures each "**Label:** text..." or "**Label:**\n- list items..." run as
// raw markdown, stopping at the next bold label or end of block.
function extractLabelledSections(block: string): Record<string, string> {
  const sections: Record<string, string> = {};
  // Label text itself may carry parenthetical detail, e.g.
  // "**Spells (Arcane, Fire):**" - matched greedily up to the last ":**" on
  // the line so it doesn't stop early at a comma/paren inside the label.
  const matches = block.matchAll(/\*\*(.+?):\*\*([\s\S]*?)(?=\n\*\*.+?:\*\*|\n---|\n\[Section Index\]|$)/g);
  for (const m of matches) {
    const label = m[1].trim();
    const text = m[2].trim();
    if (text) sections[label] = text;
  }
  return sections;
}

function parseSizeAndType(sizeType: string | undefined): { size: string | null; creatureType: string | null } {
  if (!sizeType) return { size: null, creatureType: null };
  const parts = sizeType.split(/[/,]/).map((p) => p.trim()).filter(Boolean);
  return { size: parts[0] ?? null, creatureType: parts.slice(1).join(", ") || null };
}

// Crows RPG 1.8.1's Bestiary chapter (p.170-178) has no monster
// illustrations of its own - only the Species chapter (p.8-76) has portrait
// art, one per playable species. Several bestiary stat blocks are explicitly
// built FROM a player species (see their "MONSTER POINTS: Species X" line),
// so for those we reuse that species' existing portrait
// (apps/web/public/assets/compendium/species/<slug>.webp) as the monster's
// token image instead of leaving it blank. Monsters with no species link
// (Wolf, Grass Slime, Sxilo, Ossagon, Mammon) have no art anywhere in the
// source book and are left without an image - the token UI already falls
// back to an initials badge for those.
const MONSTER_SPECIES_PORTRAIT: Record<string, string> = {
  "orc-warrior": "orc",
  "troll-champion": "steep-troll",
  "hunter-oni": "ogre",
  "fiendish-cultist-npc": "human",
};

const markdown = readFileSync(wikiPath, "utf-8");
if (markdown.includes("_(placeholder")) {
  console.log("Bestiary page is still a stub - nothing to convert.");
  process.exit(0);
}

const sourcePage = extractSourcePage(markdown);
const bestiarySection = markdown.split(/^## Bestiary$/m)[1];
if (!bestiarySection) {
  throw new Error("Could not find a '## Bestiary' heading in the Monster Book page");
}

// Split on "### Name" headings - each is one monster stat block, up to the
// next "###" heading or the trailing "[Section Index]" nav line.
const blocks = bestiarySection.split(/^###\s+/m).slice(1);
const entries: CompendiumEntry[] = [];

for (const raw of blocks) {
  const name = raw.split("\n")[0].trim();
  const slug = slugify(name);
  const body = raw.slice(name.length);

  const properties = extractPropertyTable(body);
  const description = extractDescription(body);
  const sections = extractLabelledSections(body);
  const { size, creatureType } = parseSizeAndType(properties["Size/Type"]);

  const entry: CompendiumEntry = {
    id: `monster.${slug}`,
    type: "monster",
    slug,
    name,
    sourcePage,
    wikiPageRef: "09-Bestiary-and-Encounter-XP/9.1-Monster-Book.md",
    grants: [],
    choices: [],
    data: {
      description,
      properties,
      sections,
      size,
      creatureType,
      cr: properties["CR"] ?? null,
      image: MONSTER_SPECIES_PORTRAIT[slug] ? `/assets/compendium/species/${MONSTER_SPECIES_PORTRAIT[slug]}.webp` : null,
    },
  };
  entries.push(CompendiumEntrySchema.parse(entry));
}

if (entries.length === 0) {
  throw new Error(`No "### Name" monster stat blocks found under ## Bestiary in ${wikiPath}`);
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(entries, null, 2) + "\n", "utf-8");

console.log(`Wrote ${entries.length} monster entries to ${outPath}`);

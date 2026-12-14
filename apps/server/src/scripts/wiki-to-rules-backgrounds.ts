// Converts wiki/04-Traits-Feats-and-Backgrounds/4.1-Backgrounds.md's markdown
// table into rules/legacy/backgrounds.json compendium records.
//
// This is the first concrete instance of the Phase 0 convention described in
// docs/platform-architecture-and-roadmap.md: each transcribed wiki page also
// produces/updates a JSON compendium record. It's deliberately a real parser
// over the actual wiki file, not hand-typed data - re-running it after an
// edit to the wiki page regenerates the JSON.
//
// Structured `grants`/`choices` extraction from the prose descriptions is
// intentionally NOT attempted here - the roadmap's own lesson ("extracted
// text is an input, not a trustworthy data model") applies just as much to
// automated grant-parsing as it did to the original PDF extraction. The
// description stays as reviewable prose in `data.description` until each
// background's grants are modeled deliberately, one at a time.

import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { CompendiumEntrySchema, type CompendiumEntry } from "@crooked-moon/schema";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../../..");
const wikiPath = resolve(repoRoot, "wiki/04-Traits-Feats-and-Backgrounds/4.1-Backgrounds.md");
const wikiPageRef = "04-Traits-Feats-and-Backgrounds/4.1-Backgrounds.md";
const outPath = resolve(repoRoot, "rules/legacy/backgrounds.json");

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function extractSourcePage(markdown: string): number | null {
  const match = markdown.match(/\*\*Source:\*\*\s*Crows RPG [\d.]+,\s*p\.(\d+)/);
  return match ? Number(match[1]) : null;
}

function extractBackgroundRows(markdown: string): Array<{ name: string; description: string }> {
  const rows: Array<{ name: string; description: string }> = [];
  const lines = markdown.split("\n");

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;

    const cells = trimmed
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.trim());
    if (cells.length !== 2) continue;

    const [name, description] = cells;
    // Skip the header row and the "---|---" separator row.
    if (name === "Background" || /^-+$/.test(name)) continue;

    rows.push({ name, description });
  }

  return rows;
}

const markdown = readFileSync(wikiPath, "utf-8");
const sourcePage = extractSourcePage(markdown);
const rows = extractBackgroundRows(markdown);

if (rows.length === 0) {
  throw new Error(`No background rows found in ${wikiPath} - has the table format changed?`);
}

const entries: CompendiumEntry[] = rows.map(({ name, description }) => {
  const slug = slugify(name);
  const entry: CompendiumEntry = {
    id: `background.${slug}`,
    type: "background",
    slug,
    name,
    sourcePage,
    wikiPageRef,
    grants: [],
    choices: [],
    data: { description },
  };
  return CompendiumEntrySchema.parse(entry);
});

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(entries, null, 2) + "\n", "utf-8");

console.log(`Wrote ${entries.length} background entries to ${outPath}`);

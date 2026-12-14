// Converts each transcribed page under wiki/03-Classes/ into a
// rules/legacy/classes.json compendium record. Same conventions as the
// species converter: stub pages are skipped, only unambiguous fields become
// structured grants/choices, and per-level/per-path feature text stays as
// reviewable prose rather than guessed-at mechanical effects.

import { fileURLToPath } from "node:url";
import { dirname, resolve, join } from "node:path";
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { CompendiumEntrySchema, type CompendiumEntry, type Grant, type Choice } from "@crooked-moon/schema";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../../..");
const classesDir = resolve(repoRoot, "wiki/03-Classes");
const outPath = resolve(repoRoot, "rules/legacy/classes.json");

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

function extractTitle(markdown: string): string {
  const match = markdown.match(/^#\s+[\d.]+\s+(.+)$/m);
  if (!match) throw new Error("Could not find a top-level '# 3.N Name' heading");
  return match[1].trim();
}

function extractDescription(markdown: string): string {
  const afterSource = markdown.split(/\*\*Source:\*\*[^\n]*\n/)[1] ?? "";
  const beforeTable = afterSource.split(/\n\|/)[0];
  return beforeTable
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n\n");
}

function extractPropertyTable(markdown: string): Record<string, string> {
  const introSection = markdown.split(/^## /m)[0];
  const properties: Record<string, string> = {};
  const rows = introSection.matchAll(/^\|\s*\*\*(.+?)\*\*\s*\|\s*(.+?)\s*\|$/gm);
  for (const row of rows) {
    properties[row[1].trim()] = row[2].trim().replace(/<br\s*\/?>/g, " ");
  }
  return properties;
}

interface ProgressionRow {
  level: number;
  pb: number;
  features: string;
}

function extractProgression(markdown: string): ProgressionRow[] {
  const section = markdown.split(/^## Class progression$/m)[1]?.split(/^##/m)[0];
  if (!section) return [];

  const rows: ProgressionRow[] = [];
  for (const line of section.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;
    const cells = trimmed
      .slice(1, -1)
      .split("|")
      .map((c) => c.trim());
    if (cells.length !== 3) continue;
    if (cells[0] === "CL" || /^-+$/.test(cells[0])) continue;

    const level = Number(cells[0]);
    const pbMatch = cells[1].match(/\+(\d+)/);
    if (Number.isNaN(level) || !pbMatch) continue;

    rows.push({ level, pb: Number(pbMatch[1]), features: cells[2].replace(/\*\*/g, "") });
  }
  return rows;
}

interface PathFeature {
  level: number;
  name: string;
  description: string;
}

interface Path {
  name: string;
  description: string;
  features: PathFeature[];
}

function extractPaths(markdown: string): Path[] {
  const pathsSection = markdown.split(/^## Paths$/m)[1];
  if (!pathsSection) return [];

  const paths: Path[] = [];
  const pathBlocks = pathsSection.split(/^### /m).slice(1);

  for (const block of pathBlocks) {
    const lines = block.split("\n");
    const name = lines[0].trim();
    const rest = lines.slice(1).join("\n");
    const description = rest.split(/\n\|/)[0].trim();

    const features: PathFeature[] = [];
    for (const line of rest.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("|")) continue;
      const cells = trimmed
        .slice(1, -1)
        .split("|")
        .map((c) => c.trim());
      if (cells.length !== 3) continue;
      if (cells[0] === "CL" || /^-+$/.test(cells[0])) continue;

      const level = Number(cells[0]);
      if (Number.isNaN(level)) continue;
      features.push({ level, name: cells[1], description: cells[2] });
    }

    paths.push({ name, description, features });
  }
  return paths;
}

function parseScoreChoice(text: string, kind: string): Choice | null {
  // e.g. "Choose two from: Constitution, Dexterity or Strength"
  const match = text.match(/^Choose (\w+) from:\s*(.+)$/i);
  if (!match) return null;
  const wordToNumber: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
  const count = wordToNumber[match[1].toLowerCase()];
  if (!count) return null;
  const options = match[2]
    .replace(/\band\b|\bor\b/gi, ",")
    .split(",")
    .map((s) => slugify(s.trim()))
    .filter(Boolean);
  return { kind, count, options, params: {} };
}

function parseTierList(text: string): string[] {
  return text
    .replace(/\.$/, "")
    .split(",")
    .map((s) => slugify(s.trim()))
    .filter(Boolean);
}

const files = readdirSync(classesDir).filter((f) => /^\d+\.\d+-.+\.md$/.test(f));
const entries: CompendiumEntry[] = [];
const skippedStubs: string[] = [];

for (const file of files) {
  const markdown = readFileSync(join(classesDir, file), "utf-8");
  if (markdown.includes("_(placeholder")) {
    skippedStubs.push(file);
    continue;
  }

  const name = extractTitle(markdown);
  const slug = slugify(name);
  const sourcePage = extractSourcePage(markdown);
  const description = extractDescription(markdown);
  const properties = extractPropertyTable(markdown);
  const progression = extractProgression(markdown);
  const paths = extractPaths(markdown);

  const grants: Grant[] = [];
  const choices: Choice[] = [];

  const hitDieMatch = properties["Hit Points"]?.match(/D(\d+)/i);
  const hitDie = hitDieMatch ? Number(hitDieMatch[1]) : null;

  if (properties["Armor Proficiency"]) {
    grants.push({ kind: "armor_proficiency", params: { tiers: parseTierList(properties["Armor Proficiency"]) } });
  }
  if (properties["Weapon Proficiency"]) {
    grants.push({ kind: "weapon_proficiency", params: { tiers: parseTierList(properties["Weapon Proficiency"]) } });
  }
  const scoreSaveChoice = properties["Score Saves"] && parseScoreChoice(properties["Score Saves"], "score_save_proficiency");
  if (scoreSaveChoice) choices.push(scoreSaveChoice);
  const skillChoice = properties["Skill Proficiency"] && parseScoreChoice(properties["Skill Proficiency"], "skill_proficiency");
  if (skillChoice) choices.push(skillChoice);

  const entry: CompendiumEntry = {
    id: `class.${slug}`,
    type: "class",
    slug,
    name,
    sourcePage,
    wikiPageRef: `03-Classes/${file}`,
    grants,
    choices,
    data: { description, hitDie, properties, progression, paths },
  };
  entries.push(CompendiumEntrySchema.parse(entry));
}

if (entries.length === 0) {
  throw new Error(`No transcribed class pages found in ${classesDir} (${skippedStubs.length} stubs skipped)`);
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(entries, null, 2) + "\n", "utf-8");

console.log(`Wrote ${entries.length} class entries to ${outPath} (skipped ${skippedStubs.length} stub pages)`);

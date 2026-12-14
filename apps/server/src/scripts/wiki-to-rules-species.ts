// Converts each transcribed page under wiki/02-Species/ into a
// rules/legacy/species.json compendium record. Stub pages (still carrying
// the skeleton's placeholder marker) are skipped automatically, so this is
// safe to re-run as more species get transcribed - no need to touch this
// script again per species.
//
// As with the Backgrounds converter, only what parses unambiguously becomes
// a structured grant/choice. Anything ambiguous (the prose Features) stays
// as reviewable text in `data.features` rather than being guessed into a
// mechanical effect.

import { fileURLToPath } from "node:url";
import { dirname, resolve, join } from "node:path";
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { CompendiumEntrySchema, type CompendiumEntry, type Grant, type Choice } from "@crooked-moon/schema";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../../..");
const speciesDir = resolve(repoRoot, "wiki/02-Species");
const outPath = resolve(repoRoot, "rules/legacy/species.json");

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
  if (!match) throw new Error("Could not find a top-level '# 2.N Name' heading");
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
  const properties: Record<string, string> = {};
  const rows = markdown.matchAll(/^\|\s*\*\*(.+?)\*\*\s*\|\s*(.+?)\s*\|$/gm);
  for (const row of rows) {
    properties[row[1].trim()] = row[2].trim();
  }
  return properties;
}

function extractFeatures(markdown: string): Array<{ name: string; description: string }> {
  const featuresSection = markdown.split(/^## Features$/m)[1];
  if (!featuresSection) return [];

  const body = featuresSection.split(/^\[/m)[0]; // stop at the trailing nav line
  const features: Array<{ name: string; description: string }> = [];
  const matches = body.matchAll(/\*\*(.+?)\*\*\s*—\s*([\s\S]+?)(?=\n\n\*\*|\n*$)/g);
  for (const m of matches) {
    features.push({ name: m[1].trim(), description: m[2].trim().replace(/\s*\n\s*/g, " ") });
  }
  return features;
}

const SCORE_NAMES = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];

function parseAbilityScoreRaise(text: string): Choice | null {
  // e.g. "+1 on Strength or Constitution"
  const match = text.match(/^\+(\d+)\s+on\s+(.+)$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const options = SCORE_NAMES.filter((s) => match[2].toLowerCase().includes(s));
  if (options.length === 0) return null;
  return { kind: "ability_score_raise", count: 1, options, params: { amount } };
}

function parseRacialSkills(text: string): Choice | null {
  // e.g. "3 skills between: Athletics, Intimidate, Nature, Perception, Religion, Stealth, Tools."
  const match = text.match(/^(\d+)\s+skills? between:\s*(.+?)\.?$/i);
  if (!match) return null;
  const count = Number(match[1]);
  const options = match[2].split(",").map((s) => slugify(s.trim()));
  return { kind: "skill_proficiency", count, options, params: {} };
}

function parseScoreSaves(text: string): Grant[] {
  // e.g. "Constitution and Strength"
  const found = SCORE_NAMES.filter((s) => text.toLowerCase().includes(s));
  return found.map((score) => ({ kind: "score_save_proficiency", params: { score } }));
}

function parseLanguages(text: string): Grant[] {
  // e.g. "Draconic, Common"
  return text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((language) => ({ kind: "language", params: { language: language.toLowerCase() } }));
}

function parseSize(text: string): Grant | null {
  const match = text.match(/^(Tiny|Small|Medium|Large|Huge|Gargantuan)\b/i);
  if (!match) return null;
  return { kind: "size", params: { size: match[1].toLowerCase() } };
}

const files = readdirSync(speciesDir).filter((f) => /^\d+\.\d+-.+\.md$/.test(f));
const entries: CompendiumEntry[] = [];
const skippedStubs: string[] = [];

for (const file of files) {
  const markdown = readFileSync(join(speciesDir, file), "utf-8");
  if (markdown.includes("_(placeholder")) {
    skippedStubs.push(file);
    continue;
  }

  const name = extractTitle(markdown);
  const slug = slugify(name);
  const sourcePage = extractSourcePage(markdown);
  const description = extractDescription(markdown);
  const properties = extractPropertyTable(markdown);
  const features = extractFeatures(markdown);

  const grants: Grant[] = [];
  const choices: Choice[] = [];

  const abilityRaiseChoice = properties["Ability Score Raise"] && parseAbilityScoreRaise(properties["Ability Score Raise"]);
  if (abilityRaiseChoice) choices.push(abilityRaiseChoice);

  const racialSkillsChoice = properties["Racial Skills"] && parseRacialSkills(properties["Racial Skills"]);
  if (racialSkillsChoice) choices.push(racialSkillsChoice);

  if (properties["Racial Score Save"]) grants.push(...parseScoreSaves(properties["Racial Score Save"]));
  if (properties["Language"]) grants.push(...parseLanguages(properties["Language"]));

  const sizeGrant = properties["Size and Weight"] && parseSize(properties["Size and Weight"]);
  if (sizeGrant) grants.push(sizeGrant);

  const entry: CompendiumEntry = {
    id: `species.${slug}`,
    type: "species",
    slug,
    name,
    sourcePage,
    wikiPageRef: `02-Species/${file}`,
    grants,
    choices,
    data: { description, properties, features },
  };
  entries.push(CompendiumEntrySchema.parse(entry));
}

if (entries.length === 0) {
  throw new Error(`No transcribed species pages found in ${speciesDir} (${skippedStubs.length} stubs skipped)`);
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(entries, null, 2) + "\n", "utf-8");

console.log(`Wrote ${entries.length} species entries to ${outPath} (skipped ${skippedStubs.length} stub pages)`);

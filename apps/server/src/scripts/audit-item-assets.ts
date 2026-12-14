import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CompendiumEntry } from "@crooked-moon/schema";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const items = JSON.parse(readFileSync(resolve(repoRoot, "rules/legacy/items.json"), "utf8")) as CompendiumEntry[];
const manifest = JSON.parse(readFileSync(resolve(repoRoot, "apps/web/src/data/item-assets.json"), "utf8")) as Record<string, { icon: string; match: string }>;
const categoryFallback: Record<string, string> = {
  weapon: "/assets/items/fallback/weapon.png",
  armor: "/assets/items/fallback/armor.png",
  gear: "/assets/items/fallback/gear.png",
};

const lines = [
  "# Item artwork audit",
  "",
  `Generated from the authoritative catalog. ${items.length} definitions audited; ${Object.keys(manifest).length} have reviewed exact/close sprites.`,
  "",
  "| Item ID | Name | Category | Match | Artwork | Confidence |",
  "|---|---|---|---|---|---|",
];
for (const item of items) {
  const asset = manifest[item.id];
  const category = String(item.data.category ?? "unknown");
  const artwork = asset?.icon ?? categoryFallback[category] ?? "/assets/items/fallback/gear.png";
  const match = asset?.match ?? "FALLBACK";
  const confidence = match === "EXACT" ? "high" : match === "CLOSE" ? "medium" : "low";
  lines.push(`| \`${item.id}\` | ${item.name.replaceAll("|", "\\|")} | ${category} | ${match} | \`${artwork}\` | ${confidence} |`);
}
lines.push("", "## Deferred visible demo item", "", "Blacksmithing Tools currently has no authoritative item definition or item ID. A CC0 smithing fallback exists at `/assets/items/tools/smithing.png`, but it is intentionally not assigned through label matching.", "");
writeFileSync(resolve(repoRoot, "docs/item-artwork-audit.md"), lines.join("\n"));
console.log(`Audited ${items.length} item definitions (${Object.keys(manifest).length} reviewed mappings)`);

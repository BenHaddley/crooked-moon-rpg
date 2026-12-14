import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../../../");
const output = join(root, "rules/playtest2/traits.json");
const sourceText = process.argv[2];
if (!sourceText) throw new Error("Usage: node extract-playtest2-traits.mjs <pdftotext-layout-output>");

const slug = (value) => value.toLowerCase().normalize("NFKD").replace(/[’']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const clean = (parts) => parts.map((part) => part.trim()).filter(Boolean).join(" ").replace(/\s+([.,;:!?])/g, "$1");
const entries = [];

for (const [pageIndex, page] of readFileSync(sourceText, "utf8").split("\f").entries()) {
  const lines = page.split("\n");
  const costs = lines.map((line, index) => ({ line, index })).filter(({ line }) => (line.match(/XP Cost:/g) ?? []).length === 3);
  if (costs.length !== 4) continue;
  const tree = lines.find((line) => line.trim())?.trim();
  if (!tree) continue;
  const starts = [0, 36, 72];
  const ends = [36, 72, 120];
  for (let tier = 0; tier < costs.length; tier += 1) {
    const costLine = costs[tier];
    const titleLineIndex = costLine.index - 1;
    const descriptionEnd = tier < costs.length - 1
      ? costs[tier + 1].index - 1
      : lines.findIndex((line, index) => index > costLine.index && line.includes("© 2026"));
    for (let column = 0; column < 3; column += 1) {
      const name = lines[titleLineIndex].slice(starts[column], ends[column]).trim();
      const costText = costLine.line.slice(starts[column], ends[column]);
      const xpCost = Number(costText.match(/[\d,]+/)?.[0].replaceAll(",", ""));
      const effect = clean(lines.slice(costLine.index + 1, descriptionEnd < 0 ? lines.length : descriptionEnd).map((line) => line.slice(starts[column], ends[column])));
      if (!name || !xpCost || !effect) throw new Error(`Could not parse ${tree}, tier ${tier + 1}, column ${column + 1}`);
      const traitSlug = `${slug(tree)}-${slug(name)}`;
      entries.push({
        id: `trait.${traitSlug}`, type: "trait", slug: traitSlug, name,
        sourcePage: pageIndex + 1, wikiPageRef: "alpha/Character-and-Inventory.md", grants: [], choices: [],
        data: { tree, column: column + 1, tier: tier + 1, xpCost, starting: tier === 0, effect,
          prerequisite: { tree, minimumOwnedTier: Math.max(1, tier) } },
      });
    }
  }
}

if (entries.length !== 276) throw new Error(`Expected 276 traits, extracted ${entries.length}`);
writeFileSync(output, `${JSON.stringify(entries, null, 2)}\n`);
console.log(`Extracted ${entries.length} traits to ${output}`);

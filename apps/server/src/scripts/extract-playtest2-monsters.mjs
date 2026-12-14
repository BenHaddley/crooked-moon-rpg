import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../../../");
const sourceText = process.argv[2];
if (!sourceText) throw new Error("Usage: node extract-playtest2-monsters.mjs <pdftotext-layout-output>");
const slug = (value) => value.toLowerCase().normalize("NFKD").replace(/[’']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const entries = [];

for (const [pageIndex, page] of readFileSync(sourceText, "utf8").split("\f").entries()) {
  if (pageIndex < 15) continue;
  const fullLines = page.split("\n");
  for (const [start, end] of [[0, 53], [53, 120]]) {
    const lines = fullLines.map((line) => line.slice(start, end).trimEnd());
    const statIndexes = lines.map((line, index) => ({ line: line.trim(), index })).filter(({ line }) => /^Size:\s/.test(line));
    for (let i = 0; i < statIndexes.length; i += 1) {
      const stat = statIndexes[i];
      let nameIndex = stat.index - 1;
      while (nameIndex >= 0 && !lines[nameIndex].trim()) nameIndex -= 1;
      const name = lines[nameIndex]?.trim();
      if (!name || /^(Common names|Animals|Humans|Monsters)$/i.test(name)) continue;
      const endIndex = i + 1 < statIndexes.length ? statIndexes[i + 1].index - 1 : lines.findIndex((line, index) => index > stat.index && line.includes("© 2026"));
      const block = lines.slice(stat.index, endIndex < 0 ? lines.length : endIndex).map((line) => line.trim()).filter(Boolean);
      const size = stat.line.match(/Size:\s*([^ ]+)/)?.[1] ?? "Unknown";
      const power = Number(stat.line.match(/Power:\s*(\d+)/)?.[1] ?? 0);
      const creatureType = stat.line.match(/Type:\s*(.+)$/)?.[1]?.trim() ?? "Unknown";
      const staminaLine = block.find((line) => line.startsWith("Stamina:")) ?? "";
      const characteristicLine = block.find((line) => line.startsWith("Agility:")) ?? "";
      const stamina = Number(staminaLine.match(/Stamina:\s*(\d+)/)?.[1] ?? 0);
      const speed = staminaLine.match(/Speed:\s*(.*?)(?:\s{2,}|Slots:|Reactions:|$)/)?.[1]?.trim() ?? "";
      const slots = Number(staminaLine.match(/Slots:\s*(\d+)/)?.[1] ?? 0);
      const reactions = Number(staminaLine.match(/Reactions:\s*(\d+)/)?.[1] ?? 1);
      const agility = Number(characteristicLine.match(/Agility:\s*(-?\d+)/)?.[1] ?? 0);
      const mind = Number(characteristicLine.match(/Mind:\s*(-?\d+)/)?.[1] ?? 0);
      const strength = Number(characteristicLine.match(/Strength:\s*(-?\d+)/)?.[1] ?? 0);
      const entrySlug = slug(`${name}-power-${power}`);
      entries.push({ id: `monster.${entrySlug}`, type: "monster", slug: entrySlug, name, sourcePage: pageIndex + 1,
        wikiPageRef: "alpha/Ref-Book.md", grants: [], choices: [], data: { size, power, creatureType, stamina, speed, slots, reactions,
          characteristics: { agility, mind, strength }, rulesText: block.join("\n") } });
    }
  }
}

const unique = [...new Map(entries.map((entry) => [entry.id, entry])).values()];
if (unique.length < 25) throw new Error(`Expected at least 25 creature stat blocks, extracted ${unique.length}`);
writeFileSync(resolve(root, "rules/playtest2/monsters.json"), `${JSON.stringify(unique, null, 2)}\n`);
console.log(`Extracted ${unique.length} creature stat blocks`);

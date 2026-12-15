import { join } from "node:path";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { CompendiumEntrySchema, type CompendiumEntry } from "@crooked-moon/schema";

function findJsonFiles(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files.push(...findJsonFiles(full));
    else if (name.endsWith(".json")) files.push(full);
  }
  return files;
}

// Reads and validates every compendium file under `dir`. Throws on an
// invalid entry or a duplicate id.
export function loadRulesDirectory(dir: string): { entries: CompendiumEntry[]; files: string[] } {
  const files = findJsonFiles(dir);
  const entries: CompendiumEntry[] = [];
  const seen = new Map<string, string>();
  for (const file of files) {
    const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
    for (const item of Array.isArray(raw) ? raw : [raw]) {
      const result = CompendiumEntrySchema.safeParse(item);
      if (!result.success) {
        const id = (item as { id?: string })?.id ?? "?";
        throw new Error(`Invalid compendium entry ${id} in ${file}: ${JSON.stringify(result.error.flatten())}`);
      }
      const entry = result.data;
      if (entry.id !== `${entry.type}.${entry.slug}`) throw new Error(`Entry id ${entry.id} doesn't match ${entry.type}.${entry.slug} in ${file}`);
      const previous = seen.get(entry.id);
      if (previous) throw new Error(`Duplicate compendium id ${entry.id} in ${file} and ${previous}`);
      seen.set(entry.id, file);
      entries.push(entry);
    }
  }
  return { entries, files };
}

// Sets data.icon on items listed in the icon manifest
// (apps/web/src/data/item-assets.json: compendium id -> { icon, ... }).
export function applyItemIcons(entries: CompendiumEntry[], manifestPath: string): void {
  if (!existsSync(manifestPath)) return;
  const icons = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, { icon: string }>;
  for (const entry of entries) {
    const icon = icons[entry.id]?.icon;
    if (entry.type === "item" && icon && !entry.data.icon) entry.data.icon = icon;
  }
}

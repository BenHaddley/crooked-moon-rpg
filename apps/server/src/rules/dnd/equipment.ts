import type { CompendiumEntry } from "@crooked-moon/schema";
import { itemData } from "./content.js";

// Starting equipment strings look like
//   "Choose A or B: (A) Greataxe, 4 Handaxes, Explorer's Pack, and 15 GP; or (B) 75 GP"
// These helpers split the options and resolve each listed item to a
// compendium item where one matches by name.

export function equipmentOptions(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of text.matchAll(/\(([A-Z])\)\s*([^;]+)/g)) {
    out[m[1]!] = m[2]!.replace(/^\s*or\s+/i, "").trim();
  }
  return out;
}

// `equip`: starting armor, shields and weapons begin equipped.
export interface StartingItem { itemId: string | null; label: string; quantity: number; weight: number; equip?: boolean }
export interface StartingEquipment { gp: number; items: StartingItem[] }

function norm(value: string): string {
  return value.normalize("NFKD").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

// Name → item, with a few alternative spellings per SRD item: "Clothes,
// Traveler's" is also "travelers clothes", "Arrows (20)" is also "20 arrows".
export function buildItemNameIndex(items: CompendiumEntry[]): Map<string, CompendiumEntry> {
  const index = new Map<string, CompendiumEntry>();
  const add = (key: string, item: CompendiumEntry) => {
    const k = norm(key);
    if (k && !index.has(k)) index.set(k, item);
  };
  for (const item of items) add(item.name, item);
  for (const item of items) {
    const name = item.name;
    const paren = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(name);
    const base = paren ? paren[1]! : name;
    if (paren) {
      add(`${paren[2]} ${base}`, item);
      add(base, item);
    }
    const comma = /^([^,]+),\s*(.+)$/.exec(base);
    if (comma) {
      add(`${comma[2]} ${comma[1]}`, item);
      add(comma[1]!, item);
    }
  }
  return index;
}

function lookup(index: Map<string, CompendiumEntry>, name: string): CompendiumEntry | null {
  const n = norm(name);
  const candidates = [n, n.replace(/es$/, ""), n.replace(/s$/, "")];
  for (const c of candidates) {
    const hit = index.get(c);
    if (hit) return hit;
  }
  return null;
}

export function parseEquipmentList(text: string, index: Map<string, CompendiumEntry>): StartingEquipment {
  let gp = 0;
  const items: StartingItem[] = [];
  const parts = text
    .replace(/\band\s+/gi, "")
    .split(/,(?![^(]*\))/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const part of parts) {
    const gold = /^(\d+)\s*GP$/i.exec(part);
    if (gold) {
      gp += Number(gold[1]);
      continue;
    }
    let quantity = 1;
    let name = part;
    const count = /^(\d+)\s+(.+)$/.exec(part);
    if (count) {
      quantity = Number(count[1]);
      name = count[2]!;
    }
    // "Oil (3 flasks)", "Parchment (10 sheets)" carry the quantity inside.
    const inner = /^(.*?)\s*\((\d+)\s+\w+\)$/.exec(name);
    if (inner) {
      name = inner[1]!;
      quantity *= Number(inner[2]);
    }
    // "20 Arrows" is one "Arrows (20)" bundle.
    const bundle = count ? lookup(index, `${count[1]} ${count[2]}`) : null;
    if (bundle) {
      items.push({ itemId: bundle.id, label: bundle.name, quantity: 1, weight: itemData(bundle).weightLb ?? 0, equip: false });
      continue;
    }
    const plain = name.replace(/\s*\([^)]*\)\s*$/, "");
    const hit = lookup(index, name) ?? lookup(index, plain);
    const label = name.charAt(0).toUpperCase() + name.slice(1);
    const data = hit ? itemData(hit) : null;
    items.push({ itemId: hit?.id ?? null, label: hit && norm(hit.name) === norm(name) ? hit.name : label, quantity, weight: data?.weightLb ?? 0, equip: Boolean(data?.armor || data?.weapon) });
  }
  return { gp, items };
}

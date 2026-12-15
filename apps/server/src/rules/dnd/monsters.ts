import type { AbilityName, CompendiumEntry } from "@crooked-moon/schema";
import { SKILLS } from "@crooked-moon/schema";
import { abilityModifier } from "./core.js";
import { monsterData, type MonsterAction } from "./content.js";

export interface MonsterAttack {
  name: string;
  kind: "melee" | "ranged" | "melee-or-ranged";
  attackBonus: number;
  // Damage parts that always apply on a hit, e.g. [{ dice: "1d10 + 8", type: "slashing" }].
  damage: { dice: string; type: string }[];
}

// Parses 2024 stat-block attack text:
//   "Melee Attack Roll: +14, reach 10 ft. 13 (1d10 + 8) Slashing damage plus 5 (2d4) Fire damage."
// Conditional extra damage ("..., plus 2 (1d4) Piercing damage if ...") is
// left out; the GM can add it by hand.
export function parseMonsterAttack(action: MonsterAction): MonsterAttack | null {
  const head = /(Melee or Ranged|Melee|Ranged) Attack Roll:\s*([+-−]\s*\d+)/i.exec(action.text);
  if (!head) return null;
  const kind = head[1]!.toLowerCase() === "melee or ranged" ? "melee-or-ranged" : (head[1]!.toLowerCase() as "melee" | "ranged");
  const attackBonus = Number(head[2]!.replace(/\s|−/g, (c) => (c === "−" ? "-" : "")));
  const after = action.text.slice(head.index + head[0].length);
  const damage: { dice: string; type: string }[] = [];
  const first = /\d+\s*\(([^)]+)\)\s+([A-Za-z]+)(?: or [A-Za-z]+)? damage/.exec(after);
  if (first) {
    damage.push({ dice: first[1]!.replace(/−/g, "-"), type: first[2]!.toLowerCase() });
    let rest = after.slice(first.index + first[0].length);
    for (;;) {
      const plus = /^\s*plus\s+\d+\s*\(([^)]+)\)\s+([A-Za-z]+) damage(?!\s+if)/.exec(rest);
      if (!plus) break;
      damage.push({ dice: plus[1]!.replace(/−/g, "-"), type: plus[2]!.toLowerCase() });
      rest = rest.slice(plus[0].length);
    }
  } else {
    const flat = /(?:ft\.|Hit:)\s*(?:Hit:\s*)?(\d+)\s+([A-Za-z]+)(?: or [A-Za-z]+)? damage/.exec(after);
    if (flat) damage.push({ dice: flat[1]!, type: flat[2]!.toLowerCase() });
  }
  return { name: action.name, kind, attackBonus, damage };
}

export function monsterAttacks(monster: CompendiumEntry): MonsterAttack[] {
  const data = monsterData(monster);
  return [...(data.actions ?? []), ...(data.bonusActions ?? [])].map(parseMonsterAttack).filter((a): a is MonsterAttack => a !== null);
}

export function monsterCheckBonus(monster: CompendiumEntry, ability: AbilityName, opts: { skill?: string; savingThrow?: boolean }): number {
  const data = monsterData(monster);
  const mod = abilityModifier(data.abilities[ability] ?? 10);
  if (opts.savingThrow) return data.savingThrows?.[ability] ?? mod;
  if (opts.skill && opts.skill in SKILLS) return data.skills?.[opts.skill] ?? mod;
  return mod;
}

export function monsterInitiativeBonus(monster: CompendiumEntry): number {
  const data = monsterData(monster);
  return data.initiativeBonus ?? abilityModifier(data.abilities.dexterity ?? 10);
}

export function monsterDefenses(monster: CompendiumEntry) {
  const data = monsterData(monster);
  return { resistances: data.damageResistances, vulnerabilities: data.damageVulnerabilities, immunities: data.damageImmunities };
}

// Token size in grid cells for a creature size.
export function tokenSizeFor(size: string): number {
  switch (size.toLowerCase()) {
    case "large": return 2;
    case "huge": return 3;
    case "gargantuan": return 4;
    default: return 1;
  }
}

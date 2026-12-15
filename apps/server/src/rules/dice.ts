// Parses and rolls simple dice expressions like "1d20+3", "3d6", "2d8-1".
// Deliberately does not support anything fancier (keep-highest, exploding
// dice, etc.) - those are game-specific and belong in the rules engine once
// a real "roll for X" feature needs them, not in a generic chat-command
// parser. Advantage/disadvantage is the one exception, added once the dice
// popover needed it for real - it only has conventional meaning for a
// single d20 check, so it's a no-op on anything else (3d6 "with advantage"
// isn't a defined thing).

const DICE_EXPRESSION = /^(\d+)d(\d+)([+-]\d+)?$/i;

export type RollMode = "normal" | "advantage" | "disadvantage";

export interface DiceRollResult {
  rolls: number[];
  total: number;
}

export function rollDice(expression: string, mode: RollMode = "normal"): DiceRollResult | null {
  const match = expression.trim().match(DICE_EXPRESSION);
  if (!match) return null;

  const count = Number(match[1]);
  const sides = Number(match[2]);
  const modifier = match[3] ? Number(match[3]) : 0;

  if (count < 1 || count > 100 || sides < 2 || sides > 1000) return null;

  if (mode !== "normal" && count === 1 && sides === 20) {
    const a = 1 + Math.floor(Math.random() * 20);
    const b = 1 + Math.floor(Math.random() * 20);
    const chosen = mode === "advantage" ? Math.max(a, b) : Math.min(a, b);
    return { rolls: [a, b], total: chosen + modifier };
  }

  const rolls = Array.from({ length: count }, () => 1 + Math.floor(Math.random() * sides));
  const total = rolls.reduce((sum, r) => sum + r, 0) + modifier;

  return { rolls, total };
}

export function rollDie(sides: number): number {
  return 1 + Math.floor(Math.random() * sides);
}

// Damage-style formulas with several terms, e.g. "1d10 + 8", "2d6+1d4+3",
// "4". `diceMultiplier` doubles the dice on a critical hit (2024: roll the
// attack's damage dice twice, modifiers once). Returns null if unparseable.
export function rollFormula(formula: string, diceMultiplier = 1): DiceRollResult | null {
  const compact = formula.replace(/\s+/g, "");
  if (!compact || !/^[+-]?(\d+d\d+|\d+)([+-](\d+d\d+|\d+))*$/i.test(compact)) return null;
  const rolls: number[] = [];
  let total = 0;
  for (const match of compact.matchAll(/([+-]?)(\d+d\d+|\d+)/gi)) {
    const sign = match[1] === "-" ? -1 : 1;
    const term = match[2]!;
    const dice = /^(\d+)d(\d+)$/i.exec(term);
    if (dice) {
      const count = Number(dice[1]) * diceMultiplier;
      const sides = Number(dice[2]);
      if (count < 1 || count > 200 || sides < 2 || sides > 1000) return null;
      for (let i = 0; i < count; i += 1) {
        const r = rollDie(sides);
        rolls.push(r);
        total += sign * r;
      }
    } else {
      total += sign * Number(term);
    }
  }
  return { rolls, total };
}

// Rolls a d20 test with advantage/disadvantage. Returns every die rolled and
// the one that counts.
export function rollD20(mode: RollMode = "normal"): { rolls: number[]; chosen: number } {
  const a = rollDie(20);
  if (mode === "normal") return { rolls: [a], chosen: a };
  const b = rollDie(20);
  return { rolls: [a, b], chosen: mode === "advantage" ? Math.max(a, b) : Math.min(a, b) };
}

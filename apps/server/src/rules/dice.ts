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

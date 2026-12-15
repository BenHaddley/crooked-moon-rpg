import { rollD20, type RollMode } from "../dice.js";
import { blocksVision, segmentsIntersect, type Wall } from "../vision.js";

export interface AttackRoll {
  rolls: number[];
  natural: number;
  total: number;
  hit: boolean;
  critical: boolean;
}

// d20 + bonus vs AC. A natural 20 always hits and is a critical hit; a
// natural 1 always misses.
export function resolveAttackRoll(bonus: number, targetAc: number, mode: RollMode, penalty = 0): AttackRoll {
  const { rolls, chosen } = rollD20(mode);
  const total = chosen + bonus - penalty;
  const critical = chosen === 20;
  const hit = critical || (chosen !== 1 && total >= targetAc);
  return { rolls, natural: chosen, total, hit, critical };
}

// Combines advantage and disadvantage: any of both cancels to a normal roll.
export function combineModes(...modes: RollMode[]): RollMode {
  const adv = modes.includes("advantage");
  const dis = modes.includes("disadvantage");
  if (adv && dis) return "normal";
  return adv ? "advantage" : dis ? "disadvantage" : "normal";
}

interface Placed { x: number; y: number; size: number }

// Distance in feet between the nearest edges of two tokens on a square grid
// (diagonals count as one square).
export function tokenDistanceFeet(a: Placed, b: Placed, feetPerCell: number): number {
  const gapX = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.size, b.x + b.size));
  const gapY = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.size, b.y + b.size));
  return (Math.max(Math.ceil(gapX), Math.ceil(gapY)) + 1) * feetPerCell;
}

export function hasLineOfEffect(a: Placed, b: Placed, walls: Wall[]): boolean {
  const from = { x: a.x + a.size / 2, y: a.y + a.size / 2 };
  const to = { x: b.x + b.size / 2, y: b.y + b.size / 2 };
  return !walls.some((w) => blocksVision(w) && segmentsIntersect(from, to, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }));
}

// Weapon range text: "20/60" or "150/600" (normal/long). Returns feet.
export function parseRange(range: string | null | undefined): { normal: number; long: number } | null {
  const m = /(\d+)\s*\/\s*(\d+)/.exec(range ?? "");
  return m ? { normal: Number(m[1]), long: Number(m[2]) } : null;
}

// Reach or range in feet from a monster attack's text ("reach 10 ft.",
// "range 80/320 ft.").
export function parseActionReach(text: string): { reach: number | null; range: { normal: number; long: number } | null } {
  const reach = /reach (\d+) ft/i.exec(text);
  return { reach: reach ? Number(reach[1]) : null, range: parseRange(/range ([\d/ ]+) ft/i.exec(text)?.[1]) };
}

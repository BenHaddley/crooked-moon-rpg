import { rollDie } from "../dice.js";
import { abilityModifier } from "./core.js";

export interface HpState {
  currentHp: number;
  maxHp: number;
  temporaryHp: number;
  deathSaveSuccesses: number;
  deathSaveFailures: number;
}

export interface DamageOutcome extends HpState {
  adjustedAmount: number;
  temporaryHpLost: number;
  // True when the hit kills outright (massive damage, or a third failed
  // death save from damage at 0 HP).
  killed: boolean;
}

// Resistance halves (rounded down), vulnerability doubles, immunity zeroes.
export function adjustDamage(amount: number, type: string | null | undefined, defenses: { resistances?: string[]; vulnerabilities?: string[]; immunities?: string[] }): number {
  if (!type) return amount;
  const t = type.toLowerCase();
  const has = (list?: string[]) => (list ?? []).some((x) => x.toLowerCase().includes(t));
  if (has(defenses.immunities)) return 0;
  let out = amount;
  if (has(defenses.resistances)) out = Math.floor(out / 2);
  if (has(defenses.vulnerabilities)) out *= 2;
  return out;
}

export function applyDamage(state: HpState, amount: number, opts: { critical?: boolean; isCharacter: boolean }): DamageOutcome {
  let remaining = Math.max(0, amount);
  const temporaryHpLost = Math.min(state.temporaryHp, remaining);
  remaining -= temporaryHpLost;
  const next: DamageOutcome = { ...state, temporaryHp: state.temporaryHp - temporaryHpLost, adjustedAmount: amount, temporaryHpLost, killed: false };
  if (remaining === 0) return next;

  if (state.currentHp === 0) {
    // Damage at 0 HP: a failed death save (two on a critical hit); damage
    // equal to the HP maximum kills.
    if (!opts.isCharacter || remaining >= state.maxHp) {
      next.killed = true;
      next.deathSaveFailures = 3;
      return next;
    }
    next.deathSaveFailures = Math.min(3, state.deathSaveFailures + (opts.critical ? 2 : 1));
    next.killed = next.deathSaveFailures >= 3;
    return next;
  }

  const overflow = remaining - state.currentHp;
  next.currentHp = Math.max(0, state.currentHp - remaining);
  if (next.currentHp === 0) {
    next.deathSaveSuccesses = 0;
    next.deathSaveFailures = 0;
    if (opts.isCharacter && overflow >= state.maxHp) {
      next.killed = true;
      next.deathSaveFailures = 3;
    }
  }
  return next;
}

export function applyHealing(state: HpState, amount: number): HpState {
  if (state.deathSaveFailures >= 3) return state;
  const healed = { ...state, currentHp: Math.min(state.maxHp, state.currentHp + Math.max(0, amount)) };
  if (healed.currentHp > 0) {
    healed.deathSaveSuccesses = 0;
    healed.deathSaveFailures = 0;
  }
  return healed;
}

// Temporary HP don't stack: keep the higher value.
export function applyTemporaryHp(state: HpState, amount: number): HpState {
  return { ...state, temporaryHp: Math.max(state.temporaryHp, amount) };
}

export interface DeathSaveOutcome extends HpState { roll: number; result: "success" | "failure" | "regain" | "stable" | "dead" }

export function rollDeathSave(state: HpState, roll = rollDie(20)): DeathSaveOutcome {
  const out = { ...state, roll, result: "success" as DeathSaveOutcome["result"] };
  if (roll === 20) {
    return { ...out, currentHp: 1, deathSaveSuccesses: 0, deathSaveFailures: 0, result: "regain" };
  }
  if (roll === 1) out.deathSaveFailures = Math.min(3, state.deathSaveFailures + 2);
  else if (roll < 10) out.deathSaveFailures = Math.min(3, state.deathSaveFailures + 1);
  else out.deathSaveSuccesses = Math.min(3, state.deathSaveSuccesses + 1);
  if (out.deathSaveFailures >= 3) out.result = "dead";
  else if (out.deathSaveSuccesses >= 3) out.result = "stable";
  else out.result = roll < 10 ? "failure" : "success";
  return out;
}

// Short Rest: spend Hit Point Dice, each healing die + Con modifier.
export function spendHitDice(
  request: Record<string, number>,
  remaining: Record<string, number>,
  constitution: number,
): { rolls: { die: string; roll: number }[]; healed: number; used: Record<string, number> } {
  const rolls: { die: string; roll: number }[] = [];
  const used: Record<string, number> = {};
  let healed = 0;
  const con = abilityModifier(constitution);
  for (const [die, count] of Object.entries(request)) {
    if (count <= 0) continue;
    if ((remaining[die] ?? 0) < count) throw new Error(`Not enough ${die} Hit Point Dice`);
    const sides = Number(die.replace(/^d/, ""));
    for (let i = 0; i < count; i += 1) {
      const roll = rollDie(sides);
      rolls.push({ die, roll });
      healed += Math.max(0, roll + con);
    }
    used[die] = count;
  }
  return { rolls, healed, used };
}

import type { CharacterAdvancement, CharacterExpertise } from "@crooked-moon/schema";

export const EXPERTISE_STAMINA_THRESHOLDS = [100, 500, 1_250, 2_250, 3_500, 5_000, 10_000, 20_000, 30_000] as const;
export const CHARACTERISTIC_THRESHOLDS = [5_000, 15_000, 30_000] as const;

function thresholdsThrough(totalXp: number, base: readonly number[]): number[] {
  const result = base.filter((threshold) => threshold <= totalXp);
  for (let threshold = 60_000; threshold <= totalXp; threshold += 30_000) result.push(threshold);
  return result;
}

function nextThreshold(totalXp: number, base: readonly number[]): number {
  const fixed = base.find((threshold) => threshold > totalXp);
  if (fixed) return fixed;
  return Math.max(60_000, (Math.floor(totalXp / 30_000) + 1) * 30_000);
}

export function advancementState(totalXp: number, advancements: CharacterAdvancement[], expertises: CharacterExpertise[] = []) {
  const claimed = new Set(advancements.map((entry) => `${entry.track}:${entry.threshold}`));
  return {
    advancements,
    expertises,
    unallocatedExpertiseUses: Math.max(0,
      advancements.reduce((total, entry) => total + entry.expertiseUsesGained, 0)
      - expertises.reduce((total, entry) => total + entry.advancementUses, 0)
    ),
    availableExpertiseStaminaThresholds: thresholdsThrough(totalXp, EXPERTISE_STAMINA_THRESHOLDS).filter(
      (threshold) => !claimed.has(`expertise_stamina:${threshold}`),
    ),
    availableCharacteristicThresholds: thresholdsThrough(totalXp, CHARACTERISTIC_THRESHOLDS).filter(
      (threshold) => !claimed.has(`characteristic:${threshold}`),
    ),
    nextExpertiseStaminaThreshold: nextThreshold(totalXp, EXPERTISE_STAMINA_THRESHOLDS),
    nextCharacteristicThreshold: nextThreshold(totalXp, CHARACTERISTIC_THRESHOLDS),
  };
}

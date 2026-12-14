import { describe, expect, it } from "vitest";
import { hasLineOfEffect, squareDistance, validateAttackTarget } from "../src/rules/alpha/tactics.js";

describe("Alpha tactical map rules", () => {
  it("counts diagonal and orthogonal squares equally", () => {
    expect(squareDistance({ x: 0, y: 0 }, { x: 4, y: 4 })).toBe(4);
    expect(squareDistance({ x: 0, y: 0 }, { x: 4, y: 2 })).toBe(4);
  });

  it("distinguishes range from blocked line of effect", () => {
    expect(validateAttackTarget({ attacker: { x: 0, y: 0 }, target: { x: 3, y: 3 }, meleeRange: null, rangedRange: 3, walls: [] })).toBe("valid");
    expect(validateAttackTarget({ attacker: { x: 0, y: 0 }, target: { x: 4, y: 0 }, meleeRange: null, rangedRange: 3, walls: [] })).toBe("out_of_range");
    expect(validateAttackTarget({
      attacker: { x: 0, y: 0 }, target: { x: 3, y: 0 }, meleeRange: null, rangedRange: 5,
      walls: [{ x1: 2, y1: 0, x2: 2, y2: 1, type: "solid", doorOpen: false }],
    })).toBe("line_of_effect_blocked");
  });

  it("allows line of effect through an open door and blocks it through a closed one", () => {
    const base = { x1: 1, y1: 0, x2: 1, y2: 1, type: "door" as const };
    expect(hasLineOfEffect({ x: 0, y: 0 }, { x: 2, y: 0 }, [{ ...base, doorOpen: true }])).toBe(true);
    expect(hasLineOfEffect({ x: 0, y: 0 }, { x: 2, y: 0 }, [{ ...base, doorOpen: false }])).toBe(false);
  });
});

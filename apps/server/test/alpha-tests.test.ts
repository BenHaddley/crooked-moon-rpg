import { describe, expect, it, vi, afterEach } from "vitest";
import { resolveTest } from "../src/rules/alpha/tests.js";
import { applyExpertise } from "../src/rules/alpha/expertise.js";

// rollDice("2d10") draws Math.random() twice, once per die, each mapped as
// 1 + floor(random * 10). Forcing specific dice this way (rather than
// mocking rollDice itself) exercises the real rollDice implementation too,
// not just resolveTest's math on top of it.
function forceRoll(die1: number, die2: number) {
  const values = [(die1 - 1) / 10, (die2 - 1) / 10];
  let i = 0;
  vi.spyOn(Math, "random").mockImplementation(() => values[i++]);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("resolveTest - tier boundaries", () => {
  it("11 or lower is tier 1, exactly at the boundary", () => {
    forceRoll(5, 6); // unmodified 11
    expect(resolveTest().tier).toBe(1);
  });

  it("12 is tier 2, exactly at the boundary", () => {
    forceRoll(6, 6); // unmodified 12
    expect(resolveTest().tier).toBe(2);
  });

  it("16 is tier 2, exactly at the boundary", () => {
    forceRoll(8, 8); // unmodified 16
    expect(resolveTest().tier).toBe(2);
  });

  it("17 is tier 3, exactly at the boundary", () => {
    forceRoll(8, 9); // unmodified 17
    expect(resolveTest().tier).toBe(3);
  });

  it("a characteristic bonus can push a low roll across a tier boundary", () => {
    forceRoll(5, 5); // unmodified 10, tier 1 alone
    const result = resolveTest({ characteristic: 3 }); // total 13, tier 2
    expect(result.total).toBe(13);
    expect(result.tier).toBe(2);
  });

  it("a spent expertise raises the result one tier and caps at tier 3", () => {
    forceRoll(5, 5);
    expect(resolveTest({ expertise: true }).tier).toBe(2);
    vi.restoreAllMocks();
    forceRoll(8, 9);
    expect(resolveTest({ expertise: true }).tier).toBe(3);
  });
});

describe("resolveTest - crit and doom", () => {
  it("unmodified 19 is a crit and forces tier 3", () => {
    forceRoll(9, 10);
    const result = resolveTest({ characteristic: -5 }); // total would otherwise be tier 1
    expect(result.isCrit).toBe(true);
    expect(result.tier).toBe(3);
  });

  it("unmodified 20 is a crit", () => {
    forceRoll(10, 10);
    expect(resolveTest().isCrit).toBe(true);
  });

  it("a modified total of 19+ from a low roll is NOT a crit", () => {
    forceRoll(4, 4); // unmodified 8
    const result = resolveTest({ characteristic: 5, edges: 1 }); // total 8+5+2=15, still not a crit
    expect(result.unmodifiedSum).toBe(8);
    expect(result.isCrit).toBe(false);
  });

  it("unmodified 2 is a doom and forces tier 1 regardless of bonuses", () => {
    forceRoll(1, 1);
    const result = resolveTest({ characteristic: 5, edges: 2, expertise: true }); // would otherwise be a high tier
    expect(result.isDoom).toBe(true);
    expect(result.tier).toBe(1);
  });

  it("unmodified 3 is a doom", () => {
    forceRoll(1, 2);
    expect(resolveTest().isDoom).toBe(true);
  });

  it("unmodified 4 is neither crit nor doom", () => {
    forceRoll(1, 3);
    const result = resolveTest();
    expect(result.isCrit).toBe(false);
    expect(result.isDoom).toBe(false);
  });
});

describe("resolveTest - edges and banes", () => {
  it("a single edge is a +2 numeric modifier, not a tier shift", () => {
    forceRoll(5, 5); // unmodified 10
    const result = resolveTest({ edges: 1 }); // 10 + 2 = 12 -> tier 2
    expect(result.total).toBe(12);
    expect(result.tier).toBe(2);
  });

  it("a single bane is a -2 numeric modifier", () => {
    forceRoll(6, 6); // unmodified 12
    const result = resolveTest({ banes: 1 }); // 12 - 2 = 10 -> tier 1
    expect(result.total).toBe(10);
    expect(result.tier).toBe(1);
  });

  it("a double edge shifts the tier up by one instead of adding numerically", () => {
    forceRoll(5, 5); // unmodified 10 -> tier 1 alone
    const result = resolveTest({ edges: 2 });
    expect(result.total).toBe(10); // no numeric bonus applied
    expect(result.tier).toBe(2); // tier shifted up by one instead
  });

  it("a double edge caps at tier 3, never tier 4", () => {
    forceRoll(8, 9); // unmodified 17 -> already tier 3
    const result = resolveTest({ edges: 2 });
    expect(result.tier).toBe(3);
  });

  it("a double bane shifts the tier down by one", () => {
    forceRoll(8, 8); // unmodified 16 -> tier 2 alone
    const result = resolveTest({ banes: 2 });
    expect(result.tier).toBe(1);
  });

  it("a double bane floors at tier 1, never tier 0", () => {
    forceRoll(5, 6); // unmodified 11 -> already tier 1
    const result = resolveTest({ banes: 2 });
    expect(result.tier).toBe(1);
  });

  it("one edge and one bane cancel out completely", () => {
    forceRoll(6, 6); // unmodified 12
    const result = resolveTest({ edges: 1, banes: 1 });
    expect(result.total).toBe(12);
    expect(result.tier).toBe(2);
  });

  it("a double edge and a double bane cancel out completely", () => {
    forceRoll(6, 6); // unmodified 12
    const result = resolveTest({ edges: 3, banes: 2 }); // 3 edges still counts as "double" (level 2)
    expect(result.total).toBe(12);
    expect(result.tier).toBe(2);
  });

  it("a double edge with only a single bane resolves as a single edge", () => {
    forceRoll(5, 5); // unmodified 10
    const result = resolveTest({ edges: 2, banes: 1 }); // net level 1 edge -> +2 numeric, no tier shift
    expect(result.total).toBe(12);
    expect(result.tier).toBe(2);
  });

  it("a double bane with only a single edge resolves as a single bane", () => {
    forceRoll(6, 6); // unmodified 12
    const result = resolveTest({ edges: 1, banes: 2 }); // net level 1 bane -> -2 numeric
    expect(result.total).toBe(10);
    expect(result.tier).toBe(1);
  });

  it("crit forces tier 3 even with banes present", () => {
    forceRoll(9, 10); // unmodified 19, crit
    const result = resolveTest({ banes: 2 });
    expect(result.isCrit).toBe(true);
    expect(result.tier).toBe(3);
  });
});

describe("applyExpertise", () => {
  it("bumps tier 1 to tier 2", () => {
    expect(applyExpertise(1)).toBe(2);
  });

  it("bumps tier 2 to tier 3", () => {
    expect(applyExpertise(2)).toBe(3);
  });

  it("caps at tier 3, never tier 4", () => {
    expect(applyExpertise(3)).toBe(3);
  });
});

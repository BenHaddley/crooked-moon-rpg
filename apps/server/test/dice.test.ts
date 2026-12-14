import { describe, it, expect, vi, afterEach } from "vitest";
import { rollDice } from "../src/rules/dice.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("rollDice", () => {
  it("parses a modifier and rejects a malformed expression", () => {
    const result = rollDice("2d6+3");
    expect(result).not.toBeNull();
    expect(result!.rolls).toHaveLength(2);
    expect(result!.total).toBe(result!.rolls[0] + result!.rolls[1] + 3);

    expect(rollDice("not dice")).toBeNull();
    expect(rollDice("1d1")).toBeNull(); // sides must be >= 2
  });

  it("advantage keeps the higher of two d20s, disadvantage the lower", () => {
    // Math.random() -> 0.9 gives roll 19, 0.1 gives roll 3 (1 + floor(r*20)).
    const sequence = [0.9, 0.1];
    vi.spyOn(Math, "random").mockImplementation(() => sequence.shift()!);
    const advantage = rollDice("1d20+2", "advantage");
    expect(advantage).toEqual({ rolls: [19, 3], total: 21 }); // max(19,3) + 2

    sequence.push(0.9, 0.1);
    const disadvantage = rollDice("1d20+2", "disadvantage");
    expect(disadvantage).toEqual({ rolls: [19, 3], total: 5 }); // min(19,3) + 2
  });

  it("ignores advantage/disadvantage on anything other than a single d20", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const normal = rollDice("3d6", "normal");
    const withAdvantage = rollDice("3d6", "advantage");
    expect(withAdvantage).toEqual(normal); // same deterministic rolls since Math.random is mocked constant
    expect(withAdvantage!.rolls).toHaveLength(3); // not treated as a d20 check
  });
});

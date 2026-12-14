import { describe, it, expect } from "vitest";
import { computeVisibleCells, segmentsIntersect, isMovementBlocked, blocksVision, blocksMovement } from "../src/rules/vision.js";

describe("segmentsIntersect", () => {
  it("detects a simple crossing", () => {
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }, { x: 4, y: 0 })).toBe(true);
  });

  it("does not detect an intersection for parallel non-touching segments", () => {
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 1 }, { x: 4, y: 1 })).toBe(false);
  });

  it("does not detect an intersection for segments that don't reach each other", () => {
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 5, y: 5 }, { x: 6, y: 6 })).toBe(false);
  });

  it("detects a collinear overlap", () => {
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 0 }, { x: 6, y: 0 })).toBe(true);
  });
});

describe("computeVisibleCells", () => {
  it("with no walls, sees every cell within the circular radius and nothing further", () => {
    const visible = computeVisibleCells(5, 5, 3, []);
    expect(visible.has("5,5")).toBe(true); // the token's own cell
    expect(visible.has("6,5")).toBe(true); // adjacent, well within radius
    expect(visible.has("5,15")).toBe(false); // far outside radius
  });

  it("a wall directly between the token and a cell blocks only that cell", () => {
    // Token at (5,5) looking east; a wall spanning the full height of the
    // column boundary between x=6 and x=7 should block everything beyond
    // it on that side without affecting cells reached from other angles.
    const wall = { x1: 7, y1: 0, x2: 7, y2: 10 };
    const withoutWall = computeVisibleCells(5, 5, 5, []);
    const withWall = computeVisibleCells(5, 5, 5, [wall]);

    expect(withoutWall.has("8,5")).toBe(true);
    expect(withWall.has("8,5")).toBe(false);
    // A cell on the near side of the wall is unaffected.
    expect(withWall.has("6,5")).toBe(true);
  });

  it("radius 0 sees only the token's own cell", () => {
    const visible = computeVisibleCells(2, 2, 0, []);
    expect(visible).toEqual(new Set(["2,2"]));
  });

  it("is symmetric in all four cardinal directions with no walls", () => {
    const visible = computeVisibleCells(10, 10, 4, []);
    expect(visible.has("14,10")).toBe(visible.has("6,10"));
    expect(visible.has("10,14")).toBe(visible.has("10,6"));
  });

  it("a window blocks nothing about vision, but a closed door blocks it like a solid wall", () => {
    const wall = { x1: 7, y1: 0, x2: 7, y2: 10 };
    const window = computeVisibleCells(5, 5, 5, [{ ...wall, type: "window" as const }]);
    const closedDoor = computeVisibleCells(5, 5, 5, [{ ...wall, type: "door" as const, doorOpen: false }]);
    const openDoor = computeVisibleCells(5, 5, 5, [{ ...wall, type: "door" as const, doorOpen: true }]);
    const terrain = computeVisibleCells(5, 5, 5, [{ ...wall, type: "terrain" as const }]);

    expect(window.has("8,5")).toBe(true);
    expect(closedDoor.has("8,5")).toBe(false);
    expect(openDoor.has("8,5")).toBe(true);
    expect(terrain.has("8,5")).toBe(true);
  });
});

describe("wall type predicates", () => {
  it("solid and invisible always block both movement and vision", () => {
    expect(blocksVision({ x1: 0, y1: 0, x2: 1, y2: 0, type: "solid" })).toBe(true);
    expect(blocksMovement({ x1: 0, y1: 0, x2: 1, y2: 0, type: "solid" })).toBe(true);
    expect(blocksVision({ x1: 0, y1: 0, x2: 1, y2: 0, type: "invisible" })).toBe(true);
    expect(blocksMovement({ x1: 0, y1: 0, x2: 1, y2: 0, type: "invisible" })).toBe(true);
  });

  it("a window blocks movement but not vision", () => {
    expect(blocksVision({ x1: 0, y1: 0, x2: 1, y2: 0, type: "window" })).toBe(false);
    expect(blocksMovement({ x1: 0, y1: 0, x2: 1, y2: 0, type: "window" })).toBe(true);
  });

  it("terrain blocks neither", () => {
    expect(blocksVision({ x1: 0, y1: 0, x2: 1, y2: 0, type: "terrain" })).toBe(false);
    expect(blocksMovement({ x1: 0, y1: 0, x2: 1, y2: 0, type: "terrain" })).toBe(false);
  });

  it("a door blocks both only while closed", () => {
    const closed = { x1: 0, y1: 0, x2: 1, y2: 0, type: "door" as const, doorOpen: false };
    const open = { x1: 0, y1: 0, x2: 1, y2: 0, type: "door" as const, doorOpen: true };
    expect(blocksVision(closed)).toBe(true);
    expect(blocksMovement(closed)).toBe(true);
    expect(blocksVision(open)).toBe(false);
    expect(blocksMovement(open)).toBe(false);
  });

  it("a wall with no type is treated as solid (pre-wall-type data)", () => {
    expect(blocksVision({ x1: 0, y1: 0, x2: 1, y2: 0 })).toBe(true);
    expect(blocksMovement({ x1: 0, y1: 0, x2: 1, y2: 0 })).toBe(true);
  });
});

describe("isMovementBlocked", () => {
  it("blocks a straight path crossing a solid wall, not one that avoids it", () => {
    const wall = { x1: 7, y1: 0, x2: 7, y2: 10, type: "solid" as const };
    expect(isMovementBlocked({ x: 5, y: 5 }, { x: 9, y: 5 }, [wall])).toBe(true);
    expect(isMovementBlocked({ x: 5, y: 5 }, { x: 6, y: 5 }, [wall])).toBe(false);
  });

  it("does not block a path crossing an open door or a window frame it can still walk through blocked", () => {
    const openDoor = { x1: 7, y1: 0, x2: 7, y2: 10, type: "door" as const, doorOpen: true };
    const window = { x1: 7, y1: 0, x2: 7, y2: 10, type: "window" as const };
    expect(isMovementBlocked({ x: 5, y: 5 }, { x: 9, y: 5 }, [openDoor])).toBe(false);
    expect(isMovementBlocked({ x: 5, y: 5 }, { x: 9, y: 5 }, [window])).toBe(true);
  });
});

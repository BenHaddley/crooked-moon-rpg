// Fog-of-war visibility, deliberately simpler than a full radial-sweep or
// CDT-based visibility polygon (see docs/platform-architecture-and-roadmap.md
// §5 - MapTool's sweep algorithm and PlanarAlly's CDT approach were both
// considered and are the documented upgrade path if this ever needs to be
// more precise). What this computes instead: for every grid cell within a
// token's vision radius, is there a straight, unobstructed line from the
// token to that cell's center? If yes, the cell is visible. This is real
// wall-blocking, not just a circle - a wall between the token and a cell
// correctly hides it - but it is NOT a true visibility polygon (a cell can
// be "technically" visible through a wall's endpoint in ways a proper sweep
// algorithm would resolve more carefully). Good enough for a first version;
// worth revisiting if it ever looks wrong at a real table.
//
// Revealed cells accumulate permanently once seen (classic "explored map"
// fog), not per-turn current-vision-only - simpler to reason about and to
// render, and a legitimate, common simplification for a first VTT pass.

export type WallType = "solid" | "door" | "window" | "terrain" | "invisible";

export interface Wall {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  // Older stored walls predate wall types and have neither field - callers
  // treat a missing type as "solid" (see blocksVision/blocksMovement).
  type?: WallType;
  doorOpen?: boolean;
}

export function blocksVision(wall: Wall): boolean {
  const type = wall.type ?? "solid";
  if (type === "window" || type === "terrain") return false;
  if (type === "door") return !wall.doorOpen;
  return true; // solid, invisible
}

export function blocksMovement(wall: Wall): boolean {
  const type = wall.type ?? "solid";
  if (type === "terrain") return false;
  if (type === "door") return !wall.doorOpen;
  return true; // solid, window, invisible
}

export interface Point {
  x: number;
  y: number;
}

function orientation(a: Point, b: Point, c: Point): number {
  const value = (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
  if (value === 0) return 0;
  return value > 0 ? 1 : 2;
}

function onSegment(a: Point, b: Point, c: Point): boolean {
  return (
    b.x <= Math.max(a.x, c.x) && b.x >= Math.min(a.x, c.x) && b.y <= Math.max(a.y, c.y) && b.y >= Math.min(a.y, c.y)
  );
}

// Standard CCW-orientation segment intersection test, including the
// collinear-overlap edge cases.
export function segmentsIntersect(p1: Point, p2: Point, p3: Point, p4: Point): boolean {
  const o1 = orientation(p1, p2, p3);
  const o2 = orientation(p1, p2, p4);
  const o3 = orientation(p3, p4, p1);
  const o4 = orientation(p3, p4, p2);

  if (o1 !== o2 && o3 !== o4) return true;

  if (o1 === 0 && onSegment(p1, p3, p2)) return true;
  if (o2 === 0 && onSegment(p1, p4, p2)) return true;
  if (o3 === 0 && onSegment(p3, p1, p4)) return true;
  if (o4 === 0 && onSegment(p3, p2, p4)) return true;

  return false;
}

function isBlocked(from: Point, to: Point, walls: Wall[]): boolean {
  for (const wall of walls) {
    if (!blocksVision(wall)) continue;
    if (segmentsIntersect(from, to, { x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 })) {
      return true;
    }
  }
  return false;
}

// Used when a token tries to move - a straight line from its old to new
// position crossing a movement-blocking wall (solid/window/invisible/closed
// door) rejects the move. Same segment-intersection primitive as vision,
// just filtered by a different predicate.
export function isMovementBlocked(from: Point, to: Point, walls: Wall[]): boolean {
  for (const wall of walls) {
    if (!blocksMovement(wall)) continue;
    if (segmentsIntersect(from, to, { x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 })) {
      return true;
    }
  }
  return false;
}

// originX/originY are the token's grid cell (not pixel) coordinates.
// Returns cell keys as "x,y" strings, matching how they're stored on
// scenes.revealedCells.
export function computeVisibleCells(originX: number, originY: number, radius: number, walls: Wall[]): Set<string> {
  const visible = new Set<string>();
  const origin: Point = { x: originX + 0.5, y: originY + 0.5 };
  const r = Math.ceil(radius);

  for (let dx = -r; dx <= r; dx++) {
    for (let dy = -r; dy <= r; dy++) {
      const cellCenter: Point = { x: originX + dx + 0.5, y: originY + dy + 0.5 };
      const distance = Math.hypot(cellCenter.x - origin.x, cellCenter.y - origin.y);
      if (distance > radius) continue;
      if (isBlocked(origin, cellCenter, walls)) continue;
      visible.add(`${originX + dx},${originY + dy}`);
    }
  }

  return visible;
}

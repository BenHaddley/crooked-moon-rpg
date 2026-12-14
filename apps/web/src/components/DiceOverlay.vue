<script setup lang="ts">
import { reactive } from "vue";
import type DiceBox from "@3d-dice/dice-box-threejs";
import { publicAssetUrl } from "../api/urls.js";

// A single shared DiceBox instance cannot show two independent rolls at
// once: every entry point that starts a throw (roll(), and add() once the
// scene isn't empty) routes through startClickThrow(), which wipes the
// ENTIRE scene via clearDice() whenever `this.rolling` is still true - i.e.
// whenever a previous roll's physics hasn't finished settling yet. That's
// not a corner case here: it's the common case, since "don't wait for the
// old roll to finish" is exactly the behavior being asked for. Confirmed by
// reading the library's own compiled source (dist/dice-box-threejs.es.js) -
// add() calls startClickThrow() same as roll() does, so it clobbers just as
// badly once a second roll arrives before the first one's promise settles.
//
// So instead of one shared scene, each concurrent roll gets its own lane:
// its own DiceBox instance on its own canvas, using only the well-tested
// roll() call (already verified to render forced results correctly - see
// the exact-value Playwright check from when this feature was first
// built). Lanes never touch each other's state, so there's nothing left to
// clobber. LANE_COUNT caps how many independent rolls can be visible at
// once; a roll that arrives with every lane still busy reuses the first
// lane rather than growing further - a rare pile-up, not a new failure
// mode (that lane's own roll() call clears and restarts cleanly, same as
// any other reuse).
const LANE_COUNT = 4;
const HOLD_MS = 2000;
const FADE_MS = 220; // matches the .dice-overlay-lane CSS transition duration

// Only { id, busy } is reactive (drives the lane's CSS fade via :class).
// The DiceBox instance itself - and everything inside it, including its
// Three.js scene/camera/renderer/dice meshes - is kept in a completely
// separate, plain (non-reactive) array. Putting a DiceBox inside a
// reactive() object once caused Vue to deep-proxy it, and Three.js's
// renderer then threw trying to read a die mesh's modelViewMatrix through
// that proxy ("property is a read-only and non-configurable data property
// on the proxy target but the proxy did not return its actual value") -
// a Proxy invariant violation, not a dice-box-threejs bug. The original
// single-instance version never hit this because its `box` was a plain
// module-scope variable, never reactive() at all.
type Lane = { id: number; busy: boolean };
const lanes = reactive<Lane[]>(Array.from({ length: LANE_COUNT }, (_, id) => ({ id, busy: false })));

type LaneRuntime = { box: DiceBox | null; initPromise: Promise<void> | null };
const laneRuntimes: LaneRuntime[] = Array.from({ length: LANE_COUNT }, () => ({ box: null, initPromise: null }));

async function ensureLaneBox(laneId: number): Promise<boolean> {
  const rt = laneRuntimes[laneId];
  if (rt.box) return true;
  if (!rt.initPromise) {
    rt.initPromise = (async () => {
      const { default: DiceBox } = await import("@3d-dice/dice-box-threejs");
      const box = new DiceBox(`#dice-lane-${laneId}`, {
        assetPath: publicAssetUrl("/assets/dice-box/"),
        theme_colorset: "white",
        theme_material: "glass",
        theme_surface: "green-felt",
        gravity_multiplier: 400,
        strength: 1,
        sounds: false,
      });
      await box.initialize();
      rt.box = box;
    })();
  }
  try {
    await rt.initPromise;
    return !!rt.box;
  } catch {
    rt.box = null;
    rt.initPromise = null;
    return false;
  }
}

function toForcedNotation(expression: string, rolls: number[]): string | null {
  const match = expression.match(/^\s*(\d+)d(\d+)/i);
  if (!match) return null;
  const sides = Number(match[2]);
  return `${rolls.length}d${sides}@${rolls.join(",")}`;
}

function pickLane(): Lane {
  return lanes.find((l) => !l.busy) ?? lanes[0];
}

// Not queued - called for every roll as it happens, so several rolls
// triggered close together each get their own lane and animate at once
// rather than waiting behind one another.
async function playRoll(expression: string, rolls: number[]) {
  const notation = toForcedNotation(expression, rolls);
  if (!notation) return;
  const lane = pickLane();
  lane.busy = true;
  const ready = await ensureLaneBox(lane.id);
  const rt = laneRuntimes[lane.id];
  if (!ready || !rt.box) {
    lane.busy = false;
    return;
  }
  try {
    await rt.box.roll(notation);
  } catch (err) {
    console.error("[DiceOverlay] roll failed", lane.id, notation, err); // eslint-disable-line no-console
    lane.busy = false;
    return;
  }
  setTimeout(() => {
    lane.busy = false;
    setTimeout(() => rt.box?.clearDice(), FADE_MS);
  }, HOLD_MS);
}

defineExpose({ playRoll });
</script>

<template>
  <div class="dice-overlay">
    <div
      v-for="lane in lanes"
      :key="lane.id"
      :id="`dice-lane-${lane.id}`"
      class="dice-overlay-lane"
      :class="[lane.id === 0 ? 'primary' : 'overflow', { busy: lane.busy }]"
    />
  </div>
</template>

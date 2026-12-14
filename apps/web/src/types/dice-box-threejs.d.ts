// @3d-dice/dice-box-threejs ships no type declarations. Its real API surface
// was confirmed by reading the published package's own dist bundle directly
// - see components/DiceOverlay.vue for why only roll()/clearDice() are used
// (both add() and roll() clear the whole scene via startClickThrow()
// whenever a previous roll is still animating, so a shared instance can't
// safely show two independent rolls at once - each roll gets its own
// instance instead).
declare module "@3d-dice/dice-box-threejs" {
  export default class DiceBox {
    constructor(selector: string, config?: Record<string, unknown>);
    initialize(): Promise<void>;
    roll(notation: string): Promise<unknown>;
    clearDice(): void;
  }
}

// Run a whole fight with two computer opponents, no graphics.
// Used by the server for bot-vs-bot fights and to settle abandoned fights.

import { createRng } from "@/lib/engine/rng";
import { createFightAI } from "./ai";
import { createFight, MAX_TICKS, step, type FighterSetup, type FightResult } from "./sim";

export function aiLevel(s: Pick<FighterSetup, "strength" | "speed" | "survival">) {
  // Average tributes (9 points) fight at about 0.5: beatable, not a pushover.
  return Math.min(0.85, ((s.strength + s.speed + s.survival - 3) / 12) * 0.7 + 0.15);
}

export function simulateFight(
  a: FighterSetup, b: FighterSetup, seed: number, boldness: [number, number] = [0.7, 0.7],
): FightResult {
  const rng = createRng(seed);
  const state = createFight(a, b);
  const ais = [
    createFightAI(rng, 0, aiLevel(a), boldness[0]),
    createFightAI(rng, 1, aiLevel(b), boldness[1]),
  ] as const;
  while (!state.result && state.tick < MAX_TICKS + 1) {
    step(state, [ais[0](state), ais[1](state)]);
  }
  return state.result!;
}

// Computer opponent for fights. Reads the fight state and returns the
// buttons it is "holding" this tick, with human-like reaction delays.

import type { Rng } from "@/lib/engine/rng";
import { ARENA_W, NO_INPUT, WEAPONS, type FightInput, type FightState } from "./sim";

export type FightAI = (state: FightState) => FightInput;

/**
 * @param me     which fighter this AI controls (0 or 1)
 * @param level  0 (clumsy) .. 1 (deadly)
 * @param boldness 0 (flees early) .. 1 (fights to the death)
 */
export function createFightAI(rng: Rng, me: 0 | 1, level: number, boldness = 0.6): FightAI {
  const reaction = Math.round(16 - level * 10); // ticks between decisions
  let wait = rng.int(10, 30); // pause at the start
  let held: FightInput = { ...NO_INPUT };
  let press: "light" | "heavy" | "dodge" | "jump" | "throw" | null = null;
  let fleeing = false;

  return (state) => {
    const self = state.f[me];
    const opp = state.f[1 - me];
    const weapon = WEAPONS[self.setup.weapon];
    const oppWeapon = WEAPONS[opp.setup.weapon];
    const dx = opp.x - self.x;
    const dist = Math.abs(dx);
    const toward = dx >= 0 ? "right" : "left";
    const away = dx >= 0 ? "left" : "right";

    // Instant reactions (still gated by skill): block or dodge a telegraphed attack.
    const threatened =
      (opp.state === "windup" && dist < oppWeapon.reach + 60) ||
      state.projectiles.some(
        (p) => p.owner !== me && Math.sign(self.x - p.x) === Math.sign(p.vx) && Math.abs(self.x - p.x) < 220,
      );
    if (threatened && self.state !== "windup" && self.state !== "active" && rng.chance(0.08 + level * 0.12)) {
      if (self.stamina > 30 && rng.chance(0.35)) {
        press = "dodge";
        held = { ...NO_INPUT, [away]: true };
      } else {
        held = { ...NO_INPUT, block: true };
      }
      wait = reaction;
    }

    if (--wait <= 0) {
      wait = reaction + rng.int(0, 6);
      held = { ...NO_INPUT };
      press = null;

      const hurt = self.hp / Math.max(1, opp.hp);
      if (!fleeing && self.hp < 25 && hurt < 0.5 && rng.chance((1 - boldness) * 0.25)) {
        fleeing = true;
      }

      if (fleeing) {
        // Run for the edge furthest from the opponent.
        const edge = self.x < ARENA_W / 2 ? "left" : "right";
        held[edge] = true;
        if (rng.chance(0.15)) press = "jump";
      } else if (weapon.ranged && dist > 180 && self.stamina >= weapon.heavy.stamina) {
        press = "heavy"; // shoot
      } else if (weapon.ranged && dist < 120 && rng.chance(0.5)) {
        held[away] = true; // archers keep their distance
      } else if (dist > 220 && dist < 520 && self.stamina > 45 && rng.chance(0.12 + level * 0.1)) {
        press = "throw"; // chuck something while closing in
      } else if (dist > weapon.reach + 8) {
        held[toward] = true;
        if (rng.chance(0.06)) press = "jump";
      } else if (dist < weapon.reach * 0.45 && weapon.reach > 80 && rng.chance(0.4)) {
        held[away] = true; // spears like space
      } else {
        const aggression = 0.45 + level * 0.4;
        if (rng.chance(aggression)) {
          const heavyOk = self.stamina >= weapon.heavy.stamina + 10;
          press = heavyOk && rng.chance(0.3) ? "heavy" : "light";
        } else if (rng.chance(0.3)) {
          held.block = true;
        } else if (rng.chance(0.3)) {
          held[away] = true;
        }
      }
    }

    const out = { ...held };
    if (press) {
      out[press] = true;
      press = null; // a press lasts one tick; holding would not repeat it
    }
    return out;
  };
}

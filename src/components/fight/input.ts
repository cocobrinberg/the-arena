import { NO_INPUT, type FightInput } from "@/lib/fight/sim";

export const PRESS_KEYS = ["jump", "light", "heavy", "dodge"] as const;
type PressKey = (typeof PRESS_KEYS)[number];
const ORDER: (keyof FightInput)[] = ["left", "right", "jump", "light", "heavy", "block", "dodge"];

// Collects held buttons plus quick taps, so a tap shorter than one frame
// still registers as a press.
export class InputSource {
  held: FightInput = { ...NO_INPUT };
  private presses = new Set<PressKey>();
  counters: Record<PressKey, number> = { jump: 0, light: 0, heavy: 0, dodge: 0 };
  onChange?: () => void;

  set(key: keyof FightInput, down: boolean) {
    if (this.held[key] === down) return;
    if (down && (PRESS_KEYS as readonly string[]).includes(key)) {
      this.presses.add(key as PressKey);
      this.counters[key as PressKey]++;
    }
    this.held = { ...this.held, [key]: down };
    this.onChange?.();
  }

  press(key: PressKey) {
    this.presses.add(key);
  }

  reset() {
    this.held = { ...NO_INPUT };
    this.presses.clear();
  }

  // The input for one simulation tick.
  take(): FightInput {
    const out = { ...this.held };
    for (const k of this.presses) out[k] = true;
    this.presses.clear();
    return out;
  }
}

export function packHeld(i: FightInput) {
  return ORDER.reduce((bits, k, idx) => (i[k] ? bits | (1 << idx) : bits), 0);
}

export function unpackHeld(bits: number): FightInput {
  return Object.fromEntries(ORDER.map((k, idx) => [k, !!(bits & (1 << idx))])) as FightInput;
}

export const KEYMAP: Record<string, keyof FightInput> = {
  KeyA: "left", ArrowLeft: "left",
  KeyD: "right", ArrowRight: "right",
  KeyW: "jump", ArrowUp: "jump", Space: "jump",
  KeyJ: "light", KeyZ: "light",
  KeyK: "heavy", KeyX: "heavy",
  KeyL: "block", KeyC: "block",
  ShiftLeft: "dodge", ShiftRight: "dodge", KeyS: "dodge", ArrowDown: "dodge",
};

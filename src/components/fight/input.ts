import { NO_INPUT, type ButtonKey, type FightInput } from "@/lib/fight/sim";

export const PRESS_KEYS = ["jump", "light", "heavy", "dodge", "throw"] as const;
type PressKey = (typeof PRESS_KEYS)[number];
const ORDER: ButtonKey[] = ["left", "right", "jump", "light", "heavy", "block", "dodge", "sprint", "throw"];

// Collects held buttons plus quick taps, so a tap shorter than one frame
// still registers as a press.
export class InputSource {
  held: FightInput = { ...NO_INPUT };
  private presses = new Set<PressKey>();
  counters: Record<PressKey, number> = { jump: 0, light: 0, heavy: 0, dodge: 0, throw: 0 };
  onChange?: () => void;

  set(key: ButtonKey, down: boolean) {
    if (this.held[key] === down) return;
    if (down && (PRESS_KEYS as readonly string[]).includes(key)) {
      this.presses.add(key as PressKey);
      this.counters[key as PressKey]++;
    }
    this.held = { ...this.held, [key]: down };
    this.onChange?.();
  }

  // Pick a weapon from the inventory bar (index into setup.weapons).
  setSlot(slot: number) {
    if (this.held.slot === slot) return;
    this.held = { ...this.held, slot };
    this.onChange?.();
  }

  press(key: PressKey) {
    this.presses.add(key);
  }

  reset() {
    this.held = { ...NO_INPUT, slot: this.held.slot };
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

// Buttons in the low bits, the selected weapon slot (+1) from bit 12 up.
export function packHeld(i: FightInput) {
  const bits = ORDER.reduce((b, k, idx) => (i[k] ? b | (1 << idx) : b), 0);
  return bits | ((i.slot + 1) << 12);
}

export function unpackHeld(bits: number): FightInput {
  const out = Object.fromEntries(ORDER.map((k, idx) => [k, !!(bits & (1 << idx))])) as Omit<FightInput, "slot">;
  return { ...out, slot: (bits >> 12) - 1 };
}

export const KEYMAP: Record<string, ButtonKey> = {
  KeyA: "left", ArrowLeft: "left",
  KeyD: "right", ArrowRight: "right",
  KeyW: "jump", ArrowUp: "jump",
  KeyJ: "light", KeyZ: "light",
  KeyK: "heavy", KeyX: "heavy",
  KeyI: "throw", KeyV: "throw",
  KeyL: "block", KeyC: "block",
  Space: "dodge", KeyS: "dodge", ArrowDown: "dodge",
  ShiftLeft: "sprint", ShiftRight: "sprint",
};

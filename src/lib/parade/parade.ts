// The tribute parade: one chariot per district, in district order, rolling out
// of the Remake Center, down the avenue between the stands and round into the
// City Circle, where they draw up in a crescent beneath the President's
// balcony. Nobody races; the costumes are the show. Everything is a pure
// function of time, so everyone watching sees the same parade.

import { DISTRICTS, type Tribute } from "@/lib/game";

export const AVENUE = 110; // metres from the Remake Center doors to the City Circle
export const CIRCLE_R = 38; // the chariots' path round the circle
export const GAP = 10; // nose to nose
export const SPEED = 4.2; // a stately trot
const ACCEL = 1.1;
// the President's mansion faces the circle from beyond its far side
export const MANSION_Z = 2 * CIRCLE_R + 26;

export type Theme = {
  name: string;
  call: string;
  suit: { shirt: string; pants: string; shoes: string };
  chariot: string;
  trim: string;
  horse: string;
  plume: string;
};

export const THEMES: Record<number, Theme> = {
  1: {
    name: "Luxury",
    call: "District 1 leads the way: Luxury, dripping in gold and gemstones, a sunburst crown on every head.",
    suit: { shirt: "#e2b84f", pants: "#d6a93e", shoes: "#f5efe0" },
    chariot: "#d4a017", trim: "#fff4d0", horse: "#ece6da", plume: "#ffd76a",
  },
  2: {
    name: "Masonry",
    call: "District 2, Masonry: stone-grey armour, gilded winged helmets and crimson capes. They look ready for war.",
    suit: { shirt: "#8d8f93", pants: "#6f7176", shoes: "#c9a13a" },
    chariot: "#8e8b86", trim: "#d4a017", horse: "#8a8a8a", plume: "#b3202a",
  },
  3: {
    name: "Technology",
    call: "District 3, Technology, in silver suits threaded with glowing circuitry.",
    suit: { shirt: "#c8ced6", pants: "#a9b1bb", shoes: "#e8ecf0" },
    chariot: "#c0c6cc", trim: "#38e1ff", horse: "#d9d9d6", plume: "#38e1ff",
  },
  4: {
    name: "Fishing",
    call: "District 4, Fishing: sea-green with seashell crowns and capes of fishing net.",
    suit: { shirt: "#1f8a8a", pants: "#16606b", shoes: "#e6dccb" },
    chariot: "#1f7a7a", trim: "#f2e4d0", horse: "#6b3e1f", plume: "#7fe0d0",
  },
  5: {
    name: "Power",
    call: "District 5, Power, crackling with lightning bolts inside a ring of electric light.",
    suit: { shirt: "#1b1f3a", pants: "#1b1f3a", shoes: "#ffd23f" },
    chariot: "#1b1f3a", trim: "#ffd23f", horse: "#1a1a1a", plume: "#ffd23f",
  },
  6: {
    name: "Transportation",
    call: "District 6, Transportation, in racing red with a golden wheel spinning behind them.",
    suit: { shirt: "#b91c1c", pants: "#2b2b2b", shoes: "#cfd4da" },
    chariot: "#a3161c", trim: "#d4a017", horse: "#8a5a33", plume: "#f4f4f4",
  },
  7: {
    name: "Lumber",
    call: "District 7, Lumber. Yes, they've come dressed as trees.",
    suit: { shirt: "#5b3a1e", pants: "#4a2f17", shoes: "#3a2a1a" },
    chariot: "#6b4423", trim: "#9fc26a", horse: "#3b2416", plume: "#4f8a2b",
  },
  8: {
    name: "Textiles",
    call: "District 8, Textiles, wrapped in a patchwork of every colour on the loom.",
    suit: { shirt: "#e63946", pants: "#457b9d", shoes: "#f1faee" },
    chariot: "#9b2c5a", trim: "#f4c542", horse: "#e8e2d6", plume: "#e63946",
  },
  9: {
    name: "Grain",
    call: "District 9, Grain, crowned with sheaves of golden wheat.",
    suit: { shirt: "#d9b26a", pants: "#a8843c", shoes: "#6b4f2a" },
    chariot: "#c9a25a", trim: "#7a5a2a", horse: "#c9a25a", plume: "#f2d488",
  },
  10: {
    name: "Livestock",
    call: "District 10, Livestock, in cowhide capes and horned headdresses. Someone in the stands moos.",
    suit: { shirt: "#f2efe8", pants: "#3d2b1f", shoes: "#2a1d14" },
    chariot: "#5a3b22", trim: "#f2efe8", horse: "#3b2416", plume: "#f2efe8",
  },
  11: {
    name: "Agriculture",
    call: "District 11, Agriculture, in leafy green with crowns of ripe fruit.",
    suit: { shirt: "#3f7d20", pants: "#2d5a16", shoes: "#7a5a2a" },
    chariot: "#2f6b1c", trim: "#e9893a", horse: "#6b3e1f", plume: "#e9893a",
  },
  12: {
    name: "Mining",
    call: "And last, District 12, the coal miners, in plain black... wait. They're on fire! The whole crowd is on its feet!",
    suit: { shirt: "#141210", pants: "#141210", shoes: "#141210" },
    chariot: "#121212", trim: "#ff7a1a", horse: "#121212", plume: "#ff7a1a",
  },
};

export type ParadeCall = { t: number; text: string };
export type Parade = {
  districts: number[];
  startS: number[];
  travel: number; // how far every chariot goes
  arrive: number; // when they all come to rest
  featureEvery: number; // seconds of broadcast per district
  calls: ParadeCall[];
  duration: number;
};

export function planParade(tributes: Tribute[]): Parade {
  const districts = DISTRICTS.filter((d) => tributes.some((t) => t.district === d));
  const n = Math.max(1, districts.length);
  // the crescent of stopped chariots is centred on the far side of the circle
  const travel = AVENUE + CIRCLE_R * Math.PI + ((n - 1) * GAP) / 2;
  const startS = districts.map((_, i) => -i * GAP);
  const arrive = travel / SPEED + SPEED / ACCEL;
  const featureEvery = (arrive - 2) / n;
  const calls: ParadeCall[] = districts.map((d, i) => ({ t: 1 + i * featureEvery, text: THEMES[d].call }));
  calls.push(
    { t: arrive, text: "The chariots draw up in the City Circle, beneath the President's balcony." },
    { t: arrive + 3.5, text: "The President raises a hand for silence and welcomes the tributes to the Capitol." },
    { t: arrive + 8.5, text: "The anthem swells, the crowd roars, and the tributes are led away to train." },
  );
  return { districts, startS, travel, arrive, featureEvery, calls, duration: arrive + 13 };
}

// How far every chariot has rolled at time t: ease out of the doors, trot,
// ease to a stop.
export function travelled(p: Parade, t: number) {
  const ta = SPEED / ACCEL;
  if (t <= 0) return 0;
  if (t < ta) return 0.5 * ACCEL * t * t;
  if (t < p.arrive - ta) return 0.5 * SPEED * ta + SPEED * (t - ta);
  if (t < p.arrive) return p.travel - 0.5 * ACCEL * (p.arrive - t) ** 2;
  return p.travel;
}

export function speedAt(p: Parade, t: number) {
  const ta = SPEED / ACCEL;
  if (t <= 0 || t >= p.arrive) return 0;
  if (t < ta) return ACCEL * t;
  if (t > p.arrive - ta) return ACCEL * (p.arrive - t);
  return SPEED;
}

// The district the broadcast is showing at time t.
export function featuredAt(p: Parade, t: number) {
  return Math.max(0, Math.min(p.districts.length - 1, Math.floor((t - 1) / p.featureEvery)));
}

// Distance s along the route to world x/z and heading. s = 0 is the Remake
// Center doors; the avenue runs along +X to the circle, which is centred on
// (0, CIRCLE_R) and taken anticlockwise seen from above.
export function pathPoint(s: number) {
  if (s < AVENUE) return { x: s - AVENUE, z: 0, dx: 1, dz: 0 };
  const a = (s - AVENUE) / CIRCLE_R;
  return { x: CIRCLE_R * Math.sin(a), z: CIRCLE_R - CIRCLE_R * Math.cos(a), dx: Math.cos(a), dz: Math.sin(a) };
}

const smooth = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

// Where chariot i is at time t. Once stopped, they turn to face the balcony.
export function chariotAt(p: Parade, i: number, t: number) {
  const pt = pathPoint(p.startS[i] + travelled(p, t));
  let yaw = Math.atan2(pt.dx, pt.dz);
  const k = smooth((t - p.arrive) / 2.5);
  if (k > 0) {
    let d = Math.atan2(-pt.x, MANSION_Z - pt.z) - yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    yaw += d * k;
  }
  return { ...pt, yaw, speed: speedAt(p, t) };
}

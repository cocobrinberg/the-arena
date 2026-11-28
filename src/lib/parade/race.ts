// The tribute parade as a chariot race: one chariot per district, once round
// the oval in front of the Capitol crowd. The whole race is simulated up front
// from a seed (the game id), so everyone watching sees the same race. Faster,
// stronger tributes give their horses a small edge; the rest is luck, lane
// traffic and the odd stumble.

import { createRng } from "@/lib/engine/rng";
import { DISTRICTS, type Tribute } from "@/lib/game";

export const STRAIGHT = 90; // metres
export const RADIUS = 28;
export const LAP = STRAIGHT * 2 + Math.PI * RADIUS * 2;
export const START_S = 12;
export const FINISH_S = START_S + LAP;
export const LANE_MAX = 5;
const DT = 1 / 20;

export type RaceFrame = { s: Float32Array; o: Float32Array };
export type RaceCall = { t: number; text: string };
export type Race = {
  districts: number[];
  frames: RaceFrame[];
  dt: number;
  finish: number[]; // finish time per chariot
  order: number[]; // chariot indexes in finishing order
  calls: RaceCall[];
  duration: number;
};

function hashString(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function simulateRace(seed: string, tributes: Tribute[]): Race {
  const rng = createRng(hashString("parade:" + seed));
  const districts = DISTRICTS.filter((d) => tributes.some((t) => t.district === d));
  const n = districts.length;
  const grid = rng.shuffle(districts.map((_, i) => i));
  const s = new Float32Array(n);
  const o = new Float32Array(n);
  const want = new Float32Array(n);
  const v = new Float32Array(n);
  const base: number[] = [];
  const surge: { f: number; p: number }[] = [];
  grid.forEach((ci, slot) => {
    const row = Math.floor(slot / 4);
    s[ci] = START_S - row * 7;
    o[ci] = want[ci] = -3.9 + (slot % 4) * 2.6;
  });
  districts.forEach((d) => {
    const team = tributes.filter((t) => t.district === d);
    const stat = team.reduce((a, t) => a + t.speed + t.strength * 0.5, 0) / Math.max(1, team.length);
    base.push(12.2 + stat * 0.18 + rng.next() * 1.1);
    surge.push({ f: 0.15 + rng.next() * 0.25, p: rng.next() * 6.28 });
  });
  const stumbler = rng.int(0, n - 1);
  const stumbleAt = 8 + rng.next() * 12;

  const frames: RaceFrame[] = [];
  const finish = new Array<number>(n).fill(0);
  const calls: RaceCall[] = [{ t: 0, text: "And they're off! The chariots thunder out past the Capitol crowd." }];
  let leader = -1;
  let leaderSince = 0;
  let halfway = false;
  let t = 0;
  while (t < 90) {
    frames.push({ s: s.slice(), o: o.slice() });
    for (let i = 0; i < n; i++) {
      if (finish[i]) {
        v[i] *= 0.97;
        s[i] += v[i] * DT;
        continue;
      }
      let target = base[i] + Math.sin(t * surge[i].f * 6.28 + surge[i].p) * 0.9 + (s[i] > FINISH_S - 70 ? 0.8 : 0);
      if (i === stumbler && t > stumbleAt && t < stumbleAt + 2.5) target *= 0.55;
      // traffic: someone just ahead in your lane holds you up; look for a gap
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const ahead = s[j] - s[i];
        if (ahead > 0 && ahead < 5.5 && Math.abs(o[j] - o[i]) < 1.8) {
          target = Math.min(target, v[j] + 0.2);
          if (Math.abs(want[i] - o[i]) < 0.3) {
            const free = (side: number) => {
              const lane = o[i] + side * 2.4;
              if (Math.abs(lane) > LANE_MAX) return false;
              return !districts.some((_, k) => k !== i && Math.abs(o[k] - lane) < 1.6 && s[k] - s[i] > -4 && s[k] - s[i] < 7);
            };
            if (free(-1)) want[i] = o[i] - 2.4;
            else if (free(1)) want[i] = o[i] + 2.4;
          }
        }
      }
      v[i] += Math.max(-4, Math.min(2.5, target - v[i])) * DT * 2;
      s[i] += v[i] * DT;
      o[i] += Math.max(-1.6 * DT, Math.min(1.6 * DT, want[i] - o[i]));
      if (s[i] >= FINISH_S) finish[i] = t;
    }
    if (t > stumbleAt && t - DT <= stumbleAt) calls.push({ t, text: `A horse stumbles! District ${districts[stumbler]}'s chariot loses ground.` });
    const lead = [...s.keys()].reduce((a, b) => (s[b] > s[a] ? b : a), 0);
    if (lead !== leader && t - leaderSince > 2.5) {
      if (leader >= 0 && !finish[lead]) calls.push({ t, text: `District ${districts[lead]} takes the lead!` });
      leader = lead;
      leaderSince = t;
    }
    if (!halfway && s[lead] > START_S + LAP / 2) {
      halfway = true;
      calls.push({ t, text: `Halfway round, and District ${districts[lead]} is in front.` });
    }
    t += DT;
    if (finish.every((f) => f > 0) && t > Math.max(...finish) + 3) break;
  }
  for (let i = 0; i < n; i++) if (!finish[i]) finish[i] = t;
  const order = [...finish.keys()].sort((a, b) => finish[a] - finish[b]);
  calls.push({ t: finish[order[0]], text: `District ${districts[order[0]]} wins the parade! The crowd is on its feet.` });
  calls.sort((a, b) => a.t - b.t);
  return { districts, frames, dt: DT, finish, order, calls, duration: t };
}

// Interpolated positions at time t.
export function raceAt(r: Race, t: number) {
  const f = Math.max(0, Math.min(r.frames.length - 1.001, t / r.dt));
  const i = Math.floor(f);
  const k = f - i;
  const a = r.frames[i];
  const b = r.frames[Math.min(i + 1, r.frames.length - 1)];
  return r.districts.map((_, c) => ({ s: a.s[c] + (b.s[c] - a.s[c]) * k, o: a.o[c] + (b.o[c] - a.o[c]) * k }));
}

// Track distance s and lateral offset o (outward) to world x/z and heading.
export function trackPoint(s: number, o: number) {
  const L = LAP;
  s = ((s % L) + L) % L;
  const R = RADIUS + o;
  const h = STRAIGHT / 2;
  if (s < STRAIGHT) return { x: -h + s, z: R, dx: 1, dz: 0 };
  s -= STRAIGHT;
  const turn = Math.PI * RADIUS;
  if (s < turn) {
    const a = s / RADIUS;
    return { x: h + R * Math.sin(a), z: R * Math.cos(a), dx: Math.cos(a), dz: -Math.sin(a) };
  }
  s -= turn;
  if (s < STRAIGHT) return { x: h - s, z: -R, dx: -1, dz: 0 };
  s -= STRAIGHT;
  const a = s / RADIUS;
  return { x: -h - R * Math.sin(a), z: -R * Math.cos(a), dx: -Math.cos(a), dz: Math.sin(a) };
}

// The same scenery for every player in a game: the land itself, the river,
// and the trees, rocks, flowers and puddles that dress each biome.

import { createRng } from "@/lib/engine/rng";
import { ARENA_R, CENTER, HORN_R, OUTER_ZONES, hashString } from "./world";
import { arenaTheme } from "./themes";
import { PETALS, Terrain, WATER_LEVEL, type TreeKind } from "./terrain";

export type Obstacle = { x: number; y: number; r: number; kind: TreeKind | "rock" };
export type Decor = { x: number; y: number; kind: "flower" | "grass" | "reed" | "puddle" | "pebble"; s: number; c: string };
export type Scenery = { obstacles: Obstacle[]; decor: Decor[]; river: { x: number; y: number }[]; terrain: Terrain };

// Footprint radius range for each kind of tree.
const TREE_R: Record<TreeKind, [number, number]> = {
  pine: [16, 30], snowpine: [16, 28], dead: [10, 16], oak: [16, 26], autumn: [16, 26],
  blossom: [14, 22], jungle: [18, 32], cactus: [7, 11],
};

export function buildScenery(gameId: string): Scenery {
  const theme = arenaTheme(gameId);
  const rng = createRng(hashString(`scenery:${gameId}`));
  const river: { x: number; y: number }[] = [];
  if (theme.water === "ring") {
    // Salt water all the way around the island the horn sits on.
    const r = HORN_R + 90;
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      river.push({ x: CENTER + Math.cos(a) * r, y: CENTER + Math.sin(a) * r });
    }
  } else {
    const ri = OUTER_ZONES.indexOf("river");
    const base = (ri + 0.5) * ((Math.PI * 2) / OUTER_ZONES.length);
    for (let r = HORN_R - 20; r <= ARENA_R + 40; r += 40) {
      const a = base + Math.sin(r / 140) * 0.16;
      river.push({ x: CENTER + Math.cos(a) * r, y: CENTER + Math.sin(a) * r });
    }
  }
  const terrain = new Terrain(gameId, theme, river);
  const obstacles: Obstacle[] = [];
  const decor: Decor[] = [];

  // Random spots across the arena, outside the plaza round the horn.
  const AREA = (Math.PI * (ARENA_R * ARENA_R - HORN_R * HORN_R)) / 10000; // in 100x100 patches
  const spot = (inner = HORN_R + 60) => {
    const a = rng.next() * Math.PI * 2;
    const r = Math.sqrt(inner * inner + rng.next() * ((ARENA_R - 24) ** 2 - inner * inner));
    return { x: CENTER + Math.cos(a) * r, y: CENTER + Math.sin(a) * r };
  };
  // Throw `per` darts per patch; each lands with its biome's density / per.
  const scatter = (per: number, inner: number, fn: (p: { x: number; y: number }, h: number) => void) => {
    for (let i = 0; i < Math.round(AREA * per); i++) {
      const p = spot(inner);
      fn(p, terrain.heightAt(p.x, p.y));
    }
  };
  const dry = (h: number) => h > WATER_LEVEL + 1.5;

  scatter(3, HORN_R + 70, (p, h) => {
    if (!dry(h)) return;
    const b = terrain.biomeAt(p.x, p.y);
    let roll = rng.next() * 3;
    for (const [kind, density] of b.trees) {
      roll -= density;
      if (roll < 0) {
        const [lo, hi] = TREE_R[kind];
        obstacles.push({ ...p, r: lo + rng.next() * (hi - lo), kind });
        return;
      }
    }
    roll -= b.rocks;
    if (roll < 0) obstacles.push({ ...p, r: 12 + rng.next() * (b.peaks > 0 || b.id === "rubble" ? 26 : 14), kind: "rock" });
  });

  scatter(4, HORN_R + 20, (p, h) => {
    const b = terrain.biomeAt(p.x, p.y);
    let roll = rng.next() * 4;
    if ((roll -= b.flowers) < 0) {
      if (dry(h)) decor.push({ ...p, kind: "flower", s: 2 + rng.next() * 3, c: rng.pick(b.petals ?? PETALS) });
    } else if ((roll -= b.pebbles) < 0) {
      if (dry(h)) decor.push({ ...p, kind: "pebble", s: 2 + rng.next() * 3, c: b.cliff });
    } else if ((roll -= b.puddles) < 0) {
      if (dry(h)) decor.push({ ...p, kind: "puddle", s: 18 + rng.next() * 36, c: "#1c2a24" });
    } else if ((roll -= b.reeds) < 0) {
      // reeds grow at the water's edge
      if (h > WATER_LEVEL - 3 && h < WATER_LEVEL + 7) decor.push({ ...p, kind: "reed", s: 6 + rng.next() * 6, c: "#4d7c3a" });
    }
  });
  // and along the river banks
  for (const p of river) for (let k = 0; k < 3; k++) {
    const q = { x: p.x + rng.int(-80, 80), y: p.y + rng.int(-80, 80) };
    const h = terrain.heightAt(q.x, q.y);
    if (h > WATER_LEVEL - 3 && h < WATER_LEVEL + 7) decor.push({ ...q, kind: "reed", s: 6 + rng.next() * 6, c: "#4d7c3a" });
  }

  // Keep the horn and its ring clear.
  const clear = obstacles.filter((o) => Math.hypot(o.x - CENTER, o.y - CENTER) > HORN_R + 70);
  return { obstacles: clear, decor, river, terrain };
}

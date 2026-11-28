// The arena's landscape: a patchwork of biomes (pine woods, snowy taiga,
// rocky peaks, desert, red mesa, swamp, jungle, lakes...) on smooth rolling
// ground. Built from the game id, so every player sees the same land. Each
// zone leans toward biomes that fit it (the Forest is mostly woods, the
// Ravine mostly rock), but the borders wander and other biomes break in.
// Only the look and how fast you walk depend on it; the server never needs it.

import type { Zone } from "@/lib/game";
import { createRng } from "@/lib/engine/rng";
import { ARENA_R, CENTER, HORN_R, hashString, zoneAt } from "./world";
import type { ArenaTheme, ArenaThemeId } from "./themes";

export const WATER_LEVEL = -4;
export const SNOW_LINE = 82;

export type TreeKind = "pine" | "snowpine" | "dead" | "oak" | "autumn" | "blossom" | "jungle" | "cactus";

export type BiomeId =
  | "plains" | "flowers" | "pine" | "autumn" | "taiga" | "peaks" | "desert" | "mesa" | "swamp" | "jungle"
  | "lake" | "beach" | "volcanic" | "blossom" | "orchard" | "bog"
  | "rubble" | "concrete" | "dust" | "overgrown" | "scorched" | "flooded";

export type Biome = {
  id: BiomeId;
  name: string;
  ground: [string, string]; // two tones mixed by noise
  cliff: string; // steep slopes
  height: number; // base height
  hills: number; // rolling hills, +/- this
  peaks: number; // ridged mountains on top
  terrace?: number; // stepped mesa layers of this height
  bands?: string[]; // coloured rock layers by height (mesa)
  snow?: boolean; // snow caps above the snow line
  beach?: boolean; // sandy shores where it meets water
  grass: number; // grass tufts, 0..1
  grassColor: string;
  // Per 100x100 patch of ground:
  trees: [TreeKind, number][];
  rocks: number;
  flowers: number;
  petals?: string[];
  puddles: number;
  pebbles: number;
  reeds: number;
  speed: number; // walking speed multiplier (sand, snow and mud are slow)
};

export const PETALS = ["#fde047", "#f9a8d4", "#ffffff", "#c4b5fd", "#fb7185", "#f97316"];
const TROPICAL = ["#f43f5e", "#f97316", "#facc15", "#e879f9"];

const B = (b: Partial<Biome> & Pick<Biome, "id" | "name" | "ground">): Biome => ({
  cliff: "#6f6a62", height: 6, hills: 10, peaks: 0, grass: 0, grassColor: "#5f7a36",
  trees: [], rocks: 0, flowers: 0, puddles: 0, pebbles: 0, reeds: 0, speed: 1, beach: true, ...b,
});

export const BIOMES: Record<BiomeId, Biome> = {
  plains: B({ id: "plains", name: "Grassland", ground: ["#55703a", "#687a3e"], grass: 0.9, grassColor: "#667f38", trees: [["oak", 0.12]], rocks: 0.05, flowers: 0.25 }),
  flowers: B({ id: "flowers", name: "Flower Field", ground: ["#5a763a", "#6c8540"], height: 4, hills: 7, grass: 0.75, grassColor: "#6d8a3c", trees: [["oak", 0.04], ["blossom", 0.05]], flowers: 3 }),
  pine: B({ id: "pine", name: "Pine Woods", ground: ["#3f5330", "#4b5833"], height: 10, hills: 16, grass: 0.45, grassColor: "#4a6532", trees: [["pine", 1.9]], rocks: 0.1, pebbles: 0.2 }),
  autumn: B({ id: "autumn", name: "Autumn Woods", ground: ["#6b5a34", "#5d5a33"], height: 8, hills: 14, grass: 0.3, grassColor: "#7d7a3a", trees: [["autumn", 1.3], ["oak", 0.2]], pebbles: 0.1 }),
  taiga: B({ id: "taiga", name: "Snowy Taiga", ground: ["#dfe5ea", "#cbd3da"], cliff: "#8a8f94", height: 20, hills: 20, snow: true, beach: false, trees: [["snowpine", 1.0]], rocks: 0.15, speed: 0.85 }),
  peaks: B({ id: "peaks", name: "Rocky Peaks", ground: ["#76726a", "#8a857c"], cliff: "#5d5a55", height: 26, hills: 18, peaks: 120, snow: true, beach: false, grass: 0.12, grassColor: "#666d44", trees: [["pine", 0.15]], rocks: 0.7, pebbles: 1.2, speed: 0.9 }),
  desert: B({ id: "desert", name: "Desert", ground: ["#d1b383", "#c4a673"], cliff: "#b08c5c", height: 4, hills: 15, trees: [["cactus", 0.35], ["dead", 0.03]], rocks: 0.08, pebbles: 0.2, speed: 0.85 }),
  mesa: B({ id: "mesa", name: "Red Mesa", ground: ["#b0603a", "#c27a48"], cliff: "#9a4e30", height: 22, hills: 14, peaks: 50, terrace: 13, bands: ["#b0603a", "#d39a68", "#8e4a32", "#c9845a", "#e0b48a"], beach: false, trees: [["dead", 0.06], ["cactus", 0.05]], rocks: 0.35, pebbles: 0.5 }),
  swamp: B({ id: "swamp", name: "Swamp", ground: ["#56603a", "#4b5634"], cliff: "#4a4838", height: -2, hills: 5, beach: false, grass: 0.6, grassColor: "#4d5d30", trees: [["dead", 0.25], ["oak", 0.2]], puddles: 1.2, reeds: 1, speed: 0.8 }),
  jungle: B({ id: "jungle", name: "Jungle", ground: ["#2f5a2a", "#3a682e"], height: 8, hills: 18, grass: 1, grassColor: "#3d7832", trees: [["jungle", 2.2]], flowers: 0.4, petals: TROPICAL }),
  lake: B({ id: "lake", name: "Lake", ground: ["#56683a", "#4c5d36"], height: -11, hills: 7, grass: 0.5, grassColor: "#577236", reeds: 1.4 }),
  beach: B({ id: "beach", name: "Beach", ground: ["#d8c38e", "#ccb47d"], cliff: "#b89c6a", height: -1, hills: 4, rocks: 0.05, pebbles: 0.3, speed: 0.9 }),
  volcanic: B({ id: "volcanic", name: "Volcanic Ridge", ground: ["#4a4442", "#3d3836"], cliff: "#332e2c", height: 18, hills: 16, peaks: 95, beach: false, trees: [["dead", 0.1]], rocks: 0.6, pebbles: 0.8 }),
  blossom: B({ id: "blossom", name: "Blossom Grove", ground: ["#5d7a3c", "#6a8540"], height: 6, hills: 9, grass: 0.7, grassColor: "#6b8a3e", trees: [["blossom", 1.2]], flowers: 1.2 }),
  orchard: B({ id: "orchard", name: "Orchard", ground: ["#587836", "#668238"], height: 6, hills: 8, grass: 0.8, grassColor: "#678a3a", trees: [["oak", 0.9]], flowers: 0.5 }),
  bog: B({ id: "bog", name: "Candy Bog", ground: ["#5a683d", "#6b5f48"], height: -2, hills: 5, beach: false, grass: 0.5, grassColor: "#6a7a3a", trees: [["dead", 0.12]], puddles: 1, reeds: 0.6, flowers: 0.8, petals: ["#f9a8d4", "#f472b6", "#c4b5fd"], speed: 0.8 }),
  rubble: B({ id: "rubble", name: "Rubble", ground: ["#7d746a", "#6f685e"], height: 8, hills: 10, beach: false, rocks: 1.6, pebbles: 2 }),
  concrete: B({ id: "concrete", name: "Cracked Concrete", ground: ["#8a8378", "#7c766d"], height: 3, hills: 4, terrace: 9, beach: false, grass: 0.1, grassColor: "#6f7045", rocks: 0.4, pebbles: 1 }),
  dust: B({ id: "dust", name: "Dust Bowl", ground: ["#9a8a6a", "#8c7c5e"], cliff: "#7d6e54", height: 4, hills: 9, trees: [["dead", 0.05]], rocks: 0.15, pebbles: 0.6, speed: 0.9 }),
  overgrown: B({ id: "overgrown", name: "Overgrown Turf", ground: ["#5f6a3c", "#6b7442"], grass: 0.9, grassColor: "#69743c", trees: [["oak", 0.15]], rocks: 0.4, flowers: 0.2 }),
  scorched: B({ id: "scorched", name: "Scorched Earth", ground: ["#4a433b", "#3d3832"], cliff: "#332e28", beach: false, trees: [["dead", 0.3]], rocks: 0.3, pebbles: 1 }),
  flooded: B({ id: "flooded", name: "Flooded Pit", ground: ["#4f4d42", "#45443a"], height: -14, hills: 6, beach: false, rocks: 0.2, reeds: 0.5 }),
};

type Palette = { all: BiomeId[]; home: Record<Zone, BiomeId[]> };
const PALETTES: Record<ArenaThemeId, Palette> = {
  forest: {
    all: ["plains", "flowers", "pine", "autumn", "taiga", "peaks", "desert", "mesa", "swamp", "jungle", "lake"],
    home: {
      cornucopia: ["plains"], forest: ["pine", "autumn", "pine"], river: ["lake", "plains", "flowers"],
      cliffs: ["peaks", "taiga", "mesa"], meadow: ["plains", "flowers", "desert"], swamp: ["swamp", "jungle", "lake"],
    },
  },
  meadow: {
    all: ["flowers", "plains", "blossom", "orchard", "volcanic", "bog", "lake", "jungle", "desert", "autumn"],
    home: {
      cornucopia: ["flowers"], forest: ["orchard", "blossom", "autumn"], river: ["lake", "flowers"],
      cliffs: ["volcanic", "volcanic", "desert"], meadow: ["flowers", "plains", "blossom"], swamp: ["bog", "jungle"],
    },
  },
  island: {
    all: ["jungle", "beach", "plains", "peaks", "swamp", "lake", "flowers", "pine"],
    home: {
      cornucopia: ["beach"], forest: ["jungle", "jungle", "pine"], river: ["beach", "lake"],
      cliffs: ["peaks", "jungle"], meadow: ["beach", "plains", "flowers"], swamp: ["swamp", "jungle"],
    },
  },
  stadium: {
    all: ["rubble", "concrete", "dust", "overgrown", "scorched", "flooded"],
    home: {
      cornucopia: ["dust"], forest: ["rubble", "overgrown"], river: ["flooded", "concrete"],
      cliffs: ["concrete", "rubble"], meadow: ["overgrown", "dust"], swamp: ["scorched", "flooded"],
    },
  },
};

// ------------------------------------------------------------ noise

function hash2(x: number, y: number, s: number) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 982451653)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function noise2(x: number, y: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let xf = x - xi, yf = y - yi;
  xf = xf * xf * (3 - 2 * xf);
  yf = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * xf + (c - a + (a - b + d - c) * xf) * yf;
}
function fbm2(x: number, y: number, s: number, oct = 4) {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * noise2(x * f, y * f, s + i * 17);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const hexRgb = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

// ------------------------------------------------------------ the land

export const TERRAIN_HALF = ARENA_R + 650; // the land runs on past the force field
const N = 200; // grid cells per side
const STEP = (TERRAIN_HALF * 2) / N;
const SAND = hexRgb("#cdb98a");
const SNOW = hexRgb("#eef2f5");
const LAKEBED = hexRgb("#6a6a50");

export class Terrain {
  readonly n = N;
  readonly x0 = CENTER - TERRAIN_HALF; // world x/y of grid corner
  readonly step = STEP;
  readonly heights = new Float32Array((N + 1) * (N + 1));
  readonly colors = new Float32Array((N + 1) * (N + 1) * 3); // sRGB 0..1
  readonly biomeIdx = new Uint8Array((N + 1) * (N + 1));
  readonly biomes: Biome[];
  readonly outside: string;

  constructor(gameId: string, theme: ArenaTheme, river: { x: number; y: number }[]) {
    const pal = PALETTES[theme.id];
    this.biomes = pal.all.map((id) => BIOMES[id]);
    this.outside = theme.outside;
    const seed = hashString(`terrain:${gameId}`) % 100000;
    const rng = createRng(seed + 1);

    // Biome patches: a jittered grid of centres, each given a biome.
    const seeds: { x: number; y: number; b: number }[] = [];
    const CELL = 300;
    for (let gy = -ARENA_R - CELL; gy <= ARENA_R + CELL; gy += CELL) {
      for (let gx = -ARENA_R - CELL; gx <= ARENA_R + CELL; gx += CELL) {
        const x = CENTER + gx + (rng.next() - 0.5) * CELL * 0.9;
        const y = CENTER + gy + (rng.next() - 0.5) * CELL * 0.9;
        if (Math.hypot(x - CENTER, y - CENTER) > ARENA_R + 420) continue;
        const z = zoneAt(x, y);
        const id = rng.chance(0.62) ? rng.pick(pal.home[z]) : rng.pick(pal.all);
        seeds.push({ x, y, b: pal.all.indexOf(id) });
      }
    }
    // Make sure every biome turns up somewhere in the arena.
    const inside = seeds.filter((s) => Math.hypot(s.x - CENTER, s.y - CENTER) < ARENA_R - 120 && Math.hypot(s.x - CENTER, s.y - CENTER) > HORN_R + 120);
    pal.all.forEach((_, bi) => {
      if (inside.some((s) => s.b === bi)) return;
      const counts = new Map<number, number>();
      for (const s of inside) counts.set(s.b, (counts.get(s.b) ?? 0) + 1);
      const spare = rng.shuffle(inside).find((s) => (counts.get(s.b) ?? 0) > 1);
      if (spare) spare.b = bi;
    });

    const nb = this.biomes.length;
    const ns = seeds.length;
    const ds = new Float32Array(ns);
    const w = new Float32Array(nb);
    const ground = this.biomes.map((b) => [hexRgb(b.ground[0]), hexRgb(b.ground[1])]);
    const cliffs = this.biomes.map((b) => hexRgb(b.cliff));
    const bands = this.biomes.map((b) => b.bands?.map(hexRgb) ?? null);
    const out = hexRgb(theme.outside);
    const snowAmt = new Float32Array(this.heights.length);
    const beachAmt = new Float32Array(this.heights.length);
    const cliffCol = new Float32Array(this.heights.length * 3);

    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const x = this.x0 + i * STEP;
        const y = this.x0 + j * STEP;
        const k = j * (N + 1) + i;
        // wobbly borders
        const wx = x + (fbm2(x / 420, y / 420, seed + 3, 3) - 0.5) * 380;
        const wy = y + (fbm2(x / 420, y / 420, seed + 9, 3) - 0.5) * 380;
        let dmin = Infinity;
        for (let si = 0; si < ns; si++) {
          const d = Math.hypot(wx - seeds[si].x, wy - seeds[si].y);
          ds[si] = d;
          if (d < dmin) dmin = d;
        }
        w.fill(0);
        let wsum = 0;
        for (let si = 0; si < ns; si++) {
          const e = ds[si] - dmin;
          if (e > 260) continue;
          const v = Math.exp(-e / 42);
          w[seeds[si].b] += v;
          wsum += v;
        }
        let best = 0;
        for (let b = 0; b < nb; b++) {
          w[b] /= wsum;
          if (w[b] > w[best]) best = b;
        }
        this.biomeIdx[k] = best;

        const hills = fbm2(x / 190, y / 190, seed + 21, 4) * 2 - 1;
        const ridge = Math.pow(1 - Math.abs(fbm2(x / 260, y / 260, seed + 33, 5) * 2 - 1), 2);
        const tone = fbm2(x / 55, y / 55, seed + 41, 3);
        let h = 0, terraceW = 0, terraceStep = 0, snow = 0, beach = 0;
        let r = 0, g = 0, bl = 0, cr = 0, cg = 0, cb = 0;
        for (let b = 0; b < nb; b++) {
          const wb = w[b];
          if (wb < 1e-4) continue;
          const bio = this.biomes[b];
          h += wb * (bio.height + bio.hills * hills + bio.peaks * ridge);
          if (bio.terrace) {
            terraceW += wb;
            terraceStep += wb * bio.terrace;
          }
          if (bio.snow) snow += wb;
          if (bio.beach) beach += wb;
          const [c1, c2] = ground[b];
          const t = smoothstep(0.3, 0.7, tone);
          r += wb * (c1[0] + (c2[0] - c1[0]) * t);
          g += wb * (c1[1] + (c2[1] - c1[1]) * t);
          bl += wb * (c1[2] + (c2[2] - c1[2]) * t);
          cr += wb * cliffs[b][0];
          cg += wb * cliffs[b][1];
          cb += wb * cliffs[b][2];
        }
        if (terraceW > 0.01) {
          const st = terraceStep / terraceW;
          const f = h / st;
          const fl = Math.floor(f);
          const stepped = (fl + smoothstep(0.78, 1, f - fl)) * st;
          h += (stepped - h) * terraceW;
        }
        // mesa rock layers
        for (let b = 0; b < nb; b++) {
          const bd = bands[b];
          if (!bd || w[b] < 0.02) continue;
          const layer = bd[((Math.floor((h + 200) / 6) % bd.length) + bd.length) % bd.length];
          const m = w[b] * smoothstep(4, 14, h) * 0.85;
          r += (layer[0] - r) * m;
          g += (layer[1] - g) * m;
          bl += (layer[2] - bl) * m;
        }

        // the river (or the salt-water ring) cuts a channel
        let dr = Infinity;
        for (let q = 0; q < river.length - 1; q++) if (Math.abs(x - river[q].x) < 160 && Math.abs(y - river[q].y) < 160) dr = Math.min(dr, segDist(x, y, river[q].x, river[q].y, river[q + 1].x, river[q + 1].y));
        if (dr < 90) {
          const bed = WATER_LEVEL - 9 + smoothstep(0, 46, dr) * 9;
          const t = smoothstep(40, 90, dr);
          h = Math.min(h, bed + (h - bed) * t);
          if (dr > 40) h = Math.max(h, WATER_LEVEL + 0.5 - 6 * (1 - t));
        }
        // the plaza around the horn is flat
        const rc = Math.hypot(x - CENTER, y - CENTER);
        const flat = smoothstep(HORN_R * 1.12, HORN_R * 1.5, rc);
        h *= flat;
        if (dr < 90 && rc < HORN_R * 1.5) h = Math.min(h, WATER_LEVEL + (dr < 46 ? -6 : 1.5));
        // far beyond the wall the land settles down into the outer woods
        const far = smoothstep(ARENA_R + 300, TERRAIN_HALF - 40, rc);
        h = h * (1 - far) - 2 * far;
        const tint = smoothstep(ARENA_R + 120, ARENA_R + 500, rc) * 0.7;
        r += (out[0] * 0.9 - r) * tint;
        g += (out[1] * 0.9 - g) * tint;
        bl += (out[2] * 0.9 - bl) * tint;

        this.heights[k] = h;
        this.colors[k * 3] = r;
        this.colors[k * 3 + 1] = g;
        this.colors[k * 3 + 2] = bl;
        cliffCol[k * 3] = cr;
        cliffCol[k * 3 + 1] = cg;
        cliffCol[k * 3 + 2] = cb;
        snowAmt[k] = snow;
        beachAmt[k] = beach;
      }
    }

    // Second pass: rock on steep slopes, snow up high, sand at the shore,
    // and a dark bed under the water.
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const k = j * (N + 1) + i;
        const h = this.heights[k];
        const hx = this.heights[j * (N + 1) + Math.min(N, i + 1)] - this.heights[j * (N + 1) + Math.max(0, i - 1)];
        const hy = this.heights[Math.min(N, j + 1) * (N + 1) + i] - this.heights[Math.max(0, j - 1) * (N + 1) + i];
        const slope = Math.hypot(hx, hy) / (2 * STEP);
        const c = this.colors;
        const mix = (col: ArrayLike<number>, off: number, m: number) => {
          c[k * 3] += (col[off] - c[k * 3]) * m;
          c[k * 3 + 1] += (col[off + 1] - c[k * 3 + 1]) * m;
          c[k * 3 + 2] += (col[off + 2] - c[k * 3 + 2]) * m;
        };
        const x = this.x0 + i * STEP, y = this.x0 + j * STEP;
        const jitter = fbm2(x / 40, y / 40, seed + 55, 2);
        mix(cliffCol, k * 3, smoothstep(0.45, 1.0, slope + (jitter - 0.5) * 0.3) * 0.9);
        const line = SNOW_LINE + (jitter - 0.5) * 30;
        if (snowAmt[k] > 0.05) mix(SNOW, 0, snowAmt[k] * smoothstep(line, line + 14, h) * (1 - smoothstep(0.9, 1.4, slope)));
        if (beachAmt[k] > 0.05) mix(SAND, 0, beachAmt[k] * (1 - smoothstep(WATER_LEVEL + 1.5, WATER_LEVEL + 5 + jitter * 3, h)) * 0.9);
        if (h < WATER_LEVEL) mix(LAKEBED, 0, smoothstep(WATER_LEVEL, WATER_LEVEL - 6, h) * 0.8);
      }
    }
  }

  heightAt(x: number, y: number) {
    const gx = Math.max(0, Math.min(N - 1e-6, (x - this.x0) / STEP));
    const gy = Math.max(0, Math.min(N - 1e-6, (y - this.x0) / STEP));
    const i = Math.floor(gx), j = Math.floor(gy);
    const fx = gx - i, fy = gy - j;
    const H = this.heights;
    const a = H[j * (N + 1) + i], b = H[j * (N + 1) + i + 1];
    const c = H[(j + 1) * (N + 1) + i], d = H[(j + 1) * (N + 1) + i + 1];
    // match the mesh's triangle split so things sit right on the surface
    if (fx + fy <= 1) return a + (b - a) * fx + (c - a) * fy;
    return d + (c - d) * (1 - fx) + (b - d) * (1 - fy);
  }

  // Never below the water's surface: where people stand and things float.
  surfaceAt(x: number, y: number) {
    return Math.max(WATER_LEVEL, this.heightAt(x, y));
  }

  biomeAt(x: number, y: number): Biome {
    const i = Math.round(Math.max(0, Math.min(N, (x - this.x0) / STEP)));
    const j = Math.round(Math.max(0, Math.min(N, (y - this.x0) / STEP)));
    return this.biomes[this.biomeIdx[j * (N + 1) + i]];
  }

  inWater(x: number, y: number) {
    return this.heightAt(x, y) < WATER_LEVEL - 1;
  }

  // How fast you can walk here, heading (dx, dy): water, sand, snow and
  // mud slow you down, and so does climbing.
  speedAt(x: number, y: number, dx: number, dy: number) {
    let k = this.inWater(x, y) ? 0.5 : this.biomeAt(x, y).speed;
    const l = Math.hypot(dx, dy) || 1;
    const grade = (this.heightAt(x + (dx / l) * 12, y + (dy / l) * 12) - this.heightAt(x, y)) / 12;
    if (grade > 0) k *= Math.max(0.45, 1 - grade * 0.9);
    return k;
  }
}
